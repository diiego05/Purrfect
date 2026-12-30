import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockCourse,
  mockCategory,
  mockSkill,
  mockSurvey,
  mockInteraction,
  mockCertificate,
  mockUser,
  mockProgress,
} = vi.hoisted(() => ({
  mockCourse: { find: vi.fn(), findById: vi.fn() },
  mockCategory: { find: vi.fn() },
  mockSkill: { find: vi.fn() },
  mockSurvey: { findOne: vi.fn() },
  mockInteraction: { create: vi.fn(), find: vi.fn() },
  mockCertificate: {
    findOne: vi.fn(),
    find: vi.fn(),
    findById: vi.fn(),
    exists: vi.fn(),
    create: vi.fn(),
  },
  mockUser: { findById: vi.fn() },
  mockProgress: {
    computeCourseProgress: vi.fn(),
    hasValidCourseEnrollment: vi.fn(),
  },
}));

vi.mock('../src/models/Course', () => ({ Course: mockCourse }));
vi.mock('../src/models/Category', () => ({ Category: mockCategory }));
vi.mock('../src/models/Skill', () => ({ Skill: mockSkill }));
vi.mock('../src/models/OnboardingSurvey', () => ({
  OnboardingSurvey: mockSurvey,
}));
vi.mock('../src/models/UserInteraction', () => ({
  UserInteraction: mockInteraction,
}));
vi.mock('../src/models/Certificate', () => ({ Certificate: mockCertificate }));
vi.mock('../src/models/User', () => ({ User: mockUser }));
vi.mock('../src/utils/courseProgress', () => mockProgress);

import * as certSvc from '../src/services/certificateService';
import * as recSvc from '../src/services/recommendationService';

const leanChain = <T>(val: T) => {
  const c = {
    select: vi.fn(() => c),
    populate: vi.fn(() => c),
    sort: vi.fn(() => c),
    limit: vi.fn(() => c),
    lean: vi.fn(async () => val),
  };
  return c;
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('services/recommendationService', () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const catId = new mongoose.Types.ObjectId();
  const skillId = new mongoose.Types.ObjectId();
  const c1Id = new mongoose.Types.ObjectId();
  const c2Id = new mongoose.Types.ObjectId();

  it('records interactions and swallows errors', async () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mockInteraction.create.mockResolvedValueOnce({});
    await recSvc.recordInteraction({
      userId,
      courseId: c1Id,
      actionType: 'VIEW',
      searchKeyword: ' react ',
    });
    expect(mockInteraction.create).toHaveBeenCalledTimes(1);

    mockInteraction.create.mockRejectedValueOnce(new Error('db fail'));
    await recSvc.recordInteraction({ userId, actionType: 'SEARCH' });
    expect(errSpy).toHaveBeenCalled();
  });

  it('returns empty when no candidates, for-you when cold start, AI results when available, and fallback scoring', async () => {
    const infoSpy = vi
      .spyOn(console, 'info')
      .mockImplementation(() => undefined);
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    // 1. No candidates
    mockSurvey.findOne.mockResolvedValueOnce(null);
    mockInteraction.find.mockReturnValueOnce(
      leanChain([{ actionType: 'ENROLL', courseId: c1Id }]),
    );
    mockCourse.find.mockReturnValueOnce(
      leanChain([{ _id: c1Id, title: 'Enrolled' }]),
    );
    expect(await recSvc.getPersonalizedRecommendations(userId)).toEqual([]);

    // 2. Cold start (no survey, no interactions)
    mockSurvey.findOne.mockResolvedValueOnce(null);
    mockInteraction.find.mockReturnValueOnce(leanChain([]));
    mockCourse.find
      .mockReturnValueOnce(leanChain([{ _id: c1Id, title: 'C1' }]))
      .mockReturnValueOnce(leanChain([{ _id: c1Id, title: 'ForYou' }]));
    expect(await recSvc.getPersonalizedRecommendations(userId, 4)).toEqual([
      { _id: c1Id, title: 'ForYou' },
    ]);

    // 3. Python AI service returns recommendations
    const courses = [
      {
        _id: c1Id,
        title: 'React Basics',
        shortDescription: 'Learn React',
        categoryId: { _id: catId, slug: 'web' },
        skillIds: [{ _id: skillId, slug: 'react' }],
        level: 'Intermediate',
        averageRating: 4.8,
        totalStudents: 100,
      },
      {
        _id: c2Id,
        title: 'Node Advanced',
        shortDescription: 'Backend',
        categoryId: { _id: new mongoose.Types.ObjectId(), slug: 'backend' },
        skillIds: [],
        level: 'Advanced',
        averageRating: 4.2,
        totalStudents: 50,
      },
    ];
    mockSurvey.findOne.mockResolvedValueOnce({
      primaryGoal: 'job',
      interestedCategoryIds: [catId],
      interestedSkillIds: [skillId],
      skillLevel: 'Beginner',
    });
    mockInteraction.find
      .mockReturnValueOnce(
        leanChain([{ actionType: 'SEARCH', searchKeyword: 'react' }]),
      )
      .mockReturnValueOnce(
        leanChain([
          {
            userId: new mongoose.Types.ObjectId(),
            courseId: c1Id,
            weightScore: 3,
          },
        ]),
      );
    mockCourse.find.mockReturnValueOnce(leanChain(courses));
    mockCategory.find.mockReturnValueOnce(leanChain([{ slug: 'web' }]));
    mockSkill.find.mockReturnValueOnce(leanChain([{ slug: 'react' }]));
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            success: true,
            recommended_course_ids: [c2Id.toString(), c1Id.toString()],
          }),
        ),
    );
    const aiRes = await recSvc.getPersonalizedRecommendations(userId, 2);
    expect(aiRes.map((c) => c._id)).toEqual([c2Id, c1Id]);

    // 4. Local fallback scoring when Python AI fails
    mockSurvey.findOne.mockResolvedValueOnce({
      interestedCategoryIds: [catId],
      interestedSkillIds: [skillId],
      skillLevel: 'Beginner',
    });
    mockInteraction.find
      .mockReturnValueOnce(
        leanChain([{ actionType: 'SEARCH', searchKeyword: 'react' }]),
      )
      .mockReturnValueOnce(leanChain([]));
    mockCourse.find.mockReturnValueOnce(leanChain(courses));
    mockCategory.find.mockReturnValueOnce(leanChain([{ slug: 'web' }]));
    mockSkill.find.mockReturnValueOnce(leanChain([{ slug: 'react' }]));
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('ai down')));
    const fallbackRes = await recSvc.getPersonalizedRecommendations(userId, 2);
    expect(fallbackRes[0]._id).toBe(c1Id);

    // 5. Top-level error fallback
    mockSurvey.findOne.mockRejectedValueOnce(new Error('mongo err'));
    mockCourse.find.mockReturnValueOnce(
      leanChain([{ _id: c1Id, title: 'Safe' }]),
    );
    expect(await recSvc.getPersonalizedRecommendations(userId, 2)).toEqual([
      { _id: c1Id, title: 'Safe' },
    ]);
    infoSpy.mockRestore();
    errSpy.mockRestore();
  });
});

describe('services/certificateService', () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const courseId = new mongoose.Types.ObjectId().toString();
  const certId = new mongoose.Types.ObjectId().toString();
  const actor = { _id: new mongoose.Types.ObjectId(userId) } as never;

  it('issues certificates with idempotency, guards, collision retry, and duplicate-key handling', async () => {
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    expect(await certSvc.issueCertificate('bad', courseId)).toBeNull();

    const existing = { _id: certId, certificateCode: 'CERT-1' };
    mockCertificate.findOne.mockResolvedValueOnce(existing);
    expect(await certSvc.issueCertificate(userId, courseId)).toBe(existing);

    // Not completed 100%
    mockCertificate.findOne.mockResolvedValueOnce(null);
    mockCourse.findById.mockReturnValueOnce(
      leanChain({ _id: courseId, title: 'TS' }),
    );
    mockUser.findById.mockReturnValueOnce(
      leanChain({ _id: userId, fullName: 'Alice', email: 'a@t.com' }),
    );
    mockProgress.hasValidCourseEnrollment.mockResolvedValueOnce(true);
    mockProgress.computeCourseProgress.mockResolvedValueOnce({
      isCompleted100: false,
    });
    expect(await certSvc.issueCertificate(userId, courseId)).toBeNull();

    // Success with code collision retry
    mockCertificate.findOne.mockResolvedValueOnce(null);
    mockCourse.findById.mockReturnValueOnce(
      leanChain({ _id: courseId, title: 'TS' }),
    );
    mockUser.findById.mockReturnValueOnce(
      leanChain({ _id: userId, fullName: 'Alice', email: 'a@t.com' }),
    );
    mockProgress.hasValidCourseEnrollment.mockResolvedValueOnce(true);
    mockProgress.computeCourseProgress.mockResolvedValueOnce({
      isCompleted100: true,
    });
    mockCertificate.exists
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    mockCertificate.create.mockResolvedValueOnce(existing);
    expect(await certSvc.issueCertificate(userId, courseId)).toBe(existing);

    // Duplicate key error fallback
    mockCertificate.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);
    mockCourse.findById.mockReturnValueOnce(
      leanChain({ _id: courseId, title: 'TS' }),
    );
    mockUser.findById.mockReturnValueOnce(
      leanChain({ _id: userId, fullName: 'Alice' }),
    );
    mockProgress.hasValidCourseEnrollment.mockResolvedValueOnce(true);
    mockProgress.computeCourseProgress.mockResolvedValueOnce({
      isCompleted100: true,
    });
    mockCertificate.exists.mockResolvedValueOnce(false);
    mockCertificate.create.mockRejectedValueOnce({ code: 11000 });
    expect(await certSvc.issueCertificate(userId, courseId)).toBe(existing);

    // Unexpected error
    mockCertificate.findOne.mockRejectedValueOnce(new Error('boom'));
    expect(await certSvc.issueCertificate(userId, courseId)).toBeNull();
    errSpy.mockRestore();
  });

  it('covers getMyCertificates, getCertificateById, verifyCertificate, progress, and manual issue', async () => {
    await expect(certSvc.getMyCertificates(undefined)).rejects.toMatchObject({
      status: 401,
    });
    mockCertificate.find.mockReturnValueOnce(
      leanChain([
        {
          _id: certId,
          certificateCode: 'CERT-ABC',
          courseId: {
            _id: courseId,
            title: 'TS',
            instructorId: { fullName: 'Inst' },
          },
        },
      ]),
    );
    const mine = await certSvc.getMyCertificates(actor);
    expect(mine.data[0].instructorName).toBe('Inst');

    await expect(
      certSvc.getCertificateById(undefined, { id: certId }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      certSvc.getCertificateById(actor, { id: 'bad' }),
    ).rejects.toMatchObject({ status: 400 });
    mockCertificate.findById.mockReturnValueOnce(leanChain(null));
    await expect(
      certSvc.getCertificateById(actor, { id: certId }),
    ).rejects.toMatchObject({ status: 404 });
    mockCertificate.findById.mockReturnValueOnce(
      leanChain({
        _id: certId,
        userId: new mongoose.Types.ObjectId(),
        certificateCode: 'C',
      }),
    );
    await expect(
      certSvc.getCertificateById(actor, { id: certId }),
    ).rejects.toMatchObject({ status: 403 });
    mockCertificate.findById.mockReturnValueOnce(
      leanChain({ _id: certId, userId, courseId, certificateCode: 'CERT-OK' }),
    );
    expect(
      (await certSvc.getCertificateById(actor, { id: certId })).success,
    ).toBe(true);

    await expect(certSvc.verifyCertificate({})).rejects.toMatchObject({
      status: 400,
    });
    mockCertificate.findOne.mockReturnValueOnce(leanChain(null));
    await expect(
      certSvc.verifyCertificate({ code: 'CERT-NO' }),
    ).rejects.toMatchObject({ status: 404 });
    mockCertificate.findOne.mockReturnValueOnce(
      leanChain({
        _id: certId,
        userId,
        courseId,
        certificateCode: 'CERT-OK',
        studentName: 'Alice',
        courseTitle: 'TS',
        issueDate: new Date(),
      }),
    );
    mockCourse.findById.mockReturnValueOnce(
      leanChain({ title: 'TS', instructorId: { email: 'inst@t.com' } }),
    );
    const verified = await certSvc.verifyCertificate({ code: ['cert-ok'] });
    expect(verified.data.isValid).toBe(true);
    expect(verified.data.instructorName).toBe('inst@t.com');

    await expect(
      certSvc.getCourseLearningProgress(undefined, { courseId }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      certSvc.getCourseLearningProgress(actor, { courseId: 'bad' }),
    ).rejects.toMatchObject({ status: 400 });
    mockCourse.findById.mockReturnValueOnce(leanChain(null));
    mockCertificate.findOne.mockReturnValueOnce(leanChain(null));
    await expect(
      certSvc.getCourseLearningProgress(actor, { courseId }),
    ).rejects.toMatchObject({ status: 404 });

    mockCourse.findById
      .mockReturnValueOnce(
        leanChain({
          _id: courseId,
          title: 'TS',
          instructorId: { fullName: 'Bob' },
        }),
      )
      .mockReturnValueOnce(leanChain({ _id: courseId, title: 'TS' }));
    mockCertificate.findOne
      .mockReturnValueOnce(leanChain(null))
      .mockResolvedValueOnce(null);
    mockProgress.computeCourseProgress
      .mockResolvedValueOnce({ isCompleted100: true, progressPercent: 100 })
      .mockResolvedValueOnce({ isCompleted100: true, progressPercent: 100 });
    mockUser.findById.mockReturnValueOnce(
      leanChain({ _id: userId, fullName: 'Alice' }),
    );
    mockProgress.hasValidCourseEnrollment.mockResolvedValueOnce(true);
    mockCertificate.exists.mockResolvedValueOnce(false);
    mockCertificate.create.mockResolvedValueOnce({
      toObject: () => ({ certificateCode: 'CERT-NEW', courseId }),
    });
    const prog = await certSvc.getCourseLearningProgress(actor, { courseId });
    expect(prog.data.certificate?.certificateCode).toBe('CERT-NEW');

    await expect(
      certSvc.issueCertificateForStudent(undefined, { courseId }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      certSvc.issueCertificateForStudent(actor, { courseId: 'bad' }),
    ).rejects.toMatchObject({ status: 400 });
    mockCertificate.findOne.mockResolvedValueOnce(null);
    mockCourse.findById.mockReturnValueOnce(leanChain(null));
    mockUser.findById.mockReturnValueOnce(leanChain(null));
    mockProgress.hasValidCourseEnrollment.mockResolvedValueOnce(false);
    await expect(
      certSvc.issueCertificateForStudent(actor, { courseId }),
    ).rejects.toMatchObject({ status: 400 });

    mockCertificate.findOne.mockResolvedValueOnce({
      toObject: () => ({ certificateCode: 'CERT-DONE', courseId }),
    });
    mockCourse.findById.mockReturnValueOnce(
      leanChain({ instructorId: { fullName: 'Bob' } }),
    );
    const manual = await certSvc.issueCertificateForStudent(actor, {
      courseId,
    });
    expect(manual.success).toBe(true);
  });
});
