# Hướng dẫn Cài đặt, Triển khai & Sử dụng Tính năng RAG Chatbot AI (Purrfect)

Tài liệu này hướng dẫn chi tiết cách cấu hình, vận hành, kiểm thử và demo tính năng **Trợ lý AI tư vấn sử dụng kiến trúc RAG (Retrieval-Augmented Generation)** chạy trực tiếp trên Backend Node.js với **MongoDB Vector Search + Google Gemini API**.

---

## 1. Tổng quan tính năng

Chatbot AI của Purrfect hoạt động theo quy trình RAG chuẩn gồm 2 giai đoạn:
1. **Indexing (Nạp tri thức bền vững):** Tự động chia nhỏ (chunking) dữ liệu từ **Chính sách hệ thống (`SystemConfig`)**, **Danh mục ngành học**, **Khóa học đã xuất bản (`PUBLISHED`)**, **Đề cương khóa học** và **Transcript bài giảng**, tạo vector 768 chiều bằng `gemini-embedding-001` và lưu bền vững vào collection `rag_chunks` trên MongoDB (có kiểm tra `contentHash` SHA-256 để không gọi embedding lại khi nội dung không đổi).
2. **Retrieval + Generation (Truy xuất có phân quyền & Sinh câu trả lời):**
   - Lọc chặt quyền truy cập trước khi tìm kiếm (**Access-aware RAG**):
     - `PUBLIC`: Chính sách, danh mục, tổng quan khóa học, đề cương, và transcript bài học thử (`isPreview: true`).
     - `ENROLLED`: Transcript bài giảng trả phí (`isPreview: false`) — chỉ truy xuất được cho học viên đã ghi danh hợp lệ (`PAID`/`ENROLL`), Giảng viên chủ khóa học, hoặc Admin.
   - Hỗ trợ tự động **3 chế độ truy xuất**:
     - `ATLAS_VECTOR`: Chạy MongoDB Atlas `$vectorSearch` (môi trường Production).
     - `LOCAL_VECTOR`: Tự động fallback sang tính Cosine Similarity trên vector trong MongoDB (môi trường Local hoặc khi chưa tạo Atlas Index).
     - `LEXICAL` / `RULE_BASED`: Fallback an toàn khi chưa cấu hình `GEMINI_API_KEY` hoặc API tạm gián đoạn.
   - Truyền Top-5 đoạn ngữ cảnh liên quan nhất sang `gemini-2.5-flash` và stream từng token thật về giao diện qua **Server-Sent Events (SSE)**.

---

## 2. Hướng dẫn cài đặt & chạy ở môi trường Local

### Bước 1: Đồng bộ thư viện (sau khi pull nhánh `develop`)
```powershell
cd d:\Learnova\backend
npm install

cd d:\Learnova\frontend
npm install
```

### Bước 2: Cấu hình biến môi trường (`backend/.env`)
Mở file `backend/.env` (tham khảo mẫu ở `backend/.env.example`) và bổ sung/cập nhật các biến sau:

```env
# Google Gemini API Key (lấy tại https://aistudio.google.com/app/apikey)
GEMINI_API_KEY="AIzaSy_DIEN_KEY_THAT_CUA_BAN"
GEMINI_CHAT_MODEL="gemini-2.5-flash"
GEMINI_EMBEDDING_MODEL="gemini-embedding-001"

# Kiểm soát Quota & Rate-limit cho Chatbot AI
AI_CHAT_DAILY_LIMIT_GUEST="10"
AI_CHAT_DAILY_LIMIT_USER="50"
AI_CHAT_RATE_LIMIT_PER_MIN="10"
```

### Bước 3: Nạp dữ liệu Vector ban đầu (Re-index)
Đảm bảo MongoDB đang chạy, sau đó chạy lệnh:
```powershell
cd d:\Learnova\backend
npm run rag:reindex
```
Kết quả mẫu thành công sẽ in ra số khóa học đã index, số chunk đã tạo embedding (`embeddedCount`), số chunk bỏ qua do không đổi (`skippedCount`).

### Bước 4: Chạy bộ kiểm thử tự động RAG & Quota
```powershell
cd d:\Learnova\backend
npm run test:rag
```
Lệnh này kiểm tra 11 kịch bản gồm: chunking, phân quyền `PUBLIC`/`ENROLLED`, chống rò rỉ transcript trả phí với Guest, SHA-256 skip, SSE streaming, IP Rate-Limit (HTTP 429) và Atomic Quota chống race condition (10 request đồng thời).

### Bước 5: Khởi động Backend & Frontend
```powershell
# Terminal 1 - Backend
cd d:\Learnova\backend
npm run dev

# Terminal 2 - Frontend
cd d:\Learnova\frontend
npm run dev
```

---

## 3. Hướng dẫn triển khai Production (Render + MongoDB Atlas + Vercel)

### Bước 1: Thêm Environment Variables trên Render (Backend)
Vào Dashboard service Backend trên Render → **Environment**, khai báo:
| Biến môi trường | Giá trị khuyên dùng |
|---|---|
| `GEMINI_API_KEY` | API key thật từ Google AI Studio |
| `GEMINI_CHAT_MODEL` | `gemini-2.5-flash` |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` |
| `AI_CHAT_DAILY_LIMIT_GUEST` | `10` |
| `AI_CHAT_DAILY_LIMIT_USER` | `50` |
| `AI_CHAT_RATE_LIMIT_PER_MIN` | `10` |
| `MONGODB_URI` | Chuỗi kết nối MongoDB Atlas (`mongodb+srv://...`) |
| `JWT_SECRET` | Chuỗi bí mật ngẫu nhiên mạnh |

### Bước 2: Tạo Vector Search Index trên MongoDB Atlas (1 lần duy nhất)
1. Đăng nhập **MongoDB Atlas** → chọn Cluster → vào tab **Atlas Search / Vector Search**.
2. Nhấn **Create Search Index** → chọn **Vector Search** → chọn **JSON Editor**.
3. Chọn Database `purrfect` → Collection `rag_chunks` → đặt Index Name là **`rag_chunks_vector_index`**.
4. Dán nội dung từ file `backend/docs/atlas-vector-index.json`:
   ```json
   {
     "fields": [
       {
         "type": "vector",
         "path": "embedding",
         "numDimensions": 768,
         "similarity": "cosine"
       },
       {
         "type": "filter",
         "path": "accessLevel"
       },
       {
         "type": "filter",
         "path": "courseId"
       },
       {
         "type": "filter",
         "path": "sourceType"
       }
     ]
   }
   ```
5. Nhấn **Create Search Index** và chờ khoảng 1 phút đến khi trạng thái chuyển sang **Active**.

### Bước 3: Chạy Re-index lần đầu trên Production
Sau khi Backend trên Render deploy xong, dùng tài khoản **Admin** gọi API:
```http
POST https://<your-render-domain>/api/ai/rag/reindex
Authorization: Bearer <ADMIN_ACCESS_TOKEN>
```
Kiểm tra trạng thái Vector Store:
```http
GET https://<your-render-domain>/api/ai/rag/stats
Authorization: Bearer <ADMIN_ACCESS_TOKEN>
```
Xác nhận các chỉ số trả về:
- `geminiConfigured: true`
- `totalChunks > 0`
- `embeddedChunks === totalChunks` (`unembeddedChunks: 0`)

> **Tự động đồng bộ:** Sau lần re-index đầu tiên, mỗi khi Admin duyệt/từ chối khóa học, Giảng viên cập nhật nội dung/transcript, hoặc Admin đổi `SystemConfig`, Backend sẽ tự động đồng bộ lại chunk liên quan ngầm (non-blocking).

---

## 4. Hướng dẫn sử dụng theo vai trò

### 4.1. Khách vãng lai (Guest)
- Mở biểu tượng **Trợ lý AI Purrfect** ở góc màn hình.
- Có thể hỏi về danh mục, gợi ý khóa học, lộ trình học tập, học phí, chính sách hoàn tiền (14 ngày), chứng chỉ, mã giảm giá, hoặc nội dung bài học thử (`Preview`).
- Hạn mức mặc định: **10 lượt hỏi/ngày** (tính theo IP băm SHA-256) và **10 yêu cầu/phút**. Khi hết lượt, khung chat hiển thị nhắc đăng nhập để nhận 50 lượt/ngày.

### 4.2. Học viên (Student)
- Hạn mức mặc định: **50 lượt hỏi/ngày**, **10 yêu cầu/phút**.
- Khi đang mở trang chi tiết khóa học (`/courses/:slug`) hoặc phòng học (`/learning/:slug`), widget tự động gửi kèm ngữ cảnh `courseSlug` để ưu tiên trả lời đúng khóa học đang xem.
- Với các khóa học **đã mua/ghi danh hợp lệ**, học viên có thể hỏi sâu vào nội dung bên trong **transcript bài giảng trả phí**.
- Lịch sử hội thoại gần nhất (4 tin nhắn) được tự động đính kèm giúp AI hiểu các câu hỏi nối tiếp.

### 4.3. Giảng viên (Instructor)
- Khi thêm/cập nhật khóa học hoặc cập nhật **Transcript bài giảng** (nhập tay hoặc trích xuất AI), hệ thống tự động đồng bộ tri thức mới vào `rag_chunks` ngay khi khóa học ở trạng thái `PUBLISHED`.
- Các khóa ở trạng thái `DRAFT`, `PENDING_APPROVAL`, `REJECTED`, `DISABLED` hoặc đã xóa mềm (`isDeleted: true`) **không bao giờ** bị lộ qua Chatbot.

### 4.4. Quản trị viên (Admin)
- Hạn mức hỏi AI: **Không giới hạn** (`RAG • Không giới hạn`).
- Các API quản trị RAG & Quota (yêu cầu `authenticateToken` + `requireAdmin`):
  - `GET /api/ai/rag/stats`: Xem tổng số chunk, số chunk đã embed, phân bổ theo `sourceType` (`POLICY`, `CATEGORY`, `COURSE_OVERVIEW`, `COURSE_SYLLABUS`, `LECTURE_TRANSCRIPT`) và `accessLevel` (`PUBLIC`, `ENROLLED`).
  - `POST /api/ai/rag/reindex`: Đồng bộ lại toàn bộ cơ sở tri thức RAG.
  - `POST /api/ai/quota/reset`: Đặt lại hạn mức hỏi hôm nay cho 1 người dùng (truyền body `{ "userId": "<id>" }` hoặc `{ "subjectKey": "user:<id>" }`).
- Có thể điều chỉnh động giới hạn hàng ngày bằng cách thêm 2 khóa trong `SystemConfig`:
  - `AI_CHAT_DAILY_LIMIT_GUEST` (mặc định `10`)
  - `AI_CHAT_DAILY_LIMIT_USER` (mặc định `50`)

---

## 5. Kịch bản Demo thuyết phục cho buổi bảo vệ đồ án

1. **Chứng minh RAG thật + Streaming SSE:**
   - Hỏi: *"Chính sách hoàn tiền và quy đổi PurrPoint hoạt động thế nào?"* → AI stream từng chữ mượt mà và trả lời chính xác quy định **14 ngày, < 3 bài giảng, chưa cấp chứng chỉ, quy đổi PurrPoint** (lấy từ chunk `policy:refund:0`).
2. **Chứng minh Access-aware RAG (không lộ nội dung trả phí):**
   - Chuẩn bị 1 khóa `PUBLISHED` có 1 bài trả phí (`isPreview: false`) chứa một đoạn transcript đặc trưng.
   - Dùng tab ẩn danh (**Guest**) hỏi về nội dung bài trả phí đó → Chatbot từ chối / không tiết lộ nội dung bài trả phí.
   - Đăng nhập bằng tài khoản **Học viên đã mua khóa** → hỏi lại cùng câu hỏi → Chatbot trả lời đúng chi tiết từ transcript bài học.
3. **Chứng minh Persistence (không mất dữ liệu khi restart):**
   - Restart Backend server → gọi `GET /api/ai/rag/stats` → toàn bộ vector trong `rag_chunks` vẫn giữ nguyên 100%.
4. **Chứng minh Quota & Rate-Limit chống spam API key:**
   - Cho thấy badge `Còn X/10 lượt hôm nay` (Guest) và `Còn X/50 lượt hôm nay` (Học viên) tự động giảm sau mỗi câu hỏi.
   - Gửi nhanh > 10 câu trong 1 phút → hệ thống trả `HTTP 429` kèm thông báo chờ thử lại.

---

## 6. Xử lý sự cố thường gặp (Troubleshooting)

| Triệu chứng | Nguyên nhân | Cách khắc phục |
|---|---|---|
| Chatbot trả lời theo kiểu liệt kê/rule-based thay vì văn phong tự nhiên của Gemini | `GEMINI_API_KEY` chưa cấu hình hoặc còn để key mẫu `AIzaSy_YOUR_...` | Điền `GEMINI_API_KEY` thật vào `.env` (hoặc Render Environment), restart server và chạy `rag:reindex`. |
| `GET /api/ai/rag/stats` báo `unembeddedChunks > 0` | Khóa học được index lúc chưa có `GEMINI_API_KEY` hoặc vừa đổi `GEMINI_EMBEDDING_MODEL` | Gọi `POST /api/ai/rag/reindex` (Admin) hoặc chạy `npm run rag:reindex`. |
| Trên MongoDB Atlas vẫn chạy `LOCAL_VECTOR` thay vì `ATLAS_VECTOR` | Chưa tạo Search Index tên `rag_chunks_vector_index` hoặc index chưa chuyển sang trạng thái `Active` | Kiểm tra lại Bước 3.2 trên MongoDB Atlas (đúng tên index và `numDimensions: 768`). |
| Gặp lỗi `HTTP 429` khi đang test liên tục | Chạm giới hạn `AI_CHAT_RATE_LIMIT_PER_MIN` (10 req/phút) hoặc hết quota ngày | Chờ hết 60 giây (rate-limit), hoặc dùng tài khoản Admin gọi `POST /api/ai/quota/reset` để reset quota ngày khi cần test. |
| Lỗi `Cannot find module 'redis'` hoặc `'jspdf'` khi build local | Chưa cài package mới sau khi `git pull develop` | Chạy `npm install` trong cả thư mục `backend/` và `frontend/`. |
