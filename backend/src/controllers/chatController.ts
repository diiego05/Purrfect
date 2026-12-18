import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Response } from 'express';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import cloudinary from '../config/cloudinary';
import { AuthRequest } from '../middlewares/auth';
import { Conversation } from '../models/Conversation';
import { DirectMessage } from '../models/DirectMessage';
import {
  ALLOWED_CHAT_IMAGE_MIMES,
  ALLOWED_CHAT_MIMES,
  assertConversationAccess,
  ChatHttpError,
  formatConversationDTO,
  getUserTotalUnreadCount,
  isTrustedCloudinaryUrl,
  isValidObjectIdString,
  listChatContacts,
  listConversationMessages,
  listUserConversations,
  markConversationAsRead,
  resolveOrCreateConversation,
  sendDirectMessage,
} from '../services/chatService';
import {
  emitMessagesReadEvent,
  emitNewMessageEvent,
} from '../socket/chatSocket';

// Lưu tệp chat riêng tư ngoài thư mục static /uploads để không bị truy cập ẩn danh
const CHAT_UPLOAD_DIR = path.join(__dirname, '../../private_uploads/chat');

const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
const ALLOWED_FILE_EXTENSIONS = new Set(['pdf', 'txt', 'doc', 'docx', 'zip']);

export const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0, parts: 2 },
});

const isChatFilename = (name: unknown): name is string =>
  typeof name === 'string' &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-[a-zA-Z0-9._-]{1,218}$/.test(
    name,
  );

const sendLocalFile = (res: Response, name: string) => {
  res.sendFile(name, { root: CHAT_UPLOAD_DIR, dotfiles: 'deny' }, (err) => {
    if (!err) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.removeHeader('Content-Disposition');
    res.removeHeader('Content-Type');
    res.status(404).json({ success: false, message: 'Không tìm thấy tệp' });
  });
};

const handleControllerError = (
  res: Response,
  err: unknown,
  fallbackMessage: string,
): void => {
  if (err instanceof ChatHttpError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
    return;
  }
  console.error('[ChatController]', fallbackMessage, err);
  res.status(500).json({
    success: false,
    message: fallbackMessage,
  });
};

const isCloudinaryConfigured = (): boolean =>
  Boolean(
    (process.env.CLOUDINARY_NAME || process.env.CLOUDINARY_CLOUD_NAME) &&
    (process.env.CLOUDINARY_KEY || process.env.CLOUDINARY_API_KEY) &&
    (process.env.CLOUDINARY_SECRET || process.env.CLOUDINARY_API_SECRET),
  );

/**
 * GET /api/v1/chat/socket-token
 * Cấp JWT ngắn hạn (5 phút) phục vụ kết nối Socket.IO đa origin (Vercel -> Render)
 */
export const getSocketToken = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    return;
  }
  const secret = process.env.JWT_SECRET || 'purrfect_secret_key_learnova_2026';
  const token = jwt.sign(
    {
      id: req.user._id.toString(),
      email: req.user.email,
      role: req.user.role,
      purpose: 'chat_socket',
    },
    secret,
    { expiresIn: '5m' },
  );
  res.json({ success: true, token });
};

/**
 * GET /api/v1/chat/unread-count
 */
export const getUnreadCount = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const unreadCount = await getUserTotalUnreadCount(req.user);
    res.json({ success: true, unreadCount });
  } catch (err) {
    handleControllerError(res, err, 'Không thể tải số tin nhắn chưa đọc');
  }
};

/**
 * GET /api/v1/chat/contacts
 */
export const getContacts = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const search = String(req.query.search || '');
    const data = await listChatContacts({ user: req.user, search });
    res.json({ success: true, data });
  } catch (err) {
    handleControllerError(res, err, 'Không thể tải danh bạ liên hệ');
  }
};

/**
 * GET /api/v1/chat/conversations
 */
export const getConversations = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const result = await listUserConversations({
      user: req.user,
      filter: String(req.query.filter || 'ALL'),
      search: String(req.query.search || ''),
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 30),
    });
    res.json({ success: true, data: result.items, total: result.total });
  } catch (err) {
    handleControllerError(res, err, 'Không thể tải danh sách cuộc trò chuyện');
  }
};

/**
 * POST /api/v1/chat/conversations
 */
export const createOrOpenConversation = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const { targetUserId, targetType, courseId } = req.body as {
      targetUserId?: string;
      targetType?: 'DIRECT' | 'SUPPORT';
      courseId?: string;
    };
    const conv = await resolveOrCreateConversation({
      currentUser: req.user,
      targetUserId,
      targetType,
      courseId,
    });
    const dto = await formatConversationDTO(conv, req.user);
    res.json({ success: true, data: dto });
  } catch (err) {
    handleControllerError(res, err, 'Không thể mở cuộc trò chuyện');
  }
};

/**
 * GET /api/v1/chat/conversations/:id/messages
 */
export const getMessages = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const result = await listConversationMessages({
      conversationId: String(req.params.id || ''),
      user: req.user,
      before: req.query.before ? String(req.query.before) : undefined,
      limit: Number(req.query.limit || 30),
    });
    res.json({
      success: true,
      data: result.messages,
      hasMore: result.hasMore,
    });
  } catch (err) {
    handleControllerError(res, err, 'Không thể tải lịch sử tin nhắn');
  }
};

/**
 * POST /api/v1/chat/conversations/:id/messages
 */
export const postMessage = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const { content, attachments, courseId } = req.body as {
      content?: string;
      attachments?: Array<{
        url: string;
        fileName: string;
        fileType: 'IMAGE' | 'FILE';
        mimeType: string;
        size: number;
        cloudinaryPublicId?: string;
        resourceType?: string;
      }>;
      courseId?: string;
    };

    const result = await sendDirectMessage({
      conversationId: String(req.params.id || ''),
      senderId: req.user._id.toString(),
      content,
      attachments,
      courseId,
    });

    await emitNewMessageEvent({
      conversation: result.conversation,
      message: result.message,
      recipientIds: result.recipientIds,
      isSupportFromRequester: result.isSupportFromRequester,
      senderId: req.user._id.toString(),
    });

    res.status(201).json({ success: true, data: result.message });
  } catch (err) {
    handleControllerError(res, err, 'Không thể gửi tin nhắn');
  }
};

/**
 * PATCH /api/v1/chat/conversations/:id/read
 */
export const markAsRead = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const result = await markConversationAsRead({
      conversationId: String(req.params.id || ''),
      user: req.user,
    });

    await emitMessagesReadEvent({
      conversation: result.conversation,
      reader: req.user,
      readAt: result.readAt,
    });

    res.json({
      success: true,
      updatedCount: result.updatedCount,
      readAt: result.readAt.toISOString(),
    });
  } catch (err) {
    handleControllerError(res, err, 'Không thể đánh dấu đã đọc');
  }
};

/**
 * POST /api/v1/chat/upload
 */
export const uploadChatAttachment = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const file = req.file;
    if (!file) {
      res
        .status(400)
        .json({ success: false, message: 'Vui lòng chọn tệp cần tải lên' });
      return;
    }

    const originalName = file.originalname || 'attachment';
    const ext = originalName.split('.').pop()?.toLowerCase() || '';
    const mime = (file.mimetype || '').toLowerCase();
    const isValidImage =
      ALLOWED_CHAT_IMAGE_MIMES.has(mime) && ALLOWED_IMAGE_EXTENSIONS.has(ext);
    const isValidFile =
      ALLOWED_CHAT_MIMES.has(mime) &&
      !ALLOWED_CHAT_IMAGE_MIMES.has(mime) &&
      ALLOWED_FILE_EXTENSIONS.has(ext);
    if (!isValidImage && !isValidFile) {
      res.status(400).json({
        success: false,
        message:
          'Định dạng tệp không hợp lệ hoặc không khớp đuôi tệp. Chỉ chấp nhận ảnh (jpg, png, webp, gif) và tài liệu (pdf, doc, docx, txt, zip).',
      });
      return;
    }

    const isImage = isValidImage;
    const fileType = isImage ? ('IMAGE' as const) : ('FILE' as const);

    if (isCloudinaryConfigured()) {
      const resourceType = isImage ? 'image' : 'raw';
      const uploaded = await new Promise<{
        secure_url: string;
        public_id: string;
        resource_type: string;
      }>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder: 'purrfect/chat',
            resource_type: resourceType,
          },
          (err, result) => {
            if (err || !result) {
              reject(err || new Error('Cloudinary upload failed'));
              return;
            }
            resolve(result);
          },
        );
        stream.end(file.buffer);
      });

      res.json({
        success: true,
        data: {
          url: uploaded.secure_url,
          fileName: originalName,
          fileType,
          mimeType: file.mimetype,
          size: file.size,
          cloudinaryPublicId: uploaded.public_id,
          resourceType: uploaded.resource_type,
        },
      });
      return;
    }

    // Fallback lưu tệp cục bộ khi môi trường local chưa cấu hình Cloudinary
    await fs.promises.mkdir(CHAT_UPLOAD_DIR, { recursive: true });
    const safeBase = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const diskName = `${crypto.randomUUID()}-${safeBase}`;
    await fs.promises.writeFile(
      path.join(CHAT_UPLOAD_DIR, diskName),
      file.buffer,
    );

    res.json({
      success: true,
      data: {
        url: `/api/v1/chat/files/${encodeURIComponent(diskName)}`,
        fileName: originalName,
        fileType,
        mimeType: file.mimetype,
        size: file.size,
      },
    });
  } catch (err) {
    handleControllerError(res, err, 'Không thể tải tệp đính kèm lên');
  }
};

/**
 * GET /api/v1/chat/attachment?messageId=...&index=0&download=true|false
 * Kiểm tra quyền thành viên hội thoại trước khi trả về/stream tệp đính kèm
 */
export const getChatAttachment = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const messageId = String(req.query.messageId || '');
    const index = Number(req.query.index ?? 0);
    const download = String(req.query.download || '') === 'true';

    if (!isValidObjectIdString(messageId) || Number.isNaN(index) || index < 0) {
      res
        .status(400)
        .json({ success: false, message: 'Tham số tệp đính kèm không hợp lệ' });
      return;
    }

    const msg = await DirectMessage.findById(messageId);
    if (!msg || !msg.attachments || !msg.attachments[index]) {
      res
        .status(404)
        .json({ success: false, message: 'Không tìm thấy tệp đính kèm' });
      return;
    }

    const conv = await Conversation.findById(msg.conversationId);
    if (!conv) {
      res
        .status(404)
        .json({ success: false, message: 'Không tìm thấy cuộc trò chuyện' });
      return;
    }
    assertConversationAccess(conv, req.user);

    const attachment = msg.attachments[index];
    const safeMime = ALLOWED_CHAT_MIMES.has(
      (attachment.mimeType || '').toLowerCase(),
    )
      ? attachment.mimeType.toLowerCase()
      : 'application/octet-stream';
    const allowInline = !download && ALLOWED_CHAT_IMAGE_MIMES.has(safeMime);
    const disposition = allowInline ? 'inline' : 'attachment';

    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (attachment.url.startsWith('/api/v1/chat/files/')) {
      const encodedName = attachment.url.replace('/api/v1/chat/files/', '');
      const safeFileName = encodedName;
      if (!isChatFilename(safeFileName)) {
        res
          .status(404)
          .json({ success: false, message: 'Tệp cục bộ không còn tồn tại' });
        return;
      }
      res.setHeader('Content-Type', safeMime);
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
      );
      sendLocalFile(res, safeFileName);
      return;
    }

    if (!isTrustedCloudinaryUrl(attachment.url)) {
      res
        .status(400)
        .json({ success: false, message: 'Nguồn tệp đính kèm không hợp lệ' });
      return;
    }

    if (attachment.cloudinaryPublicId && isCloudinaryConfigured()) {
      const ext = attachment.fileName.split('.').pop()?.toLowerCase() || '';
      const signedUrl = cloudinary.utils.private_download_url(
        attachment.cloudinaryPublicId,
        ext,
        {
          resource_type: attachment.resourceType === 'image' ? 'image' : 'raw',
          type: 'upload',
          attachment: !allowInline,
        },
      );
      const upstream = await fetch(signedUrl);
      if (upstream.ok) {
        res.setHeader('Content-Type', safeMime);
        res.setHeader(
          'Content-Disposition',
          `${disposition}; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
        );
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.send(buf);
        return;
      }
    }

    const upstream = await fetch(attachment.url);
    if (!upstream.ok) {
      res
        .status(502)
        .json({ success: false, message: 'Không thể tải tệp từ lưu trữ' });
      return;
    }
    res.setHeader('Content-Type', safeMime);
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
    );
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    handleControllerError(res, err, 'Không thể truy xuất tệp đính kèm');
  }
};

/**
 * GET /api/v1/chat/files/:fileName
 * Trả tệp fallback lưu tại backend/private_uploads/chat sau khi xác thực quyền thành viên hội thoại
 */
export const serveLocalChatFile = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
      return;
    }
    const safeFileName = req.params.fileName;
    if (!isChatFilename(safeFileName)) {
      res.status(404).json({ success: false, message: 'Không tìm thấy tệp' });
      return;
    }

    const encodedUrl = `/api/v1/chat/files/${encodeURIComponent(safeFileName)}`;
    const rawUrl = `/api/v1/chat/files/${safeFileName}`;
    const owningMsg = await DirectMessage.findOne({
      'attachments.url': { $in: [encodedUrl, rawUrl] },
    });
    if (!owningMsg) {
      res.status(404).json({
        success: false,
        message: 'Không tìm thấy tin nhắn chứa tệp này',
      });
      return;
    }
    const conv = await Conversation.findById(owningMsg.conversationId);
    if (!conv) {
      res
        .status(404)
        .json({ success: false, message: 'Không tìm thấy cuộc trò chuyện' });
      return;
    }
    assertConversationAccess(conv, req.user);

    const matchedAtt = owningMsg.attachments.find(
      (a) => a.url === encodedUrl || a.url === rawUrl,
    );
    const safeMime =
      matchedAtt && ALLOWED_CHAT_MIMES.has(matchedAtt.mimeType.toLowerCase())
        ? matchedAtt.mimeType.toLowerCase()
        : 'application/octet-stream';
    const disposition = ALLOWED_CHAT_IMAGE_MIMES.has(safeMime)
      ? 'inline'
      : 'attachment';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', safeMime);
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename*=UTF-8''${encodeURIComponent(matchedAtt?.fileName || safeFileName)}`,
    );
    sendLocalFile(res, safeFileName);
  } catch (err) {
    handleControllerError(res, err, 'Không thể đọc tệp đính kèm');
  }
};
