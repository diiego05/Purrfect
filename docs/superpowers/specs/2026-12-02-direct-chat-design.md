# Thiết kế chức năng Chat 1-1 & Hỗ trợ trực tuyến (Admin ↔ Instructor ↔ Student)

**Ngày:** 2026-12-02  
**Dự án:** Purrfect (`d:\Learnova`)  
**Phạm vi:** Backend (Express 5 + Mongoose 9 + Socket.IO) & Frontend (React 19 + Vite + Socket.IO Client)

---

## 1. Mục tiêu & Ngữ cảnh (Intent & Why)

Hệ thống Purrfect hiện có 2 kênh giao tiếp riêng biệt nhưng chưa có kênh trao đổi trực tiếp giữa người dùng với nhau:
- `ChatMessage` + `ChatbotWidget`: Trợ lý AI (Student ↔ Gemini AI).
- `CourseDiscussion` + `LectureDiscussionPanel`: Hỏi đáp công khai theo từng bài giảng.

Chức năng mới bổ sung **kênh nhắn tin riêng 1-1 theo thời gian thực (real-time)** giữa 3 vai trò `STUDENT`, `INSTRUCTOR`, `ADMIN` để giải quyết các nhu cầu:
- Học viên hỏi riêng giảng viên về khóa học (trước khi mua hoặc trong lúc học).
- Giảng viên trao đổi, nhắc nhở tiến độ hoặc hỗ trợ trực tiếp học viên đã ghi danh.
- Học viên và Giảng viên liên hệ Admin hỗ trợ (thanh toán, hoàn tiền, chứng chỉ, duyệt khóa học, khiếu nại), và Admin chủ động liên hệ người dùng.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Nhắn tin 1-1 thời gian thực độ trễ thấp (`Socket.IO` + REST API fallback), tự động đồng bộ tin nhắn mới, trạng thái đã xem (`isRead`), trạng thái đang nhập (`typing`) và badge số tin chưa đọc.
- Hỗ trợ **Hộp thư hỗ trợ Admin dùng chung (Shared Support Inbox)**: bất kỳ tài khoản `ADMIN` nào cũng thấy và trả lời được các hội thoại hỗ trợ của Student/Instructor, đồng thời hiển thị rõ tên Admin đã gửi từng tin nhắn.
- Hỗ trợ ngữ cảnh khóa học (`courseId`) khi bắt đầu chat từ trang chi tiết khóa học hoặc phòng học.
- Hỗ trợ gửi văn bản và đính kèm ảnh/tệp tài liệu (tối đa 3 tệp/tin nhắn, <= 10MB/tệp) tái sử dụng Multer + Cloudinary (kèm fallback lưu cục bộ `/uploads/chat` khi môi trường local chưa cấu hình Cloudinary).
- Hoạt động thông suốt trên cả **local dev** (Vite proxy `ws: true`) lẫn **production** (Vercel frontend + Render Docker backend).

### Non-Goals
- Không mở **Student ↔ Student** DM trong phiên bản này để tránh spam/quấy rối và không phát sinh luồng chặn/báo cáo riêng giữa học viên.
- Không làm nhóm chat nhiều người (group chat theo khóa học), gọi thoại/video, reaction emoji, sửa/thu hồi tin nhắn.
- Không đụng hoặc gộp chung với collection `chat_messages` (AI Chatbot) và `coursediscussions`.

### Anti-Goals
- **Không** đặt thêm nút nổi (floating FAB) ở góc dưới bên phải màn hình vì vị trí đó thuộc về `ChatbotWidget` (`bottom: 24px; right: 24px`).
- **Không** cho phép người dùng có trạng thái `BLOCKED` gửi hoặc mở hội thoại mới.
- **Không** phụ thuộc vào cross-domain cookie cho kết nối WebSocket trên production (do `frontend/vercel.json` rewrite `/api/*` sang Render không proxy WebSocket upgrade và `COOKIE_OPTIONS.sameSite` đang là `'lax'`).

---

## 3. Ràng buộc hệ thống & Hạ tầng hiện tại

- **Backend (`d:\Learnova\backend`):** Express `5.2.1`, Mongoose `9.10.0`, TypeScript, `multer`, `cloudinary`, chạy container Node.js (`backend/Dockerfile` -> `node dist/index.js`, host tại `https://purrfect-5h9d.onrender.com`).
- **Frontend (`d:\Learnova\frontend`):** React `19.2.8`, Vite `8.3.0`, custom router qua `AuthContext` (`currentPath`, `navigate()`), không dùng thư viện icon ngoài (dùng `IconlyIcons` / inline SVG + CSS module/file riêng).
- **Xác thực (`authController.ts` & `authApi.ts`):** Token chính lưu trong HttpOnly cookie (`accessToken`, `sameSite: 'lax'`). Sau khi F5 tải lại trang, `AuthContext` gọi `GET /api/auth/me` (chỉ trả về `user`, không trả `accessToken`), nên `memoryToken` trong `authApi.ts` có thể rỗng sau khi reload trang.
- **Thứ tự route Express (`backend/src/index.ts`):** `moderationRoutes` có wildcard `/:id` + `requireAdmin` mount ở `/api/v1` và `/api`. Mọi route mới gắn vào `/api/v1` hoặc `/api/v1/chat` phải được mount **trước** `moderationRoutes`.

---

## 4. Phương án đã chọn (Approaches Considered)

| Phương án | Mô tả | Đánh đổi | Kết luận |
|---|---|---|---|
| **A. Socket.IO + REST API + MongoDB** | REST tải danh sách, lịch sử, upload file, cấp socket ticket; Socket.IO đẩy tin mới, typing, read receipt, unread badge theo room. | Cài thêm `socket.io` & `socket.io-client`; cần endpoint cấp socket token ngắn hạn cho Vercel ↔ Render. | **Được chọn** — Độ trễ thấp nhất, tự reconnect, có fallback polling, phù hợp Docker Node trên Render. |
| B. Server-Sent Events (SSE) + REST | Gửi qua POST, nhận stream qua `EventSource`. | Khó truyền Bearer token qua `EventSource` chuẩn, giới hạn 6 kết nối HTTP/1.1, bất tiện cho tín hiệu 2 chiều. | Loại |
| C. REST API + Polling 3–5s | Dùng `setInterval` gọi API kiểm tra tin mới. | Độ trễ 3–5s, nhiều truy vấn thừa lên MongoDB. | Loại |

---

## 5. Thiết kế dữ liệu (MongoDB / Mongoose)

Tách hoàn toàn khỏi `ChatMessage.ts` bằng 2 model mới:

### 5.1. `Conversation` (`backend/src/models/Conversation.ts`, collection `direct_conversations`)

```ts
export type ConversationType = 'DIRECT' | 'SUPPORT';
```

| Trường | Kiểu | Mô tả |
|---|---|---|
| `conversationType` | `'DIRECT' \| 'SUPPORT'` | `'DIRECT'` cho Student ↔ Instructor (hoặc Admin ↔ Admin); `'SUPPORT'` cho mọi luồng Student/Instructor ↔ Admin (Shared Inbox). |
| `participantKey` | `string` (unique, required) | Khóa chống trùng hội thoại:<br>• `'DIRECT'`: `direct:<minUserId>:<maxUserId>` (1 luồng xuyên suốt cho mỗi cặp người dùng, không nhân bản khi hỏi nhiều khóa học).<br>• `'SUPPORT'`: `support:<requesterUserId>` (1 luồng hỗ trợ thống nhất cho mỗi Student/Instructor). |
| `participants` | `ObjectId[]` (ref `User`, index) | Với `'DIRECT'`: `[userAId, userBId]`. Với `'SUPPORT'`: `[requesterId]` (các Admin tham gia không cần nhồi vào mảng cố định vì Admin đọc qua `conversationType: 'SUPPORT'`; có thể lưu thêm `responderAdminIds: ObjectId[]` nếu cần tra cứu lịch sử). |
| `supportRequesterId` | `ObjectId \| null` (ref `User`, index) | ID của Student hoặc Instructor trong hội thoại `'SUPPORT'`. |
| `supportRequesterRole` | `'STUDENT' \| 'INSTRUCTOR' \| null` | Vai trò của người cần hỗ trợ (phục vụ lọc nhanh trên Admin Inbox). |
| `assignedAdminId` | `ObjectId \| null` (ref `User`) | Admin phản hồi gần nhất trong hội thoại `'SUPPORT'` (hiển thị "Đang phụ trách / Phản hồi bởi ..."). |
| `courseId` | `ObjectId \| null` (ref `Course`) | Ngữ cảnh khóa học gần nhất liên quan tới cuộc trò chuyện (cập nhật khi người dùng mở chat từ một khóa học mới). |
| `unreadCounts` | `Map<string, number>` | Dùng cho `'DIRECT'`: key là `userId.toString()`, value là số tin chưa đọc của user đó. |
| `unreadByRequester` | `number` (default `0`) | Dùng cho `'SUPPORT'`: số tin Admin gửi mà requester chưa đọc. |
| `unreadByAdmin` | `number` (default `0`) | Dùng cho `'SUPPORT'`: số tin requester gửi mà phía Admin chưa đọc (reset về `0` khi có bất kỳ Admin nào mở đọc — đúng chuẩn Shared Inbox). |
| `lastMessageText` | `string` | Đoạn xem trước tin nhắn cuối (nếu chỉ có file/ảnh thì lưu `"[Hình ảnh]"` hoặc `"[Tệp đính kèm]"`). |
| `lastMessageAt` | `Date` (index desc) | Thời điểm tin nhắn cuối để sắp xếp danh sách hội thoại mới nhất lên đầu. |
| `lastSenderId` | `ObjectId \| null` | Người gửi tin nhắn cuối. |
| `lastSenderRole` | `'STUDENT' \| 'INSTRUCTOR' \| 'ADMIN' \| null` | Vai trò người gửi cuối. |

### 5.2. `DirectMessage` (`backend/src/models/DirectMessage.ts`, collection `direct_messages`)

| Trường | Kiểu | Mô tả |
|---|---|---|
| `conversationId` | `ObjectId` (ref `Conversation`, required) | Compound index `{ conversationId: 1, createdAt: -1 }`. |
| `senderId` | `ObjectId` (ref `User`, required) | Người gửi thực tế (với Admin Shared Inbox, lưu đúng `_id` của Admin đã gửi). |
| `senderRole` | `'STUDENT' \| 'INSTRUCTOR' \| 'ADMIN'` | Snapshot vai trò tại thời điểm gửi. |
| `content` | `string` (default `''`, max 4000) | Nội dung văn bản; bắt buộc có ít nhất `content` (không rỗng) hoặc `attachments.length > 0`. |
| `attachments` | `IAttachment[]` (max 3) | `{ url: string, fileName: string, fileType: 'IMAGE' \| 'FILE', mimeType: string, size: number }`. |
| `courseId` | `ObjectId \| null` (ref `Course`) | Tùy chọn: gắn badge khóa học ngay trên bong bóng tin nhắn đầu tiên khi người dùng mở chat từ trang một khóa học cụ thể. |
| `isRead` | `boolean` (default `false`) | Trạng thái đã xem bởi phía nhận (`true` khi đối phương hoặc Admin mở xem). |
| `readAt` | `Date \| null` | Thời điểm đánh dấu đã đọc. |
| `createdAt`, `updatedAt` | `Date` | Mongoose `timestamps: true`. |

---

## 6. Ma trận phân quyền & Quy tắc nghiệp vụ

Kiểm tra đồng nhất ở **tầng service dùng chung** cho cả REST API lẫn Socket.IO:

### 6.1. Quy tắc mở / tạo mới hội thoại (`resolveOrCreateConversation`)
1. Người gửi có `status === 'BLOCKED'` → từ chối (`403`).
2. Không cho tự chat với chính mình (`targetUserId === currentUserId` → `400`).
3. **Mở kênh Hỗ trợ Admin (`targetType: 'SUPPORT'` hoặc `targetUser.role === 'ADMIN'`):**
   - `STUDENT` hoặc `INSTRUCTOR` → tạo/lấy hội thoại `support:<currentUserId>`.
   - `ADMIN` truyền `targetUserId` (là `STUDENT` hoặc `INSTRUCTOR`) → tạo/lấy hội thoại `support:<targetUserId>` (lưu ý: `ADMIN` vẫn có thể nhắn vào hội thoại hỗ trợ để thông báo lý do khóa/cảnh báo ngay cả khi target user đang `BLOCKED`; chỉ chặn user bị `BLOCKED` tự gửi đi).
   - `ADMIN` truyền `targetUserId` là một `ADMIN` khác → tạo/lấy hội thoại `'DIRECT'` (`direct:<min>:<max>`).
4. **Mở kênh 1-1 Student ↔ Instructor (`targetType: 'DIRECT'`):**
   - Nếu `courseId` được truyền lên từ một khóa học có `instructorId === null` → phía UI đổi thành nút *"Nhắn hỗ trợ khóa học"* (`targetType: 'SUPPORT'`, kèm `courseId`); nếu `course.instructorId` có role `ADMIN` thì backend tự map về `'SUPPORT'` (kèm `courseId`).
   - Nếu đã tồn tại hội thoại `'DIRECT'` giữa 2 user → cho phép mở tiếp và cập nhật `courseId` nếu request có truyền `courseId` hợp lệ của Instructor đó.
   - **Nếu tạo mới:**
     - `STUDENT` → `INSTRUCTOR`: hợp lệ khi `targetUser.role === 'INSTRUCTOR'`, và thỏa **ít nhất 1** điều kiện:
       1. Có `courseId` hợp lệ thuộc quyền sở hữu của Instructor đó ở trạng thái `PUBLISHED` (học viên hỏi trước khi mua hoặc đang học), **hoặc**
       2. Học viên đã ghi danh hợp lệ (`hasValidCourseEnrollment`) ở ít nhất 1 khóa học của Instructor đó.
     - `INSTRUCTOR` → `STUDENT`: hợp lệ khi `targetUser.role === 'STUDENT'` và học viên đã ghi danh hợp lệ (`hasValidCourseEnrollment` — `Order` status `'PAID'` hoặc `UserInteraction` `'ENROLL'` không bị refund) ở ít nhất 1 khóa học của Instructor đó (chống spam học viên lạ).
   - **Student → Student:** từ chối `403` (`"Hệ thống chưa hỗ trợ nhắn tin riêng giữa các học viên"`).
   - **Instructor → Instructor:** từ chối `403`.

### 6.2. Quy tắc đọc & gửi tin trên `conversationId` hiện có
- Với `'DIRECT'`: `currentUserId` bắt buộc nằm trong `conversation.participants`.
- Với `'SUPPORT'`: `currentUserId === conversation.supportRequesterId` **hoặc** `currentUser.role === 'ADMIN'`.
- Khi tìm hoặc tạo conversation mới với `participantKey`, xử lý race condition `E11000 duplicate key` bằng find-retry an toàn.

---

## 7. API Endpoints & Socket.IO Protocol

### 7.1. REST API (`/api/v1/chat/*` và `/api/chat/*` — mount trước `moderationRoutes`)

| Method & Path | Auth | Chức năng |
|---|---|---|
| `GET /socket-token` | `authenticateToken` | Cấp JWT ngắn hạn (`5 phút`, payload `{ id, email, role, purpose: 'chat_socket' }`) đọc từ HttpOnly cookie hoặc Bearer header để client kết nối Socket.IO tới Render. |
| `GET /unread-count` | `authenticateToken` | Trả về `{ unreadCount }` tổng tin nhắn chưa đọc của user hiện tại (với Admin = tổng `unreadByAdmin` của các hội thoại `SUPPORT` + `unreadCounts[adminId]` của các hội thoại `DIRECT`). |
| `GET /contacts` | `authenticateToken` | Danh sách người có thể bắt đầu nhắn tin nhanh (`?search=`): Student thấy mục *Hỗ trợ Admin* + Giảng viên các khóa đã ghi danh; Instructor thấy *Hỗ trợ Admin* + Học viên đã ghi danh khóa mình dạy; Admin thấy danh sách Student & Instructor. |
| `GET /conversations` | `authenticateToken` | Danh sách hội thoại (`?filter=ALL\|SUPPORT\|DIRECT\|STUDENT\|INSTRUCTOR&search=&page=1&limit=30`), trả về `unreadCount` đã chuẩn hóa theo góc nhìn của người gọi, thông tin đối phương (hoặc `supportRequester` + nhãn `"Hỗ trợ Admin Purrfect"` cho Student/Instructor), `courseContext`. |
| `POST /conversations` | `authenticateToken` | Mở hoặc lấy lại hội thoại (`{ targetUserId?, targetType?, courseId? }`). Trả về `conversation` đầy đủ metadata. |
| `GET /conversations/:id/messages` | `authenticateToken` | Phân trang lịch sử tin nhắn (`?before=<messageId>&limit=30`), sắp xếp tăng dần theo `createdAt`, kèm `hasMore`. |
| `POST /conversations/:id/messages` | `authenticateToken` | Gửi tin nhắn qua REST (`{ content, attachments?, courseId? }`), gọi chung service lưu DB + tính unread + emit Socket.IO event (`chat:message:new`, `chat:unread:update`). |
| `PATCH /conversations/:id/read` | `authenticateToken` | Đánh dấu đã đọc toàn bộ tin nhắn từ đối phương trong hội thoại, reset unread counter về `0`, emit `chat:messages:read` và `chat:unread:update`. |
| `POST /upload` | `authenticateToken` | Multer `memoryStorage()` tối đa 10MB/tệp, cho phép ảnh (`image/jpeg, png, webp, gif`) và tài liệu (`pdf, doc, docx, txt, zip`). Ưu tiên upload lên Cloudinary (`purrfect/chat`, lưu kèm `cloudinaryPublicId` & `resourceType`), fallback lưu `/uploads/chat/<uuid>-<safeName>` (và trả URL `/api/v1/chat/attachment?...` hoặc URL Cloudinary) khi chưa cấu hình Cloudinary env. |
| `GET /attachment` | `authenticateToken` | Tải/xem tệp đính kèm theo `?messageId=<id>&index=<0..2>&download=true\|false` (không nhận URL tùy ý để tránh SSRF/lộ file). Backend kiểm tra quyền thành viên trên `message.conversationId`, stream file local hoặc tạo signed download URL cho Cloudinary (`pdf` / `raw`). |
| `GET /files/:fileName` | `authenticateToken` | Serve tệp fallback lưu tại `backend/uploads/chat/:fileName` qua `/api/v1/chat/files/:fileName` (giúp cả Vite dev lẫn Vercel `/api/*` rewrite tải được tệp an toàn). |

### 7.2. Socket.IO Server (`backend/src/socket/chatSocket.ts`)

Khởi tạo trong `backend/src/index.ts` bằng `const httpServer = http.createServer(app)` + `httpServer.listen(...)` để Express và Socket.IO chạy chung port `PORT`.

- **Handshake Auth Middleware:**
  - Lấy token từ `socket.handshake.auth?.token`, fallback sang header `Authorization` hoặc cookie `accessToken` / `purr_access_token`.
  - Verify JWT bằng `JWT_SECRET`, kiểm tra `User` tồn tại và `status !== 'BLOCKED'`.
- **Hệ thống Room:**
  - `user:<userId>` — mỗi socket cá nhân tự join khi kết nối.
  - `admins:support` — mọi socket có `user.role === 'ADMIN'` tự join khi kết nối.
  - `conv:<conversationId>` — client join khi đang mở khung chat hội thoại đó (có kiểm tra quyền thành viên).
- **Sự kiện Socket:**
  - `Client -> Server`:
    - `chat:conversation:join` `{ conversationId }`
    - `chat:conversation:leave` `{ conversationId }`
    - `chat:message:send` `{ conversationId, content, attachments?, courseId? }` + callback ack `{ success, data?, message? }`
    - `chat:conversation:read` `{ conversationId }`
    - `chat:typing` `{ conversationId, isTyping: boolean }`
  - `Server -> Client`:
    - `chat:message:new` `{ conversationId, message, conversation }` -> phát vào `conv:<id>` + `user:<recipientId>` (hoặc `admins:support` nếu là tin hỗ trợ từ Student/Instructor) + `user:<senderId>` (để đồng bộ nhiều tab của chính người gửi).
    - `chat:unread:update` `{ conversationId, unreadCount, totalUnreadCount }` -> phát vào room người nhận (`user:<recipientId>` hoặc từng admin / trigger refetch badge). Lưu ý: với `admins:support`, phát sự kiện `chat:admin-unread:refresh` để mỗi Admin tự cộng tổng unread chính xác của riêng mình (tránh gộp nhầm số unread của 2 Admin khác nhau).
    - `chat:messages:read` `{ conversationId, readerId, readerRole, readAt }` -> phát vào `conv:<conversationId>`.
    - `chat:typing` `{ conversationId, userId, fullName, isTyping }` -> phát tới các socket khác trong `conv:<conversationId>`.

---

## 8. Thiết kế Giao diện & Điểm tích hợp Frontend

### 8.1. Kết nối Real-time (`frontend/src/context/ChatContext.tsx` & `services/chatApi.ts`)
- **Resolution URL Socket.IO:**
  1. Nếu có `import.meta.env.VITE_SOCKET_URL` → dùng trực tiếp.
  2. Nếu chạy local (`localhost` / `127.0.0.1`) → dùng `window.location.origin` (đi qua proxy `/socket.io` có `ws: true` trong `frontend/vite.config.ts`).
  3. Production trên Vercel → kết nối tới `https://purrfect-5h9d.onrender.com` (hoặc `VITE_API_ORIGIN`), truyền `auth: async (cb) => ...` gọi `GET /api/v1/chat/socket-token` để mỗi lần connect/reconnect sau khi token 5 phút hết hạn đều tự lấy token mới.
- **Hiển thị tệp đính kèm bảo mật đa nguồn:** Ảnh CDN Cloudinary public (`res.cloudinary.com`) hiển thị trực tiếp qua `<img src>`; tệp PDF/document hoặc ảnh fallback nội bộ qua `/api/v1/chat/attachment` / `/api/v1/chat/files/:fileName` tải qua `authFetch` -> Blob URL để hoạt động tốt cho cả đăng nhập email lẫn Google OAuth trên Vercel ↔ Render.
- **Quản lý vòng đời kết nối:** Tự động kết nối khi `isAuthenticated && user`, ngắt khi `logout()`, tự reconnect và đồng bộ lại `totalUnreadCount` khi kết nối lại.
- **Helper điều hướng toàn cục:** `openDirectChat({ targetUserId?, targetType?, courseId? })` gọi `POST /api/v1/chat/conversations`, sau đó điều hướng đúng theo vai trò:
  - `ADMIN` → `/admin/messages?conversationId=<id>`
  - `INSTRUCTOR` → `/instructor/messages?conversationId=<id>`
  - `STUDENT` → `/messages?conversationId=<id>`

### 8.2. Component dùng chung (`frontend/src/components/Chat/ChatWorkspace.tsx` + `.css`)
- Giao diện 2 cột hiện đại theo tông `#0056d2` của Purrfect (responsive: trên màn hình `< 768px` chuyển mượt giữa danh sách hội thoại và khung chat):
  - **Cột trái (Danh sách hội thoại):**
    - Thanh tìm kiếm theo tên/email/tên khóa học.
    - Nút thao tác nhanh (`+ Tin nhắn mới` mở modal chọn người từ `/api/v1/chat/contacts`, có sẵn nút `"Nhắn hỗ trợ Admin"` cho Student/Instructor).
    - Bộ lọc nhanh phù hợp theo vai trò đang đăng nhập (ví dụ: Admin lọc `Tất cả | Học viên | Giảng viên | Chưa đọc`; Instructor lọc `Tất cả | Học viên | Admin Hỗ trợ`; Student lọc `Tất cả | Giảng viên | Admin Hỗ trợ`).
    - Mỗi item hiển thị avatar, tên + badge vai trò (`ADMIN` / `GIẢNG VIÊN` / `HỌC VIÊN`), badge tên khóa học (nếu có), tin nhắn cuối, giờ, số tin chưa đọc.
  - **Cột phải (Khung trò chuyện):**
    - Header: Avatar, tên, vai trò, trạng thái online (nếu nhận được) hoặc ghi chú `"Kênh hỗ trợ chung của Quản trị viên Purrfect"`, chip link sang khóa học đang hỏi (nếu có `courseId`).
    - Danh sách tin nhắn: Tải thêm tin cũ khi cuộn lên đầu (`Tải tin cũ hơn`), gom nhóm theo ngày, hiển thị rõ tên & vai trò người gửi (giúp Student/Instructor biết Admin nào đang trả lời), thẻ ngữ cảnh khóa học nếu đính kèm trên tin nhắn, xem trước ảnh (lightbox click phóng to) và thẻ tải file, dấu `"Đã xem"` cho tin nhắn cuối của mình, indicator `"Đang nhập..."`.
    - Khung soạn tin: Nút chọn ảnh/file (hiển thị chip xem trước trước khi gửi), ô nhập tự giãn dòng (`Enter` gửi, `Shift+Enter` xuống dòng), nút gửi có trạng thái loading khi đang upload tệp.

### 8.3. Các điểm gắn kết vào UI hiện tại
1. **`Header.tsx`:** Thêm nút biểu tượng `IconlyChat` cạnh chuông thông báo (khi `isAuthenticated`), có badge đỏ hiển thị `totalUnreadCount`. Bấm vào sẽ mở `/messages` (Student), `/instructor/messages` (Instructor), hoặc `/admin/messages` (Admin).
2. **`AdminLayout.tsx` & `App.tsx`:** Thêm tab `activeTab="messages"` ("Tin nhắn hỗ trợ") trong sidebar Admin (`/admin/messages`, `/admin/tin-nhan`) kèm badge unread.
3. **`InstructorLayout.tsx` & `App.tsx`:** Thêm tab `activeTab="messages"` ("Tin nhắn") trong sidebar Giảng viên (`/instructor/messages`, `/instructor/tin-nhan`) kèm badge unread.
4. **`App.tsx` (Student / Chung):** Thêm route `/messages`, `/tin-nhan`, `/chat` hiển thị `Header` + `ChatWorkspace` (+ `Footer` hoặc full-height gọn gàng không bị cuộn dư).
5. **Điểm kích hoạt theo ngữ cảnh:**
   - `CourseDetailPage.tsx` (tại card thông tin giảng viên ở tab `instructor` / phần đầu khóa học): nút `"Nhắn cho giảng viên"` (nếu chưa đăng nhập sẽ nhắc/chuyển `/login`; nếu đã đăng nhập và không phải chính giảng viên khóa đó → mở chat với `courseId`).
   - `CourseLearningPage.tsx`: nút `"Hỏi giảng viên"` mở chat 1-1 kèm `courseId` hiện tại.
   - `InstructorStudentsPage.tsx`: thêm nút `"Nhắn tin"` trên từng dòng học viên ghi danh.
   - `UserManagement.tsx` (Admin): thêm nút `"Nhắn tin"` trên từng dòng người dùng (`STUDENT`/`INSTRUCTOR`).
   - `ProfilePage.tsx`: thêm nút truy cập nhanh `"Tin nhắn & Hỗ trợ"`.

---

## 9. Xử lý Edge Cases & Bảo mật

- **Không để lộ nội dung chat cho người ngoài:** Mọi socket join room, gửi tin, đọc tin, tải lịch sử đều kiểm tra quyền sở hữu/thành viên ở backend.
- **Chống XSS / Payload quá cỡ:** `content` giới hạn 4000 ký tự, render bằng React text node (không `dangerouslySetInnerHTML`), kiểm tra MIME & dung lượng <= 10MB ở Multer.
- **Tài khoản bị khóa giữa chừng:** Nếu user bị Admin block trong lúc đang mở Socket, service gửi tin kiểm tra lại `user.status === 'BLOCKED'` từ DB trước khi lưu tin nhắn mới.
- **Đồng bộ đa tab:** Khi người dùng mở 2 tab cùng tài khoản và gửi hoặc đọc tin nhắn ở tab A, server phát sự kiện vào `user:<userId>` để tab B tự cập nhật danh sách tin nhắn và xóa badge chưa đọc tức thì.

---

## 10. Kế hoạch kiểm thử (Verification Scope)

- **Backend build & lint:** `npm run build` (`tsc`) và `npm run lint` (`eslint`).
- **Frontend build & lint:** `npm run build` (`tsc -b && vite build`) và `npm run lint` (`eslint`).
- **Automated integration tests (trên MongoDB & Express + Socket.IO thực):**
  1. Kiểm tra `/api/v1/chat/socket-token` từ chối request chưa đăng nhập và cấp token hợp lệ khi đã đăng nhập.
  2. Phân quyền tạo hội thoại: Student ↔ Instructor (đã ghi danh hoặc qua khóa `PUBLISHED`), Student ↔ Student bị chặn `403`, Student/Instructor ↔ Admin dùng chung `SUPPORT` conversation (`participantKey: support:<id>`).
  3. Admin Shared Inbox: 2 tài khoản Admin khác nhau cùng thấy hội thoại `SUPPORT` của Student, cả hai đều trả lời được trong cùng 1 thread và tin nhắn lưu đúng `senderId` của từng Admin; khi 1 Admin đánh dấu đã đọc thì `unreadByAdmin` về `0`.
  4. Real-time Socket.IO: Kết nối 2 client Socket.IO (`Student` và `Instructor` / `Admin`), gửi tin nhắn, xác nhận client kia nhận event `chat:message:new` + `chat:unread:update` tức thì và `PATCH /read` bắn `chat:messages:read`.
  5. Upload attachment endpoint & chặn tài khoản `BLOCKED`.
- **Manual test scenarios:** Đóng gói hướng dẫn kiểm thử 3 trình duyệt/tab (Student, Instructor, Admin) cho người dùng nghiệm thu.

---

## 11. Những phần để builder tự quyết định hợp lý trong lúc triển khai

- Tên chính xác các class CSS, icon chi tiết (`IconlyChat` / SVG), toast copy thông báo tiếng Việt, và tinh chỉnh padding/responsive breakpoint sao cho hài hòa với CSS hiện tại của từng trang.
- Cơ chế fallback lưu file `/uploads/chat` khi biến môi trường Cloudinary chưa được thiết lập trên máy local.
