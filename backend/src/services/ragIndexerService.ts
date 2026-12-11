import mongoose from 'mongoose';
import { Course } from '../models/Course';
import { Category } from '../models/Category';
import SystemConfig from '../models/SystemConfig';
import { RagChunk } from '../models/RagChunk';
import {
  buildCategoryRagChunks,
  buildCourseRagChunks,
  buildPolicyRagChunks,
  type CourseForRag,
  type RagChunkInput,
} from './ragChunker';
import { getGeminiClient } from './geminiClient';

export interface UpsertRagChunksResult {
  total: number;
  embedded: number;
  skipped: number;
}

export interface ReindexRagResult {
  coursesIndexed: number;
  policyAndCategoryChunks: number;
  courseChunks: number;
  embeddedCount: number;
  skippedCount: number;
  removedStaleCount: number;
  embeddingModel: string;
  geminiConfigured: boolean;
}

let bootstrapPromise: Promise<void> | null = null;
let embeddingCatchupPromise: Promise<void> | null = null;

/**
 * Upsert danh sách chunk vào MongoDB `rag_chunks`.
 * Chỉ gọi Gemini Embedding API cho các chunk mới, bị đổi nội dung (contentHash)
 * hoặc bị lệch embeddingModel để tiết kiệm quota & thời gian.
 */
export async function upsertRagChunks(
  chunks: RagChunkInput[],
): Promise<UpsertRagChunksResult> {
  if (chunks.length === 0) {
    return { total: 0, embedded: 0, skipped: 0 };
  }

  const gemini = getGeminiClient();
  const currentModel = gemini.getEmbeddingModel();
  const canEmbed = gemini.isConfigured();

  const keys = chunks.map((c) => c.chunkKey);
  const existingDocs = await RagChunk.find({ chunkKey: { $in: keys } })
    .select('chunkKey contentHash embeddingModel embedding')
    .lean();

  const existingMap = new Map(
    existingDocs.map((doc) => [doc.chunkKey, doc]),
  );

  const chunksToEmbed: Array<{ index: number; content: string }> = [];
  const finalVectors: Array<number[]> = new Array(chunks.length);
  const finalModels: Array<string> = new Array(chunks.length);
  let skipped = 0;

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const existing = existingMap.get(chunk.chunkKey);
    const hasFreshEmbedding =
      existing &&
      existing.contentHash === chunk.contentHash &&
      existing.embeddingModel === currentModel &&
      Array.isArray(existing.embedding) &&
      existing.embedding.length > 0;

    if (hasFreshEmbedding) {
      finalVectors[i] = existing.embedding;
      finalModels[i] = existing.embeddingModel;
      skipped += 1;
    } else if (canEmbed) {
      chunksToEmbed.push({ index: i, content: chunk.content });
      finalVectors[i] =
        existing && existing.contentHash === chunk.contentHash
          ? existing.embedding || []
          : [];
      finalModels[i] =
        existing && existing.contentHash === chunk.contentHash
          ? existing.embeddingModel || ''
          : '';
    } else {
      finalVectors[i] =
        existing && existing.contentHash === chunk.contentHash
          ? existing.embedding || []
          : [];
      finalModels[i] =
        existing && existing.contentHash === chunk.contentHash
          ? existing.embeddingModel || ''
          : '';
    }
  }

  let embedded = 0;
  if (canEmbed && chunksToEmbed.length > 0) {
    try {
      const vectors = await gemini.embedBatch(
        chunksToEmbed.map((item) => item.content),
        'RETRIEVAL_DOCUMENT',
      );
      for (let j = 0; j < chunksToEmbed.length; j += 1) {
        const vec = vectors[j];
        if (vec && vec.length > 0) {
          finalVectors[chunksToEmbed[j].index] = vec;
          finalModels[chunksToEmbed[j].index] = currentModel;
          embedded += 1;
        }
      }
    } catch (err) {
      console.warn('[RagIndexer] Lỗi khi tạo embedding batch:', err);
    }
  }

  const bulkOps = chunks.map((chunk, i) => ({
    updateOne: {
      filter: { chunkKey: chunk.chunkKey },
      update: {
        $set: {
          sourceType: chunk.sourceType,
          sourceId: chunk.sourceId,
          courseId: chunk.courseId ?? null,
          courseSlug: chunk.courseSlug || '',
          lectureId: chunk.lectureId || '',
          accessLevel: chunk.accessLevel,
          title: chunk.title,
          content: chunk.content,
          contentHash: chunk.contentHash,
          embedding: finalVectors[i] || [],
          embeddingModel: finalModels[i] || '',
          metadata: chunk.metadata || {},
        },
      },
      upsert: true,
    },
  }));

  await RagChunk.bulkWrite(bulkOps, { ordered: false });

  return {
    total: chunks.length,
    embedded,
    skipped,
  };
}

/**
 * Đồng bộ 1 khóa học vào `rag_chunks`.
 * Nếu khóa học không còn PUBLISHED hoặc đã bị xóa -> gỡ sạch toàn bộ chunk của khóa đó.
 */
export async function syncCourseToRag(
  courseId: string | mongoose.Types.ObjectId,
): Promise<{ removed: boolean; total: number; embedded: number }> {
  const courseIdStr = String(courseId);
  if (!mongoose.Types.ObjectId.isValid(courseIdStr)) {
    return { removed: false, total: 0, embedded: 0 };
  }

  const course = await Course.findById(courseIdStr)
    .populate('categoryId', 'name slug')
    .populate('skillIds', 'name slug')
    .populate('instructorId', 'fullName name headline')
    .lean();

  if (!course || course.status !== 'PUBLISHED' || course.isDeleted) {
    await RagChunk.deleteMany({
      $or: [
        { courseId: new mongoose.Types.ObjectId(courseIdStr) },
        { sourceId: courseIdStr },
      ],
    });
    return { removed: true, total: 0, embedded: 0 };
  }

  const chunks = buildCourseRagChunks(course as unknown as CourseForRag);
  const res = await upsertRagChunks(chunks);

  const validKeys = chunks.map((c) => c.chunkKey);
  await RagChunk.deleteMany({
    courseId: new mongoose.Types.ObjectId(courseIdStr),
    chunkKey: { $nin: validKeys },
  });

  return { removed: false, total: res.total, embedded: res.embedded };
}

/**
 * Đồng bộ danh mục ngành học & chính sách hệ thống vào `rag_chunks`
 */
export async function syncPoliciesAndCategoriesToRag(): Promise<UpsertRagChunksResult> {
  const [categories, configs] = await Promise.all([
    Category.find({}).select('name slug description').lean(),
    SystemConfig.find({}).select('keyName valueText').lean(),
  ]);

  const configMap = new Map<string, string>();
  configs.forEach((cfg: { keyName: string; valueText: string }) => {
    configMap.set(cfg.keyName, cfg.valueText);
  });

  const allChunks = [
    ...buildPolicyRagChunks(configMap),
    ...buildCategoryRagChunks(categories),
  ];

  const res = await upsertRagChunks(allChunks);

  const validKeys = allChunks.map((c) => c.chunkKey);
  await RagChunk.deleteMany({
    sourceType: { $in: ['POLICY', 'CATEGORY'] },
    chunkKey: { $nin: validKeys },
  });

  return res;
}

/**
 * Đồng bộ toàn bộ cơ sở tri thức RAG (Policies + Categories + Published Courses)
 */
export async function reindexAllKnowledgeBase(): Promise<ReindexRagResult> {
  const policyCatRes = await syncPoliciesAndCategoriesToRag();

  const publishedCourses = await Course.find({
    status: 'PUBLISHED',
    isDeleted: false,
  })
    .populate('categoryId', 'name slug')
    .populate('skillIds', 'name slug')
    .populate('instructorId', 'fullName name headline')
    .lean();

  const allCourseChunks: RagChunkInput[] = [];
  const activeCourseIds: mongoose.Types.ObjectId[] = [];

  for (const course of publishedCourses) {
    activeCourseIds.push(course._id as mongoose.Types.ObjectId);
    const courseChunks = buildCourseRagChunks(course as unknown as CourseForRag);
    allCourseChunks.push(...courseChunks);
  }

  const courseRes = await upsertRagChunks(allCourseChunks);

  // Dọn dẹp chunk của các khóa học đã bị xóa / ẩn / bỏ xuất bản hoặc chunkKey cũ
  const validCourseKeys = allCourseChunks.map((c) => c.chunkKey);
  const staleRes = await RagChunk.deleteMany({
    sourceType: {
      $in: ['COURSE_OVERVIEW', 'COURSE_SYLLABUS', 'LECTURE_TRANSCRIPT'],
    },
    $or: [
      { courseId: { $nin: activeCourseIds } },
      { chunkKey: { $nin: validCourseKeys } },
    ],
  });

  const gemini = getGeminiClient();
  return {
    coursesIndexed: publishedCourses.length,
    policyAndCategoryChunks: policyCatRes.total,
    courseChunks: courseRes.total,
    embeddedCount: policyCatRes.embedded + courseRes.embedded,
    skippedCount: policyCatRes.skipped + courseRes.skipped,
    removedStaleCount: staleRes.deletedCount || 0,
    embeddingModel: gemini.getEmbeddingModel(),
    geminiConfigured: gemini.isConfigured(),
  };
}

/**
 * Đảm bảo `rag_chunks` đã có dữ liệu khi nhận câu hỏi đầu tiên.
 * Nếu vừa bật GEMINI_API_KEY sau khi đã index text trước đó, tự động bù vector ngầm.
 */
export async function ensureKnowledgeBaseSeeded(): Promise<void> {
  const totalCount = await RagChunk.estimatedDocumentCount();
  if (totalCount === 0) {
    if (!bootstrapPromise) {
      bootstrapPromise = reindexAllKnowledgeBase()
        .then(() => undefined)
        .catch((err) => {
          console.error('[RagIndexer] Lazy bootstrap failed:', err);
        })
        .finally(() => {
          bootstrapPromise = null;
        });
    }
    await bootstrapPromise;
    return;
  }

  const gemini = getGeminiClient();
  if (gemini.isConfigured() && !embeddingCatchupPromise) {
    const missingVecCount = await RagChunk.countDocuments({
      $or: [
        { embedding: { $size: 0 } },
        { embeddingModel: { $ne: gemini.getEmbeddingModel() } },
      ],
    });
    if (missingVecCount > 0) {
      embeddingCatchupPromise = reindexAllKnowledgeBase()
        .then(() => undefined)
        .catch((err) => {
          console.warn('[RagIndexer] Background embedding catchup failed:', err);
        })
        .finally(() => {
          embeddingCatchupPromise = null;
        });
      // Nếu hoàn toàn chưa có vector nào thì chờ lần đầu để RAG vector chạy ngay
      const hasAnyVector = await RagChunk.exists({
        'embedding.0': { $exists: true },
      });
      if (!hasAnyVector) {
        await embeddingCatchupPromise;
      }
    }
  }
}

export async function getRagStats() {
  const gemini = getGeminiClient();
  const [totalChunks, embeddedChunks, bySourceAgg, byAccessAgg] =
    await Promise.all([
      RagChunk.countDocuments(),
      RagChunk.countDocuments({ 'embedding.0': { $exists: true } }),
      RagChunk.aggregate([
        { $group: { _id: '$sourceType', count: { $sum: 1 } } },
      ]),
      RagChunk.aggregate([
        { $group: { _id: '$accessLevel', count: { $sum: 1 } } },
      ]),
    ]);

  const bySourceType: Record<string, number> = {};
  for (const row of bySourceAgg) {
    bySourceType[String(row._id)] = Number(row.count) || 0;
  }

  const byAccessLevel: Record<string, number> = {};
  for (const row of byAccessAgg) {
    byAccessLevel[String(row._id)] = Number(row.count) || 0;
  }

  return {
    totalChunks,
    embeddedChunks,
    unembeddedChunks: Math.max(0, totalChunks - embeddedChunks),
    bySourceType,
    byAccessLevel,
    chatModel: gemini.getChatModel(),
    embeddingModel: gemini.getEmbeddingModel(),
    geminiConfigured: gemini.isConfigured(),
  };
}
