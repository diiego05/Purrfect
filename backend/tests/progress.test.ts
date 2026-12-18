import { expect, it, vi } from 'vitest';
import {
  computeCourseProgress,
  hasValidCourseEnrollment,
} from '../src/utils/courseProgress';

const db = vi.hoisted(() => ({
  orders: vi.fn(),
  enrollment: vi.fn(),
  progress: vi.fn(),
}));
vi.mock('../src/models/Order', () => ({ default: { findOne: db.orders } }));
vi.mock('../src/models/UserInteraction', () => ({
  UserInteraction: { findOne: db.enrollment, find: db.progress },
}));
vi.mock('../src/models/Course', () => ({ Course: {} }));

const id = '123456789012345678901234';
it('rejects malformed ids before querying', async () => {
  expect(await hasValidCourseEnrollment('bad', id)).toBe(false);
  expect(await hasValidCourseEnrollment(id, '')).toBe(false);
  expect(db.orders).not.toHaveBeenCalled();
});

it.each([
  [true, true, false, true],
  [false, true, true, false],
  [false, false, true, true],
  [false, false, false, false],
])(
  'paid %s refunded %s enrolled %s',
  async (paid, blocked, enrolled, expected) => {
    db.orders.mockImplementation(({ status }) => ({
      lean: () => (status === 'PAID' ? paid : blocked),
    }));
    db.enrollment.mockReturnValue({ lean: () => enrolled });
    expect(await hasValidCourseEnrollment(id, id)).toBe(expected);
  },
);

it('does not award completion for empty courses', async () => {
  for (const course of [{}, { sections: [] }]) {
    expect((await computeCourseProgress(id, course)).isCompleted100).toBe(
      false,
    );
  }
});

it('counts each lecture once and ignores navigation events', async () => {
  const course = {
    _id: id,
    sections: [{ lectures: [{ _id: id }, { title: 'B' }] }],
  };
  const events = [
    { lectureId: id, watchPercent: 80 },
    { sectionIndex: 0, lectureIndex: 0, completed: true },
    { lectureTitle: 'B', action: 'OPEN_LECTURE' },
    { lectureTitle: 'B', watchPercent: 79 },
  ];
  db.progress.mockReturnValue({
    sort: () => ({ lean: () => events.map((metadata) => ({ metadata })) }),
  });
  expect(await computeCourseProgress(id, course)).toMatchObject({
    progressPercent: 50,
    completedKeys: ['0-0'],
  });
  events.push({ lectureTitle: 'B', watchPercent: 80 });
  expect((await computeCourseProgress(id, course)).isCompleted100).toBe(true);
  events.push({ lectureTitle: 'B', action: 'UNCOMPLETED_LECTURE' });
  expect(await computeCourseProgress(id, course)).toMatchObject({
    completedKeys: ['0-0'],
    progressPercent: 50,
    isCompleted100: false,
  });
});
