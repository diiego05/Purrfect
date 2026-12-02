import mongoose, { Document, Schema } from 'mongoose';
import type { UserRole } from './User';

export type ConversationType = 'DIRECT' | 'SUPPORT';

export interface IConversation extends Document {
  _id: mongoose.Types.ObjectId;
  conversationType: ConversationType;
  participantKey: string;
  participants: mongoose.Types.ObjectId[];
  supportRequesterId?: mongoose.Types.ObjectId | null;
  supportRequesterRole?: 'STUDENT' | 'INSTRUCTOR' | null;
  assignedAdminId?: mongoose.Types.ObjectId | null;
  courseId?: mongoose.Types.ObjectId | null;
  unreadCounts: Map<string, number>;
  unreadByRequester: number;
  unreadByAdmin: number;
  lastMessageText: string;
  lastMessageAt: Date;
  lastSenderId?: mongoose.Types.ObjectId | null;
  lastSenderRole?: UserRole | null;
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
  {
    conversationType: {
      type: String,
      enum: ['DIRECT', 'SUPPORT'],
      required: true,
      index: true,
    },
    participantKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    participants: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User',
        index: true,
      },
    ],
    supportRequesterId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    supportRequesterRole: {
      type: String,
      enum: ['STUDENT', 'INSTRUCTOR', null],
      default: null,
    },
    assignedAdminId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      default: null,
    },
    unreadCounts: {
      type: Map,
      of: Number,
      default: () => new Map<string, number>(),
    },
    unreadByRequester: {
      type: Number,
      default: 0,
      min: 0,
    },
    unreadByAdmin: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastMessageText: {
      type: String,
      default: '',
      trim: true,
    },
    lastMessageAt: {
      type: Date,
      default: () => new Date(),
      index: true,
    },
    lastSenderId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    lastSenderRole: {
      type: String,
      enum: ['STUDENT', 'INSTRUCTOR', 'ADMIN', null],
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'direct_conversations',
  },
);

conversationSchema.index({ lastMessageAt: -1 });

export const Conversation = mongoose.model<IConversation>(
  'Conversation',
  conversationSchema,
);
