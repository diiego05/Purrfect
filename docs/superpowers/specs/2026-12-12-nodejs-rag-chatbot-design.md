# Design Spec: Nâng cấp Chatbot AI Purrfect lên RAG Chuẩn trên Node.js

- **Ngày:** 2026-12-12
- **Nhánh:** `develop`
- **Phạm vi:** Backend Node.js (`backend/`), cấu hình môi trường/Atlas Index, và cập nhật nhẹ Frontend Widget (`frontend/src/components/Chatbot/`, `frontend/src/services/aiChatApi.ts`).

---

## 1. Mục tiêu & Lý do (Intent & Why)

Hiện tại Chatbot AI của Purrfect (`backend/src/services/aiChatService.ts` + `ai_service/app/rag_service.py`) chưa phải là RAG thật:
- Service Python dùng `SimpleVectorStore` (Bag-of-Words trên RAM, mất sạch dữ liệu khi restart, không gọi LLM) và chưa có cấu hình deploy trên production.
- Backend fallback sang `buildKnowledgeBase()` nhồi tối đa 400 khóa học + danh mục + chính sách vào 1 prompt gửi Gemini (Prompt Stuffing tốn token, không khai thác được nội dung đề cương/transcript bài giảng), model đang cấu hình sai tên `gemini-3.8-flash`.
- Không có rate-limit theo IP và đã tắt hoàn toàn quota (`AiQuota` là dead code), kể cả Guest chưa đăng nhập cũng spam gọi Gemini API không giới hạn.

Bản thiết kế này nâng cấp Chatbot AI thành **RAG (Retrieval-Augmented Generation) thực thụ** chạy trực tiếp trên Backend Node.js, bền vững dữ liệu trên MongoDB, bảo vệ quyền truy cập nội dung trả phí (Access-aware RAG), streaming token thật từ Gemini, và kiểm soát chặt Quota + Rate-limit.

---

## 2. Mục tiêu, Phi mục tiêu & Anti-goals

### Goals
1. **RAG chuẩn (Embedding + Vector Retrieval + LLM Generation):** Chunking tri thức (Chính sách hệ thống, Danh mục, Khóa học `PUBLISHED`, Đề cương, Transcript bài giảng), tạo vector embedding bằng Gemini Embedding API, lưu bền vững trong MongoDB (`rag_chunks`), truy xuất top-k đoạn ngữ cảnh liên quan nhất và truyền sang Gemini để sinh câu trả lời bám sát ngữ cảnh.
2. **Chạy mượt trên cả Local MongoDB và MongoDB Atlas (Production):** Tự động ưu tiên MongoDB Atlas `$vectorSearch`, và tự động fallback sang tính Cosine Similarity trên vector đọc từ `rag_chunks` khi chạy Local MongoDB hoặc chưa tạo Atlas Vector Search Index.
3. **Access-aware RAG (Chống rò rỉ nội dung bài giảng trả phí):**
   - Guest và học viên chưa ghi danh chỉ được truy xuất các chunk công khai (`policy`, `category`, `course_overview`, `course_syllabus`, và `lecture_transcript` có `isPreview: true`).
   - Chỉ học viên đã ghi danh hợp lệ (`Order` `PAID` hoặc `UserInteraction` `ENROLL` chưa bị refund), Giảng viên chủ khóa học, hoặc Admin mới được truy xuất `lecture_transcript` trả phí (`isPreview: false`) của đúng khóa học đó.
4. **Streaming thật qua SSE:** Dùng Gemini `streamGenerateContent` đẩy token thật về `/api/ai/chat/stream` thay vì chờ xong hết rồi `split()` + `setTimeout`.
5. **Quota & Rate-limit chống spam cạn API key:**
   - Rate-limit theo IP (mặc định 10 request/phút, dùng Redis nếu có `REDIS_URL` hoặc fallback in-memory TTL).
   - Quota theo ngày (atomic DB update chống race condition): Guest giới hạn theo IP hash (mặc định 10 lượt/ngày), User đăng nhập (Student/Instructor) dùng `AiQuota` (mặc định 50 lượt/ngày), Admin không giới hạn; cho phép cấu hình qua `SystemConfig`.
   - Khóa endpoint `POST /api/ai/quota/reset` chỉ dành cho `ADMIN`.
   - Sửa `optionalAuthenticateToken` đọc thêm HttpOnly Cookie để user đăng nhập không bị nhận nhầm là Guest.
6. **Tự động đồng bộ tri thức & Chống gọi Embedding thừa:** So sánh SHA-256 `contentHash` cho từng chunk; tự động re-index bất đồng bộ (non-blocking) khi khóa học được duyệt/cập nhật/ẩn/xóa hoặc `SystemConfig` thay đổi; kèm endpoint Admin `POST /api/ai/rag/reindex` và CLI script `npm run rag:reindex`.

### Non-Goals
- Không thay đổi hay xóa Python Recommendation Service (`ai_service` vẫn giữ nguyên cho SVD/Content-Based recommendation).
- Không triển khai OCR/đọc file PDF nhị phân trong pha này (chỉ index metadata khóa học, đề cương, mô tả, mục tiêu, và `lecture.transcript` dạng text có sẵn trong `Course`).
- Không thay đổi thiết kế giao diện lớn của `ChatbotWidget` (chỉ thêm hiển thị badge hạn mức còn lại và tự đính kèm `courseSlug` khi đang xem trang khóa học/phòng học).

### Anti-Goals
- Không để chatbot bị crash khi thiếu `GEMINI_API_KEY` hoặc khi MongoDB Local không hỗ trợ `$vectorSearch` — phải có cơ chế fallback an toàn (lexical search trên `rag_chunks` + rule-based).
- Không để thao tác lưu khóa học của Giảng viên/Admin bị chậm hoặc lỗi nếu Gemini Embedding API tạm gián đoạn (đồng bộ vector chạy fire-and-forget + log warning).
- Không rò rỉ nội dung khóa học `DRAFT` / `PENDING_APPROVAL` / `REJECTED` / `DISABLED` / `isDeleted: true` hoặc transcript bài trả phí qua câu trả lời chatbot.

---

## 3. Các phương án đã cân nhắc (Approaches)

| Tiêu chí | Phương án 1: Node.js + MongoDB Vector Search + Gemini *(Đã chọn)* | Phương án 2: Python FastAPI + ChromaDB Persistent + Gemini |
|---|---|---|
| **Hạ tầng deploy** | Không cần server mới, chạy chung Backend Render + MongoDB Atlas sẵn có | Cần Dockerfile + 1 web service Render riêng + Persistent Disk (trả phí) hoặc Chroma Cloud |
| **Độ bền dữ liệu (Persistence)** | 100% bền vững trong MongoDB (`rag_chunks`) | Phụ thuộc cấu hình disk/volume riêng |
| **Độ trễ & Độ tin cậy** | Không có hop mạng giữa Node.js → Python, không bị cold-start dịch vụ thứ 2 | Dễ timeout khi Render free tier sleep |
| **Access-aware & Đồng bộ DB** | Truy vấn trực tiếp `Order`/`Course` trong cùng DB, đồng bộ tức thì | Phải đồng bộ dữ liệu chéo qua HTTP webhook |
| **Đánh đổi (Trade-off)** | Tự quản lý chunking + fallback cosine similarity (~300 dòng TS gọn gàng) thay vì dùng LangChain | Khớp tên ChromaDB/LangChain trong tài liệu cũ nhưng tốn công vận hành và dễ OOM/mất data trên free tier |

**Quyết định:** Chọn **Phương án 1** theo lựa chọn của người dùng vì tối ưu nhất cho đồ án, chạy ổn định trên cả Local và Production (Render + Atlas), và giải quyết triệt để lỗ hổng persistence + quota + access control.

---

## 4. Thiết kế kiến trúc chi tiết

### 4.1. Luồng xử lý End-to-End (Query Flow)

```text
Client (ChatbotWidget: message + optional courseSlug/courseId)
  │
  ▼ POST /api/ai/chat  hoặc  POST /api/ai/chat/stream
[1] aiChatRateLimiter (10 req / phút / IP - Redis hoặc In-Memory)
  │
[2] optionalAuthenticateToken (đọc Bearer Header HOẶC HttpOnly Cookie)
  │
[3] reserveAiChatQuota (Atomic check & increment: Guest 10/ngày, User 50/ngày, Admin ∞)
  │   └─ Vượt hạn mức -> HTTP 429 + { quota, message }
  ▼
[4] aiChatController -> aiChatService.ragChat() / ragStreamChat()
  ├─ Lưu tin nhắn USER vào ChatMessage
  ├─ Xác định quyền truy cập khóa học (nếu có courseId/courseSlug và req.user -> check PAID/ENROLL/Instructor/Admin)
  ├─ [R] ragRetrievalService.retrieveRelevantChunks(query, accessContext):
  │    1) Đảm bảo knowledge base đã có dữ liệu (lazy bootstrap policy/courses nếu collection rỗng)
  │    2) Tạo query embedding bằng Gemini (`gemini-embedding-001`, 768 dims)
  │    3) Lọc quyền truy cập (`accessLevel: 'PUBLIC'` HOẶC `{ accessLevel: 'ENROLLED', courseId: { $in: allowedCourseIds } }`)
  │    4) Thử MongoDB Atlas `$vectorSearch` (index `rag_chunks_vector_index`); nếu lỗi/local -> fallback In-Process Cosine Similarity trên `rag_chunks`
  │    5) Kết hợp hybrid boost (ưu tiên nhẹ chunk thuộc `currentCourseId` + điểm khớp từ khóa nhẹ) -> lấy Top-K (k=5) chunks vượt ngưỡng score (`>= 0.42`)
  ├─ [G] Xây dựng grounded prompt (System Rules + Top-K Context Chunks + 4 tin nhắn gần nhất của user + Câu hỏi hiện tại)
  │    • Gọi Gemini (`gemini-2.5-flash`) — hỗ trợ SSE stream thật qua `streamGenerateContent?alt=sse`
  │    • Nếu không có `GEMINI_API_KEY` hoặc API lỗi -> fallback lexical search trên `rag_chunks` / `ruleBasedResponse` (và hoàn lại 1 lượt quota nếu lỗi hệ thống 503)
  ├─ Trích xuất `suggestedCourses` từ metadata các chunk khóa học đã truy xuất + slug trong câu trả lời
  ├─ Lưu tin nhắn ASSISTANT vào ChatMessage
  └─ Trả JSON hoặc SSE (`token` chunks -> `done` kèm `{ suggestedCourses, sources, quota, ragMode }`)
```

### 4.2. Mô hình dữ liệu (Data Models)

#### A. Collection mới: `rag_chunks` ([backend/src/models/RagChunk.ts](file:///d:/Learnova/backend/src/models/RagChunk.ts))
```ts
export type RagSourceType =
  | 'POLICY'
  | 'CATEGORY'
  | 'COURSE_OVERVIEW'
  | 'COURSE_SYLLABUS'
  | 'LECTURE_TRANSCRIPT';

export type RagAccessLevel = 'PUBLIC' | 'ENROLLED';

export interface IRagChunk {
  chunkKey: string;            // Unique key, vd: "course:<courseId>:overview:0", "lecture:<courseId>:<lectureId>:0", "policy:refund:0"
  sourceType: RagSourceType;
  sourceId: string;            // courseId, categoryId, hoặc policyKey
  courseId?: ObjectId | null;  // Dùng để filter theo khóa học hiện tại & kiểm tra quyền ENROLLED
  courseSlug?: string;
  lectureId?: string;
  accessLevel: RagAccessLevel; // 'PUBLIC' (mô tả, đề cương, preview, chính sách) | 'ENROLLED' (transcript bài trả phí)
  title: string;               // Tiêu đề hiển thị nguồn trích dẫn
  content: string;             // Văn bản chunk (~300-450 từ, overlap ~50 từ)
  contentHash: string;         // SHA-256(content) để bỏ qua embed lại nếu nội dung không đổi
  embedding: number[];         // Vector 768 chiều (gemini-embedding-001, outputDimensionality: 768)
  embeddingModel: string;      // Lưu tên model để phát hiện lệch model khi re-index
  metadata: Record<string, unknown>; // { price, discountPrice, level, categoryName, slug, lectureTitle, ... }
  createdAt: Date;
  updatedAt: Date;
}
```
- **Indexes MongoDB thường:**
  - `{ chunkKey: 1 }` (`unique: true`)
  - `{ sourceType: 1, sourceId: 1 }` (phục vụ xóa chunk thừa khi cập nhật/gỡ khóa học)
  - `{ accessLevel: 1, courseId: 1 }` (tối ưu filter pre-search)
- **Atlas Vector Search Index** (lưu định nghĩa mẫu trong `backend/docs/atlas-vector-index.json` + hướng dẫn tạo 1 bước trên Atlas UI):
  - Index name: `rag_chunks_vector_index`
  - Field `embedding`: `type: "vector"`, `numDimensions: 768`, `similarity: "cosine"`
  - Filter fields: `accessLevel`, `courseId`, `sourceType`

#### B. Cập nhật Quota (`AiQuota` + Guest IP Quota)
- Tái sử dụng & mở rộng [backend/src/models/AiQuota.ts](file:///d:/Learnova/backend/src/models/AiQuota.ts):
  - Thêm trường `periodKey: string` (định dạng `YYYY-MM-DD` theo múi giờ `Asia/Ho_Chi_Minh`, giữ tương thích ngược với `monthYear`), và dùng `subjectKey: string` (`user:<userId>` hoặc `guest:<sha256(ip)>`) để quản lý **thống nhất cả User lẫn Guest** trong 1 collection với unique index `{ subjectKey: 1, periodKey: 1 }`.
  - Giới hạn mặc định (có thể cấu hình qua `SystemConfig` nếu cần):
    - `AI_CHAT_DAILY_LIMIT_GUEST`: `10` lượt/ngày
    - `AI_CHAT_DAILY_LIMIT_USER`: `50` lượt/ngày
    - `ADMIN`: không giới hạn (`unlimited: true`)
  - **Atomic Reserve:** Dùng `findOneAndUpdate` với filter `{ subjectKey, periodKey, aiChatUsed: { $lt: limit } }` và `{ $inc: { aiChatUsed: 1 } }` (xử lý upsert lần đầu + retry E11000) để loại bỏ hoàn toàn race condition khi user gửi nhiều request song song.

### 4.3. Chi tiết các module mới & sửa đổi

1. **`backend/src/services/geminiClient.ts` (mới):**
   - Tập trung cấu hình model từ biến môi trường:
     - `GEMINI_CHAT_MODEL` mặc định `gemini-2.5-flash`
     - `GEMINI_EMBEDDING_MODEL` mặc định `gemini-embedding-001` (`outputDimensionality: 768`)
   - Hàm `embedText(text, taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY')` và `embedBatch(texts[])` (gọi `batchEmbedContents` giảm số lượng HTTP request khi index).
   - Hàm `generateChatAnswer(systemInstruction, prompt)` và `streamChatAnswer(systemInstruction, prompt)` (đọc SSE stream thật từ `streamGenerateContent?alt=sse`).
   - Hỗ trợ tự kiểm tra `isValidGeminiKey()` (tránh gọi API với placeholder `AIzaSy_YOUR_...`).

2. **`backend/src/services/ragChunker.ts` (mới):**
   - Chia văn bản dài (mô tả chi tiết khóa học, transcript bài giảng) theo ranh giới câu/đoạn văn với kích thước mục tiêu ~1200 ký tự (~250–350 từ tiếng Việt) và overlap ~180 ký tự.
   - Tạo danh sách chunk có cấu trúc cho 1 `Course` (overview + syllabus + từng lecture transcript với `accessLevel = lecture.isPreview ? 'PUBLIC' : 'ENROLLED'`), 1 `Category`, và bộ `SYSTEM_POLICIES` (đồng bộ giá trị thực từ `SystemConfig`: hoàn tiền 14 ngày / tối đa 2 bài giảng / tỷ lệ PurrPoint / email & hotline hỗ trợ).
   - *(Lưu ý: đồng bộ lại nội dung chính sách hoàn tiền 14 ngày theo đúng `refundController.ts` thay vì text cũ ghi 7 ngày/30% bị lệch nghiệp vụ!)*

3. **`backend/src/services/ragIndexerService.ts` (mới):**
   - `syncCourseToRag(courseId)`: nếu khóa học không còn `PUBLISHED` hoặc `isDeleted: true` → xóa sạch chunk của `courseId` đó; nếu `PUBLISHED` → build chunks, so sánh `contentHash` + `embeddingModel` với DB, chỉ gọi Gemini Embedding cho các chunk mới/thay đổi, upsert vào `rag_chunks`, xóa các `chunkKey` cũ không còn tồn tại.
   - `syncPoliciesAndCategoriesToRag()`: đồng bộ danh mục & chính sách hệ thống.
   - `reindexAllKnowledgeBase()`: chạy full sync (dùng cho Admin API `POST /api/ai/rag/reindex`, CLI script `npm run rag:reindex`, và lazy bootstrap 1 lần nếu `rag_chunks` đang rỗng khi có câu hỏi đầu tiên).
   - Gắn hook non-blocking (`void syncCourseToRag(...).catch(...)`) tại các điểm thay đổi trạng thái/nội dung khóa học ở `instructorCourseController.ts` và cập nhật chính sách ở `systemConfigController.ts`.

4. **`backend/src/services/ragRetrievalService.ts` (mới):**
   - `getUserAllowedCourseIds(user)`: kiểm tra nhanh các khóa học mà `user` có quyền xem nội dung trả phí (`Order` `PAID`, `UserInteraction` `ENROLL` không bị `REFUNDED`/`REFUND_PENDING`, hoặc khóa do chính Instructor đó sở hữu; Admin được phép tất cả).
   - `retrieveRelevantChunks({ query, user, currentCourseId, topK = 5 })`:
     - Nhánh 1 (có `GEMINI_API_KEY` + vector tồn tại):
       - Embed `query` (`RETRIEVAL_QUERY`).
       - Chạy `$vectorSearch` với `filter` quyền truy cập; nếu MongoDB trả lỗi không hỗ trợ `$vectorSearch` (Local MongoDB hoặc chưa tạo Atlas Index) → cache cờ `atlasVectorSearchAvailable = false` trong 5 phút và fallback sang truy vấn `RagChunk.find(accessFilter)` + tính Cosine Similarity bằng JS.
       - Cộng điểm ưu tiên ngữ cảnh (`+0.08` nếu chunk khớp `currentCourseId`) và lọc theo ngưỡng score.
     - Nhánh 2 (không có `GEMINI_API_KEY` hoặc chưa có embedding):
       - Lexical BM25/keyword scoring trên chính `RagChunk.find(accessFilter)` → vẫn tôn trọng 100% quyền truy cập `PUBLIC`/`ENROLLED`!

5. **`backend/src/services/aiQuotaService.ts` & `backend/src/middlewares/aiRateLimit.ts` (mới):**
   - `aiChatRateLimiter`: giới hạn `10 requests / 60 giây / IP` (dùng Redis `INCR` + `EXPIRE` nếu có `REDIS_URL`, fallback in-memory Map có dọn rác định kỳ), trả `429` kèm header `Retry-After`.
   - `aiQuotaService`: `getQuotaStatus`, `reserveQuota` (atomic), `refundQuotaOnError`, `resetUserQuota` (Admin only).

6. **Cập nhật Backend hiện có:**
   - [backend/src/middlewares/auth.ts](file:///d:/Learnova/backend/src/middlewares/auth.ts): cập nhật `optionalAuthenticateToken` đọc token từ cả `Authorization: Bearer` lẫn HttpOnly Cookie (`accessToken` / `purr_access_token`).
   - [backend/src/services/aiChatService.ts](file:///d:/Learnova/backend/src/services/aiChatService.ts): chuyển lõi `chat()` và `streamChat()` sang pipeline RAG mới (bỏ gọi Python service timeout 2s làm nguồn chính, sửa `gemini-3.8-flash` → `geminiClient`, giữ `ruleBasedResponse` làm tầng cứu hộ cuối cùng khi mất kết nối hoàn toàn).
   - [backend/src/controllers/aiChatController.ts](file:///d:/Learnova/backend/src/controllers/aiChatController.ts) & [backend/src/routes/aiChatRoutes.ts](file:///d:/Learnova/backend/src/routes/aiChatRoutes.ts):
     - Gắn `aiChatRateLimiter` cho `/chat` và `/chat/stream`.
     - Nhận thêm `courseSlug` (tự map sang `courseId`) ngoài `courseId`.
     - Kiểm tra & trừ quota trước khi gọi RAG; trả `quota` trong response JSON & SSE `done` event; hoàn lại lượt nếu AI gặp lỗi 503.
     - Đổi `POST /quota/reset` yêu cầu `authenticateToken` + `requireAdmin`.
     - Thêm `POST /rag/reindex` và `GET /rag/stats` (`authenticateToken` + `requireAdmin`) để Admin/giám khảo có thể chủ động re-index và xem trạng thái vector store (số chunk, chế độ Atlas/Local, model).
   - [backend/.env.example](file:///d:/Learnova/backend/.env.example): bổ sung `GEMINI_CHAT_MODEL`, `GEMINI_EMBEDDING_MODEL`, `AI_CHAT_DAILY_LIMIT_GUEST`, `AI_CHAT_DAILY_LIMIT_USER`, `AI_CHAT_RATE_LIMIT_PER_MIN`.
   - [backend/package.json](file:///d:/Learnova/backend/package.json): thêm script `rag:reindex` và `test:rag`.

7. **Cập nhật nhẹ Frontend:**
   - [frontend/src/services/aiChatApi.ts](file:///d:/Learnova/frontend/src/services/aiChatApi.ts): hỗ trợ truyền optional `courseSlug`/`courseId` trong `sendMessage` và `sendMessageStream`.
   - [frontend/src/components/Chatbot/ChatbotWidget.tsx](file:///d:/Learnova/frontend/src/components/Chatbot/ChatbotWidget.tsx) & CSS:
     - Tự động trích `courseSlug` từ `currentPath` khi người dùng đang ở `/courses/:slug`, `/course/:slug`, `/learning/:slug`, `/learn/:slug`, `/hoc-tap/:slug`.
     - Tải và hiển thị badge hạn mức còn lại (ví dụ: `Còn 48/50 lượt hôm nay` hoặc `Không giới hạn`), tự động cập nhật sau mỗi phản hồi `done` từ SSE và hiển thị thông báo rõ ràng khi gặp lỗi `429` (hết hạn mức / gửi quá nhanh).

---

## 5. Chiến lược kiểm thử (Verification)

1. **Unit & Integration Tests (`backend/src/scripts/testRagChatbot.ts`):**
   - Test chunking & overlap với văn bản tiếng Việt dài + SHA-256 hash stability.
   - Test Cosine Similarity & lọc điểm ngưỡng + ưu tiên `currentCourseId`.
   - Test **Access-aware filtering**: đảm bảo Guest / học viên chưa mua **không bao giờ** nhận được chunk `LECTURE_TRANSCRIPT` có `accessLevel: 'ENROLLED'`, còn học viên đã mua nhận được bình thường.
   - Test **Atomic Quota**: gửi đồng thời (Promise.all) vượt quá limit để xác minh chỉ đúng `limit` request được phép đi qua, không có race condition.
   - Test **Rate-limiter**: gửi vượt quá `10 req/min` xác minh trả `429` + `Retry-After`.
   - Test **End-to-end RAG pipeline** (mock Gemini Embedding + Generation + SSE stream, và test fallback khi không có `GEMINI_API_KEY`).
2. **Build & Lint:**
   - `npm run build` và `npm run lint` ở cả `backend/` và `frontend/` đều pass không lỗi.

---

## 6. Những quyết định mặc định đã chốt để tối ưu cho đồ án

- **Giới hạn mặc định:** Rate-limit `10 req/phút/IP`; Quota ngày: Guest `10 lượt/ngày`, User `50 lượt/ngày`, Admin không giới hạn.
- **Chính sách hoàn tiền trong Knowledge Base:** Tự động cập nhật khớp với code thật (`14 ngày`, `< 3 bài giảng`, chưa cấp chứng chỉ, hoàn về PurrPoint) thay vì dữ liệu cứng cũ bị lệch (`7 ngày`, `30%`).
- **Tài liệu Atlas Vector Index:** Tạo sẵn file JSON cấu hình `backend/docs/atlas-vector-index.json` để dễ dán vào MongoDB Atlas UI khi bảo vệ/deploy production.
