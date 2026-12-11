import mongoose, { Document, Schema } from 'mongoose';

export type RagSourceType =
  | 'POLICY'
  | 'CATEGORY'
  | 'COURSE_OVERVIEW'
  | 'COURSE_SYLLABUS'
  | 'LECTURE_TRANSCRIPT';

export type RagAccessLevel = 'PUBLIC' | 'ENROLLED';

export interface IRagChunk extends Document {
  _id: mongoose.Types.ObjectId;
  chunkKey: string;
  sourceType: RagSourceType;
  sourceId: string;
  courseId?: mongoose.Types.ObjectId | null;
  courseSlug?: string;
  lectureId?: string;
  accessLevel: RagAccessLevel;
  title: string;
  content: string;
  contentHash: string;
  embedding: number[];
  embeddingModel: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const ragChunkSchema = new Schema<IRagChunk>(
  {
    chunkKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    sourceType: {
      type: String,
      enum: [
        'POLICY',
        'CATEGORY',
        'COURSE_OVERVIEW',
        'COURSE_SYLLABUS',
        'LECTURE_TRANSCRIPT',
      ],
      required: true,
      index: true,
    },
    sourceId: {
      type: String,
      required: true,
      trim: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      default: null,
      index: true,
    },
    courseSlug: {
      type: String,
      default: '',
      trim: true,
    },
    lectureId: {
      type: String,
      default: '',
      trim: true,
    },
    accessLevel: {
      type: String,
      enum: ['PUBLIC', 'ENROLLED'],
      default: 'PUBLIC',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    content: {
      type: String,
      required: true,
    },
    contentHash: {
      type: String,
      required: true,
      index: true,
    },
    embedding: {
      type: [Number],
      default: [],
    },
    embeddingModel: {
      type: String,
      default: '',
      trim: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: 'rag_chunks',
  },
);

ragChunkSchema.index({ sourceType: 1, sourceId: 1 });
ragChunkSchema.index({ accessLevel: 1, courseId: 1 });
ragChunkSchema.index({ courseSlug: 1 });

export const RagChunk = mongoose.model<IRagChunk>('RagChunk', ragChunkSchema);
export default RagChunk;
