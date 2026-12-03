# Direct Chat (Admin ↔ Instructor ↔ Student) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build real-time 1-1 direct chat and shared Admin support messaging across `STUDENT`, `INSTRUCTOR`, and `ADMIN` in Purrfect (`d:\Learnova`).

**Architecture:** Dual MongoDB collections (`direct_conversations` and `direct_messages`, separate from AI `chat_messages`) backed by a shared authorization/messaging service (`chatService.ts`), REST endpoints mounted before `moderationRoutes` in `backend/src/index.ts`, and a Socket.IO real-time layer sharing Express's HTTP server with short-lived token handshake for Vercel ↔ Render compatibility. Frontend uses a global `ChatProvider` managing Socket.IO lifecycle/unread badges and a shared two-pane `ChatWorkspace` embedded across `Header`, `InstructorLayout`, `AdminLayout`, and contextual course/user entry points.

**Tech Stack:** Express 5, Mongoose 9, TypeScript, Socket.IO (`socket.io` + `socket.io-client`), Multer, Cloudinary (with `/uploads/chat` fallback), React 19, Vite 8.

**Spec:** `docs/superpowers/specs/2026-12-02-direct-chat-design.md`

---

## Global Constraints

- **No floating bottom-right FAB:** `ChatbotWidget` owns `bottom: 24px; right: 24px`; all chat triggers live in `Header`, `AdminLayout`, `InstructorLayout`, `ProfilePage`, `CourseDetailPage`, `CourseLearningPage`, `InstructorStudentsPage`, and `UserManagement`.
- **Route mounting order:** `chatRoutes` MUST be mounted in `backend/src/index.ts` **before** `moderationRoutes` (which has wildcard `/:id` + `requireAdmin`).
- **Role permissions:** `STUDENT ↔ STUDENT` and `INSTRUCTOR ↔ INSTRUCTOR` are forbidden (`403`). All `STUDENT/INSTRUCTOR ↔ ADMIN` threads unify into `'SUPPORT'` (`participantKey: support:<requesterId>`). `BLOCKED` users cannot send or initiate conversations (`403`).
- **Cross-origin Vercel ↔ Render auth:** `COOKIE_OPTIONS.sameSite` is `'lax'`, so Socket.IO authenticates via `GET /api/v1/chat/socket-token` (short-lived 5m JWT) refreshed on every connect/reconnect; protected attachments authorize via `?messageId=&index=` (never arbitrary `?url=`).
- **Build & lint gates:** Backend `npm run build` (`tsc`) and `npm run lint` (`eslint .`); Frontend `npm run build` (`tsc -b && vite build`) and `npm run lint` (`eslint .`) must pass with 0 errors.

## Review Focus

1. **Unassigned or Admin-owned courses (`Course.instructorId === null` or `role === 'ADMIN'`):** Seeded courses may have `instructorId: null`; UI must route `"Hỗ trợ về khóa học"` to `'SUPPORT'` with `courseId`, and backend must route `STUDENT -> ADMIN` course owners to `'SUPPORT'` instead of failing `403`. (Tested in Task 2 & verified in Task 8.)
2. **Synthetic sample rows in `InstructorStudentsPage` (`usr_<4chars>_<i>`):** Non-ObjectId placeholder IDs must not crash `POST /conversations` with Mongoose `CastError`; backend returns `400`, and UI disables/hides `"Nhắn tin"` unless `/^[a-f\d]{24}$/i.test(student.id)`. (Tested in Task 2 & guarded in Task 8.)
3. **Socket.IO reconnect after 5m `socket-token` expiry & multi-room deduplication:** `socket.io-client` must use an async `auth: (cb) => ...` callback to fetch a fresh token on reconnect; server emits `chat:message:new` in one chained `.to(conv).to(recipient).to(sender).emit(...)` call and client deduplicates by `_id`. (Implemented in Task 3 & Task 6, tested in Task 4.)
4. **Shared Admin Inbox unread semantics & multi-Admin replies:** Two Admins see the same `SUPPORT` conversation; messages store the replying Admin's `senderId`; any Admin opening/marking read resets `unreadByAdmin` to `0` and triggers `chat:admin-unread:refresh`. (Tested in Task 2 & Task 4.)
5. **Protected attachment access & Cloudinary vs local fallback:** `GET /api/v1/chat/attachment` must reject non-members (`403`) and missing indices (`404`); frontend loads protected/local files via `authFetch` -> Blob URL so both cookie-auth and Google OAuth (`memoryToken`) work. (Tested in Task 4 & implemented in Task 7.)

---

### Task 1: Install `socket.io` and Create MongoDB Models

**Files:**
- Modify: `backend/package.json` (via `npm install socket.io`)
- Create: `backend/src/models/Conversation.ts`
- Create: `backend/src/models/DirectMessage.ts`
- Test: `backend/src/scripts/testChatModels.ts`

**Interfaces:**
- Produces:
  - `Conversation`, `IConversation`, `ConversationType` (`'DIRECT' | 'SUPPORT'`)
  - `DirectMessage`, `IDirectMessage`, `IAttachment`, `AttachmentType` (`'IMAGE' | 'FILE'`)

- [ ] **Step 1: Install `socket.io` in `backend`**

Run in `d:\Learnova\backend`: `npm install socket.io`
Expected: `socket.io` added to `backend/package.json` dependencies.

- [ ] **Step 2: Write failing model smoke test `backend/src/scripts/testChatModels.ts`**

Create `backend/src/scripts/testChatModels.ts` connecting to MongoDB (or validating schema instantiation) that asserts `Conversation` enforces unique `participantKey`, defaults `unreadByRequester: 0`, `unreadByAdmin: 0`, and `DirectMessage` rejects empty message without `content` or `attachments` (or validates required fields `conversationId`, `senderId`, `senderRole`).

- [ ] **Step 3: Run test to verify it fails**

Run in `d:\Learnova\backend`: `npx ts-node src/scripts/testChatModels.ts`
Expected: FAIL (`Cannot find module '../models/Conversation'`).

- [ ] **Step 4: Implement `backend/src/models/Conversation.ts` and `backend/src/models/DirectMessage.ts`**

- `Conversation.ts`: schema on collection `direct_conversations` with fields from Spec §5.1 (`conversationType`, `participantKey` unique, `participants` indexed, `supportRequesterId` indexed, `supportRequesterRole`, `assignedAdminId`, `courseId`, `unreadCounts` `Map<string, number>`, `unreadByRequester`, `unreadByAdmin`, `lastMessageText`, `lastMessageAt` indexed desc, `lastSenderId`, `lastSenderRole`, `timestamps: true`).
- `DirectMessage.ts`: schema on collection `direct_messages` with fields from Spec §5.2 (`conversationId` indexed with `{ conversationId: 1, createdAt: -1 }`, `senderId`, `senderRole`, `content` maxlength 4000, `attachments` subdocument array max 3 items, `courseId`, `isRead`, `readAt`, `timestamps: true`).

- [ ] **Step 5: Run model test & `tsc` to verify pass**

Run in `d:\Learnova\backend`: `npx ts-node src/scripts/testChatModels.ts` and `npm run build`
Expected: PASS and exit code 0.

- [ ] **Step 6: Commit**

```bash
git add backend/package.json backend/package-lock.json backend/src/models/Conversation.ts backend/src/models/DirectMessage.ts backend/src/scripts/testChatModels.ts
git commit -m "feat(chat): add Conversation and DirectMessage models"
```

---

### Task 2: Implement Shared Chat Business Logic & Authorization Service

**Files:**
- Create: `backend/src/services/chatService.ts`
- Test: `backend/src/scripts/testChatService.ts`

**Interfaces:**
- Consumes: `Conversation`, `DirectMessage`, `User`, `Course`, `hasValidCourseEnrollment` (`backend/src/utils/courseProgress.ts`)
- Produces:
  - `resolveOrCreateConversation(params: { currentUser: IUser; targetUserId?: string; targetType?: 'DIRECT' | 'SUPPORT'; courseId?: string }): Promise<IConversation>`
  - `assertConversationAccess(conversation: IConversation, user: IUser): void`
  - `getUserTotalUnreadCount(user: IUser): Promise<number>`
  - `listUserConversations(params: { user: IUser; filter?: string; search?: string; page?: number; limit?: number }): Promise<{ items: ChatConversationDTO[]; total: number }>`
  - `listConversationMessages(params: { conversationId: string; user: IUser; before?: string; limit?: number }): Promise<{ messages: ChatMessageDTO[]; hasMore: boolean }>`
  - `sendDirectMessage(params: { conversationId: string; senderId: string; content?: string; attachments?: IAttachment[]; courseId?: string }): Promise<{ message: ChatMessageDTO; conversation: IConversation; recipientIds: string[]; isSupportFromRequester: boolean }>`
  - `markConversationAsRead(params: { conversationId: string; user: IUser }): Promise<{ conversation: IConversation; readAt: Date; updatedCount: number }>`
  - `listChatContacts(params: { user: IUser; search?: string }): Promise<ChatContactDTO[]>`
  - `ChatHttpError` (statusCode + message)

- [ ] **Step 1: Write failing service test `backend/src/scripts/testChatService.ts`**

Write integration tests against live MongoDB (`MONGODB_URI`, cleaning up synthetic test records in `finally`) verifying:
1. `STUDENT -> STUDENT` throws `403`.
2. `INSTRUCTOR -> STUDENT` without enrollment throws `403`; with `hasValidCourseEnrollment` succeeds.
3. `STUDENT -> INSTRUCTOR` via `PUBLISHED` course succeeds (even without enrollment), and `STUDENT -> ADMIN` (or course with `ADMIN` owner) resolves to `SUPPORT` (`participantKey: support:<studentId>`).
4. Invalid `targetUserId` (e.g. `usr_1234_0`) throws `400`.
5. Shared Admin Inbox: Student sends message -> `unreadByAdmin === 1`; Admin A replies & reads -> `unreadByAdmin === 0`, `unreadByRequester === 1`, `assignedAdminId === AdminA._id`; Admin B also sees same conversation and can reply.
6. `BLOCKED` user calling `sendDirectMessage` throws `403`.

- [ ] **Step 2: Run test to verify it fails**

Run in `d:\Learnova\backend`: `npx ts-node src/scripts/testChatService.ts`
Expected: FAIL (`Cannot find module '../services/chatService'`).

- [ ] **Step 3: Implement `backend/src/services/chatService.ts`**

Implement all exported functions using `ChatHttpError` for clean HTTP/Socket error mapping:
- Validate `mongoose.Types.ObjectId.isValid` on all IDs before DB queries.
- Handle `E11000` race condition in `resolveOrCreateConversation` by re-fetching by `participantKey`.
- Re-check `sender.status === 'BLOCKED'` from `User.findById` inside `sendDirectMessage` (protects live sockets if user was blocked mid-session).
- For `listChatContacts`: return Admin Support entry for `STUDENT`/`INSTRUCTOR`, enrolled course instructors for `STUDENT`, enrolled students (`Order` PAID + `UserInteraction` ENROLL) for `INSTRUCTOR`, and searchable `STUDENT`/`INSTRUCTOR` users for `ADMIN`.

- [ ] **Step 4: Run service test & build/lint**

Run in `d:\Learnova\backend`: `npx ts-node src/scripts/testChatService.ts` and `npm run build` and `npm run lint`
Expected: All 6 test assertions PASS, 0 TS/ESLint errors.

- [ ] **Step 5: Commit**

```bash
git add backend/src/services/chatService.ts backend/src/scripts/testChatService.ts
git commit -m "feat(chat): implement chat authorization and messaging service"
```

---

### Task 3: Add Socket.IO Real-Time Server & Mount in `backend/src/index.ts`

**Files:**
- Create: `backend/src/socket/chatSocket.ts`
- Modify: `backend/src/index.ts:245-277` (wrap `app` in `http.createServer(app)` and initialize Socket.IO)

**Interfaces:**
- Consumes: `chatService` (`assertConversationAccess`, `sendDirectMessage`, `markConversationAsRead`, `getUserTotalUnreadCount`), `User`
- Produces:
  - `initChatSocket(httpServer: http.Server): Server`
  - `getChatIo(): Server | null`
  - `emitNewMessageEvent(payload)` (chained `.to(convRoom).to(recipientRoom).to(senderRoom).emit('chat:message:new', ...)` + `chat:unread:update` / `chat:admin-unread:refresh`)
  - `emitMessagesReadEvent(payload)`

- [ ] **Step 1: Implement `backend/src/socket/chatSocket.ts`**

- Configure `new Server(httpServer, { cors: { origin: ..., credentials: true } })` matching `index.ts` CORS origins (`.vercel.app` + localhost).
- Handshake auth middleware: read `socket.handshake.auth?.token`, fallback `Authorization` header / cookie `accessToken` / `purr_access_token`; verify with `JWT_SECRET`, check `User` exists and `status !== 'BLOCKED'`.
- On connection: join `user:<userId>`; if `role === 'ADMIN'`, also join `admins:support`.
- Register handlers:
  - `chat:conversation:join`: verify `Conversation` + `assertConversationAccess`, join `conv:<conversationId>`.
  - `chat:conversation:leave`: leave `conv:<conversationId>`.
  - `chat:message:send`: call `sendDirectMessage`, emit via `emitNewMessageEvent`, ack `{ success: true, data: message }` (or `{ success: false, message }` on error).
  - `chat:conversation:read`: call `markConversationAsRead`, emit `emitMessagesReadEvent` + unread update.
  - `chat:typing`: broadcast `{ conversationId, userId, fullName, isTyping }` to `socket.to('conv:' + conversationId)`.

- [ ] **Step 2: Update `backend/src/index.ts` to use `http.createServer(app)`**

Import `http` and `initChatSocket`, create `const httpServer = http.createServer(app)`, call `initChatSocket(httpServer)` before `httpServer.listen(Number(PORT), '0.0.0.0', ...)`.

- [ ] **Step 3: Verify build & lint**

Run in `d:\Learnova\backend`: `npm run build` and `npm run lint`
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add backend/src/socket/chatSocket.ts backend/src/index.ts
git commit -m "feat(chat): add Socket.IO server and HTTP server integration"
```

---

### Task 4: Implement Chat REST Controller, Attachment Endpoints & Integration Tests

**Files:**
- Create: `backend/src/controllers/chatController.ts`
- Create: `backend/src/routes/chatRoutes.ts`
- Modify: `backend/src/index.ts:135-146` (mount `chatRoutes` BEFORE `moderationRoutes`)
- Test: `backend/src/scripts/testChatIntegration.ts`

**Interfaces:**
- Consumes: `chatService`, `chatSocket` (`emitNewMessageEvent`, `emitMessagesReadEvent`), `cloudinary`, `authenticateToken`
- Produces: REST routes under `/api/v1/chat` and `/api/chat`:
  - `GET /socket-token`, `GET /unread-count`, `GET /contacts`, `GET /conversations`, `POST /conversations`
  - `GET /conversations/:id/messages`, `POST /conversations/:id/messages`, `PATCH /conversations/:id/read`
  - `POST /upload`, `GET /attachment`, `GET /files/:fileName`

- [ ] **Step 1: Implement `backend/src/controllers/chatController.ts` and `backend/src/routes/chatRoutes.ts`**

- `getSocketToken`: sign 5m JWT `{ id, email, role, purpose: 'chat_socket' }`.
- `uploadChatAttachment`: Multer `memoryStorage()` 10MB max; validate allowed MIME/extensions (`jpg/jpeg/png/webp/gif` and `pdf/doc/docx/txt/zip`). If Cloudinary env (`CLOUDINARY_NAME` / `CLOUDINARY_CLOUD_NAME`) is set, stream to `purrfect/chat` (`resource_type: isImage ? 'image' : 'raw'`); otherwise save safely into `backend/uploads/chat/<uuid>-<safeName>` and return URL `/api/v1/chat/files/<fileName>`.
- `getChatAttachment`: require `?messageId=<id>&index=<n>`; verify `DirectMessage` exists and `assertConversationAccess(conv, req.user)` passes (`403` for non-members); stream local file or fetch/redirect Cloudinary `private_download_url` with `Content-Disposition`.
- `serveLocalChatFile`: sanitize basename (`path.basename`) and stream from `backend/uploads/chat` only if user is authenticated and authorized (or verify via `DirectMessage` lookup matching the filename).

- [ ] **Step 2: Mount `chatRoutes` in `backend/src/index.ts` BEFORE `moderationRoutes`**

Add `app.use('/api/v1/chat', chatRoutes);` and `app.use('/api/chat', chatRoutes);` directly before `moderationRoutes`.

- [ ] **Step 3: Write and run `backend/src/scripts/testChatIntegration.ts`**

Install `socket.io-client` temporarily or test using `backend` HTTP + `socket.io-client`? Wait: Task 5 installs `socket.io-client` in `frontend`; for backend integration script we can install `socket.io-client` as devDependency in `backend` (or test via `http` + `socket.io-client` from `frontend/node_modules`—cleaner to `npm install -D socket.io-client` in `backend` so backend tests are self-contained!).
Test on live Express + Socket.IO server bound to ephemeral port `0` (`server.listen(0)`):
1. `GET /api/v1/chat/socket-token` -> `401` unauthenticated, `200` with token when authenticated.
2. `POST /api/v1/chat/conversations` permission matrix + Admin Shared Inbox.
3. Real-time Socket.IO: connect Student socket + Instructor socket + 2 Admin sockets; send message via Socket & REST; confirm recipient receives `chat:message:new` once (no duplicates), `chat:unread:update` / `chat:admin-unread:refresh`, and `PATCH /read` emits `chat:messages:read`.
4. `POST /api/v1/chat/upload` + `GET /api/v1/chat/attachment?messageId=...&index=0` returns `200` for member and `403` for non-member.
5. `BLOCKED` user rejected with `403`.

- [ ] **Step 4: Run integration test, build & lint**

Run in `d:\Learnova\backend`: `npx ts-node src/scripts/testChatIntegration.ts`, `npm run build`, `npm run lint`
Expected: All integration checks PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add backend/package.json backend/package-lock.json backend/src/controllers/chatController.ts backend/src/routes/chatRoutes.ts backend/src/index.ts backend/src/scripts/testChatIntegration.ts
git commit -m "feat(chat): add REST endpoints, attachment handling, and integration tests"
```

---

### Task 5: Frontend Socket Client, Types, API Service & Vite Proxy

**Files:**
- Modify: `frontend/package.json` (via `npm install socket.io-client`)
- Modify: `frontend/vite.config.ts:7-14` (add `/socket.io` WS proxy)
- Create: `frontend/src/types/chat.ts`
- Create: `frontend/src/services/chatApi.ts`

**Interfaces:**
- Produces:
  - Types: `ChatAttachment`, `ChatMessageItem`, `ChatConversationItem`, `ChatContactItem`, `ChatFilterTab`
  - `chatApi`: `getSocketToken`, `getUnreadCount`, `getContacts`, `getConversations`, `openConversation`, `getMessages`, `sendMessage`, `markAsRead`, `uploadAttachment`, `fetchProtectedAttachmentUrl`, `resolveSocketUrl`

- [ ] **Step 1: Install `socket.io-client` and configure `frontend/vite.config.ts`**

Run in `d:\Learnova\frontend`: `npm install socket.io-client`.
Update `vite.config.ts` `server.proxy` to include `'/socket.io': { target: 'http://127.0.0.1:5000', ws: true, changeOrigin: true }`.

- [ ] **Step 2: Create `frontend/src/types/chat.ts` and `frontend/src/services/chatApi.ts`**

- Use `authFetch` and `parseApiJson` from `utils/api.ts` so HttpOnly cookie + `memoryToken` (Google OAuth) both work.
- `resolveSocketUrl()`: returns `import.meta.env.VITE_SOCKET_URL` if set, `window.location.origin` on `localhost`/`127.0.0.1`, else `https://purrfect-5h9d.onrender.com`.
- `fetchProtectedAttachmentUrl(messageId, index, download)`: fetches `/api/v1/chat/attachment?messageId=...&index=...&download=...` via `authFetch`, returns `URL.createObjectURL(blob)`.

- [ ] **Step 3: Verify frontend build & lint**

Run in `d:\Learnova\frontend`: `npm run build` and `npm run lint`
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/vite.config.ts frontend/src/types/chat.ts frontend/src/services/chatApi.ts
git commit -m "feat(chat): add frontend chat types, API service, and Socket.IO proxy"
```

---

### Task 6: Global `ChatContext` & Routes in `App.tsx`

**Files:**
- Create: `frontend/src/context/ChatContext.tsx`
- Modify: `frontend/src/App.tsx:1-620` (wrap with `ChatProvider`, add `/messages`, `/instructor/messages`, `/admin/messages` routes)

**Interfaces:**
- Consumes: `useAuth`, `chatApi`, `socket.io-client`
- Produces:
  - `ChatProvider`, `useChat()`: `{ socket, isConnected, totalUnreadCount, refreshUnreadCount, openDirectChat, activeConversationId, setActiveConversationId }`

- [ ] **Step 1: Create `frontend/src/context/ChatContext.tsx`**

- Connect Socket.IO when `isAuthenticated && user` using `auth: (cb) => chatApi.getSocketToken().then(token => cb({ token })).catch(() => cb({ token: '' }))` so reconnects always refresh expired 5m tokens.
- Listen for `chat:unread:update`, `chat:admin-unread:refresh`, and `chat:message:new` (increment/sync `totalUnreadCount` and show subtle toast via `toast.info` when message arrives from another user and `activeConversationId !== msg.conversationId`).
- Implement `openDirectChat({ targetUserId, targetType, courseId })`: calls `chatApi.openConversation(...)`, then navigates based on `user.role` (`/admin/messages?conversationId=...`, `/instructor/messages?conversationId=...`, or `/messages?conversationId=...`).

- [ ] **Step 2: Wire `ChatProvider` and message routes into `frontend/src/App.tsx`**

- Wrap `<CartWishlistProvider><ChatbotProvider><ChatProvider>...</ChatProvider></ChatbotProvider></CartWishlistProvider>`.
- Add routes (using existing placeholder/actual `ChatWorkspace` import):
  - `/messages`, `/tin-nhan`, `/chat` -> `Header` + `ChatWorkspace` (with login guard).
  - `/instructor/messages`, `/instructor/tin-nhan` -> `<InstructorLayout activeTab="messages" pageTitle="Tin nhắn">` + `<ChatWorkspace />`.
  - `/admin/messages`, `/admin/tin-nhan` -> `<AdminLayout activeTab="messages" pageTitle="Tin nhắn hỗ trợ">` + `<ChatWorkspace />`.
*(Note: Create a minimal stub or implement Task 7 before final `App.tsx` build if needed, or create `ChatWorkspace.tsx` in Task 7 and build together—let's keep Task 6 compilable by creating `ChatWorkspace.tsx` in Task 7 before wiring `App.tsx`, or swap order: `ChatContext` first, `ChatWorkspace` second, `App.tsx` routes third! Even cleaner: `ChatContext.tsx` in Task 6, `ChatWorkspace` + `App.tsx` routes in Task 7.)*

Let's keep `ChatContext.tsx` + `App.tsx` `<ChatProvider>` in Task 6 (compiles cleanly on its own!), and wire the `/messages` routes in `App.tsx` inside Task 7 right after `ChatWorkspace.tsx` is created!

- [ ] **Step 3: Verify frontend build & lint**

Run in `d:\Learnova\frontend`: `npm run build` and `npm run lint`
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/context/ChatContext.tsx frontend/src/App.tsx
git commit -m "feat(chat): add global ChatContext with Socket.IO lifecycle"
```

---

### Task 7: Build Shared `ChatWorkspace` UI & Register Chat Routes

**Files:**
- Create: `frontend/src/components/Chat/ChatWorkspace.tsx`
- Create: `frontend/src/components/Chat/ChatWorkspace.css`
- Modify: `frontend/src/App.tsx` (add `/messages`, `/instructor/messages`, `/admin/messages` routes)

**Interfaces:**
- Consumes: `useAuth`, `useChat`, `chatApi`, `IconlyIcons`

- [ ] **Step 1: Build `ChatWorkspace.tsx` and `ChatWorkspace.css`**

Implement two-pane chat interface matching Purrfect `#0056d2` styling:
- **Left pane:** Search input, role filter pills tailored to `user.role`, `"+ Tin nhắn mới"` contact picker modal (calling `chatApi.getContacts()`), conversation cards with avatar, role badge, course pill, last message preview, timestamp, unread badge.
- **Right pane:** Header with peer info + online indicator + course link; message stream with `"Tải tin nhắn cũ hơn"` pagination, date grouping, sender name & role label (showing which Admin replied in Shared Inbox), inline course context tag, image preview (direct for Cloudinary `res.cloudinary.com` or via `fetchProtectedAttachmentUrl` Blob for local/protected files + lightbox modal) & file download buttons, `"Đã xem"` indicator, typing indicator; composer with file picker (<= 10MB, max 3 files), preview chips, `Enter` to send / `Shift+Enter` newline.
- Sync `?conversationId=` query param on mount/change, join `conv:<id>` room, mark read automatically when viewing active thread, deduplicate incoming Socket messages by `_id`.
- Mobile responsive (<768px): toggle cleanly between conversation list and active thread with back button.

- [ ] **Step 2: Register `/messages`, `/instructor/messages`, and `/admin/messages` in `frontend/src/App.tsx`**

- [ ] **Step 3: Verify frontend build & lint**

Run in `d:\Learnova\frontend`: `npm run build` and `npm run lint`
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/Chat/ChatWorkspace.tsx frontend/src/components/Chat/ChatWorkspace.css frontend/src/App.tsx
git commit -m "feat(chat): implement ChatWorkspace UI and register chat routes"
```

---

### Task 8: Integrate Header Badges & Contextual Chat Buttons Across All Roles

**Files:**
- Modify: `frontend/src/components/Header.tsx` (chat icon + unread badge)
- Modify: `frontend/src/components/Admin/AdminLayout.tsx` (`'messages'` sidebar tab + unread badge)
- Modify: `frontend/src/components/Instructor/InstructorLayout.tsx` (`'messages'` sidebar tab + unread badge)
- Modify: `frontend/src/components/CourseDetail/CourseDetailPage.tsx` (`"Nhắn cho giảng viên"` / `"Hỗ trợ khóa học"`)
- Modify: `frontend/src/components/Learning/CourseLearningPage.tsx` (`"Hỏi giảng viên"` button in topbar)
- Modify: `frontend/src/components/Instructor/InstructorStudentsPage.tsx` (`"Nhắn tin"` button guarded by `/^[a-f\d]{24}$/i.test(item.student.id)`)
- Modify: `frontend/src/components/Admin/UserManagement/UserManagement.tsx` (`"Nhắn tin"` action button)
- Modify: `frontend/src/components/Profile/ProfilePage.tsx` (`"Tin nhắn & Hỗ trợ"` quick link)

- [ ] **Step 1: Add navigation items & unread badges in `Header.tsx`, `AdminLayout.tsx`, `InstructorLayout.tsx`**

- `Header.tsx`: render `IconlyChat` button beside notifications bell when `isAuthenticated`, showing `totalUnreadCount` badge and navigating by role.
- `AdminLayout.tsx` & `InstructorLayout.tsx`: extend `activeTab` union with `'messages'` and render sidebar button with `totalUnreadCount` badge.

- [ ] **Step 2: Add contextual entry points in course, student, user, and profile pages**

- `CourseDetailPage.tsx` (in instructor card) & `CourseLearningPage.tsx` (in topbar): if `course.instructorId` is null, call `openDirectChat({ targetType: 'SUPPORT', courseId: course._id })` labeled `"Hỗ trợ khóa học"`; otherwise call `openDirectChat({ targetUserId: instructorId, targetType: 'DIRECT', courseId: course._id })` labeled `"Nhắn cho giảng viên"` (hidden if current user IS that instructor).
- `InstructorStudentsPage.tsx`: add `"Nhắn tin"` button only when `/^[a-f\d]{24}$/i.test(item.student.id) && item.status !== 'BLOCKED'`.
- `UserManagement.tsx`: add `"Nhắn tin"` button for non-self users calling `openDirectChat({ targetUserId: u._id, targetType: u.role === 'ADMIN' ? 'DIRECT' : 'SUPPORT' })`.
- `ProfilePage.tsx`: add `"Tin nhắn & Hỗ trợ"` button navigating to role's messages page.

- [ ] **Step 3: Full verification (Backend + Frontend build, lint, and backend integration tests)**

Run in `d:\Learnova\backend`: `npm run build`, `npm run lint`, `npx ts-node src/scripts/testChatService.ts`, `npx ts-node src/scripts/testChatIntegration.ts`
Run in `d:\Learnova\frontend`: `npm run build`, `npm run lint`
Expected: All builds, lints, and integration tests PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/Header.tsx frontend/src/components/Admin/AdminLayout.tsx frontend/src/components/Instructor/InstructorLayout.tsx frontend/src/components/CourseDetail/CourseDetailPage.tsx frontend/src/components/Learning/CourseLearningPage.tsx frontend/src/components/Instructor/InstructorStudentsPage.tsx frontend/src/components/Admin/UserManagement/UserManagement.tsx frontend/src/components/Profile/ProfilePage.tsx
git commit -m "feat(chat): integrate chat badges and contextual entry points"
```
