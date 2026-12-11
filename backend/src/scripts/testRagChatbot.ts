import assert from 'assert';
import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import {
  buildCourseRagChunks,
  buildPolicyRagChunks,
  chunkText,
  hashRagContent,
} from '../services/ragChunker';
import {
  computeLexicalScore,
  cosineSimilarity,
  extractQueryTokens,
  isChunkAllowedForScope,
  resetAtlasAvailabilityCache,
  retrieveRelevantChunks,
  type RagAccessScope,
} from '../services/ragRetrievalService';
import {
  getGeminiChatModel,
  getGeminiEmbeddingModel,
  isValidGeminiKey,
  setGeminiClientForTest,
  type GeminiClientAdapter,
} from '../services/geminiClient';
import { createAiRateLimiter } from '../middlewares/aiRateLimit';
import {
  clearAiQuotaLimitsCache,
  refundAiQuota,
  reserveAiQuota,
  type AiQuotaSubject,
} from '../services/aiQuotaService';
import { upsertRagChunks } from '../services/ragIndexerService';
import { chat, streamChat } from '../services/aiChatService';
import { RagChunk } from '../models/RagChunk';
import { AiQuota } from '../models/AiQuota';
import Order from '../models/Order';

let passed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`✅ PASS: ${name}`);
}

function makeDeterministicVector(text: string): number[] {
  // Tạo vector 8 chiều có thể phân tách rõ chủ đề cho unit/integration test
  const lower = text.toLowerCase();
  const vec = [
    lower.includes('kubernetes') || lower.includes('pod') ? 1 : 0,
    lower.includes('hoàn tiền') || lower.includes('14 ngày') || lower.includes('refund') ? 1 : 0,
    lower.includes('chứng chỉ') || lower.includes('certificate') ? 1 : 0,
    lower.includes('bí mật') || lower.includes('paid_secret_token') ? 1 : 0,
    lower.includes('react') || lower.includes('typescript') ? 1 : 0,
    lower.includes('preview_intro') ? 1 : 0,
    0.1,
    0.05,
  ];
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

async function main() {
  console.log('🧪 Chạy bộ kiểm thử Node.js RAG Chatbot & Quota/Rate-Limit...\n');

  // 1. Unit tests: Chunker & Hashing
  await runTest('chunkText chia văn bản dài có overlap hợp lý', () => {
    const longText = Array.from(
      { length: 20 },
      (_, i) =>
        `Đoạn văn bản số ${i + 1} trình bày chi tiết về kiến trúc RAG và Vector Search trong MongoDB Atlas.`,
    ).join(' ');
    const chunks = chunkText(longText, 300, 60);
    assert(chunks.length >= 4, `Kỳ vọng >= 4 chunk, nhận ${chunks.length}`);
    assert(chunks.every((c) => c.length <= 320), 'Chunk vượt quá kích thước');
    assert.strictEqual(
      hashRagContent('abc'),
      hashRagContent('  abc  '),
      'Hash phải ổn định sau trim',
    );
  });

  await runTest('buildCourseRagChunks phân tách đúng PUBLIC và ENROLLED, bỏ qua bài ẩn', () => {
    const courseId = new mongoose.Types.ObjectId();
    const chunks = buildCourseRagChunks({
      _id: courseId,
      title: 'Kubernetes Thực Chiến',
      slug: 'kubernetes-thuc-chien',
      shortDescription: 'Học triển khai cluster Kubernetes chuẩn production.',
      level: 'Advanced',
      price: 1500000,
      sections: [
        {
          title: 'Chương 1: Nhập môn',
          isHidden: false,
          lectures: [
            {
              _id: new mongoose.Types.ObjectId(),
              title: 'Bài 1: Giới thiệu Preview',
              type: 'VIDEO',
              isPreview: true,
              isHidden: false,
              transcript: 'Nội dung học thử preview_intro về container.',
            },
            {
              _id: new mongoose.Types.ObjectId(),
              title: 'Bài 2: Chuyên sâu Trả phí',
              type: 'VIDEO',
              isPreview: false,
              isHidden: false,
              transcript: 'Nội dung trả phí chứa bí mật paid_secret_token của Pod scheduling.',
            },
            {
              _id: new mongoose.Types.ObjectId(),
              title: 'Bài 3: Đang ẩn',
              type: 'VIDEO',
              isPreview: false,
              isHidden: true,
              transcript: 'Nội dung bị ẩn không được index.',
            },
          ],
        },
      ],
    });

    const previewChunk = chunks.find(
      (c) => c.sourceType === 'LECTURE_TRANSCRIPT' && c.title.includes('Preview'),
    );
    const paidChunk = chunks.find(
      (c) => c.sourceType === 'LECTURE_TRANSCRIPT' && c.title.includes('Trả phí'),
    );
    const hiddenChunk = chunks.find((c) => c.content.includes('Nội dung bị ẩn'));

    assert(previewChunk && previewChunk.accessLevel === 'PUBLIC');
    assert(paidChunk && paidChunk.accessLevel === 'ENROLLED');
    assert.strictEqual(hiddenChunk, undefined, 'Không được index bài giảng bị ẩn');
  });

  await runTest('buildPolicyRagChunks đồng bộ đúng chính sách hoàn tiền 14 ngày', () => {
    const cfg = new Map<string, string>([
      ['PLATFORM_NAME', 'Purrfect'],
      ['PURR_POINT_RATE_VND', '1000'],
      ['MAX_REFUND_TIMES_PER_USER', '3'],
    ]);
    const policyChunks = buildPolicyRagChunks(cfg);
    const refund = policyChunks.find((p) => p.chunkKey === 'policy:refund:0');
    assert(refund, 'Phải có chunk policy:refund:0');
    assert(refund.content.includes('14 ngày'), 'Chính sách hoàn tiền phải là 14 ngày');
    assert(refund.content.includes('PurrPoint'), 'Phải đề cập PurrPoint');
  });

  // 2. Unit tests: Similarity & Access Scope
  await runTest('cosineSimilarity và lexicalScore hoạt động chính xác', () => {
    assert(Math.abs(cosineSimilarity([1, 0], [1, 0]) - 1) < 1e-6);
    assert(Math.abs(cosineSimilarity([1, 0], [0, 1])) < 1e-6);
    const tokens = extractQueryTokens('Chính sách hoàn tiền khóa học');
    const score = computeLexicalScore(
      tokens,
      'Chính sách hoàn tiền',
      'Hoàn tiền trong 14 ngày bằng PurrPoint',
    );
    assert(score > 0.4, `Lexical score phải > 0.4, nhận ${score}`);
  });

  await runTest('isChunkAllowedForScope chặn chặt ENROLLED với Guest & user chưa mua', () => {
    const paidCourseId = new mongoose.Types.ObjectId();
    const otherCourseId = new mongoose.Types.ObjectId();

    const guestScope: RagAccessScope = {
      isAdmin: false,
      allowedCourseIds: [],
      allowedCourseIdSet: new Set(),
    };
    const enrolledScope: RagAccessScope = {
      isAdmin: false,
      allowedCourseIds: [paidCourseId],
      allowedCourseIdSet: new Set([paidCourseId.toString()]),
    };
    const adminScope: RagAccessScope = {
      isAdmin: true,
      allowedCourseIds: [],
      allowedCourseIdSet: new Set(),
    };

    assert.strictEqual(
      isChunkAllowedForScope({ accessLevel: 'PUBLIC', courseId: paidCourseId }, guestScope),
      true,
    );
    assert.strictEqual(
      isChunkAllowedForScope({ accessLevel: 'ENROLLED', courseId: paidCourseId }, guestScope),
      false,
    );
    assert.strictEqual(
      isChunkAllowedForScope({ accessLevel: 'ENROLLED', courseId: paidCourseId }, enrolledScope),
      true,
    );
    assert.strictEqual(
      isChunkAllowedForScope({ accessLevel: 'ENROLLED', courseId: otherCourseId }, enrolledScope),
      false,
    );
    assert.strictEqual(
      isChunkAllowedForScope({ accessLevel: 'ENROLLED', courseId: otherCourseId }, adminScope),
      true,
    );
  });

  // 3. Unit tests: Gemini config & Rate limiter
  await runTest('Gemini key validation & default models đúng chuẩn', () => {
    assert.strictEqual(isValidGeminiKey(''), false);
    assert.strictEqual(isValidGeminiKey('AIzaSy_YOUR_GEMINI_API_KEY_HERE'), false);
    assert.strictEqual(isValidGeminiKey('AIzaSyRealKeyExample123456789'), true);
    assert.strictEqual(getGeminiChatModel(), process.env.GEMINI_CHAT_MODEL || 'gemini-2.5-flash');
    assert.strictEqual(
      getGeminiEmbeddingModel(),
      process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
    );
  });

  await runTest('aiChatRateLimiter chặn ở request thứ 4 với HTTP 429 & Retry-After', () => {
    const limiter = createAiRateLimiter({
      windowMs: 60_000,
      maxRequests: 3,
      keyPrefix: 'test_rate',
    });

    const invoke = () => {
      const headers: Record<string, string> = {};
      let statusCode = 200;
      let body: Record<string, unknown> | null = null;
      let nextCalled = false;

      const req = {
        headers: { 'x-forwarded-for': '203.0.113.99' },
        ip: '203.0.113.99',
      } as unknown as Request;

      const res = {
        setHeader: (k: string, v: string) => {
          headers[k] = v;
        },
        status: (code: number) => {
          statusCode = code;
          return res;
        },
        json: (payload: Record<string, unknown>) => {
          body = payload;
          return res;
        },
      } as unknown as Response;

      limiter.middleware(req, res, () => {
        nextCalled = true;
      });

      return { headers, statusCode, body, nextCalled };
    };

    assert.strictEqual(invoke().nextCalled, true);
    assert.strictEqual(invoke().nextCalled, true);
    assert.strictEqual(invoke().nextCalled, true);

    const fourth = invoke();
    assert.strictEqual(fourth.nextCalled, false);
    assert.strictEqual(fourth.statusCode, 429);
    assert.strictEqual((fourth.body as { code?: string } | null)?.code, 'RATE_LIMIT_EXCEEDED');
    assert(Number(fourth.headers['Retry-After']) >= 1);
  });

  // 4. MongoDB Integration Tests (nếu MongoDB khả dụng)
  const mongoUri = process.env.MONGODB_URI;
  let dbConnected = false;
  if (mongoUri) {
    try {
      await mongoose.connect(mongoUri, {
        dbName: process.env.MONGODB_DB_NAME || 'purrfect',
        serverSelectionTimeoutMS: 3000,
      });
      dbConnected = true;
    } catch {
      console.log('⚠️  Bỏ qua phần integration test MongoDB (MongoDB local chưa bật).');
    }
  }

  if (dbConnected) {
    const testRunId = `test_${Date.now()}`;
    const testCourseId = new mongoose.Types.ObjectId();
    const testStudentId = new mongoose.Types.ObjectId();
    const testQuotaSubject: AiQuotaSubject = {
      subjectKey: `user:${testStudentId.toString()}`,
      subjectType: 'USER',
      userId: testStudentId,
      isAdmin: false,
    };
    const testPeriodKey = '2099-12-31';
    let embedCallCount = 0;

    const mockGemini: GeminiClientAdapter = {
      isConfigured: () => true,
      getChatModel: () => 'gemini-2.5-flash-mock',
      getEmbeddingModel: () => 'gemini-embedding-001-mock',
      embedText: async (text) => makeDeterministicVector(text),
      embedBatch: async (texts) => {
        embedCallCount += texts.length;
        return texts.map((t) => makeDeterministicVector(t));
      },
      generateChatAnswer: async (req) => {
        return `Câu trả lời RAG mock dựa trên ngữ cảnh (${req.prompt.length} ký tự).`;
      },
      async *streamChatAnswer(req) {
        const tokens = ['Xin ', 'chào ', 'từ ', 'RAG ', `(${req.prompt.length}c)!`];
        for (const t of tokens) {
          yield t;
        }
      },
    };

    try {
      setGeminiClientForTest(mockGemini);
      resetAtlasAvailabilityCache();
      clearAiQuotaLimitsCache();

      const testChunks = [
        {
          chunkKey: `${testRunId}:public:0`,
          sourceType: 'COURSE_OVERVIEW' as const,
          sourceId: testCourseId.toString(),
          courseId: testCourseId,
          courseSlug: `k8s-${testRunId}`,
          accessLevel: 'PUBLIC' as const,
          title: 'Khóa học Kubernetes Test',
          content: 'Khóa học Kubernetes và Pod scheduling cơ bản cho mọi người.',
          contentHash: hashRagContent(
            'Khóa học Kubernetes và Pod scheduling cơ bản cho mọi người.',
          ),
          metadata: { slug: `k8s-${testRunId}` },
        },
        {
          chunkKey: `${testRunId}:enrolled:0`,
          sourceType: 'LECTURE_TRANSCRIPT' as const,
          sourceId: testCourseId.toString(),
          courseId: testCourseId,
          courseSlug: `k8s-${testRunId}`,
          lectureId: 'lec_paid_1',
          accessLevel: 'ENROLLED' as const,
          title: 'Bài trả phí Bí Mật',
          content: 'Transcript trả phí chứa từ khóa bí mật paid_secret_token đặc biệt.',
          contentHash: hashRagContent(
            'Transcript trả phí chứa từ khóa bí mật paid_secret_token đặc biệt.',
          ),
          metadata: { slug: `k8s-${testRunId}` },
        },
      ];

      await runTest('upsertRagChunks bỏ qua embedding khi contentHash không đổi', async () => {
        const first = await upsertRagChunks(testChunks);
        assert.strictEqual(first.embedded, 2);
        assert.strictEqual(first.skipped, 0);

        const countBeforeSecond = embedCallCount;
        const second = await upsertRagChunks(testChunks);
        assert.strictEqual(second.embedded, 0);
        assert.strictEqual(second.skipped, 2);
        assert.strictEqual(embedCallCount, countBeforeSecond);
      });

      await runTest('Access-aware RAG: Guest KHÔNG truy xuất được ENROLLED transcript, Học viên đã mua thì ĐƯỢC', async () => {
        // Guest hỏi đúng từ khóa bí mật của bài trả phí
        const guestRes = await retrieveRelevantChunks({
          query: 'bí mật paid_secret_token',
          user: null,
          currentCourseId: testCourseId.toString(),
          topK: 5,
        });
        assert(
          guestRes.chunks.every((c) => c.accessLevel === 'PUBLIC'),
          'Guest bị rò rỉ chunk ENROLLED!',
        );
        assert(
          !guestRes.chunks.some((c) => c.chunkKey === `${testRunId}:enrolled:0`),
          'Guest không được thấy chunk trả phí',
        );

        // Tạo đơn hàng PAID cho testStudentId -> học viên đã mua
        await Order.create({
          userId: testStudentId,
          courseId: testCourseId,
          orderCode: `TEST_RAG_${Date.now()}`,
          originalAmount: 1000000,
          amount: 1000000,
          status: 'PAID',
          paymentMethod: 'VNPAY',
        });

        const studentRes = await retrieveRelevantChunks({
          query: 'bí mật paid_secret_token',
          user: { _id: testStudentId, role: 'STUDENT' },
          currentCourseId: testCourseId.toString(),
          topK: 5,
        });
        assert(
          studentRes.chunks.some((c) => c.chunkKey === `${testRunId}:enrolled:0`),
          'Học viên đã mua phải truy xuất được chunk ENROLLED của khóa học',
        );
      });

      await runTest('End-to-end chat() và streamChat() hoạt động đúng với RAG + SSE thật', async () => {
        const res = await chat('Tôi muốn học Kubernetes và Pod', {
          user: null,
          courseId: testCourseId.toString(),
        });
        assert(res.message.includes('RAG mock'));
        assert(res.sources.length > 0);
        assert(res.ragMode === 'LOCAL_VECTOR' || res.ragMode === 'ATLAS_VECTOR');

        let streamed = '';
        let doneReceived = false;
        for await (const ev of streamChat('Tôi muốn học Kubernetes và Pod', {
          user: null,
          courseId: testCourseId.toString(),
        })) {
          if (ev.type === 'token') streamed += ev.token || '';
          if (ev.type === 'done') doneReceived = true;
        }
        assert(doneReceived, 'SSE stream phải phát sự kiện done');
        assert(streamed.includes('Xin chào từ RAG'));
      });

      await runTest('Atomic Quota chống Race Condition (10 request đồng thời với limit = 3)', async () => {
        const results = await Promise.all(
          Array.from({ length: 10 }, () =>
            reserveAiQuota(testQuotaSubject, 3, testPeriodKey),
          ),
        );
        const allowedCount = results.filter((r) => r.allowed).length;
        const blockedCount = results.filter((r) => !r.allowed).length;
        assert.strictEqual(allowedCount, 3, `Chỉ được phép đúng 3 lượt, nhận ${allowedCount}`);
        assert.strictEqual(blockedCount, 7, `Phải chặn đúng 7 lượt, nhận ${blockedCount}`);

        const quotaDoc = await AiQuota.findOne({
          subjectKey: testQuotaSubject.subjectKey,
          periodKey: testPeriodKey,
        }).lean();
        assert.strictEqual(quotaDoc?.aiChatUsed, 3);

        // Test hoàn quota khi lỗi 503
        await refundAiQuota(testQuotaSubject, testPeriodKey);
        const afterRefund = await AiQuota.findOne({
          subjectKey: testQuotaSubject.subjectKey,
          periodKey: testPeriodKey,
        }).lean();
        assert.strictEqual(afterRefund?.aiChatUsed, 2);
      });
    } finally {
      setGeminiClientForTest(null);
      await RagChunk.deleteMany({ chunkKey: { $regex: `^${testRunId}:` } });
      await AiQuota.deleteMany({ subjectKey: testQuotaSubject.subjectKey });
      await Order.deleteMany({ userId: testStudentId, courseId: testCourseId });
      await mongoose.disconnect();
    }
  }

  console.log(`\n🎉 HOÀN TẤT: ${passed}/${passed} kiểm thử ĐẠT!`);
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ KIỂM THỬ THẤT BẠI:', err);
  process.exit(1);
});
