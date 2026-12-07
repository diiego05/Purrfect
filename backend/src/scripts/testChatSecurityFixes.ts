import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import http from 'http';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { io as clientIo, Socket } from 'socket.io-client';
import { connectDB } from '../config/db';
import { User } from '../models/User';
import { Course } from '../models/Course';
import { Conversation } from '../models/Conversation';
import { DirectMessage } from '../models/DirectMessage';
import chatRoutes from '../routes/chatRoutes';
import { initChatSocket } from '../socket/chatSocket';
import {
  ChatHttpError,
  markConversationAsRead,
  resolveOrCreateConversation,
  sendDirectMessage,
} from '../services/chatService';

const signToken = (user: {
  _id: mongoose.Types.ObjectId;
  email: string;
  role: string;
}) => {
  const secret =
    process.env.JWT_SECRET || 'purrfect_secret_key_learnova_2026';
  return jwt.sign(
    { id: user._id.toString(), email: user.email, role: user.role },
    secret,
    { expiresIn: '1h' },
  );
};

async function run() {
  await connectDB();
  await Conversation.init();

  const app = express();
  app.use(express.json());
  app.use('/api/v1/chat', chatRoutes);
  const httpServer = http.createServer(app);
  const ioServer = initChatSocket(httpServer);

  await new Promise<void>((resolve) =>
    httpServer.listen(0, '127.0.0.1', resolve),
  );
  const addr = httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const suffix = Date.now();
  const createdUserIds: mongoose.Types.ObjectId[] = [];
  const createdCourseIds: mongoose.Types.ObjectId[] = [];
  const createdConvIds: mongoose.Types.ObjectId[] = [];
  const sockets: Socket[] = [];

  try {
    const [student, outsider, instructor, admin1, admin2] = await Promise.all([
      User.create({
        email: `sec_stu_${suffix}@test.local`,
        fullName: 'Sec Student',
        role: 'STUDENT',
        status: 'ACTIVE',
      }),
      User.create({
        email: `sec_out_${suffix}@test.local`,
        fullName: 'Sec Outsider',
        role: 'STUDENT',
        status: 'ACTIVE',
      }),
      User.create({
        email: `sec_inst_${suffix}@test.local`,
        fullName: 'Sec Instructor',
        role: 'INSTRUCTOR',
        status: 'ACTIVE',
      }),
      User.create({
        email: `sec_adm1_${suffix}@test.local`,
        fullName: 'Sec Admin 1',
        role: 'ADMIN',
        status: 'ACTIVE',
      }),
      User.create({
        email: `sec_adm2_${suffix}@test.local`,
        fullName: 'Sec Admin 2',
        role: 'ADMIN',
        status: 'ACTIVE',
      }),
    ]);
    createdUserIds.push(
      student._id,
      outsider._id,
      instructor._id,
      admin1._id,
      admin2._id,
    );

    const course = await Course.create({
      title: `Sec Course ${suffix}`,
      slug: `sec-course-${suffix}`,
      instructorId: instructor._id,
      status: 'PUBLISHED',
      price: 0,
      thumbnailUrl: 'https://placehold.co/600x400',
    });
    createdCourseIds.push(course._id);

    const directConv = await resolveOrCreateConversation({
      currentUser: student,
      targetUserId: instructor._id.toString(),
      targetType: 'DIRECT',
      courseId: course._id.toString(),
    });
    const supportConv = await resolveOrCreateConversation({
      currentUser: student,
      targetType: 'SUPPORT',
    });
    createdConvIds.push(directConv._id, supportConv._id);

    const stuToken = signToken(student);
    const outToken = signToken(outsider);
    const adm1Token = signToken(admin1);
    const adm2Token = signToken(admin2);

    // 1. Critical #1: Reject SSRF / arbitrary attachment URL in sendDirectMessage
    await assert.rejects(
      () =>
        sendDirectMessage({
          conversationId: directConv._id.toString(),
          senderId: student._id.toString(),
          content: '',
          attachments: [
            {
              url: 'http://169.254.169.254/latest/meta-data/',
              fileName: 'meta.txt',
              fileType: 'FILE',
              mimeType: 'text/plain',
              size: 10,
            },
          ],
        }),
      (err: unknown) => err instanceof ChatHttpError && err.statusCode === 400,
      'Expected SSRF attachment URL to be rejected with 400',
    );

    // 2. Critical #1: Reject MIME/extension mismatch (image/svg+xml named evil.png)
    const badForm = new FormData();
    badForm.append(
      'file',
      new Blob(['<svg onload=alert(1)></svg>'], { type: 'image/svg+xml' }),
      'evil.png',
    );
    const badUpRes = await fetch(`${baseUrl}/api/v1/chat/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${stuToken}` },
      body: badForm,
    });
    assert.equal(
      badUpRes.status,
      400,
      'Expected image/svg+xml disguised as .png to be rejected with 400',
    );

    // 3. Critical #2: /api/v1/chat/files/:fileName must enforce conversation membership (403 for outsider)
    const goodForm = new FormData();
    goodForm.append(
      'file',
      new Blob(['private secret text'], { type: 'text/plain' }),
      'secret.txt',
    );
    const goodUpRes = await fetch(`${baseUrl}/api/v1/chat/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${stuToken}` },
      body: goodForm,
    });
    assert.equal(goodUpRes.status, 200);
    const goodUpJson = (await goodUpRes.json()) as {
      data: {
        url: string;
        fileName: string;
        fileType: 'IMAGE' | 'FILE';
        mimeType: string;
        size: number;
      };
    };

    await sendDirectMessage({
      conversationId: directConv._id.toString(),
      senderId: student._id.toString(),
      content: 'attached',
      attachments: [goodUpJson.data],
    });

    if (goodUpJson.data.url.startsWith('/api/v1/chat/files/')) {
      const outFileRes = await fetch(`${baseUrl}${goodUpJson.data.url}`, {
        headers: { Authorization: `Bearer ${outToken}` },
      });
      assert.equal(
        outFileRes.status,
        403,
        'Expected outsider to receive 403 on /api/v1/chat/files/:fileName',
      );
    }

    // 4. Important #1: Co-Admin receives chat:message:new & chat:admin-unread:refresh when Admin 1 replies in SUPPORT
    const connectSocket = (token: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = clientIo(baseUrl, {
          auth: { token },
          transports: ['websocket'],
        });
        sockets.push(s);
        s.on('connect', () => resolve(s));
        s.on('connect_error', reject);
      });

    const [adm1Sock, adm2Sock, outSock] = await Promise.all([
      connectSocket(adm1Token),
      connectSocket(adm2Token),
      connectSocket(outToken),
    ]);

    let adm2SawAdminReply = false;
    let adm2SawRefresh = false;
    adm2Sock.on('chat:message:new', (p: { conversationId: string }) => {
      if (p.conversationId === supportConv._id.toString()) {
        adm2SawAdminReply = true;
      }
    });
    adm2Sock.on('chat:admin-unread:refresh', (p: { conversationId: string }) => {
      if (p.conversationId === supportConv._id.toString()) {
        adm2SawRefresh = true;
      }
    });

    await new Promise<void>((resolve, reject) => {
      adm1Sock.emit(
        'chat:message:send',
        {
          conversationId: supportConv._id.toString(),
          content: 'Admin 1 phản hồi hỗ trợ',
        },
        (ack: { success: boolean; message?: string }) => {
          if (ack?.success) resolve();
          else reject(new Error(ack?.message || 'Admin send failed'));
        },
      );
    });
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(
      adm2SawAdminReply,
      true,
      'Expected co-Admin to receive chat:message:new on Admin SUPPORT reply',
    );
    assert.equal(
      adm2SawRefresh,
      true,
      'Expected co-Admin to receive chat:admin-unread:refresh on Admin SUPPORT reply',
    );

    // 5. Important #4: User blocked mid-session cannot join a conversation room
    await User.findByIdAndUpdate(outsider._id, { $set: { status: 'BLOCKED' } });
    const joinAck = await new Promise<{ success: boolean }>((resolve) => {
      outSock.emit(
        'chat:conversation:join',
        { conversationId: supportConv._id.toString() },
        resolve,
      );
    });
    assert.equal(
      joinAck.success,
      false,
      'Expected mid-session BLOCKED user to fail chat:conversation:join',
    );

    // 6. Important #2: Concurrent sendDirectMessage + markConversationAsRead must not throw VersionError
    await Promise.all([
      sendDirectMessage({
        conversationId: directConv._id.toString(),
        senderId: student._id.toString(),
        content: 'Concurrent msg 1',
      }),
      sendDirectMessage({
        conversationId: directConv._id.toString(),
        senderId: student._id.toString(),
        content: 'Concurrent msg 2',
      }),
      markConversationAsRead({
        conversationId: directConv._id.toString(),
        user: instructor,
      }),
    ]);

    console.log('testChatSecurityFixes: ALL PASSED');
  } finally {
    for (const s of sockets) s.disconnect();
    ioServer.close();
    httpServer.close();
    if (createdConvIds.length > 0) {
      await DirectMessage.deleteMany({
        conversationId: { $in: createdConvIds },
      });
      await Conversation.deleteMany({ _id: { $in: createdConvIds } });
    }
    if (createdCourseIds.length > 0) {
      await Course.deleteMany({ _id: { $in: createdCourseIds } });
    }
    if (createdUserIds.length > 0) {
      await User.deleteMany({ _id: { $in: createdUserIds } });
    }
    await mongoose.disconnect();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
