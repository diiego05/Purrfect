import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { connectDB } from '../config/db';
import { User, IUser } from '../models/User';
import { Course, ICourse } from '../models/Course';
import { UserInteraction } from '../models/UserInteraction';
import { Conversation } from '../models/Conversation';
import { DirectMessage } from '../models/DirectMessage';
import {
  resolveOrCreateConversation,
  sendDirectMessage,
  markConversationAsRead,
  listUserConversations,
  getUserTotalUnreadCount,
  ChatHttpError,
} from '../services/chatService';

async function run() {
  await connectDB();
  await Conversation.init();

  const suffix = Date.now();
  const createdUserIds: mongoose.Types.ObjectId[] = [];
  const createdCourseIds: mongoose.Types.ObjectId[] = [];
  const createdConvIds: mongoose.Types.ObjectId[] = [];

  try {
    const [student1, student2, instructor, admin1, admin2, blockedUser] =
      await Promise.all([
        User.create({
          email: `chat_s1_${suffix}@test.local`,
          fullName: 'Student One',
          role: 'STUDENT',
          status: 'ACTIVE',
        }),
        User.create({
          email: `chat_s2_${suffix}@test.local`,
          fullName: 'Student Two',
          role: 'STUDENT',
          status: 'ACTIVE',
        }),
        User.create({
          email: `chat_inst_${suffix}@test.local`,
          fullName: 'Instructor Test',
          role: 'INSTRUCTOR',
          status: 'ACTIVE',
        }),
        User.create({
          email: `chat_adm1_${suffix}@test.local`,
          fullName: 'Admin One',
          role: 'ADMIN',
          status: 'ACTIVE',
        }),
        User.create({
          email: `chat_adm2_${suffix}@test.local`,
          fullName: 'Admin Two',
          role: 'ADMIN',
          status: 'ACTIVE',
        }),
        User.create({
          email: `chat_blk_${suffix}@test.local`,
          fullName: 'Blocked Student',
          role: 'STUDENT',
          status: 'BLOCKED',
        }),
      ]);
    createdUserIds.push(
      student1._id,
      student2._id,
      instructor._id,
      admin1._id,
      admin2._id,
      blockedUser._id,
    );

    const publishedCourse: ICourse = await Course.create({
      title: `Chat Test Course ${suffix}`,
      slug: `chat-test-course-${suffix}`,
      instructorId: instructor._id,
      status: 'PUBLISHED',
      price: 0,
      thumbnailUrl: 'https://placehold.co/600x400',
    });
    const adminCourse: ICourse = await Course.create({
      title: `Admin Owned Course ${suffix}`,
      slug: `admin-owned-course-${suffix}`,
      instructorId: admin1._id,
      status: 'PUBLISHED',
      price: 0,
      thumbnailUrl: 'https://placehold.co/600x400',
    });
    createdCourseIds.push(publishedCourse._id, adminCourse._id);

    // 1. STUDENT -> STUDENT => 403
    await assert.rejects(
      () =>
        resolveOrCreateConversation({
          currentUser: student1,
          targetUserId: student2._id.toString(),
          targetType: 'DIRECT',
        }),
      (err: unknown) => err instanceof ChatHttpError && err.statusCode === 403,
    );

    // 2. INSTRUCTOR -> STUDENT without enrollment => 403
    await assert.rejects(
      () =>
        resolveOrCreateConversation({
          currentUser: instructor,
          targetUserId: student1._id.toString(),
          targetType: 'DIRECT',
        }),
      (err: unknown) => err instanceof ChatHttpError && err.statusCode === 403,
    );

    // 3. Invalid synthetic targetUserId (e.g. usr_1234_0) => 400
    await assert.rejects(
      () =>
        resolveOrCreateConversation({
          currentUser: instructor,
          targetUserId: 'usr_1234_0',
          targetType: 'DIRECT',
        }),
      (err: unknown) => err instanceof ChatHttpError && err.statusCode === 400,
    );

    // 4. STUDENT -> INSTRUCTOR via PUBLISHED course => OK
    const directConv = await resolveOrCreateConversation({
      currentUser: student1,
      targetUserId: instructor._id.toString(),
      targetType: 'DIRECT',
      courseId: publishedCourse._id.toString(),
    });
    createdConvIds.push(directConv._id);
    assert.equal(directConv.conversationType, 'DIRECT');

    // Re-opening via enrollment for INSTRUCTOR -> STUDENT also works
    await UserInteraction.create({
      userId: student2._id,
      courseId: publishedCourse._id,
      actionType: 'ENROLL',
      weightScore: 5,
    });
    const enrolledConv = await resolveOrCreateConversation({
      currentUser: instructor,
      targetUserId: student2._id.toString(),
      targetType: 'DIRECT',
      courseId: publishedCourse._id.toString(),
    });
    createdConvIds.push(enrolledConv._id);
    assert.equal(enrolledConv.conversationType, 'DIRECT');

    // 5. STUDENT -> ADMIN-owned course routes cleanly to SUPPORT
    const supportFromCourse = await resolveOrCreateConversation({
      currentUser: student1,
      targetUserId: admin1._id.toString(),
      targetType: 'DIRECT',
      courseId: adminCourse._id.toString(),
    });
    createdConvIds.push(supportFromCourse._id);
    assert.equal(supportFromCourse.conversationType, 'SUPPORT');
    assert.equal(
      supportFromCourse.participantKey,
      `support:${student1._id.toString()}`,
    );

    // 6. Shared Admin Inbox unread & multi-Admin replies
    await sendDirectMessage({
      conversationId: supportFromCourse._id.toString(),
      senderId: student1._id.toString(),
      content: 'Em cần hỗ trợ thanh toán ạ',
    });

    const afterStudentMsg = await Conversation.findById(supportFromCourse._id);
    assert.equal(afterStudentMsg?.unreadByAdmin, 1);
    assert.equal(afterStudentMsg?.unreadByRequester, 0);

    // Admin 2 marks read -> unreadByAdmin resets to 0
    await markConversationAsRead({
      conversationId: supportFromCourse._id.toString(),
      user: admin2 as IUser,
    });
    const afterAdminRead = await Conversation.findById(supportFromCourse._id);
    assert.equal(afterAdminRead?.unreadByAdmin, 0);

    // Admin 1 replies -> assignedAdminId becomes Admin 1, unreadByRequester = 1
    await sendDirectMessage({
      conversationId: supportFromCourse._id.toString(),
      senderId: admin1._id.toString(),
      content: 'Admin 1 đã tiếp nhận hỗ trợ bạn nhé',
    });
    const afterAdminReply = await Conversation.findById(supportFromCourse._id);
    assert.equal(
      afterAdminReply?.assignedAdminId?.toString(),
      admin1._id.toString(),
    );
    assert.equal(afterAdminReply?.unreadByRequester, 1);

    const admin2List = await listUserConversations({ user: admin2 });
    assert.ok(
      admin2List.items.some(
        (c) => c._id === supportFromCourse._id.toString(),
      ),
    );

    const studentUnread = await getUserTotalUnreadCount(student1);
    assert.equal(studentUnread, 1);

    // 7. BLOCKED user cannot send messages
    const blockedSupport = await resolveOrCreateConversation({
      currentUser: admin1,
      targetUserId: blockedUser._id.toString(),
      targetType: 'SUPPORT',
    });
    createdConvIds.push(blockedSupport._id);
    await assert.rejects(
      () =>
        sendDirectMessage({
          conversationId: blockedSupport._id.toString(),
          senderId: blockedUser._id.toString(),
          content: 'Mở khóa giúp em',
        }),
      (err: unknown) => err instanceof ChatHttpError && err.statusCode === 403,
    );

    console.log('testChatService: ALL PASSED');
  } finally {
    if (createdConvIds.length > 0) {
      await DirectMessage.deleteMany({
        conversationId: { $in: createdConvIds },
      });
      await Conversation.deleteMany({ _id: { $in: createdConvIds } });
    }
    if (createdCourseIds.length > 0) {
      await UserInteraction.deleteMany({
        courseId: { $in: createdCourseIds },
      });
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
