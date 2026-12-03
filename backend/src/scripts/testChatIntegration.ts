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

const signToken = (user: { _id: mongoose.Types.ObjectId; email: string; role: string }) => {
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

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const addr = httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const suffix = Date.now();
  const createdUserIds: mongoose.Types.ObjectId[] = [];
  const createdCourseIds: mongoose.Types.ObjectId[] = [];
  const createdConvIds: mongoose.Types.ObjectId[] = [];
  const sockets: Socket[] = [];

  try {
    const [student, otherStudent, instructor, admin1, admin2] =
      await Promise.all([
        User.create({
          email: `int_stu_${suffix}@test.local`,
          fullName: 'Integration Student',
          role: 'STUDENT',
          status: 'ACTIVE',
        }),
        User.create({
          email: `int_stu2_${suffix}@test.local`,
          fullName: 'Outsider Student',
          role: 'STUDENT',
          status: 'ACTIVE',
        }),
        User.create({
          email: `int_inst_${suffix}@test.local`,
          fullName: 'Integration Instructor',
          role: 'INSTRUCTOR',
          status: 'ACTIVE',
        }),
        User.create({
          email: `int_adm1_${suffix}@test.local`,
          fullName: 'Integration Admin 1',
          role: 'ADMIN',
          status: 'ACTIVE',
        }),
        User.create({
          email: `int_adm2_${suffix}@test.local`,
          fullName: 'Integration Admin 2',
          role: 'ADMIN',
          status: 'ACTIVE',
        }),
      ]);
    createdUserIds.push(
      student._id,
      otherStudent._id,
      instructor._id,
      admin1._id,
      admin2._id,
    );

    const course = await Course.create({
      title: `Integration Course ${suffix}`,
      slug: `int-course-${suffix}`,
      instructorId: instructor._id,
      status: 'PUBLISHED',
      price: 0,
      thumbnailUrl: 'https://placehold.co/600x400',
    });
    createdCourseIds.push(course._id);

    const stuToken = signToken(student);
    const otherToken = signToken(otherStudent);
    const instToken = signToken(instructor);
    const adm1Token = signToken(admin1);
    const adm2Token = signToken(admin2);

    // 1. /socket-token requires auth
    const unauthRes = await fetch(`${baseUrl}/api/v1/chat/socket-token`);
    assert.equal(unauthRes.status, 401);

    const tokenRes = await fetch(`${baseUrl}/api/v1/chat/socket-token`, {
      headers: { Authorization: `Bearer ${stuToken}` },
    });
    assert.equal(tokenRes.status, 200);
    const tokenJson = (await tokenRes.json()) as { success: boolean; token: string };
    assert.ok(tokenJson.success && tokenJson.token);

    // 2. Open Student <-> Instructor conversation via REST
    const openRes = await fetch(`${baseUrl}/api/v1/chat/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${stuToken}`,
      },
      body: JSON.stringify({
        targetUserId: instructor._id.toString(),
        targetType: 'DIRECT',
        courseId: course._id.toString(),
      }),
    });
    assert.equal(openRes.status, 200);
    const openJson = (await openRes.json()) as {
      success: boolean;
      data: { _id: string };
    };
    const directConvId = openJson.data._id;
    createdConvIds.push(new mongoose.Types.ObjectId(directConvId));

    // 3. Connect Socket.IO clients (Student, Instructor, Admin 1, Admin 2)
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

    const [stuSock, instSock, adm1Sock, adm2Sock] = await Promise.all([
      connectSocket(tokenJson.token),
      connectSocket(instToken),
      connectSocket(adm1Token),
      connectSocket(adm2Token),
    ]);

    // Join conversation room on both Student & Instructor to verify NO duplicate delivery
    await Promise.all([
      new Promise<void>((resolve) =>
        stuSock.emit('chat:conversation:join', { conversationId: directConvId }, () =>
          resolve(),
        ),
      ),
      new Promise<void>((resolve) =>
        instSock.emit('chat:conversation:join', { conversationId: directConvId }, () =>
          resolve(),
        ),
      ),
    ]);

    const instReceived: string[] = [];
    instSock.on('chat:message:new', (p: { message: { _id: string } }) => {
      instReceived.push(p.message._id);
    });

    const unreadUpdates: number[] = [];
    instSock.on('chat:unread:update', (p: { totalUnreadCount: number }) => {
      unreadUpdates.push(p.totalUnreadCount);
    });

    const ackMsg = await new Promise<{ success: boolean; data?: { _id: string } }>(
      (resolve) => {
        stuSock.emit(
          'chat:message:send',
          {
            conversationId: directConvId,
            content: 'Chào thầy, em muốn hỏi về bài 1',
          },
          resolve,
        );
      },
    );
    assert.equal(ackMsg.success, true);
    await new Promise((r) => setTimeout(r, 250));

    // Must receive exactly once (deduplicated chained rooms)
    assert.equal(instReceived.length, 1);
    assert.equal(instReceived[0], ackMsg.data?._id);
    assert.ok(unreadUpdates.includes(1));

    // Read receipt via PATCH /read emits chat:messages:read
    const readEvents: string[] = [];
    stuSock.on('chat:messages:read', (p: { conversationId: string }) => {
      readEvents.push(p.conversationId);
    });
    const readRes = await fetch(
      `${baseUrl}/api/v1/chat/conversations/${directConvId}/read`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${instToken}` },
      },
    );
    assert.equal(readRes.status, 200);
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(readEvents.includes(directConvId));

    // 4. Admin Shared Inbox: Student opens SUPPORT & sends message -> BOTH Admin 1 and Admin 2 receive refresh
    const supRes = await fetch(`${baseUrl}/api/v1/chat/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${stuToken}`,
      },
      body: JSON.stringify({ targetType: 'SUPPORT' }),
    });
    const supJson = (await supRes.json()) as { data: { _id: string } };
    const supConvId = supJson.data._id;
    createdConvIds.push(new mongoose.Types.ObjectId(supConvId));

    let adm1Refreshed = false;
    let adm2Refreshed = false;
    adm1Sock.on('chat:admin-unread:refresh', () => {
      adm1Refreshed = true;
    });
    adm2Sock.on('chat:admin-unread:refresh', () => {
      adm2Refreshed = true;
    });

    const supMsgRes = await fetch(
      `${baseUrl}/api/v1/chat/conversations/${supConvId}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${stuToken}`,
        },
        body: JSON.stringify({ content: 'Admin hỗ trợ em với ạ' }),
      },
    );
    assert.equal(supMsgRes.status, 201);
    const supMsgJson = (await supMsgRes.json()) as { data: { _id: string } };
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(adm1Refreshed, true);
    assert.equal(adm2Refreshed, true);

    // 5. Attachment upload + authorized vs outsider access
    const form = new FormData();
    const blob = new Blob(['hello chat attachment'], { type: 'text/plain' });
    form.append('file', blob, 'note.txt');

    const upRes = await fetch(`${baseUrl}/api/v1/chat/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${stuToken}` },
      body: form,
    });
    assert.equal(upRes.status, 200);
    const upJson = (await upRes.json()) as {
      success: boolean;
      data: {
        url: string;
        fileName: string;
        fileType: 'IMAGE' | 'FILE';
        mimeType: string;
        size: number;
      };
    };
    assert.equal(upJson.success, true);

    const attMsgRes = await fetch(
      `${baseUrl}/api/v1/chat/conversations/${directConvId}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${stuToken}`,
        },
        body: JSON.stringify({
          content: '',
          attachments: [upJson.data],
        }),
      },
    );
    assert.equal(attMsgRes.status, 201);
    const attMsgJson = (await attMsgRes.json()) as { data: { _id: string } };

    // Member can download attachment
    const memberAttRes = await fetch(
      `${baseUrl}/api/v1/chat/attachment?messageId=${attMsgJson.data._id}&index=0`,
      { headers: { Authorization: `Bearer ${instToken}` } },
    );
    assert.equal(memberAttRes.status, 200);
    const attText = await memberAttRes.text();
    assert.equal(attText, 'hello chat attachment');

    // Outsider student gets 403
    const outsiderAttRes = await fetch(
      `${baseUrl}/api/v1/chat/attachment?messageId=${attMsgJson.data._id}&index=0`,
      { headers: { Authorization: `Bearer ${otherToken}` } },
    );
    assert.equal(outsiderAttRes.status, 403);

    void supMsgJson;
    console.log('testChatIntegration: ALL PASSED');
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
