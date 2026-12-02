import mongoose, { Document, Schema } from 'mongoose';
import type { UserRole } from './User';

export type AttachmentType = 'IMAGE' | 'FILE';

export interface IAttachment {
  url: string;
  fileName: string;
  fileType: AttachmentType;
  mimeType: string;
  size: number;
  cloudinaryPublicId?: string;
  resourceType?: string;
}

export interface IDirectMessage extends Document {
  _id: mongoose.Types.ObjectId;
  conversationId: mongoose.Types.ObjectId;
  senderId: mongoose.Types.ObjectId;
  senderRole: UserRole;
  content: string;
  attachments: IAttachment[];
  courseId?: mongoose.Types.ObjectId | null;
  isRead: boolean;
  readAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const attachmentSchema = new Schema<IAttachment>(
  {
    url: { type: String, required: true, trim: true },
    fileName: { type: String, required: true, trim: true },
    fileType: { type: String, enum: ['IMAGE', 'FILE'], required: true },
    mimeType: { type: String, required: true, trim: true },
    size: { type: Number, required: true, min: 0 },
    cloudinaryPublicId: { type: String, default: undefined },
    resourceType: { type: String, default: undefined },
  },
  { _id: false },
);

const directMessageSchema = new Schema<IDirectMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    senderRole: {
      type: String,
      enum: ['STUDENT', 'INSTRUCTOR', 'ADMIN'],
      required: true,
    },
    content: {
      type: String,
      default: '',
      trim: true,
      maxlength: [4000, 'Tin nhắn không được vượt quá 4000 ký tự'],
    },
    attachments: {
      type: [attachmentSchema],
      default: [],
      validate: {
        validator: (arr: IAttachment[]) => !arr || arr.length <= 3,
        message: 'Mỗi tin nhắn chỉ được đính kèm tối đa 3 tệp',
      },
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      default: null,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'direct_messages',
  },
);

directMessageSchema.index({ conversationId: 1, createdAt: -1 });

directMessageSchema.pre('validate', function () {
  const hasContent =
    typeof this.content === 'string' && this.content.trim().length > 0;
  const hasAttachments =
    Array.isArray(this.attachments) && this.attachments.length > 0;
  if (!hasContent && !hasAttachments) {
    this.invalidate(
      'content',
      'Tin nhắn phải có nội dung văn bản hoặc ít nhất 1 tệp đính kèm',
    );
  }
});

export const DirectMessage = mongoose.model<IDirectMessage>(
  'DirectMessage',
  directMessageSchema,
);
