import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { Conversation } from '../models/Conversation';
import { DirectMessage } from '../models/DirectMessage';
import { connectDB } from '../config/db';

async function run() {
  await connectDB();
  await Conversation.init();
  const key = `test-model-${Date.now()}`;
  const u1 = new mongoose.Types.ObjectId();
  const u2 = new mongoose.Types.ObjectId();

  let createdConvId: mongoose.Types.ObjectId | null = null;
  try {
    const conv = await Conversation.create({
      conversationType: 'DIRECT',
      participantKey: key,
      participants: [u1, u2],
    });
    createdConvId = conv._id;

    assert.equal(conv.unreadByRequester, 0);
    assert.equal(conv.unreadByAdmin, 0);

    // Unique participantKey check
    await assert.rejects(
      () =>
        Conversation.create({
          conversationType: 'DIRECT',
          participantKey: key,
          participants: [u1, u2],
        }),
      /duplicate key|E11000/i,
    );

    // DirectMessage validation check: empty content AND empty attachments must fail
    await assert.rejects(
      () =>
        DirectMessage.create({
          conversationId: conv._id,
          senderId: u1,
          senderRole: 'STUDENT',
          content: '   ',
          attachments: [],
        }),
      /nội dung|attachments|required/i,
    );

    const msg = await DirectMessage.create({
      conversationId: conv._id,
      senderId: u1,
      senderRole: 'STUDENT',
      content: 'Xin chào giảng viên',
    });
    assert.equal(msg.isRead, false);
    assert.equal(msg.content, 'Xin chào giảng viên');

    console.log('testChatModels: ALL PASSED');
  } finally {
    if (createdConvId) {
      await DirectMessage.deleteMany({ conversationId: createdConvId });
      await Conversation.deleteOne({ _id: createdConvId });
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
