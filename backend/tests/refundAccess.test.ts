import { expect, it } from 'vitest';
import {
  accessedLecturesByEnrollment,
  REFUND_ACCESS_LIMIT,
} from '../src/utils/refundAccess';

it('counts distinct lecture accesses per enrollment regardless of completion', () => {
  const event = (
    metadata: Record<string, unknown>,
    userId = 'student',
    courseId = 'course',
  ) => ({ userId, courseId, metadata });
  const counts = accessedLecturesByEnrollment([
    event({ action: 'ENTER_LEARNING_ROOM', lectureId: 'room' }),
    event({ lectureId: 'first', watchPercent: 0 }),
    event({ lectureId: 'first', isCompleted: true }),
    event({ sectionIndex: 0, lectureIndex: 1, completed: false }),
    event({ lectureTitle: 'third' }),
    event({ progressPercent: 100 }),
    event({ lectureId: 'first' }, 'other'),
    event({ lectureId: 'first' }, 'student', 'another'),
  ]);
  expect(counts.get('student_course')?.size).toBe(REFUND_ACCESS_LIMIT);
  expect(counts.get('other_course')?.size).toBe(1);
  expect(counts.get('student_another')?.size).toBe(1);
});

it('merges historical references and excludes preview lessons and ambiguous titles', () => {
  const course = {
    _id: 'c',
    sections: [
      {
        lectures: [
          { _id: 'a', title: 'Intro' },
          { _id: 'b', title: 'Demo', isPreview: true },
          { _id: 'x', title: 'Same' },
          { _id: 'y', title: 'Same' },
        ],
      },
    ],
  };
  const events = [
    { lectureId: 'a' },
    { lectureTitle: 'Intro' },
    { sectionIndex: 0, lectureIndex: 0 },
    { lectureId: 'b' },
    { lectureTitle: 'Same' },
  ].map((metadata) => ({ userId: 'u', courseId: 'c', metadata }));
  expect([
    ...accessedLecturesByEnrollment(events, [course]).get('u_c')!,
  ]).toEqual(['a']);
});
