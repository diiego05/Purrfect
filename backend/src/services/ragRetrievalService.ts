import mongoose from 'mongoose';
import { RagChunk, type IRagChunk } from '../models/RagChunk';
import { Course } from '../models/Course';
import Order from '../models/Order';
import { UserInteraction } from '../models/UserInteraction';
import { getGeminiClient } from './geminiClient';
import { ensureKnowledgeBaseSeeded } from './ragIndexerService';

export type RagRetrievalMode = 'ATLAS_VECTOR' | 'LOCAL_VECTOR' | 'LEXICAL';

export interface RagAccessUser {
  _id: mongoose.Types.ObjectId | string;
  role?: string;
}

export interface RagAccessScope {
  isAdmin: boolean;
  allowedCourseIds: mongoose.Types.ObjectId[];
  allowedCourseIdSet: Set<string>;
}

export interface RetrievedRagChunk {
  chunkKey: string;
  sourceType: IRagChunk['sourceType'];
  sourceId: string;
  courseId: string | null;
  courseSlug: string;
  accessLevel: IRagChunk['accessLevel'];
  title: string;
  content: string;
  score: number;
  metadata: Record<string, unknown>;
}

export interface RagRetrievalResult {
  chunks: RetrievedRagChunk[];
  mode: RagRetrievalMode;
  allowedEnrolledCourseCount: number;
}

const ATLAS_VECTOR_INDEX_NAME =
  process.env.ATLAS_VECTOR_INDEX_NAME || 'rag_chunks_vector_index';
const VECTOR_SCORE_THRESHOLD = 0.42;
const LEXICAL_SCORE_THRESHOLD = 0.14;

let atlasUnavailableUntil = 0;

export function resetAtlasAvailabilityCache(): void {
  atlasUnavailableUntil = 0;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

export function normalizeVietnamese(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

const LEXICAL_STOP_WORDS = new Set([
  'toi',
  'ban',
  'minh',
  'cho',
  'hoi',
  'xin',
  'la',
  'gi',
  'co',
  'khong',
  'nao',
  'the',
  'sao',
  'va',
  'hoac',
  'hay',
  'cua',
  've',
  'voi',
  'trong',
  'tren',
  'duoi',
  'duoc',
  'can',
  'muon',
  'nhu',
  'nhung',
  'cac',
  'mot',
  'nhieu',
  'de',
  'khi',
  'neu',
  'thi',
  'o',
  'tai',
  'tu',
  'den',
]);

export function extractQueryTokens(query: string): string[] {
  return normalizeVietnamese(query)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !LEXICAL_STOP_WORDS.has(token));
}

export function computeLexicalScore(
  queryTokens: string[],
  title: string,
  content: string,
): number {
  if (queryTokens.length === 0) return 0;
  const titleNorm = ` ${normalizeVietnamese(title)} `;
  const contentNorm = ` ${normalizeVietnamese(content)} `;
  let matchedWeight = 0;

  for (const token of queryTokens) {
    if (titleNorm.includes(` ${token} `)) {
      matchedWeight += 1.4;
    } else if (titleNorm.includes(token)) {
      matchedWeight += 0.9;
    } else if (contentNorm.includes(` ${token} `)) {
      matchedWeight += 1.0;
    } else if (contentNorm.includes(token)) {
      matchedWeight += 0.55;
    }
  }

  return Math.min(1, matchedWeight / Math.max(1, queryTokens.length * 1.15));
}

/**
 * Xác định danh sách khóa học mà user được phép truy xuất nội dung trả phí (ENROLLED).
 * - Guest: không có khóa nào (chỉ PUBLIC)
 * - Admin: được xem tất cả
 * - Student/Instructor: các khóa đã PAID hoặc ENROLL (không bị REFUND_PENDING/REFUNDED) + khóa do Instructor sở hữu
 */
export async function getUserAllowedCourseIds(
  user?: RagAccessUser | null,
): Promise<RagAccessScope> {
  if (!user?._id) {
    return {
      isAdmin: false,
      allowedCourseIds: [],
      allowedCourseIdSet: new Set<string>(),
    };
  }

  if (user.role === 'ADMIN') {
    return {
      isAdmin: true,
      allowedCourseIds: [],
      allowedCourseIdSet: new Set<string>(),
    };
  }

  const userIdStr = String(user._id);
  if (!mongoose.Types.ObjectId.isValid(userIdStr)) {
    return {
      isAdmin: false,
      allowedCourseIds: [],
      allowedCourseIdSet: new Set<string>(),
    };
  }
  const userObjId = new mongoose.Types.ObjectId(userIdStr);

  const [paidOrders, blockedOrders, enrollInteractions, ownedCourses] =
    await Promise.all([
      Order.find({ userId: userObjId, status: 'PAID' })
        .select('courseId')
        .lean(),
      Order.find({
        userId: userObjId,
        status: { $in: ['REFUND_PENDING', 'REFUNDED'] },
      })
        .select('courseId')
        .lean(),
      UserInteraction.find({ userId: userObjId, actionType: 'ENROLL' })
        .select('courseId')
        .lean(),
      user.role === 'INSTRUCTOR'
        ? Course.find({ instructorId: userObjId, isDeleted: false })
            .select('_id')
            .lean()
        : Promise.resolve([]),
    ]);

  const paidSet = new Set(
    paidOrders.map((o) => (o.courseId ? String(o.courseId) : '')).filter(Boolean),
  );
  const blockedSet = new Set(
    blockedOrders
      .map((o) => (o.courseId ? String(o.courseId) : ''))
      .filter(Boolean),
  );

  const allowedSet = new Set<string>();
  for (const cid of paidSet) {
    allowedSet.add(cid);
  }
  for (const ei of enrollInteractions) {
    const cid = ei.courseId ? String(ei.courseId) : '';
    if (cid && !blockedSet.has(cid)) {
      allowedSet.add(cid);
    }
  }
  for (const owned of ownedCourses) {
    allowedSet.add(String(owned._id));
  }

  const allowedCourseIds = Array.from(allowedSet)
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  return {
    isAdmin: false,
    allowedCourseIds,
    allowedCourseIdSet: allowedSet,
  };
}

export function buildMongoAccessFilter(
  scope: RagAccessScope,
): Record<string, unknown> {
  if (scope.isAdmin) {
    return {};
  }
  if (scope.allowedCourseIds.length === 0) {
    return { accessLevel: 'PUBLIC' };
  }
  return {
    $or: [
      { accessLevel: 'PUBLIC' },
      { accessLevel: 'ENROLLED', courseId: { $in: scope.allowedCourseIds } },
    ],
  };
}

export function isChunkAllowedForScope(
  chunk: { accessLevel?: string; courseId?: unknown },
  scope: RagAccessScope,
): boolean {
  if (scope.isAdmin) return true;
  if (chunk.accessLevel === 'PUBLIC') return true;
  if (chunk.accessLevel === 'ENROLLED' && chunk.courseId) {
    return scope.allowedCourseIdSet.has(String(chunk.courseId));
  }
  return false;
}

function toRetrievedChunk(
  doc: Partial<IRagChunk> & {
    chunkKey: string;
    sourceType: IRagChunk['sourceType'];
    sourceId: string;
    accessLevel: IRagChunk['accessLevel'];
    title: string;
    content: string;
  },
  score: number,
): RetrievedRagChunk {
  return {
    chunkKey: doc.chunkKey,
    sourceType: doc.sourceType,
    sourceId: doc.sourceId,
    courseId: doc.courseId ? String(doc.courseId) : null,
    courseSlug: doc.courseSlug || '',
    accessLevel: doc.accessLevel,
    title: doc.title,
    content: doc.content,
    score: Number(score.toFixed(4)),
    metadata: (doc.metadata as Record<string, unknown>) || {},
  };
}

async function tryAtlasVectorSearch(params: {
  queryVector: number[];
  scope: RagAccessScope;
  topK: number;
}): Promise<Array<{ doc: IRagChunk; vectorScore: number }> | null> {
  if (Date.now() < atlasUnavailableUntil) {
    return null;
  }

  const { queryVector, scope, topK } = params;
  const candidateLimit = Math.max(topK * 4, 16);

  // Atlas pre-filter: lọc tối đa ngay ở tầng index, sau đó vẫn double-check ở tầng app
  let vectorFilter: Record<string, unknown> | undefined;
  if (!scope.isAdmin && scope.allowedCourseIds.length === 0) {
    vectorFilter = { accessLevel: { $eq: 'PUBLIC' } };
  }

  const vectorSearchStage: {
    index: string;
    path: string;
    queryVector: number[];
    numCandidates: number;
    limit: number;
    filter?: Record<string, unknown>;
  } = {
    index: ATLAS_VECTOR_INDEX_NAME,
    path: 'embedding',
    queryVector,
    numCandidates: Math.max(candidateLimit * 6, 80),
    limit: candidateLimit,
  };
  if (vectorFilter) {
    vectorSearchStage.filter = vectorFilter;
  }

  try {
    const rows = (await RagChunk.aggregate([
      { $vectorSearch: vectorSearchStage },
      {
        $project: {
          chunkKey: 1,
          sourceType: 1,
          sourceId: 1,
          courseId: 1,
          courseSlug: 1,
          accessLevel: 1,
          title: 1,
          content: 1,
          metadata: 1,
          vectorScore: { $meta: 'vectorSearchScore' },
        },
      },
    ])) as Array<IRagChunk & { vectorScore?: number }>;

    // Nếu Atlas index chưa được tạo trên cluster, aggregate có thể trả mảng rỗng dù DB có vector
    if (rows.length === 0) {
      const hasEmbedded = await RagChunk.exists({
        'embedding.0': { $exists: true },
      });
      if (hasEmbedded) {
        atlasUnavailableUntil = Date.now() + 5 * 60 * 1000;
        return null;
      }
    }

    return rows
      .filter((r) => isChunkAllowedForScope(r, scope))
      .map((r) => ({
        doc: r,
        vectorScore: typeof r.vectorScore === 'number' ? r.vectorScore : 0,
      }));
  } catch {
    // Local MongoDB hoặc cluster chưa cấu hình Atlas Vector Search -> fallback mượt sang Local Cosine
    atlasUnavailableUntil = Date.now() + 5 * 60 * 1000;
    return null;
  }
}

export async function retrieveRelevantChunks(params: {
  query: string;
  user?: RagAccessUser | null;
  currentCourseId?: string | null;
  topK?: number;
}): Promise<RagRetrievalResult> {
  const { query, user, currentCourseId = null, topK = 5 } = params;
  await ensureKnowledgeBaseSeeded();

  const scope = await getUserAllowedCourseIds(user);
  const accessFilter = buildMongoAccessFilter(scope);
  const queryTokens = extractQueryTokens(query);
  const gemini = getGeminiClient();

  if (gemini.isConfigured()) {
    try {
      const queryVector = await gemini.embedText(query, 'RETRIEVAL_QUERY');
      if (queryVector && queryVector.length > 0) {
        // 1. Ưu tiên MongoDB Atlas $vectorSearch
        const atlasRows = await tryAtlasVectorSearch({
          queryVector,
          scope,
          topK,
        });

        if (atlasRows !== null) {
          const scored = atlasRows
            .map(({ doc, vectorScore }) => {
              const lexBoost =
                computeLexicalScore(queryTokens, doc.title, doc.content) * 0.06;
              const courseBoost =
                currentCourseId &&
                doc.courseId &&
                String(doc.courseId) === String(currentCourseId)
                  ? 0.08
                  : 0;
              return toRetrievedChunk(doc, vectorScore + lexBoost + courseBoost);
            })
            .filter((item) => item.score >= VECTOR_SCORE_THRESHOLD)
            .sort((a, b) => b.score - a.score)
            .slice(0, topK);

          return {
            chunks: scored,
            mode: 'ATLAS_VECTOR',
            allowedEnrolledCourseCount: scope.allowedCourseIds.length,
          };
        }

        // 2. Fallback: In-process Cosine Similarity trên vector lưu bền vững trong MongoDB
        const vectorDocs = await RagChunk.find({
          ...accessFilter,
          'embedding.0': { $exists: true },
        })
          .select(
            'chunkKey sourceType sourceId courseId courseSlug accessLevel title content embedding metadata',
          )
          .lean();

        if (vectorDocs.length > 0) {
          const scored = vectorDocs
            .filter((doc) => isChunkAllowedForScope(doc, scope))
            .map((doc) => {
              const vecSim = cosineSimilarity(queryVector, doc.embedding || []);
              const lexBoost =
                computeLexicalScore(queryTokens, doc.title, doc.content) * 0.06;
              const courseBoost =
                currentCourseId &&
                doc.courseId &&
                String(doc.courseId) === String(currentCourseId)
                  ? 0.08
                  : 0;
              return toRetrievedChunk(doc, vecSim + lexBoost + courseBoost);
            })
            .filter((item) => item.score >= VECTOR_SCORE_THRESHOLD)
            .sort((a, b) => b.score - a.score)
            .slice(0, topK);

          return {
            chunks: scored,
            mode: 'LOCAL_VECTOR',
            allowedEnrolledCourseCount: scope.allowedCourseIds.length,
          };
        }
      }
    } catch (err) {
      console.warn('[RagRetrieval] Vector retrieval fallback sang lexical:', err);
    }
  }

  // 3. Fallback cuối: Lexical Retrieval ngay trên `rag_chunks` (vẫn áp dụng accessFilter!)
  const allAllowedDocs = await RagChunk.find(accessFilter)
    .select(
      'chunkKey sourceType sourceId courseId courseSlug accessLevel title content metadata',
    )
    .lean();

  const lexicalScored = allAllowedDocs
    .filter((doc) => isChunkAllowedForScope(doc, scope))
    .map((doc) => {
      const lex = computeLexicalScore(queryTokens, doc.title, doc.content);
      const courseBoost =
        currentCourseId &&
        doc.courseId &&
        String(doc.courseId) === String(currentCourseId) &&
        lex > 0
          ? 0.12
          : 0;
      return toRetrievedChunk(doc, lex + courseBoost);
    })
    .filter((item) => item.score >= LEXICAL_SCORE_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return {
    chunks: lexicalScored,
    mode: 'LEXICAL',
    allowedEnrolledCourseCount: scope.allowedCourseIds.length,
  };
}
