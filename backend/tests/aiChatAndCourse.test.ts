import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockCourse,
  mockCategory,
  mockSkill,
  mockUser,
  mockOrder,
  mockUserInteraction,
  mockNotification,
  mockChatMessage,
  mockRedis,
  mockRec,
  mockCert,
  mockProgress,
  mockSearchIndex,
} = vi.hoisted(() => ({
  mockCourse: {
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    countDocuments: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  mockCategory: {
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
  mockSkill: { find: vi.fn() },
  mockUser: { find: vi.fn(), findOne: vi.fn(), findById: vi.fn() },
  mockOrder: { find: vi.fn() },
  mockUserInteraction: { find: vi.fn() },
  mockNotification: { create: vi.fn() },
  mockChatMessage: { create: vi.fn(), find: vi.fn() },
  mockRedis: {
    getRedisJson: vi.fn(),
    setRedisJson: vi.fn(),
    deleteRedisKey: vi.fn(),
  },
  mockRec: {
    getPersonalizedRecommendations: vi.fn(),
    recordInteraction: vi.fn(),
  },
  mockCert: { issueCertificate: vi.fn() },
  mockProgress: { computeCourseProgress: vi.fn() },
  mockSearchIndex: { searchCourseIds: vi.fn() },
}));

vi.mock('../src/models/Course', () => ({ Course: mockCourse }));
vi.mock('../src/models/Category', () => ({ Category: mockCategory }));
vi.mock('../src/models/Skill', () => ({ Skill: mockSkill }));
vi.mock('../src/models/User', () => ({ User: mockUser }));
vi.mock('../src/models/Order', () => ({
  default: mockOrder,
  Order: mockOrder,
}));
vi.mock('../src/models/UserInteraction', () => ({
  UserInteraction: mockUserInteraction,
}));
vi.mock('../src/models/Notification', () => ({
  Notification: mockNotification,
}));
vi.mock('../src/models/SystemConfig', () => ({
  default: { find: vi.fn(() => chain([])) },
  SystemConfig: { find: vi.fn(() => chain([])) },
}));
vi.mock('../src/models/ChatMessage', () => ({
  ChatMessage: mockChatMessage,
  saveMessage: vi.fn(async () => ({})),
}));
vi.mock('../src/config/redis', () => mockRedis);
vi.mock('../src/services/recommendationService', () => mockRec);
vi.mock('../src/services/certificateService', () => mockCert);
vi.mock('../src/utils/courseProgress', () => mockProgress);
vi.mock('../src/services/courseSearchIndex', () => mockSearchIndex);
vi.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel() {
      return {
        generateContent: async () => ({
          response: { text: () => 'Xem /courses/react-co-ban nhé!' },
        }),
        generateContentStream: async () => ({
          stream: (async function* () {
            yield { text: () => 'Xem ' };
            yield { text: () => '/courses/react-co-ban' };
          })(),
        }),
      };
    }
  },
}));

import * as aiSvc from '../src/services/aiChatService';
import * as courseSvc from '../src/services/courseService';

const chain = <T>(val: T) => {
  const cursorFn = vi.fn(async function* () {
    if (Array.isArray(val)) for (const item of val) yield item;
  });
  const c = {
    select: vi.fn(() => c),
    populate: vi.fn(() => c),
    sort: vi.fn(() => c),
    skip: vi.fn(() => c),
    limit: vi.fn(() => c),
    lean: vi.fn(() => c),
    cursor: cursorFn,
    then: (res: (v: T) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve(val).then(res, rej),
  };
  return c;
};

const origEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...origEnv };
  delete process.env.GEMINI_API_KEY;
});

afterEach(() => {
  process.env = { ...origEnv };
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('services/aiChatService', () => {
  const sampleCourse = {
    _id: new mongoose.Types.ObjectId(),
    title: 'React Cơ Bản',
    slug: 'react-co-ban',
    shortDescription: 'Học lập trình React từ đầu',
    level: 'Beginner',
    price: 0,
    discountPrice: 0,
    thumbnailUrl: 'https://img/r.png',
    averageRating: 4.9,
    totalStudents: 120,
    durationHours: 10,
    categoryId: { name: 'Web' },
  };

  it('covers quick suggestions, coupon help, policy, free, beginner, roadmap, keyword search, greeting, fallback, and history', async () => {
    expect(aiSvc.getQuickSuggestions().length).toBeGreaterThan(0);

    let noFreeCourses = false;
    mockCourse.find.mockImplementation(() => chain([sampleCourse]));
    mockCategory.find.mockImplementation(() =>
      chain([{ name: 'Web', description: 'Web dev' }]),
    );
    mockChatMessage.create.mockResolvedValue({});
    mockChatMessage.find.mockReturnValueOnce(
      chain([{ role: 'USER', text: 'hi' }]),
    );

    // Coupon help shortcut
    const couponRes = await aiSvc.answerStudent(
      'u1',
      null,
      'cách sử dụng mã giảm giá',
    );
    expect(couponRes.message).toContain('Mã giảm giá');

    // Policy questions (refund, cert, coupon, support)
    expect(
      (await aiSvc.chat('Chính sách hoàn tiền thế nào?')).message,
    ).toContain('hoàn tiền');
    expect((await aiSvc.chat('Làm sao nhận chứng chỉ?')).message).toContain(
      'Chứng chỉ',
    );
    expect((await aiSvc.chat('Thông tin mã giảm giá')).message).toContain(
      'Mã giảm giá',
    );
    expect((await aiSvc.chat('Liên hệ hỗ trợ')).message).toContain(
      'support@purrfect.com',
    );

    mockCourse.find.mockImplementation((filter?: { price?: number }) =>
      chain(filter?.price === 0 && noFreeCourses ? [] : [sampleCourse]),
    );
    expect(
      (await aiSvc.chat('Có khóa học miễn phí nào?')).suggestedCourses,
    ).toHaveLength(1);
    noFreeCourses = true;
    expect((await aiSvc.chat('khóa miễn phí')).message).toContain(
      'chưa có khóa học miễn phí',
    );
    noFreeCourses = false;

    // Beginner & Roadmap
    expect(
      (await aiSvc.chat('khóa học cho người mới bắt đầu')).suggestedCourses,
    ).toHaveLength(1);
    expect(
      (await aiSvc.chat('gợi ý lộ trình học')).suggestedCourses,
    ).toHaveLength(1);

    // Keyword search match
    expect((await aiSvc.chat('tìm khóa react')).suggestedCourses).toHaveLength(
      1,
    );

    // Greeting & out-of-scope
    expect((await aiSvc.chat('xin chào')).message).toContain('Trợ lý AI');
    expect((await aiSvc.chat('xyzzy qqqqq')).message).toContain(
      'chưa có dữ liệu',
    );

    // Streaming
    const stream = await aiSvc.openStudentChatStream('u1', 'c1', 'xin chào');
    const chunks = [];
    for await (const ch of stream) chunks.push(ch);
    expect(chunks.some((c) => c.type === 'done')).toBe(true);

    // History
    expect(await aiSvc.studentChatHistory('u1', 'c1')).toHaveLength(1);

    // Python RAG service success path
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ success: true, answer: 'Học /courses/react-co-ban' }),
        ),
    );
    const ragRes = await aiSvc.chat('recommend react');
    expect(ragRes.message).toContain('/courses/react-co-ban');
    expect(ragRes.suggestedCourses).toHaveLength(1);

    // Gemini SDK fallback path
    process.env.GEMINI_API_KEY = 'fake-key';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const gemRes = await aiSvc.chat('recommend react');
    expect(gemRes.suggestedCourses).toHaveLength(1);

    // Gemini streaming path
    const gemChunks = [];
    for await (const ch of aiSvc.streamChat('recommend react'))
      gemChunks.push(ch);
    expect(gemChunks.some((c) => c.type === 'token')).toBe(true);
    expect(gemChunks.some((c) => c.type === 'done')).toBe(true);

    // Python RAG streaming success path
    delete process.env.GEMINI_API_KEY;
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response('{"text":"Xin "}\n{"text":"chào"}\n{"done":true}\n'),
        ),
    );
    const pyChunks = [];
    for await (const ch of aiSvc.streamChat('hi')) pyChunks.push(ch);
    expect(pyChunks.filter((c) => c.type === 'token')).toHaveLength(2);

    // streamChat couponHelp shortcut
    const helpChunks = [];
    for await (const ch of aiSvc.streamChat('cách sử dụng mã giảm giá'))
      helpChunks.push(ch);
    expect(helpChunks.some((c) => c.type === 'done')).toBe(true);

    // Keyword search returning zero matches -> greeting / out-of-scope
    expect((await aiSvc.chat('hello there')).message).toContain('Xin chào');
    expect((await aiSvc.chat('zzzzzz yyyyyy')).message).toContain(
      'chưa có dữ liệu',
    );

    // Python RAG returning success:false falls back cleanly
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(Response.json({ success: false })),
    );
    expect((await aiSvc.chat('hello')).message).toContain('Xin chào');

    // Python RAG stream returning HTTP 500 falls back to rule-based stream
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response('err', { status: 500 })),
    );
    const fbChunks = [];
    for await (const ch of aiSvc.streamChat('hello')) fbChunks.push(ch);
    expect(fbChunks.some((c) => c.type === 'done')).toBe(true);
  }, 15000);
});

describe('services/courseService', () => {
  const userId = new mongoose.Types.ObjectId();
  const instId = new mongoose.Types.ObjectId();
  const catId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const actor = {
    _id: userId,
    role: 'STUDENT',
    fullName: 'Alice',
    email: 'a@t.com',
  } as never;

  it('covers getHomeCourses, recordCourseInteraction, getCourses, getCourseBySlug, instructor courses, categories, reset, and my enrolled', async () => {
    const infoSpy = vi
      .spyOn(console, 'info')
      .mockImplementation(() => undefined);
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const origState = mongoose.connection.readyState;
    Object.defineProperty(mongoose.connection, 'readyState', {
      value: 1,
      configurable: true,
    });

    // seedCoursesIfEmpty when empty + getHomeCourses
    mockCourse.countDocuments.mockResolvedValueOnce(0);
    mockCategory.findOne.mockResolvedValue(null);
    mockCategory.create.mockResolvedValue({ _id: catId });
    mockCourse.findOne.mockResolvedValue(null);
    mockCourse.create.mockResolvedValue({});
    mockCategory.find.mockResolvedValueOnce([{ _id: catId }]);
    mockSkill.find.mockResolvedValueOnce([
      { _id: new mongoose.Types.ObjectId() },
    ]);
    mockCourse.updateMany.mockResolvedValue({});

    mockRec.getPersonalizedRecommendations.mockResolvedValueOnce([]);
    mockCourse.find.mockReturnValue(
      chain([{ _id: courseId, title: 'TS', price: 100000 }]),
    );
    mockRedis.getRedisJson.mockResolvedValueOnce(null);
    mockRedis.setRedisJson.mockResolvedValueOnce(undefined);
    const home = await courseSvc.getHomeCourses(actor);
    expect(home.success).toBe(true);

    // recordCourseInteraction (missing actionType + quiz block + completion notify)
    await expect(
      courseSvc.recordCourseInteraction(actor, {}),
    ).rejects.toMatchObject({ status: 400 });
    const lId = new mongoose.Types.ObjectId();
    mockProgress.computeCourseProgress.mockResolvedValueOnce({
      isCompleted100: false,
    });
    mockCourse.findById.mockReturnValueOnce(
      chain({
        sections: [
          {
            lectures: [
              {
                _id: lId,
                title: 'Quiz',
                type: 'QUIZ',
                quizData: { questions: [{ id: 'q1' }] },
              },
            ],
          },
        ],
      }),
    );
    await expect(
      courseSvc.recordCourseInteraction(actor, {
        actionType: 'PROGRESS',
        courseId: courseId.toString(),
        metadata: { action: 'COMPLETED_LECTURE', lectureId: lId.toString() },
      }),
    ).rejects.toMatchObject({ status: 409 });

    mockProgress.computeCourseProgress
      .mockResolvedValueOnce({ isCompleted100: false })
      .mockResolvedValueOnce({ isCompleted100: true });
    mockCourse.findById
      .mockReturnValueOnce(
        chain({
          sections: [{ lectures: [{ _id: lId, title: 'Vid', type: 'VIDEO' }] }],
        }),
      )
      .mockReturnValueOnce(chain({ _id: courseId, title: 'TS' }));
    mockRec.recordInteraction.mockResolvedValueOnce(undefined);
    mockUser.find.mockReturnValueOnce(chain([{ _id: instId }]));
    mockNotification.create.mockResolvedValue({});
    mockCert.issueCertificate.mockResolvedValueOnce(null);
    expect(
      (
        await courseSvc.recordCourseInteraction(actor, {
          actionType: 'PROGRESS',
          courseId: courseId.toString(),
          metadata: { action: 'COMPLETED_LECTURE', lectureId: lId.toString() },
        })
      ).success,
    ).toBe(true);

    // getCourses (with ES hit & fallback scorer)
    mockCategory.findOne.mockResolvedValueOnce({ _id: catId });
    mockSearchIndex.searchCourseIds.mockResolvedValueOnce([
      courseId.toString(),
    ]);
    mockCourse.find
      .mockReturnValueOnce(chain([{ _id: courseId }]))
      .mockReturnValueOnce(chain([{ _id: courseId, title: 'React' }]));
    const list1 = await courseSvc.getCourses({
      category: 'web',
      search: 'react',
      sort: 'relevance',
    });
    expect(list1.data.total).toBe(1);

    mockSearchIndex.searchCourseIds.mockResolvedValueOnce(null);
    mockCourse.find
      .mockReturnValueOnce(
        chain([
          { _id: courseId, title: 'React Guide', shortDescription: 'desc' },
        ]),
      )
      .mockReturnValueOnce(chain([{ _id: courseId, title: 'React Guide' }]));
    const list2 = await courseSvc.getCourses({
      search: 'react',
      sort: 'popular',
      instructor: 'Alice',
    });
    expect(list2.success).toBe(true);

    // getCourseBySlug (public filters hidden + draft preview auth)
    mockCourse.findOne.mockReturnValueOnce(chain(null));
    await expect(
      courseSvc.getCourseBySlug(actor, { slug: 'missing' }, {}),
    ).rejects.toMatchObject({ status: 404 });

    const courseObj = {
      _id: courseId,
      instructorId: { _id: instId },
      sections: [
        { isHidden: true, lectures: [] },
        {
          isHidden: false,
          lectures: [
            { isHidden: false, title: 'L1' },
            { isHidden: true, title: 'H' },
          ],
        },
      ],
      toObject() {
        return {
          _id: this._id,
          instructorId: this.instructorId,
          sections: this.sections,
        };
      },
    };
    mockCourse.findOne.mockReturnValueOnce(chain(courseObj));
    const slugRes = await courseSvc.getCourseBySlug(actor, { slug: 'ts' }, {});
    expect(slugRes.data.sections).toHaveLength(1);
    expect(slugRes.data.sections[0].lectures).toHaveLength(1);

    mockCourse.findOne.mockReturnValueOnce(chain(courseObj));
    await expect(
      courseSvc.getCourseBySlug(actor, { slug: 'ts' }, { preview: 'draft' }),
    ).rejects.toMatchObject({ status: 403 });

    // getPublicInstructorCourses
    await expect(
      courseSvc.getPublicInstructorCourses({}),
    ).rejects.toMatchObject({ status: 400 });
    mockUser.findById.mockReturnValueOnce(
      chain({ _id: instId, fullName: 'Bob' }),
    );
    mockCourse.find.mockReturnValueOnce(
      chain([{ totalStudents: 10, averageRating: 4.5 }]),
    );
    expect(
      (
        await courseSvc.getPublicInstructorCourses({
          instructorId: instId.toString(),
        })
      ).data.stats.totalStudents,
    ).toBe(10);

    mockUser.findOne.mockReturnValueOnce(chain(null));
    mockCourse.find.mockReturnValueOnce(chain([]));
    expect(
      (
        await courseSvc.getPublicInstructorCourses({
          instructorId: 'unknown-name',
        })
      ).data.stats.averageRating,
    ).toBe(4.9);

    // getCourses sort variants
    mockCourse.find.mockReturnValueOnce(chain([]));
    mockCourse.countDocuments.mockResolvedValueOnce(0);
    await courseSvc.getCourses({ sort: 'rating', category: 'all' });
    mockCourse.find.mockReturnValueOnce(chain([]));
    mockCourse.countDocuments.mockResolvedValueOnce(0);
    await courseSvc.getCourses({ sort: 'price-low' });
    mockCourse.find.mockReturnValueOnce(chain([]));
    mockCourse.countDocuments.mockResolvedValueOnce(0);
    await courseSvc.getCourses({ sort: 'price-high' });

    // getCourses category by missing slug + instructor by name found
    mockCategory.findOne.mockResolvedValueOnce(null);
    mockUser.findOne.mockResolvedValueOnce({ _id: instId });
    mockCourse.find.mockReturnValueOnce(chain([]));
    mockCourse.countDocuments.mockResolvedValueOnce(0);
    await courseSvc.getCourses({
      category: 'does-not-exist',
      instructor: 'Bob',
    });

    // getCourseBySlug alias + draft preview allowed for admin
    mockCourse.findOne.mockReturnValueOnce(
      chain({
        _id: courseId,
        instructorId: { _id: instId },
        draftData: { title: 'Draft Title' },
        sections: [],
        toObject() {
          return {
            _id: this._id,
            instructorId: this.instructorId,
            sections: this.sections,
          };
        },
      }),
    );
    const adminDraft = await courseSvc.getCourseBySlug(
      { _id: userId, role: 'ADMIN' } as never,
      { slug: 'tieng-trung-giao-tiep-thuong-mai' },
      { preview: 'draft' },
    );
    expect((adminDraft.data as { title?: string }).title).toBe('Draft Title');

    // getCategories & resetAndSeedCourses & invalidateHomeCourseListsCache
    mockCategory.find.mockReturnValueOnce(chain([{ _id: catId, name: 'Web' }]));
    mockCourse.countDocuments.mockResolvedValueOnce(5);
    expect((await courseSvc.getCategories()).data[0].courseCount).toBe(5);
    mockCourse.deleteMany.mockResolvedValueOnce({});
    mockCategory.deleteMany.mockResolvedValueOnce({});
    expect((await courseSvc.resetAndSeedCourses()).success).toBe(true);
    await courseSvc.invalidateHomeCourseListsCache();
    expect(mockRedis.deleteRedisKey).toHaveBeenCalled();

    // getMyEnrolledCourses with both PAID order and ENROLL interaction (sorted newest first)
    const courseId2 = new mongoose.Types.ObjectId();
    await expect(
      courseSvc.getMyEnrolledCourses(undefined),
    ).rejects.toMatchObject({ status: 401 });
    mockOrder.find.mockReturnValueOnce(
      chain([
        { courseId, status: 'PAID', createdAt: new Date(Date.now() - 10000) },
      ]),
    );
    mockUserInteraction.find.mockReturnValueOnce(
      chain([
        {
          courseId: courseId2,
          createdAt: new Date(),
          metadata: { enrolledBy: 'admin' },
        },
      ]),
    );
    mockCourse.find.mockReturnValueOnce(
      chain([
        { _id: courseId, title: 'TS', createdAt: new Date() },
        { _id: courseId2, title: 'JS', createdAt: new Date() },
      ]),
    );
    mockProgress.computeCourseProgress
      .mockResolvedValueOnce({
        totalLectures: 4,
        completedCount: 2,
        progressPercent: 50,
        isCompleted100: false,
      })
      .mockResolvedValueOnce({
        totalLectures: 2,
        completedCount: 2,
        progressPercent: 100,
        isCompleted100: true,
      });
    const enrolled = await courseSvc.getMyEnrolledCourses(actor);
    expect(enrolled.courses).toHaveLength(2);
    expect(enrolled.courses[0].isManualEnrollment).toBe(true);
    expect(enrolled.courses[1].progressPercent).toBe(50);

    // getCourseBySlug reverse alias
    mockCourse.findOne.mockReturnValueOnce(chain(courseObj));
    await courseSvc.getCourseBySlug(
      actor,
      { slug: 'tieng-trung-giao-tiep-thuong-mai-nguoi-di-lam' },
      {},
    );

    // getCourses with ObjectId category fallback
    mockCategory.findOne.mockResolvedValueOnce(null);
    mockCategory.findById.mockResolvedValueOnce({ _id: catId });
    mockCourse.find.mockReturnValueOnce(chain([]));
    mockCourse.countDocuments.mockResolvedValueOnce(0);
    await courseSvc.getCourses({ category: catId.toString() });

    Object.defineProperty(mongoose.connection, 'readyState', {
      value: origState,
      configurable: true,
    });
    infoSpy.mockRestore();
    errSpy.mockRestore();
  });
});
