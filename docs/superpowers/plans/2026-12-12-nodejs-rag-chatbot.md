# Node.js RAG Chatbot Implementation Plan

> **For agentic workers:** Implementing inline task-by-task with TDD verification and fresh build/lint checks.

**Goal:** Upgrade Purrfect's AI Chatbot into a true, persistent, access-aware, quota- and rate-limit-protected Node.js RAG system backed by MongoDB (`rag_chunks`) + Gemini Embedding & Generation (real SSE streaming).

**Architecture:** Chunks from published courses, syllabi, lecture transcripts, categories, and system policies are embedded via Gemini (`gemini-embedding-001`, 768 dims) and persisted in MongoDB `rag_chunks` with SHA-256 content hashing. Retrieval uses MongoDB Atlas `$vectorSearch` with automatic in-process Cosine Similarity fallback for local MongoDB and strict `PUBLIC`/`ENROLLED` access filtering; generation uses `gemini-2.5-flash` with true SSE streaming. IP rate-limiting (Redis/in-memory) and atomic daily quota (Guest IP hash + authenticated User in `AiQuota`) protect Gemini API usage.

**Tech Stack:** TypeScript, Express 5, Mongoose 9, Redis (optional), Google Gemini REST API (`fetch`), React + Vite.

**Spec:** `docs/superpowers/specs/2026-12-12-nodejs-rag-chatbot-design.md`

## Global Constraints
- Must run cleanly on both Local MongoDB (without `$vectorSearch`) and MongoDB Atlas (with `$vectorSearch`).
- Must degrade gracefully to lexical retrieval over `rag_chunks` + rule-based fallback when `GEMINI_API_KEY` is absent or placeholder.
- Must NEVER leak `DRAFT`/`PENDING_APPROVAL`/`REJECTED`/`DISABLED`/`isDeleted` courses or `ENROLLED` lecture transcripts to Guests or unenrolled users.
- Must keep backward compatibility with `/api/ai/*` and `/api/v1/ai/*` endpoints and SSE event format (`token`, `done`, `error`).
- Zero new npm dependencies required (uses native `fetch`, `crypto`, `mongoose`, existing `redis` config).

---

### Task 1: Atlas Vector Index Config & Data Models (`RagChunk`, updated `AiQuota`)
- Create `backend/docs/atlas-vector-index.json`
- Create `backend/src/models/RagChunk.ts`
- Update `backend/src/models/AiQuota.ts` (support `subjectKey`, `periodKey` daily `YYYY-MM-DD`, while preserving backward-compatible `userId`/`monthYear` optional fields)
- Update `backend/.env.example` with RAG/Gemini/Quota/Rate-limit variables

### Task 2: Gemini Client & RAG Chunker (`geminiClient.ts`, `ragChunker.ts`)
- Create `backend/src/services/geminiClient.ts` (configurable `GEMINI_CHAT_MODEL=gemini-2.5-flash`, `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`, 768 dims, `embedText`, `embedBatch`, `generateChatAnswer`, `streamChatAnswer` true SSE, `isValidGeminiKey`)
- Create `backend/src/services/ragChunker.ts` (Vietnamese-aware text chunker with overlap, SHA-256 `contentHash`, builders for Course overview/syllabus/transcripts, Categories, and System Policies synced with `SystemConfig`)

### Task 3: RAG Indexer, Dual-Mode Access-Aware Retrieval & Sync Hooks
- Create `backend/src/services/ragIndexerService.ts` (`syncCourseToRag`, `syncPoliciesAndCategoriesToRag`, `reindexAllKnowledgeBase`, `ensureKnowledgeBaseSeeded`, `getRagStats`)
- Create `backend/src/services/ragRetrievalService.ts` (`cosineSimilarity`, `getUserAllowedCourseIds`, `retrieveRelevantChunks` with Atlas `$vectorSearch` + Local Cosine Similarity fallback + Lexical fallback when no API key)
- Hook non-blocking sync into `backend/src/controllers/instructorCourseController.ts` and `backend/src/controllers/systemConfigController.ts`

### Task 4: Atomic Quota, IP Rate-Limiter & Cookie Auth Fix
- Update `backend/src/middlewares/auth.ts` (`optionalAuthenticateToken` reads HttpOnly cookies in addition to Bearer header)
- Create `backend/src/middlewares/aiRateLimit.ts` (Redis-backed with in-memory fallback, default `10 req/min/IP`, sets `Retry-After`, `X-RateLimit-*` headers)
- Create `backend/src/services/aiQuotaService.ts` (atomic `reserveQuota`, `getQuotaStatus`, `refundQuotaOnError`, `resetQuotaForSubject`; Guest 10/day, User 50/day, Admin unlimited; configurable via `SystemConfig`/env)

### Task 5: Wire RAG Pipeline into `aiChatService`, `aiChatController`, `aiChatRoutes` & CLI Script
- Refactor `backend/src/services/aiChatService.ts` (`chat` & `streamChat` use RAG retrieval + grounded Gemini prompt + true SSE streaming + conversation history + rule-based fallback)
- Update `backend/src/controllers/aiChatController.ts` & `backend/src/routes/aiChatRoutes.ts` (rate-limit, quota check/refund, `courseSlug` resolution, Admin-only `/quota/reset`, `/rag/reindex`, `/rag/stats`)
- Create `backend/src/scripts/reindexRag.ts` and add `rag:reindex` / `test:rag` scripts to `backend/package.json`

### Task 6: Frontend Chatbot Context & Quota UI
- Update `frontend/src/types/aiChat.ts` (add optional `periodKey`, `sources`, `ragMode`)
- Update `frontend/src/services/aiChatApi.ts` (pass optional `courseSlug` / `courseId`)
- Update `frontend/src/components/Chatbot/ChatbotWidget.tsx` & `ChatbotWidget.css` (auto-detect `courseSlug` from `currentPath`, fetch & display remaining daily quota pill, update quota on `done`, cleanly show HTTP 429 messages)

### Task 7: Automated Test Suite & Full Verification
- Create `backend/src/scripts/testRagChatbot.ts` verifying chunking, cosine similarity, access-aware isolation (Guest vs Enrolled), atomic quota concurrency, rate-limiter 429, and mocked end-to-end RAG + SSE streaming
- Run `npm run test:rag`, `npm run build`, `npm run lint` in `backend/` and `npm run build`, `npm run lint` in `frontend/`
