import mongoose from 'mongoose';
import { Conversation, IConversation } from '../models/Conversation';
import {
  DirectMessage,
  IAttachment,
  IDirectMessage,
} from '../models/DirectMessage';
import { User, IUser, UserRole } from '../models/User';
import { Course } from '../models/Course';
import Order from '../models/Order';
import { UserInteraction } from '../models/UserInteraction';

const hasValidCourseEnrollment = async (
  userId: string,
  courseId: string,
): Promise<boolean> => {
  if (
    !mongoose.Types.ObjectId.isValid(userId) ||
    !mongoose.Types.ObjectId.isValid(courseId)
  ) {
    return false;
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const courseObjectId = new mongoose.Types.ObjectId(courseId);
  const [paidOrder, blockedOrder] = await Promise.all([
    Order.findOne({
      userId: userObjectId,
      courseId: courseObjectId,
      status: 'PAID',
    }).lean(),
    Order.findOne({
      userId: userObjectId,
      courseId: courseObjectId,
      status: { $in: ['REFUND_PENDING', 'REFUNDED'] },
    }).lean(),
  ]);
  if (paidOrder) return true;
  if (blockedOrder) return false;
  const enrollInteraction = await UserInteraction.findOne({
    userId: userObjectId,
    courseId: courseObjectId,
    actionType: 'ENROLL',
  }).lean();
  return Boolean(enrollInteraction);
};

export class ChatHttpError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'ChatHttpError';
  }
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

export interface ChatConversationDTO {
  _id: string;
  conversationType: 'DIRECT' | 'SUPPORT';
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

export interface ChatMessageDTO {
  _id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string;
  senderRole: UserRole;
  content: string;
  attachments: IAttachment[];
  courseContext: ChatCourseSummary | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface ChatContactDTO {
  contactType: 'SUPPORT' | 'DIRECT';
  userId?: string;
  fullName: string;
  email: string;
  avatarUrl: string;
  role: UserRole;
  subtitle: string;
  courseId?: string;
  courseTitle?: string;
}

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const SAFE_LOCAL_FILE_URL_REGEX = /^\/api\/v1\/chat\/files\/[a-zA-Z0-9._%-]+$/;
const SAFE_CLOUDINARY_PUBLIC_ID_REGEX = /^purrfect\/chat\/[a-zA-Z0-9/_-]+$/;

export const ALLOWED_CHAT_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_CHAT_FILE_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/zip',
  'application/x-zip-compressed',
]);

export const ALLOWED_CHAT_MIMES = new Set([
  ...ALLOWED_CHAT_IMAGE_MIMES,
  ...ALLOWED_CHAT_FILE_MIMES,
]);

export const isTrustedCloudinaryUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'res.cloudinary.com'
    ) {
      return false;
    }
    const configuredCloud = (
      process.env.CLOUDINARY_NAME ||
      process.env.CLOUDINARY_CLOUD_NAME ||
      ''
    ).trim();
    if (
      configuredCloud &&
      !parsed.pathname.startsWith(`/${configuredCloud}/`)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
};

const sanitizeAndValidateAttachments = (
  rawAttachments: unknown,
): IAttachment[] => {
  if (!Array.isArray(rawAttachments) || rawAttachments.length === 0) return [];
  if (rawAttachments.length > 3) {
    throw new ChatHttpError(400, 'Mỗi tin nhắn chỉ được đính kèm tối đa 3 tệp');
  }

  return rawAttachments.map((item) => {
    const att = item as Partial<IAttachment>;
    const url = typeof att?.url === 'string' ? att.url.trim() : '';
    const mimeType =
      typeof att?.mimeType === 'string'
        ? att.mimeType.trim().toLowerCase()
        : '';
    const fileName =
      typeof att?.fileName === 'string' && att.fileName.trim()
        ? att.fileName.trim().slice(0, 200)
        : 'attachment';
    const size = Number(att?.size);

    const isLocalUrl =
      SAFE_LOCAL_FILE_URL_REGEX.test(url) && !url.includes('..');
    const isCloudUrl = isTrustedCloudinaryUrl(url);
    if (!isLocalUrl && !isCloudUrl) {
      throw new ChatHttpError(400, 'Đường dẫn tệp đính kèm không hợp lệ');
    }

    if (!ALLOWED_CHAT_MIMES.has(mimeType)) {
      throw new ChatHttpError(400, 'Định dạng tệp đính kèm không được hỗ trợ');
    }

    if (!Number.isFinite(size) || size < 0 || size > 10 * 1024 * 1024) {
      throw new ChatHttpError(400, 'Kích thước tệp đính kèm không hợp lệ');
    }

    const expectedFileType = ALLOWED_CHAT_IMAGE_MIMES.has(mimeType)
      ? ('IMAGE' as const)
      : ('FILE' as const);

    let cloudinaryPublicId: string | undefined;
    let resourceType: string | undefined;
    if (isCloudUrl && typeof att?.cloudinaryPublicId === 'string') {
      const pid = att.cloudinaryPublicId.trim();
      if (!SAFE_CLOUDINARY_PUBLIC_ID_REGEX.test(pid)) {
        throw new ChatHttpError(400, 'Mã định danh Cloudinary không hợp lệ');
      }
      cloudinaryPublicId = pid;
      resourceType =
        att.resourceType === 'image' || att.resourceType === 'raw'
          ? att.resourceType
          : expectedFileType === 'IMAGE'
            ? 'image'
            : 'raw';
    }

    return {
      url,
      fileName,
      fileType: expectedFileType,
      mimeType,
      size,
      cloudinaryPublicId,
      resourceType,
    };
  });
};

export const isValidObjectIdString = (val: unknown): val is string =>
  typeof val === 'string' && OBJECT_ID_REGEX.test(val.trim());

const toUserSummary = (
  u: Partial<IUser> & { _id: unknown },
): ChatUserSummary => ({
  _id: String(u._id),
  fullName: u.fullName || u.email?.split('@')[0] || 'Người dùng Purrfect',
  email: u.email || '',
  avatarUrl: u.avatarUrl || '',
  role: (u.role || 'STUDENT') as UserRole,
  status: u.status,
});

const isActiveEnrolledBetween = async (
  studentId: string,
  instructorId: string,
): Promise<boolean> => {
  const instructorCourses = await Course.find({
    instructorId: new mongoose.Types.ObjectId(instructorId),
    isDeleted: false,
  })
    .select('_id')
    .lean();

  if (instructorCourses.length === 0) return false;
  const courseIds = instructorCourses.map((c) => c._id.toString());

  for (const cid of courseIds) {
    if (await hasValidCourseEnrollment(studentId, cid)) {
      return true;
    }
  }
  return false;
};

const validateCourseContext = async (
  courseId: string | undefined,
  expectedOwnerId?: string,
): Promise<mongoose.Types.ObjectId | null> => {
  if (!courseId) return null;
  if (!isValidObjectIdString(courseId)) {
    throw new ChatHttpError(400, 'Mã khóa học không hợp lệ');
  }
  const course = await Course.findOne({
    _id: new mongoose.Types.ObjectId(courseId),
    isDeleted: false,
  })
    .select('_id instructorId status')
    .lean();

  if (!course) {
    throw new ChatHttpError(404, 'Không tìm thấy khóa học liên quan');
  }
  if (
    expectedOwnerId &&
    course.instructorId &&
    course.instructorId.toString() !== expectedOwnerId
  ) {
    throw new ChatHttpError(
      400,
      'Khóa học không thuộc quyền giảng dạy của giảng viên này',
    );
  }
  return course._id as mongoose.Types.ObjectId;
};

export const assertConversationAccess = (
  conversation: IConversation,
  user: IUser,
): void => {
  if (user.status === 'BLOCKED') {
    throw new ChatHttpError(403, 'Tài khoản của bạn đang bị khóa');
  }

  if (conversation.conversationType === 'SUPPORT') {
    if (user.role === 'ADMIN') return;
    if (
      conversation.supportRequesterId &&
      conversation.supportRequesterId.toString() === user._id.toString()
    ) {
      return;
    }
    throw new ChatHttpError(
      403,
      'Bạn không có quyền truy cập hội thoại hỗ trợ này',
    );
  }

  const isParticipant = conversation.participants.some(
    (p) => p.toString() === user._id.toString(),
  );
  if (!isParticipant) {
    throw new ChatHttpError(
      403,
      'Bạn không phải thành viên của cuộc trò chuyện này',
    );
  }
};

const findOrCreateByKey = async (
  participantKey: string,
  createPayload: Partial<IConversation>,
  courseObjectId: mongoose.Types.ObjectId | null,
): Promise<IConversation> => {
  const existing = await Conversation.findOne({ participantKey });
  if (existing) {
    if (
      courseObjectId &&
      existing.courseId?.toString() !== courseObjectId.toString()
    ) {
      existing.courseId = courseObjectId;
      await existing.save();
    }
    return existing;
  }

  try {
    return await Conversation.create({
      ...createPayload,
      participantKey,
      courseId: courseObjectId,
    });
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code === 11000) {
      const retry = await Conversation.findOne({ participantKey });
      if (retry) return retry;
    }
    throw err;
  }
};

/**
 * Tạo mới hoặc mở lại hội thoại 1-1 / Hỗ trợ theo ma trận phân quyền Purrfect
 */
export const resolveOrCreateConversation = async (params: {
  currentUser: IUser;
  targetUserId?: string;
  targetType?: 'DIRECT' | 'SUPPORT';
  courseId?: string;
}): Promise<IConversation> => {
  const { currentUser, targetUserId, targetType, courseId } = params;

  if (currentUser.status === 'BLOCKED') {
    throw new ChatHttpError(403, 'Tài khoản của bạn đang bị khóa');
  }

  const currentIdStr = currentUser._id.toString();

  // Luồng 1: Người dùng mở kênh Hỗ trợ Admin (chưa truyền targetUserId)
  if (targetType === 'SUPPORT' && !targetUserId) {
    if (currentUser.role === 'ADMIN') {
      throw new ChatHttpError(
        400,
        'Vui lòng chọn học viên hoặc giảng viên để mở hội thoại hỗ trợ',
      );
    }
    const courseObjId = await validateCourseContext(courseId);
    return findOrCreateByKey(
      `support:${currentIdStr}`,
      {
        conversationType: 'SUPPORT',
        participants: [currentUser._id],
        supportRequesterId: currentUser._id,
        supportRequesterRole: currentUser.role as 'STUDENT' | 'INSTRUCTOR',
        lastMessageText: '',
        lastMessageAt: new Date(),
      },
      courseObjId,
    );
  }

  if (!targetUserId || !isValidObjectIdString(targetUserId)) {
    throw new ChatHttpError(400, 'ID người nhận không hợp lệ');
  }

  if (targetUserId === currentIdStr) {
    throw new ChatHttpError(400, 'Không thể tự nhắn tin với chính mình');
  }

  const targetUser = await User.findById(targetUserId);
  if (!targetUser) {
    throw new ChatHttpError(404, 'Không tìm thấy người dùng nhận tin nhắn');
  }

  // Luồng 2: Liên quan đến Admin -> quy về SUPPORT Shared Inbox (trừ ADMIN <-> ADMIN)
  if (currentUser.role === 'ADMIN' && targetUser.role !== 'ADMIN') {
    const courseObjId = await validateCourseContext(courseId);
    return findOrCreateByKey(
      `support:${targetUser._id.toString()}`,
      {
        conversationType: 'SUPPORT',
        participants: [targetUser._id],
        supportRequesterId: targetUser._id,
        supportRequesterRole: targetUser.role as 'STUDENT' | 'INSTRUCTOR',
        lastMessageText: '',
        lastMessageAt: new Date(),
      },
      courseObjId,
    );
  }

  if (currentUser.role !== 'ADMIN' && targetUser.role === 'ADMIN') {
    const courseObjId = await validateCourseContext(courseId);
    return findOrCreateByKey(
      `support:${currentIdStr}`,
      {
        conversationType: 'SUPPORT',
        participants: [currentUser._id],
        supportRequesterId: currentUser._id,
        supportRequesterRole: currentUser.role as 'STUDENT' | 'INSTRUCTOR',
        lastMessageText: '',
        lastMessageAt: new Date(),
      },
      courseObjId,
    );
  }

  // Luồng 3: ADMIN <-> ADMIN hoặc STUDENT <-> INSTRUCTOR ('DIRECT')
  const sortedIds = [currentIdStr, targetUser._id.toString()].sort((a, b) =>
    a.localeCompare(b),
  );
  const directKey = `direct:${sortedIds[0]}:${sortedIds[1]}`;

  if (currentUser.role === 'ADMIN' && targetUser.role === 'ADMIN') {
    const courseObjId = await validateCourseContext(courseId);
    return findOrCreateByKey(
      directKey,
      {
        conversationType: 'DIRECT',
        participants: sortedIds.map((id) => new mongoose.Types.ObjectId(id)),
        lastMessageText: '',
        lastMessageAt: new Date(),
      },
      courseObjId,
    );
  }

  // Chặn Student <-> Student và Instructor <-> Instructor
  if (currentUser.role === 'STUDENT' && targetUser.role === 'STUDENT') {
    throw new ChatHttpError(
      403,
      'Hệ thống chưa hỗ trợ nhắn tin riêng giữa các học viên',
    );
  }
  if (currentUser.role === 'INSTRUCTOR' && targetUser.role === 'INSTRUCTOR') {
    throw new ChatHttpError(
      403,
      'Hệ thống chưa hỗ trợ nhắn tin riêng giữa các giảng viên',
    );
  }

  // Nếu đã có hội thoại DIRECT từ trước -> cho phép mở lại
  const existingDirect = await Conversation.findOne({
    participantKey: directKey,
  });
  if (existingDirect) {
    const instructorIdStr =
      currentUser.role === 'INSTRUCTOR'
        ? currentIdStr
        : targetUser._id.toString();
    const courseObjId = await validateCourseContext(courseId, instructorIdStr);
    if (
      courseObjId &&
      existingDirect.courseId?.toString() !== courseObjId.toString()
    ) {
      existingDirect.courseId = courseObjId;
      await existingDirect.save();
    }
    return existingDirect;
  }

  // Tạo mới DIRECT giữa STUDENT và INSTRUCTOR
  if (currentUser.role === 'STUDENT' && targetUser.role === 'INSTRUCTOR') {
    let courseObjId: mongoose.Types.ObjectId | null = null;
    if (courseId) {
      courseObjId = await validateCourseContext(
        courseId,
        targetUser._id.toString(),
      );
      const course = await Course.findById(courseObjId).select('status').lean();
      if (course?.status !== 'PUBLISHED') {
        const enrolled = await hasValidCourseEnrollment(currentIdStr, courseId);
        if (!enrolled) {
          throw new ChatHttpError(
            403,
            'Bạn chỉ có thể nhắn giảng viên qua khóa học đang mở bán hoặc khóa học đã ghi danh',
          );
        }
      }
    } else {
      // Profile conversations have no specific course context.
      const published = await Course.exists({
        instructorId: targetUser._id,
        status: 'PUBLISHED',
        isDeleted: false,
      });
      if (
        !published &&
        !(await isActiveEnrolledBetween(
          currentIdStr,
          targetUser._id.toString(),
        ))
      ) {
        throw new ChatHttpError(
          403,
          'Vui lòng mở chat từ trang khóa học của giảng viên hoặc ghi danh trước khi nhắn tin',
        );
      }
    }

    return findOrCreateByKey(
      directKey,
      {
        conversationType: 'DIRECT',
        participants: sortedIds.map((id) => new mongoose.Types.ObjectId(id)),
        lastMessageText: '',
        lastMessageAt: new Date(),
      },
      courseObjId,
    );
  }

  if (currentUser.role === 'INSTRUCTOR' && targetUser.role === 'STUDENT') {
    const courseObjId = await validateCourseContext(courseId, currentIdStr);
    const hasEnrollment = courseObjId
      ? await hasValidCourseEnrollment(
          targetUser._id.toString(),
          courseObjId.toString(),
        )
      : await isActiveEnrolledBetween(targetUser._id.toString(), currentIdStr);

    if (!hasEnrollment) {
      throw new ChatHttpError(
        403,
        'Giảng viên chỉ có thể chủ động nhắn cho học viên đã ghi danh khóa học của mình',
      );
    }

    return findOrCreateByKey(
      directKey,
      {
        conversationType: 'DIRECT',
        participants: sortedIds.map((id) => new mongoose.Types.ObjectId(id)),
        lastMessageText: '',
        lastMessageAt: new Date(),
      },
      courseObjId,
    );
  }

  throw new ChatHttpError(403, 'Không được phép tạo cuộc trò chuyện này');
};

export const getUnreadForUserInConv = (
  conv: IConversation,
  user: IUser,
): number => {
  if (conv.conversationType === 'SUPPORT') {
    return user.role === 'ADMIN'
      ? conv.unreadByAdmin || 0
      : conv.unreadByRequester || 0;
  }
  const map = conv.unreadCounts;
  if (!map) return 0;
  if (map instanceof Map) {
    return map.get(user._id.toString()) || 0;
  }
  return (map as unknown as Record<string, number>)[user._id.toString()] || 0;
};

export const getUserTotalUnreadCount = async (user: IUser): Promise<number> => {
  const uid = user._id;
  if (user.role === 'ADMIN') {
    const convs = await Conversation.find({
      $or: [{ conversationType: 'SUPPORT' }, { participants: uid }],
    }).select('conversationType unreadByAdmin unreadCounts');
    return convs.reduce((sum, c) => sum + getUnreadForUserInConv(c, user), 0);
  }

  const convs = await Conversation.find({
    $or: [{ supportRequesterId: uid }, { participants: uid }],
  }).select('conversationType unreadByRequester unreadCounts');
  return convs.reduce((sum, c) => sum + getUnreadForUserInConv(c, user), 0);
};

export const formatConversationDTO = async (
  conv: IConversation,
  viewer: IUser,
): Promise<ChatConversationDTO> => {
  await conv.populate([
    { path: 'participants', select: 'fullName email avatarUrl role status' },
    {
      path: 'supportRequesterId',
      select: 'fullName email avatarUrl role status',
    },
    { path: 'assignedAdminId', select: 'fullName email avatarUrl role' },
    { path: 'courseId', select: 'title slug' },
  ]);

  let peer: ChatUserSummary;
  if (conv.conversationType === 'SUPPORT') {
    if (viewer.role === 'ADMIN') {
      const reqUser = conv.supportRequesterId as unknown as
        (Partial<IUser> & { _id: unknown }) | null;
      peer = reqUser
        ? toUserSummary(reqUser)
        : {
            _id: '',
            fullName: 'Người dùng',
            email: '',
            avatarUrl: '',
            role: conv.supportRequesterRole || 'STUDENT',
          };
    } else {
      const assigned = conv.assignedAdminId as unknown as
        (Partial<IUser> & { _id: unknown }) | null;
      peer = {
        _id: assigned ? String(assigned._id) : 'ADMIN_SUPPORT',
        fullName: 'Hỗ trợ Admin Purrfect',
        email: assigned?.email || 'support@purrfect.vn',
        avatarUrl: assigned?.avatarUrl || '',
        role: 'ADMIN',
      };
    }
  } else {
    const participants = (conv.participants || []) as unknown as Array<
      Partial<IUser> & { _id: unknown }
    >;
    const other =
      participants.find((p) => String(p._id) !== viewer._id.toString()) ||
      participants[0];
    peer = other
      ? toUserSummary(other)
      : {
          _id: '',
          fullName: 'Người dùng Purrfect',
          email: '',
          avatarUrl: '',
          role: 'STUDENT',
        };
  }

  const assignedObj = conv.assignedAdminId as unknown as
    (Partial<IUser> & { _id: unknown }) | null;
  const courseObj = conv.courseId as unknown as {
    _id?: unknown;
    title?: string;
    slug?: string;
  } | null;

  return {
    _id: conv._id.toString(),
    conversationType: conv.conversationType,
    participantKey: conv.participantKey,
    peer,
    assignedAdmin: assignedObj ? toUserSummary(assignedObj) : null,
    courseContext:
      courseObj && courseObj._id
        ? {
            _id: String(courseObj._id),
            title: courseObj.title || '',
            slug: courseObj.slug || '',
          }
        : null,
    unreadCount: getUnreadForUserInConv(conv, viewer),
    lastMessageText: conv.lastMessageText || '',
    lastMessageAt: (conv.lastMessageAt || conv.updatedAt).toISOString(),
    lastSenderId: conv.lastSenderId ? conv.lastSenderId.toString() : null,
    lastSenderRole: conv.lastSenderRole || null,
  };
};

export const listUserConversations = async (params: {
  user: IUser;
  filter?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: ChatConversationDTO[]; total: number }> => {
  const { user, filter = 'ALL', search = '', page = 1, limit = 30 } = params;
  const uid = user._id;

  const baseQuery: Record<string, unknown> =
    user.role === 'ADMIN'
      ? { $or: [{ conversationType: 'SUPPORT' }, { participants: uid }] }
      : { $or: [{ supportRequesterId: uid }, { participants: uid }] };

  const convs = await Conversation.find(baseQuery).sort({ lastMessageAt: -1 });
  const dtos = await Promise.all(
    convs.map((c) => formatConversationDTO(c, user)),
  );

  let filtered = dtos;
  if (filter === 'SUPPORT') {
    filtered = filtered.filter((c) => c.conversationType === 'SUPPORT');
  } else if (filter === 'DIRECT') {
    filtered = filtered.filter((c) => c.conversationType === 'DIRECT');
  } else if (
    filter === 'STUDENT' ||
    filter === 'INSTRUCTOR' ||
    filter === 'ADMIN'
  ) {
    filtered = filtered.filter((c) => c.peer.role === filter);
  } else if (filter === 'UNREAD') {
    filtered = filtered.filter((c) => c.unreadCount > 0);
  }

  if (search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter(
      (c) =>
        c.peer.fullName.toLowerCase().includes(q) ||
        c.peer.email.toLowerCase().includes(q) ||
        (c.courseContext?.title || '').toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q),
    );
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const start = (safePage - 1) * safeLimit;
  return {
    items: filtered.slice(start, start + safeLimit),
    total: filtered.length,
  };
};

const formatMessageDTO = (msg: IDirectMessage): ChatMessageDTO => {
  const senderObj = msg.senderId as unknown as
    (Partial<IUser> & { _id: unknown }) | mongoose.Types.ObjectId;
  const isPopulatedSender =
    typeof senderObj === 'object' && senderObj !== null && 'role' in senderObj;
  const senderIdStr = isPopulatedSender
    ? String((senderObj as { _id: unknown })._id)
    : String(msg.senderId);

  const courseObj = msg.courseId as unknown as {
    _id?: unknown;
    title?: string;
    slug?: string;
  } | null;

  return {
    _id: msg._id.toString(),
    conversationId: msg.conversationId.toString(),
    senderId: senderIdStr,
    senderName: isPopulatedSender
      ? (senderObj as Partial<IUser>).fullName ||
        (senderObj as Partial<IUser>).email?.split('@')[0] ||
        'Người dùng Purrfect'
      : 'Người dùng Purrfect',
    senderAvatarUrl: isPopulatedSender
      ? (senderObj as Partial<IUser>).avatarUrl || ''
      : '',
    senderRole: msg.senderRole,
    content: msg.content,
    attachments: msg.attachments || [],
    courseContext:
      courseObj && courseObj._id
        ? {
            _id: String(courseObj._id),
            title: courseObj.title || '',
            slug: courseObj.slug || '',
          }
        : null,
    isRead: msg.isRead,
    readAt: msg.readAt ? msg.readAt.toISOString() : null,
    createdAt: msg.createdAt.toISOString(),
  };
};

export const listConversationMessages = async (params: {
  conversationId: string;
  user: IUser;
  before?: string;
  limit?: number;
}): Promise<{ messages: ChatMessageDTO[]; hasMore: boolean }> => {
  const { conversationId, user, before, limit = 30 } = params;
  if (!isValidObjectIdString(conversationId)) {
    throw new ChatHttpError(400, 'ID cuộc trò chuyện không hợp lệ');
  }

  const conv = await Conversation.findById(conversationId);
  if (!conv) {
    throw new ChatHttpError(404, 'Không tìm thấy cuộc trò chuyện');
  }
  assertConversationAccess(conv, user);

  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const query: Record<string, unknown> = {
    conversationId: conv._id,
  };
  if (before && isValidObjectIdString(before)) {
    query._id = { $lt: new mongoose.Types.ObjectId(before) };
  }

  const rows = await DirectMessage.find(query)
    .sort({ createdAt: -1, _id: -1 })
    .limit(safeLimit + 1)
    .populate('senderId', 'fullName email avatarUrl role')
    .populate('courseId', 'title slug');

  const hasMore = rows.length > safeLimit;
  const sliced = hasMore ? rows.slice(0, safeLimit) : rows;
  sliced.reverse();

  return {
    messages: sliced.map(formatMessageDTO),
    hasMore,
  };
};

export const sendDirectMessage = async (params: {
  conversationId: string;
  senderId: string;
  content?: string;
  attachments?: IAttachment[];
  courseId?: string;
}): Promise<{
  message: ChatMessageDTO;
  conversation: IConversation;
  recipientIds: string[];
  isSupportFromRequester: boolean;
}> => {
  const {
    conversationId,
    senderId,
    content = '',
    attachments = [],
    courseId,
  } = params;

  if (!isValidObjectIdString(conversationId)) {
    throw new ChatHttpError(400, 'ID cuộc trò chuyện không hợp lệ');
  }
  if (!isValidObjectIdString(senderId)) {
    throw new ChatHttpError(401, 'Phiên đăng nhập không hợp lệ');
  }

  const [sender, conv] = await Promise.all([
    User.findById(senderId),
    Conversation.findById(conversationId),
  ]);

  if (!sender) {
    throw new ChatHttpError(401, 'Người dùng không tồn tại');
  }
  if (sender.status === 'BLOCKED') {
    throw new ChatHttpError(403, 'Tài khoản của bạn đã bị khóa');
  }
  if (!conv) {
    throw new ChatHttpError(404, 'Không tìm thấy cuộc trò chuyện');
  }

  assertConversationAccess(conv, sender);

  const cleanContent = typeof content === 'string' ? content.trim() : '';
  const cleanAttachments = sanitizeAndValidateAttachments(attachments);

  if (!cleanContent && cleanAttachments.length === 0) {
    throw new ChatHttpError(
      400,
      'Vui lòng nhập nội dung hoặc đính kèm ít nhất 1 tệp',
    );
  }
  if (cleanContent.length > 4000) {
    throw new ChatHttpError(400, 'Tin nhắn không được vượt quá 4000 ký tự');
  }

  let msgCourseObjId: mongoose.Types.ObjectId | null = null;
  if (courseId && isValidObjectIdString(courseId)) {
    msgCourseObjId = await validateCourseContext(courseId);
  }

  const created = await DirectMessage.create({
    conversationId: conv._id,
    senderId: sender._id,
    senderRole: sender.role,
    content: cleanContent,
    attachments: cleanAttachments,
    courseId: msgCourseObjId,
    isRead: false,
    readAt: null,
  });

  await created.populate([
    { path: 'senderId', select: 'fullName email avatarUrl role' },
    { path: 'courseId', select: 'title slug' },
  ]);

  const previewText =
    cleanContent ||
    (cleanAttachments[0]?.fileType === 'IMAGE'
      ? '[Hình ảnh]'
      : `[Tệp: ${cleanAttachments[0]?.fileName || 'đính kèm'}]`);

  const recipientIds: string[] = [];
  let isSupportFromRequester = false;

  const setFields: Record<string, unknown> = {
    lastMessageText: previewText.slice(0, 160),
    lastMessageAt: created.createdAt,
    lastSenderId: sender._id,
    lastSenderRole: sender.role,
  };
  const incFields: Record<string, number> = {};

  if (msgCourseObjId) {
    setFields.courseId = msgCourseObjId;
  }

  if (conv.conversationType === 'SUPPORT') {
    if (sender.role === 'ADMIN') {
      setFields.assignedAdminId = sender._id;
      setFields.unreadByAdmin = 0;
      incFields.unreadByRequester = 1;
      if (conv.supportRequesterId) {
        recipientIds.push(conv.supportRequesterId.toString());
      }
    } else {
      isSupportFromRequester = true;
      setFields.unreadByRequester = 0;
      incFields.unreadByAdmin = 1;
    }
  } else {
    for (const p of conv.participants) {
      const pid = p.toString();
      if (pid === sender._id.toString()) {
        setFields[`unreadCounts.${pid}`] = 0;
      } else {
        incFields[`unreadCounts.${pid}`] = 1;
        recipientIds.push(pid);
      }
    }
  }

  const updateQuery: Record<string, unknown> = { $set: setFields };
  if (Object.keys(incFields).length > 0) {
    updateQuery.$inc = incFields;
  }

  const updatedConv =
    (await Conversation.findByIdAndUpdate(conv._id, updateQuery, {
      new: true,
    })) || conv;

  return {
    message: formatMessageDTO(created),
    conversation: updatedConv,
    recipientIds,
    isSupportFromRequester,
  };
};

export const markConversationAsRead = async (params: {
  conversationId: string;
  user: IUser;
}): Promise<{
  conversation: IConversation;
  readAt: Date;
  updatedCount: number;
}> => {
  const { conversationId, user } = params;
  if (!isValidObjectIdString(conversationId)) {
    throw new ChatHttpError(400, 'ID cuộc trò chuyện không hợp lệ');
  }

  const conv = await Conversation.findById(conversationId);
  if (!conv) {
    throw new ChatHttpError(404, 'Không tìm thấy cuộc trò chuyện');
  }
  assertConversationAccess(conv, user);

  const readAt = new Date();
  const msgFilter: Record<string, unknown> = {
    conversationId: conv._id,
    isRead: false,
  };
  const convReset: Record<string, number> = {};

  if (conv.conversationType === 'SUPPORT') {
    if (user.role === 'ADMIN') {
      msgFilter.senderRole = { $ne: 'ADMIN' };
      convReset.unreadByAdmin = 0;
    } else {
      msgFilter.senderRole = 'ADMIN';
      convReset.unreadByRequester = 0;
    }
  } else {
    msgFilter.senderId = { $ne: user._id };
    convReset[`unreadCounts.${user._id.toString()}`] = 0;
  }

  const [updateRes, updatedConv] = await Promise.all([
    DirectMessage.updateMany(msgFilter, {
      $set: { isRead: true, readAt },
    }),
    Conversation.findByIdAndUpdate(
      conv._id,
      { $set: convReset },
      { new: true },
    ),
  ]);

  return {
    conversation: updatedConv || conv,
    readAt,
    updatedCount: updateRes.modifiedCount || 0,
  };
};

export const listChatContacts = async (params: {
  user: IUser;
  search?: string;
}): Promise<ChatContactDTO[]> => {
  const { user, search = '' } = params;
  const q = search.trim().toLowerCase();
  const contacts: ChatContactDTO[] = [];

  if (user.role === 'STUDENT' || user.role === 'INSTRUCTOR') {
    contacts.push({
      contactType: 'SUPPORT',
      fullName: 'Hỗ trợ Admin Purrfect',
      email: 'support@purrfect.vn',
      avatarUrl: '',
      role: 'ADMIN',
      subtitle: 'Giải đáp thanh toán, hoàn tiền, chứng chỉ & tài khoản',
    });
  }

  if (user.role === 'STUDENT') {
    const [paidOrders, enrolls] = await Promise.all([
      Order.find({ userId: user._id, status: 'PAID' })
        .select('courseId')
        .lean(),
      UserInteraction.find({ userId: user._id, actionType: 'ENROLL' })
        .select('courseId')
        .lean(),
    ]);
    const candidateCourseIds = Array.from(
      new Set([
        ...paidOrders.map((o) => o.courseId?.toString()).filter(Boolean),
        ...enrolls.map((e) => e.courseId?.toString()).filter(Boolean),
      ] as string[]),
    );
    const validCourseIds: string[] = [];
    for (const cid of candidateCourseIds) {
      if (await hasValidCourseEnrollment(user._id.toString(), cid)) {
        validCourseIds.push(cid);
      }
    }
    if (validCourseIds.length > 0) {
      const courses = await Course.find({
        _id: { $in: validCourseIds },
        isDeleted: false,
        instructorId: { $ne: null },
      })
        .select('title instructorId')
        .populate('instructorId', 'fullName email avatarUrl role status')
        .lean();

      const seenInst = new Set<string>();
      for (const c of courses) {
        const inst = c.instructorId as unknown as
          (Partial<IUser> & { _id: unknown }) | null;
        if (!inst || inst.role !== 'INSTRUCTOR') continue;
        const instId = String(inst._id);
        if (seenInst.has(instId)) continue;
        seenInst.add(instId);
        contacts.push({
          contactType: 'DIRECT',
          userId: instId,
          fullName: inst.fullName || inst.email || 'Giảng viên',
          email: inst.email || '',
          avatarUrl: inst.avatarUrl || '',
          role: 'INSTRUCTOR',
          subtitle: `Giảng viên khóa: ${c.title}`,
          courseId: c._id.toString(),
          courseTitle: c.title,
        });
      }
    }
  } else if (user.role === 'INSTRUCTOR') {
    const myCourses = await Course.find({
      instructorId: user._id,
      isDeleted: false,
    })
      .select('_id title')
      .lean();
    const myCourseIds = myCourses.map((c) => c._id);
    const courseTitleMap = new Map(
      myCourses.map((c) => [c._id.toString(), c.title]),
    );

    if (myCourseIds.length > 0) {
      const [orders, enrolls] = await Promise.all([
        Order.find({ courseId: { $in: myCourseIds }, status: 'PAID' })
          .select('userId courseId')
          .populate('userId', 'fullName email avatarUrl role status')
          .lean(),
        UserInteraction.find({
          courseId: { $in: myCourseIds },
          actionType: 'ENROLL',
        })
          .select('userId courseId')
          .populate('userId', 'fullName email avatarUrl role status')
          .lean(),
      ]);

      const seenStudents = new Set<string>();
      for (const rec of [...orders, ...enrolls]) {
        const stu = rec.userId as unknown as
          (Partial<IUser> & { _id: unknown }) | null;
        if (!stu || stu.role !== 'STUDENT' || !rec.courseId) continue;
        const stuId = String(stu._id);
        if (seenStudents.has(stuId)) continue;
        const cid = rec.courseId.toString();
        if (!(await hasValidCourseEnrollment(stuId, cid))) continue;
        seenStudents.add(stuId);
        contacts.push({
          contactType: 'DIRECT',
          userId: stuId,
          fullName: stu.fullName || stu.email || 'Học viên',
          email: stu.email || '',
          avatarUrl: stu.avatarUrl || '',
          role: 'STUDENT',
          subtitle: `Học viên khóa: ${courseTitleMap.get(cid) || ''}`,
          courseId: cid,
          courseTitle: courseTitleMap.get(cid),
        });
      }
    }
  } else if (user.role === 'ADMIN') {
    const users = await User.find({
      _id: { $ne: user._id },
      role: { $in: ['STUDENT', 'INSTRUCTOR'] },
    })
      .select('fullName email avatarUrl role status')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    for (const u of users) {
      contacts.push({
        contactType: 'SUPPORT',
        userId: u._id.toString(),
        fullName: u.fullName || u.email,
        email: u.email,
        avatarUrl: u.avatarUrl || '',
        role: u.role,
        subtitle:
          u.role === 'INSTRUCTOR' ? 'Giảng viên Purrfect' : 'Học viên Purrfect',
      });
    }
  }

  if (!q) return contacts;
  return contacts.filter(
    (c) =>
      c.fullName.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.subtitle.toLowerCase().includes(q),
  );
};

export async function findAccessibleAttachment(
  messageId: string,
  index: number,
  actor: IUser,
) {
  const msg = await DirectMessage.findById(messageId);
  if (!msg || !msg.attachments || !msg.attachments[index]) {
    throw new ChatHttpError(404, 'Không tìm thấy tệp đính kèm');
  }

  const conv = await Conversation.findById(msg.conversationId);
  if (!conv) {
    throw new ChatHttpError(404, 'Không tìm thấy cuộc trò chuyện');
  }
  assertConversationAccess(conv, actor);

  return msg.attachments[index];
}

export async function findAccessibleLocalAttachment(
  safeFileName: string,
  actor: IUser,
) {
  const encodedUrl = `/api/v1/chat/files/${encodeURIComponent(safeFileName)}`;
  const rawUrl = `/api/v1/chat/files/${safeFileName}`;
  const owningMsg = await DirectMessage.findOne({
    'attachments.url': { $in: [encodedUrl, rawUrl] },
  });
  if (!owningMsg) {
    throw new ChatHttpError(404, 'Không tìm thấy tin nhắn chứa tệp này');
  }
  const conv = await Conversation.findById(owningMsg.conversationId);
  if (!conv) {
    throw new ChatHttpError(404, 'Không tìm thấy cuộc trò chuyện');
  }
  assertConversationAccess(conv, actor);

  return owningMsg.attachments.find(
    (a) => a.url === encodedUrl || a.url === rawUrl,
  );
}
