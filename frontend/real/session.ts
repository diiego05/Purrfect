import { test as base, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

export async function setOutage(index: number, offline: boolean) {
  const root = process.env.PURR_TEST_DIR;
  const run = process.env.PURR_REAL;
  if (!root || !run || !/^pw_[a-f0-9]{32}$/.test(run))
    throw Error('Missing isolated backend');
  const file = join(root, run + '_' + index + '.disconnect');
  if (offline) writeFileSync(file, '');
  else if (existsSync(file)) unlinkSync(file);
  for (let i = 0; i < 150; i++) {
    if (existsSync(file + '.ack') === offline) return;
    await pause(50);
  }
  throw Error('MongoDB connection change timed out');
}
const requireBackend = createRequire(
  new URL('../../backend/package.json', import.meta.url),
);
const { MongoClient, ObjectId } = requireBackend('mongoose').mongo;
const password = 'Demo-only-123';
const passwordHash = requireBackend('bcryptjs').hashSync(password, 5);
export const live = Boolean(process.env.PURR_REAL);
export const test = live
  ? base.extend({
      baseURL: async (fixtures, applyFixture, info) => {
        void fixtures;
        await applyFixture('http://127.0.0.1:' + (4391 + info.parallelIndex));
      },
    })
  : base;
type Settings = {
  balance?: number;
  minimum?: number;
  orderStatus?: string;
  manual?: boolean;
  status?: string;
  application?: string;
};
export async function prepare(
  page: Page,
  code: string,
  role: string,
  opts: Settings = {},
) {
  const run = process.env.PURR_REAL;
  if (!run || !/^pw_[a-f0-9]{32}$/.test(run)) throw Error('Missing test DB');
  const info = test.info();
  const client = new MongoClient('mongodb://127.0.0.1:27941');
  const db = client.db(run + '_' + info.parallelIndex);
  const oid = (i: number) => new ObjectId('12345678901234567890123' + i);
  const orderId = oid(4),
    requestId = oid(5),
    userId = oid(6),
    courseId = oid(7),
    instructorId = oid(4);
  const now = new Date(),
    past = new Date(Date.now() - 30 * 86400000);
  const email = code.startsWith('AUTH-')
    ? 'student@example.test'
    : code === 'FLOW-04'
      ? 'other@example.test'
      : 'demo@example.test';
  const account = {
    passwordHash,
    status: 'ACTIVE',
    avatarUrl: '/favicon.svg',
    createdAt: past,
    updatedAt: now,
    onboardingCompleted: code !== 'LEARN-03',
  };
  try {
    // Reset the isolated worker's write constraints before preparing the next case.
    for (const name of ['refund_requests', 'withdrawal_requests']) {
      if (await db.listCollections({ name }).hasNext())
        await db.command({ collMod: name, validator: {} });
    }
    for (const name of [
      'playlists',
      'users',
      'courses',
      'categories',
      'orders',
      'coupons',
      'course_reviews',
      'user_interactions',
      'instructor_applications',
      'content_reports',
      'refund_requests',
      'withdrawal_requests',
      'refresh_tokens',
      'notifications',
      'otps',
    ])
      await db.collection(name).deleteMany({});
    await db.collection('users').insertMany([
      {
        ...account,
        _id: userId,
        email,
        fullName: 'Demo QA',
        role: role === 'GUEST' ? 'STUDENT' : role,
      },
      {
        ...account,
        _id: instructorId,
        email: 'teacher@example.test',
        fullName: 'Giảng viên QA',
        role: 'INSTRUCTOR',
      },
      {
        ...account,
        _id: oid(8),
        email: 'learner@example.test',
        fullName: 'Học viên QA',
        role: 'STUDENT',
      },
    ]);
    await db
      .collection('categories')
      .insertOne({ _id: oid(9), name: 'Kiểm thử', slug: 'qa', isActive: true });
    const quizData = {
      title: 'Quiz QA',
      questions: [
        {
          id: 'q1',
          type: 'MULTIPLE_CHOICE',
          question: 'Công cụ nào dùng để test UI?',
          options: ['Playwright', 'MongoDB'],
          correctAnswer: 0,
        },
      ],
    };
    const quiz = code === 'QUIZ-01',
      wd = code.startsWith('WD-'),
      admin = /^A[RW]-/.test(code);
    const price = ['BUY-09', 'BUY-10'].includes(code)
      ? 100000
      : code.startsWith('RF-') || admin || wd
        ? 250000
        : 0;
    await db.collection('courses').insertOne({
      _id: courseId,
      isDeleted: false,
      slug: 'qa',
      title: 'Playwright cơ bản',
      description: 'Kiểm thử giao diện',
      instructorId: role === 'INSTRUCTOR' ? userId : instructorId,
      instructorName: 'Giảng viên QA',
      categoryId: oid(9),
      price,
      originalPrice: price,
      status: code.startsWith('CR-') ? 'PENDING_APPROVAL' : 'PUBLISHED',
      thumbnailUrl: '/assets/advanced_digital_skills.jpg',
      sections: [
        {
          _id: oid(1),
          title: 'Mở đầu',
          lectures: [
            {
              _id: oid(2),
              title: quiz ? 'Quiz QA' : 'Bài học QA',
              type: quiz ? 'QUIZ' : 'DOCUMENT',
              isPreview: true,
              ...(quiz ? { quizData } : {}),
            },
          ],
        },
      ],
      skills: [],
      learningOutcomes: [],
      createdAt: past,
      updatedAt: now,
      averageRating: 5,
    });
    await db.collection('course_reviews').insertOne({
      _id: requestId,
      userId: oid(8),
      courseId,
      isDeleted: false,
      rating: 5,
      comment: 'Đánh giá mẫu QA',
      createdAt: now,
      replies: [],
      status: 'ACTIVE',
    });
    if (code === 'BUY-10')
      await db.collection('coupons').insertMany(
        ['SAVE', 'OVER'].map((code, i) => ({
          code,
          discountType: 'FIXED_AMOUNT',
          discountValue: i ? 150000 : 20000,
          minOrderAmount: 0,
          totalUsageLimit: 20,
          usedCount: 0,
          validFrom: past,
          validTo: new Date(Date.now() + 86400000),
          isActive: true,
        })),
      );
    if (opts.application || code.startsWith('IR-'))
      await db.collection('instructor_applications').insertOne({
        _id: requestId,
        userId: role === 'ADMIN' ? oid(8) : userId,
        fullName: 'Học viên QA',
        email,
        phoneNumber: '0900000000',
        expertise: 'Kiểm thử',
        experienceYears: 2,
        status: opts.application || 'PENDING',
        createdAt: now,
      });
    for (const [keyName, value] of [
      ['COMMISSION_RATE_PERCENT', 0],
      ['MIN_WITHDRAWAL_AMOUNT', opts.minimum ?? 200000],
    ])
      await db
        .collection('system_configs')
        .updateOne(
          { keyName },
          { $set: { valueText: String(value) } },
          { upsert: true },
        );
    const buyer = wd || admin ? oid(8) : userId;
    const amount = wd ? (opts.balance ?? 500000) : 250000;
    const date = wd || code === 'RF-06' ? past : now;
    if (code === 'STU-05')
      await db.collection('playlists').insertOne({
        _id: orderId,
        userId,
        name: 'Playlist QA',
        courses: [courseId],
        followers: [],
        isPublic: true,
        createdAt: now,
        updatedAt: now,
      });
    if (code === 'LEARN-02' || wd || admin || code.startsWith('RF-'))
      await db.collection('orders').insertOne({
        _id: orderId,
        userId: buyer,
        courseId,
        amount,
        originalAmount: amount,
        orderCode: 'QA001',
        status:
          opts.orderStatus ||
          (code.startsWith('AR-') ? 'REFUND_PENDING' : 'PAID'),
        isManualEnrollment: !!opts.manual,
        paymentMethod: 'VNPAY',
        paidAt: date,
        createdAt: date,
        updatedAt: date,
      });
    const item = {
      _id: requestId,
      courseId,
      userId: buyer,
      orderId,
      amount: 250000,
      status: opts.status || 'PENDING',
      createdAt: now,
      updatedAt: now,
      reason: 'QA',
    };
    if (
      code.startsWith('AR-') ||
      (code.startsWith('RF-') && opts.status) ||
      code === 'RF-09'
    )
      await db.collection('refund_requests').insertOne(item);
    if (code.startsWith('AW-') || (wd && opts.status))
      await db.collection('withdrawal_requests').insertOne({
        ...item,
        instructorId: wd ? userId : instructorId,
        bankName: 'QA Bank',
        bankAccount: '00123456',
        accountHolder: 'DEMO QA',
        paymentMethod: 'BANK_ACCOUNT',
      });
    if (code === 'REP-09')
      await db.collection('content_reports').insertOne({
        targetType: 'REVIEW',
        targetId: requestId,
        reportedBy: userId,
        offendingUserId: oid(8),
        reason: 'SPAM',
        status: 'PENDING',
        createdAt: past,
      });
    if (code === 'RF-07')
      await db.collection('user_interactions').insertMany(
        [1, 2, 3].map((lectureId) => ({
          userId,
          courseId,
          actionType: 'PROGRESS',
          metadata: { lectureId },
        })),
      );
    if (code === 'RF-08')
      await db.collection('refund_requests').insertMany(
        [1, 2, 3].map(() => ({
          userId,
          orderId: new ObjectId(),
          status: 'APPROVED',
        })),
      );
  } finally {
    await client.close();
  }
  if (role !== 'GUEST') {
    const response = await page.request.post('/api/auth/login', {
      data: { email, password },
    });
    if (!response.ok()) throw Error('Login HTTP ' + response.status());
  }
  const log: string[] = [];
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/'))
      log.push(r.request().method() + ' ' + path + ' ' + r.status());
  });
  return log;
}

// Apply a competing change after the user opens the form. Express still handles the original request.
export async function competingChange(
  code: string,
  failure: number,
  index: number,
) {
  const run = process.env.PURR_REAL;
  if (!run || !/^pw_[a-f0-9]{32}$/.test(run)) throw Error('Missing test DB');
  const client = new MongoClient('mongodb://127.0.0.1:27941');
  const db = client.db(run + '_' + index);
  const userId = new ObjectId('123456789012345678901236');
  try {
    if (failure === 403)
      await db
        .collection('users')
        .updateOne({ _id: userId }, { $set: { status: 'BLOCKED' } });
    if (failure === 500) {
      // Exercise the real controller catch block through a MongoDB validation error.
      const name = code === 'WD-27' ? 'withdrawal_requests' : 'refund_requests';
      await db.command({ collMod: name, validator: { amount: { $lt: 0 } } });
    }
    if (code === 'WD-26')
      await db.collection('withdrawal_requests').insertOne({
        instructorId: userId,
        amount: 400000,
        status: 'PENDING',
        createdAt: new Date(),
      });
    if (code === 'WD-28')
      await db
        .collection('system_configs')
        .updateOne(
          { keyName: 'MIN_WITHDRAWAL_AMOUNT' },
          { $set: { valueText: '300000' } },
        );
    if (code === 'RF-26') {
      const expired = new Date(Date.now() - 16 * 86400000);
      await db
        .collection('orders')
        .updateOne(
          { userId },
          { $set: { paidAt: expired, createdAt: expired } },
        );
    }
    if (code === 'RF-29')
      await db
        .collection('refund_requests')
        .updateOne(
          { userId, status: 'PENDING' },
          { $set: { status: 'APPROVED' } },
        );
    if (['AR-07', 'AW-07', 'AW-11', 'AR-11'].includes(code))
      await db
        .collection(
          code.startsWith('AR-') ? 'refund_requests' : 'withdrawal_requests',
        )
        .updateOne({ status: 'PENDING' }, { $set: { status: 'REJECTED' } });
    if (code === 'RF-23')
      await db.collection('refund_requests').insertOne({
        userId,
        orderId: new ObjectId('123456789012345678901234'),
        status: 'PENDING',
        createdAt: new Date(),
      });
    if (code === 'APP-10')
      await db.collection('instructor_applications').insertOne({
        userId,
        status: 'PENDING',
        fullName: 'Demo QA',
        experienceYears: 2,
        email: 'demo@example.test',
        phoneNumber: '0900000000',
        expertise: 'Kiểm thử',
        createdAt: new Date(),
      });
  } finally {
    await client.close();
  }
}
