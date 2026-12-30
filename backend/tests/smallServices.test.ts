import fs from 'fs';
import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockOrder,
  mockCartPayment,
  mockCoupon,
  mockUser,
  mockCourse,
  mockNotification,
  mockUserInteraction,
  mockRefundService,
  mockUploadStream,
} = vi.hoisted(() => ({
  mockOrder: {
    countDocuments: vi.fn(),
    updateMany: vi.fn(),
    distinct: vi.fn(),
  },
  mockCartPayment: {
    countDocuments: vi.fn(),
    updateMany: vi.fn(),
  },
  mockCoupon: {
    updateOne: vi.fn(),
  },
  mockUser: {
    updateOne: vi.fn(),
  },
  mockCourse: {
    findById: vi.fn(),
    find: vi.fn(),
  },
  mockNotification: {
    insertMany: vi.fn(),
  },
  mockUserInteraction: {
    distinct: vi.fn(),
  },
  mockRefundService: {
    checkEligibility: vi.fn(),
    createRefundRequest: vi.fn(),
    cancelRefundRequest: vi.fn(),
    getMyRefundRequests: vi.fn(),
    getAdminRefundRequests: vi.fn(),
    processAdminRefund: vi.fn(),
    getInstructorRefundRequests: vi.fn(),
  },
  mockUploadStream: vi.fn(),
}));

vi.mock('../src/models/Order', () => ({
  default: mockOrder,
  Order: mockOrder,
}));
vi.mock('../src/models/CartPayment', () => ({
  default: mockCartPayment,
  CartPayment: mockCartPayment,
}));
vi.mock('../src/models/Coupon', () => ({
  default: mockCoupon,
  Coupon: mockCoupon,
}));
vi.mock('../src/models/User', () => ({
  User: mockUser,
}));
vi.mock('../src/models/Course', () => ({
  Course: mockCourse,
}));
vi.mock('../src/models/Notification', () => ({
  Notification: mockNotification,
}));
vi.mock('../src/models/UserInteraction', () => ({
  UserInteraction: mockUserInteraction,
}));
vi.mock('../src/config/cloudinary', () => ({
  default: {
    uploader: {
      upload_stream: (...args: unknown[]) => mockUploadStream(...args),
    },
  },
}));
vi.mock('../src/services/refundService', () => mockRefundService);

import { sendCourseAnnouncement as sendAnnouncementCtrl } from '../src/controllers/instructorNotificationController';
import * as refundCtrl from '../src/controllers/refundController';
import {
  isCloudinaryConfigured,
  storeChatAttachment,
} from '../src/services/chatAttachmentService';
import {
  claimLateCoupon,
  hasCouponCapacity,
  releaseExpiredCouponHolds,
} from '../src/services/couponHolds';
import {
  searchCourseIds,
  syncCourseIndex,
} from '../src/services/courseSearchIndex';
import { sendCourseAnnouncement } from '../src/services/instructorNotificationService';
import { runPayment } from '../src/services/paymentSession';
import { ServiceError } from '../src/utils/ServiceError';

const origEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...origEnv };
});

afterEach(() => {
  process.env = { ...origEnv };
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as unknown,
    status: vi.fn(function (this: { statusCode: number }, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: vi.fn(function (this: { body: unknown }, payload: unknown) {
      this.body = payload;
      return this;
    }),
  };
}

describe('services/couponHolds', () => {
  it('claims late coupon, checks capacity with expired holds, and releases holds', async () => {
    const session = {} as never;
    mockCoupon.updateOne.mockResolvedValue({ modifiedCount: 1 });
    await claimLateCoupon('SAVE10', session);
    expect(mockCoupon.updateOne).toHaveBeenCalledTimes(1);

    expect(
      await hasCouponCapacity({
        code: 'SAVE10',
        usedCount: 1,
        totalUsageLimit: 5,
      }),
    ).toBe(true);

    mockOrder.countDocuments.mockResolvedValueOnce(1);
    mockCartPayment.countDocuments.mockResolvedValueOnce(1);
    expect(
      await hasCouponCapacity({
        code: 'SAVE10',
        usedCount: 5,
        totalUsageLimit: 5,
      }),
    ).toBe(true);

    mockOrder.updateMany.mockResolvedValueOnce({ modifiedCount: 1 });
    mockCartPayment.updateMany.mockResolvedValueOnce({ modifiedCount: 1 });
    await releaseExpiredCouponHolds('SAVE10', session);
    expect(mockCoupon.updateOne).toHaveBeenCalledTimes(2);

    mockOrder.updateMany.mockResolvedValueOnce({ modifiedCount: 0 });
    mockCartPayment.updateMany.mockResolvedValueOnce({ modifiedCount: 0 });
    await releaseExpiredCouponHolds('SAVE10', session);
    expect(mockCoupon.updateOne).toHaveBeenCalledTimes(2);
  });
});

describe('services/paymentSession', () => {
  it('uses transaction when not eligible and compensating writes on standalone local mongo', async () => {
    const conn = mongoose.connection as unknown as {
      host: string;
      db: { admin: () => { command: () => Promise<Record<string, unknown>> } };
      startSession: () => Promise<{ endSession: () => Promise<void> }>;
      transaction: (fn: (s: unknown) => Promise<unknown>) => Promise<unknown>;
    };
    const origHost = conn.host;
    const origDb = conn.db;
    const origStart = conn.startSession;
    const origTx = conn.transaction;

    conn.transaction = vi.fn(async (fn) => fn({ tx: true }));
    expect(await runPayment(false, async () => 'tx-ok')).toBe('tx-ok');

    process.env.NODE_ENV = 'development';
    conn.host = '127.0.0.1';
    const endSession = vi.fn().mockResolvedValue(undefined);
    conn.startSession = vi.fn().mockResolvedValue({ endSession });
    conn.db = {
      admin: () => ({
        command: vi.fn().mockResolvedValue({}),
      }),
    };

    mockUser.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    await expect(
      runPayment(true, async () => 'no', 'u1'),
    ).rejects.toBeInstanceOf(ServiceError);

    mockUser.updateOne.mockResolvedValue({ modifiedCount: 1 });
    const ok = await runPayment(
      true,
      async (_s, undo) => {
        undo(async () => undefined);
        return 'local-ok';
      },
      'u1',
    );
    expect(ok).toBe('local-ok');

    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const undone = vi.fn().mockResolvedValue(undefined);
    const badUndo = vi.fn().mockRejectedValue(new Error('undo fail'));
    mockUser.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockRejectedValueOnce(new Error('unlock fail'));
    await expect(
      runPayment(
        true,
        async (_s, undo) => {
          undo(badUndo);
          undo(undone);
          throw new Error('run fail');
        },
        'u1',
      ),
    ).rejects.toThrow('run fail');
    expect(undone).toHaveBeenCalled();
    expect(badUndo).toHaveBeenCalled();
    errSpy.mockRestore();

    conn.host = origHost;
    conn.db = origDb;
    conn.startSession = origStart;
    conn.transaction = origTx;
  });
});

describe('services/chatAttachmentService', () => {
  it('validates file, uploads to cloudinary when configured, and falls back to local disk', async () => {
    await expect(storeChatAttachment(undefined)).rejects.toThrow('chọn tệp');
    await expect(
      storeChatAttachment({
        originalname: 'bad.exe',
        mimetype: 'application/x-msdownload',
        buffer: Buffer.from('x'),
        size: 1,
      } as Express.Multer.File),
    ).rejects.toThrow('Định dạng tệp không hợp lệ');

    process.env.CLOUDINARY_NAME = 'demo';
    process.env.CLOUDINARY_KEY = 'key';
    process.env.CLOUDINARY_SECRET = 'sec';
    expect(isCloudinaryConfigured()).toBe(true);

    mockUploadStream.mockImplementationOnce((_opts, cb) => ({
      end: () =>
        cb(null, {
          secure_url: 'https://cdn/a.png',
          public_id: 'p1',
          resource_type: 'image',
        }),
    }));
    const imgRes = await storeChatAttachment({
      originalname: 'photo.png',
      mimetype: 'image/png',
      buffer: Buffer.from('img'),
      size: 3,
    } as Express.Multer.File);
    expect(imgRes.data.fileType).toBe('IMAGE');
    expect(imgRes.data.url).toBe('https://cdn/a.png');

    mockUploadStream.mockImplementationOnce((_opts, cb) => ({
      end: () => cb(new Error('cloud fail')),
    }));
    await expect(
      storeChatAttachment({
        originalname: 'doc.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('pdf'),
        size: 3,
      } as Express.Multer.File),
    ).rejects.toThrow('cloud fail');

    delete process.env.CLOUDINARY_NAME;
    delete process.env.CLOUDINARY_CLOUD_NAME;
    vi.spyOn(fs.promises, 'mkdir').mockResolvedValue(undefined);
    vi.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);
    const localRes = await storeChatAttachment({
      originalname: 'notes (1).pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('pdf'),
      size: 3,
    } as Express.Multer.File);
    expect(localRes.data.fileType).toBe('FILE');
    expect(localRes.data.url).toContain('/api/v1/chat/files/');
  });
});

describe('services and controller: instructorNotification', () => {
  const courseId = new mongoose.Types.ObjectId().toString();
  const actorId = new mongoose.Types.ObjectId();

  it('validates input, authorization, empty recipients, and batches notifications', async () => {
    await expect(sendCourseAnnouncement(undefined, {})).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      sendCourseAnnouncement({ _id: actorId, role: 'INSTRUCTOR' } as never, {
        courseId: 'bad',
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      sendCourseAnnouncement({ _id: actorId, role: 'INSTRUCTOR' } as never, {
        courseId,
        title: '',
        message: 'm',
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      sendCourseAnnouncement({ _id: actorId, role: 'INSTRUCTOR' } as never, {
        courseId,
        title: 't',
        message: '',
      }),
    ).rejects.toMatchObject({ status: 400 });

    mockCourse.findById.mockReturnValueOnce({ select: () => null });
    await expect(
      sendCourseAnnouncement({ _id: actorId, role: 'INSTRUCTOR' } as never, {
        courseId,
        title: 't',
        message: 'm',
      }),
    ).rejects.toMatchObject({ status: 404 });

    mockCourse.findById.mockReturnValueOnce({
      select: () => ({
        _id: courseId,
        instructorId: new mongoose.Types.ObjectId(),
        status: 'PUBLISHED',
        isDeleted: false,
      }),
    });
    await expect(
      sendCourseAnnouncement({ _id: actorId, role: 'INSTRUCTOR' } as never, {
        courseId,
        title: 't',
        message: 'm',
      }),
    ).rejects.toMatchObject({ status: 403 });

    mockCourse.findById.mockReturnValueOnce({
      select: () => ({
        _id: courseId,
        instructorId: actorId,
        status: 'DRAFT',
        isDeleted: false,
      }),
    });
    await expect(
      sendCourseAnnouncement({ _id: actorId, role: 'INSTRUCTOR' } as never, {
        courseId,
        title: 't',
        message: 'm',
      }),
    ).rejects.toMatchObject({ status: 400 });

    mockCourse.findById.mockReturnValueOnce({
      select: () => ({
        _id: courseId,
        instructorId: actorId,
        status: 'PUBLISHED',
        isDeleted: false,
      }),
    });
    mockOrder.distinct.mockResolvedValueOnce([actorId]);
    mockUserInteraction.distinct.mockResolvedValueOnce([]);
    const empty = await sendCourseAnnouncement(
      { _id: actorId, role: 'INSTRUCTOR' } as never,
      {
        courseId,
        title: 'Hello',
        message: 'Body',
      },
    );
    expect(empty.recipientCount).toBe(0);

    const rId = new mongoose.Types.ObjectId();
    mockCourse.findById.mockReturnValueOnce({
      select: () => ({
        _id: courseId,
        instructorId: actorId,
        title: 'TS',
        status: 'PUBLISHED',
        isDeleted: false,
      }),
    });
    mockOrder.distinct.mockResolvedValueOnce([rId]);
    mockUserInteraction.distinct.mockResolvedValueOnce([rId]);
    mockNotification.insertMany.mockResolvedValueOnce([]);
    const res = await sendCourseAnnouncement(
      { _id: actorId, role: 'ADMIN' } as never,
      {
        courseId,
        title: 'Hello',
        message: 'Body',
      },
    );
    expect(res.recipientCount).toBe(1);
    expect(mockNotification.insertMany).toHaveBeenCalledTimes(1);
  });

  it('handles controller 201, 200, ServiceError, and 500', async () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const r1 = mockRes();
    await sendAnnouncementCtrl(
      { user: undefined, body: {} } as never,
      r1 as never,
    );
    expect(r1.statusCode).toBe(401);

    mockCourse.findById.mockReturnValueOnce({
      select: () => ({
        _id: courseId,
        instructorId: actorId,
        title: 'TS',
        status: 'PUBLISHED',
        isDeleted: false,
      }),
    });
    mockOrder.distinct.mockResolvedValueOnce([]);
    mockUserInteraction.distinct.mockResolvedValueOnce([]);
    const r2 = mockRes();
    await sendAnnouncementCtrl(
      {
        user: { _id: actorId, role: 'ADMIN' },
        body: { courseId, title: 't', message: 'm' },
      } as never,
      r2 as never,
    );
    expect(r2.statusCode).toBe(200);

    mockCourse.findById.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const r3 = mockRes();
    await sendAnnouncementCtrl(
      {
        user: { _id: actorId, role: 'ADMIN' },
        body: { courseId, title: 't', message: 'm' },
      } as never,
      r3 as never,
    );
    expect(r3.statusCode).toBe(500);
    errSpy.mockRestore();
  });
});

describe('services/courseSearchIndex', () => {
  it('syncs courses to Elasticsearch and searches IDs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await searchCourseIds('react')).toBeNull();

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(Response.json({ acknowledged: true }))
      .mockResolvedValueOnce(
        Response.json({
          hits: {
            total: { value: 1 },
            hits: [
              { _id: 'old1', _source: { title: 'old', description: 'd' } },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(Response.json({ errors: false }));
    mockCourse.find.mockReturnValueOnce({
      select: () => ({
        lean: async () => [
          { _id: 'c1', title: 'React Cơ Bản', shortDescription: 'Học nhanh' },
        ],
      }),
    });
    await syncCourseIndex();

    expect(await searchCourseIds('   ')).toEqual([]);
    fetchMock.mockResolvedValueOnce(
      Response.json({
        timed_out: false,
        _shards: { failed: 0 },
        hits: { total: { value: 1 }, hits: [{ _id: 'c1' }] },
      }),
    );
    expect(await searchCourseIds('react')).toEqual(['c1']);

    fetchMock.mockResolvedValueOnce(
      Response.json({
        timed_out: true,
        _shards: { failed: 0 },
        hits: { total: { value: 0 }, hits: [] },
      }),
    );
    expect(await searchCourseIds('react')).toBeNull();

    fetchMock.mockRejectedValueOnce(new Error('es down'));
    expect(await searchCourseIds('react')).toBeNull();

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await syncCourseIndex();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('controllers/refundController', () => {
  it('delegates all handlers and maps ServiceError and unexpected errors', async () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const req = {
      user: { _id: 'u1', fullName: 'A' },
      params: { orderId: 'o1', id: 'r1' },
      body: {},
      query: {},
    };
    const cases: Array<
      [keyof typeof refundCtrl, keyof typeof mockRefundService, number]
    > = [
      ['checkEligibility', 'checkEligibility', 200],
      ['createRefundRequest', 'createRefundRequest', 201],
      ['cancelRefundRequest', 'cancelRefundRequest', 200],
      ['getMyRefundRequests', 'getMyRefundRequests', 200],
      ['getAdminRefundRequests', 'getAdminRefundRequests', 200],
      ['processAdminRefund', 'processAdminRefund', 200],
      ['getInstructorRefundRequests', 'getInstructorRefundRequests', 200],
    ];

    for (const [ctrlName, svcName, okStatus] of cases) {
      mockRefundService[svcName].mockResolvedValueOnce({ success: true });
      const rOk = mockRes();
      await refundCtrl[ctrlName](req as never, rOk as never);
      expect(rOk.statusCode).toBe(okStatus);

      mockRefundService[svcName].mockRejectedValueOnce(
        new ServiceError(400, { message: 'bad' }),
      );
      const rSe = mockRes();
      await refundCtrl[ctrlName](req as never, rSe as never);
      expect(rSe.statusCode).toBe(400);

      mockRefundService[svcName].mockRejectedValueOnce(new Error('boom'));
      const r500 = mockRes();
      await refundCtrl[ctrlName](req as never, r500 as never);
      expect(r500.statusCode).toBe(500);
    }
    errSpy.mockRestore();
  });
});
