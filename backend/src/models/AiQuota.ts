import mongoose, { Document, Schema } from 'mongoose';

export type AiQuotaSubjectType = 'USER' | 'GUEST';

export interface IAiQuota extends Document {
  _id: mongoose.Types.ObjectId;
  subjectKey: string; // "user:<userId>" hoặc "guest:<sha256(ip)>"
  subjectType: AiQuotaSubjectType;
  userId?: mongoose.Types.ObjectId | null;
  periodKey: string; // YYYY-MM-DD (theo múi giờ Việt Nam)
  monthYear?: string; // YYYY-MM (giữ tương thích ngược)
  aiChatUsed: number;
  aiChatLimit: number;
  createdAt: Date;
  updatedAt: Date;
}

const aiQuotaSchema = new Schema<IAiQuota>(
  {
    subjectKey: {
      type: String,
      required: true,
      trim: true,
    },
    subjectType: {
      type: String,
      enum: ['USER', 'GUEST'],
      default: 'USER',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    periodKey: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    monthYear: {
      type: String,
      match: /^\d{4}-\d{2}$/,
      default: undefined,
    },
    aiChatUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
    aiChatLimit: {
      type: Number,
      default: 50,
      min: 1,
    },
  },
  {
    timestamps: true,
    collection: 'ai_quotas',
  },
);

// Mỗi đối tượng (user hoặc guest IP hash) chỉ có 1 bản ghi quota mỗi ngày
aiQuotaSchema.index({ subjectKey: 1, periodKey: 1 }, { unique: true });
aiQuotaSchema.index({ userId: 1, periodKey: 1 }, { sparse: true });

export const AiQuota = mongoose.model<IAiQuota>('AiQuota', aiQuotaSchema);
export default AiQuota;
