import http from 'http';
import jwt from 'jsonwebtoken';
import { Server, Socket } from 'socket.io';
import { User, IUser } from '../models/User';
import { Conversation, IConversation } from '../models/Conversation';
import { IAttachment } from '../models/DirectMessage';
import {
  assertConversationAccess,
  ChatHttpError,
  ChatMessageDTO,
  getUnreadForUserInConv,
  getUserTotalUnreadCount,
  isValidObjectIdString,
  markConversationAsRead,
  sendDirectMessage,
} from '../services/chatService';

interface AuthenticatedSocket extends Socket {
  data: {
    user?: IUser;
  };
}

let ioInstance: Server | null = null;

export const getChatIo = (): Server | null => ioInstance;

const parseCookiesHeader = (cookieHeader?: string): Record<string, string> => {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const item of cookieHeader.split(';')) {
    const idx = item.indexOf('=');
    if (idx !== -1) {
      const key = item.substring(0, idx).trim();
      const val = decodeURIComponent(item.substring(idx + 1).trim());
      cookies[key] = val;
    }
  }
  return cookies;
};

const extractSocketToken = (socket: Socket): string | null => {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.trim();
  }
  const authHeader = socket.handshake.headers?.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookiesHeader(socket.handshake.headers?.cookie);
  return cookies.accessToken || cookies.purr_access_token || null;
};

export const emitNewMessageEvent = async (params: {
  conversation: IConversation;
  message: ChatMessageDTO;
  recipientIds: string[];
  isSupportFromRequester: boolean;
  senderId: string;
}): Promise<void> => {
  if (!ioInstance) return;
  const {
    conversation,
    message,
    recipientIds,
    isSupportFromRequester,
    senderId,
  } = params;

  const convId = conversation._id.toString();
  const payload = {
    conversationId: convId,
    message,
  };

  // Dùng 1 lệnh chain .to(...).emit(...) để Socket.IO tự loại trùng nếu 1 socket ở nhiều room
  let emitter = ioInstance.to(`conv:${convId}`).to(`user:${senderId}`);
  if (conversation.conversationType === 'SUPPORT' || isSupportFromRequester) {
    emitter = emitter.to('admins:support');
  }
  for (const rid of recipientIds) {
    emitter = emitter.to(`user:${rid}`);
  }
  emitter.emit('chat:message:new', payload);

  // Cập nhật badge chưa đọc cho người gửi (đa tab) và người nhận
  const senderUser = await User.findById(senderId);
  if (senderUser) {
    const senderTotal = await getUserTotalUnreadCount(senderUser);
    ioInstance.to(`user:${senderId}`).emit('chat:unread:update', {
      conversationId: convId,
      unreadCount: 0,
      totalUnreadCount: senderTotal,
    });
  }

  if (conversation.conversationType === 'SUPPORT' || isSupportFromRequester) {
    ioInstance.to('admins:support').emit('chat:admin-unread:refresh', {
      conversationId: convId,
      unreadCount: conversation.unreadByAdmin || 0,
    });
  }

  for (const rid of recipientIds) {
    const recipient = await User.findById(rid);
    if (recipient) {
      const total = await getUserTotalUnreadCount(recipient);
      ioInstance.to(`user:${rid}`).emit('chat:unread:update', {
        conversationId: convId,
        unreadCount: getUnreadForUserInConv(conversation, recipient),
        totalUnreadCount: total,
      });
    }
  }
};

export const emitMessagesReadEvent = async (params: {
  conversation: IConversation;
  reader: IUser;
  readAt: Date;
}): Promise<void> => {
  if (!ioInstance) return;
  const { conversation, reader, readAt } = params;
  const convId = conversation._id.toString();

  ioInstance.to(`conv:${convId}`).emit('chat:messages:read', {
    conversationId: convId,
    readerId: reader._id.toString(),
    readerRole: reader.role,
    readAt: readAt.toISOString(),
  });

  const readerTotal = await getUserTotalUnreadCount(reader);
  ioInstance.to(`user:${reader._id.toString()}`).emit('chat:unread:update', {
    conversationId: convId,
    unreadCount: 0,
    totalUnreadCount: readerTotal,
  });

  if (conversation.conversationType === 'SUPPORT' && reader.role === 'ADMIN') {
    ioInstance.to('admins:support').emit('chat:admin-unread:refresh', {
      conversationId: convId,
      unreadCount: 0,
    });
  }
};

export const initChatSocket = (httpServer: http.Server): Server => {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const allowed = [
          process.env.CLIENT_URL || 'http://localhost:5173',
          'http://localhost:5173',
          'http://127.0.0.1:5173',
        ];
        if (
          allowed.includes(origin) ||
          origin.endsWith('.vercel.app') ||
          process.env.NODE_ENV !== 'production'
        ) {
          return callback(null, true);
        }
        return callback(null, true);
      },
      credentials: true,
    },
  });

  io.use(async (socket: AuthenticatedSocket, next) => {
    try {
      const token = extractSocketToken(socket);
      if (!token) {
        return next(new Error('Thiếu token xác thực Socket'));
      }
      const secret =
        process.env.JWT_SECRET || 'purrfect_secret_key_learnova_2026';
      const decoded = jwt.verify(token, secret) as { id?: string };
      if (!decoded?.id || !isValidObjectIdString(decoded.id)) {
        return next(new Error('Token không hợp lệ'));
      }

      const user = await User.findById(decoded.id);
      if (!user) {
        return next(new Error('Người dùng không tồn tại'));
      }
      if (user.status === 'BLOCKED') {
        return next(new Error('Tài khoản của bạn đã bị khóa'));
      }

      socket.data.user = user;
      return next();
    } catch {
      return next(new Error('Phiên kết nối không hợp lệ hoặc đã hết hạn'));
    }
  });

  io.on('connection', (socket: AuthenticatedSocket) => {
    const user = socket.data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    const userIdStr = user._id.toString();
    socket.join(`user:${userIdStr}`);
    if (user.role === 'ADMIN') {
      socket.join('admins:support');
    }

    socket.on(
      'chat:conversation:join',
      async (
        payload: { conversationId?: string },
        ack?: (res: { success: boolean; message?: string }) => void,
      ) => {
        try {
          const convId = payload?.conversationId;
          if (!isValidObjectIdString(convId)) {
            ack?.({ success: false, message: 'ID hội thoại không hợp lệ' });
            return;
          }
          const freshUser = await User.findById(userIdStr);
          if (!freshUser || freshUser.status === 'BLOCKED') {
            ack?.({ success: false, message: 'Tài khoản của bạn đã bị khóa' });
            socket.disconnect(true);
            return;
          }
          if (freshUser.role !== 'ADMIN') {
            await socket.leave('admins:support');
          }
          socket.data.user = freshUser;

          const conv = await Conversation.findById(convId);
          if (!conv) {
            ack?.({ success: false, message: 'Không tìm thấy hội thoại' });
            return;
          }
          assertConversationAccess(conv, freshUser);
          await socket.join(`conv:${convId}`);
          ack?.({ success: true });
        } catch (err: unknown) {
          const msg =
            err instanceof ChatHttpError
              ? err.message
              : 'Không thể tham gia phòng chat';
          ack?.({ success: false, message: msg });
        }
      },
    );

    socket.on(
      'chat:conversation:leave',
      async (payload: { conversationId?: string }) => {
        if (isValidObjectIdString(payload?.conversationId)) {
          await socket.leave(`conv:${payload.conversationId}`);
        }
      },
    );

    socket.on(
      'chat:message:send',
      async (
        payload: {
          conversationId?: string;
          content?: string;
          attachments?: IAttachment[];
          courseId?: string;
        },
        ack?: (res: {
          success: boolean;
          data?: ChatMessageDTO;
          message?: string;
        }) => void,
      ) => {
        try {
          const result = await sendDirectMessage({
            conversationId: payload?.conversationId || '',
            senderId: userIdStr,
            content: payload?.content,
            attachments: payload?.attachments,
            courseId: payload?.courseId,
          });

          await emitNewMessageEvent({
            conversation: result.conversation,
            message: result.message,
            recipientIds: result.recipientIds,
            isSupportFromRequester: result.isSupportFromRequester,
            senderId: userIdStr,
          });

          ack?.({ success: true, data: result.message });
        } catch (err: unknown) {
          const msg =
            err instanceof ChatHttpError
              ? err.message
              : 'Không thể gửi tin nhắn';
          ack?.({ success: false, message: msg });
        }
      },
    );

    socket.on(
      'chat:conversation:read',
      async (payload: { conversationId?: string }) => {
        try {
          if (!isValidObjectIdString(payload?.conversationId)) return;
          const freshUser = await User.findById(userIdStr);
          if (!freshUser) return;
          const res = await markConversationAsRead({
            conversationId: payload.conversationId,
            user: freshUser,
          });
          await emitMessagesReadEvent({
            conversation: res.conversation,
            reader: freshUser,
            readAt: res.readAt,
          });
        } catch {
          // Bỏ qua lỗi đọc ngầm qua socket
        }
      },
    );

    socket.on(
      'chat:typing',
      (payload: { conversationId?: string; isTyping?: boolean }) => {
        if (!isValidObjectIdString(payload?.conversationId)) return;
        const room = `conv:${payload.conversationId}`;
        if (!socket.rooms.has(room)) return;
        socket.to(room).emit('chat:typing', {
          conversationId: payload.conversationId,
          userId: userIdStr,
          fullName: user.fullName || user.email,
          isTyping: Boolean(payload.isTyping),
        });
      },
    );
  });

  ioInstance = io;
  return io;
};
