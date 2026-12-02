import type { UserRole } from './auth';

export type ConversationType = 'DIRECT' | 'SUPPORT';
export type AttachmentType = 'IMAGE' | 'FILE';

export interface ChatAttachment {
  url: string;
  fileName: string;
  fileType: AttachmentType;
  mimeType: string;
  size: number;
  cloudinaryPublicId?: string;
  resourceType?: string;
}

export interface ChatUserSummary {
  _id: string;
  fullName: string;
  email: string;
  avatarUrl: string;
  role: UserRole;
  status?: string;
}

export interface ChatCourseSummary {
  _id: string;
  title: string;
  slug: string;
}

export interface ChatConversationItem {
  _id: string;
  conversationType: ConversationType;
  participantKey: string;
  peer: ChatUserSummary;
  assignedAdmin: ChatUserSummary | null;
  courseContext: ChatCourseSummary | null;
  unreadCount: number;
  lastMessageText: string;
  lastMessageAt: string;
  lastSenderId: string | null;
  lastSenderRole: UserRole | null;
}

export interface ChatMessageItem {
  _id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string;
  senderRole: UserRole;
  content: string;
  attachments: ChatAttachment[];
  courseContext: ChatCourseSummary | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface ChatContactItem {
  contactType: ConversationType;
  userId?: string;
  fullName: string;
  email: string;
  avatarUrl: string;
  role: UserRole;
  subtitle: string;
  courseId?: string;
  courseTitle?: string;
}

export type ChatFilterTab =
  | 'ALL'
  | 'SUPPORT'
  | 'DIRECT'
  | 'STUDENT'
  | 'INSTRUCTOR'
  | 'ADMIN'
  | 'UNREAD';
