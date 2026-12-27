export const REFUND_ACCESS_LIMIT = 2;

type ProgressEvent = {
  userId: unknown;
  courseId?: unknown;
  metadata?: Record<string, unknown>;
};
type CatalogCourse = {
  _id: unknown;
  sections?: {
    lectures?: { _id?: unknown; title: string; isPreview?: boolean }[];
  }[];
};

export function lectureResolver(course: CatalogCourse) {
  const ids = new Map<string, string | null>();
  const positions = new Map<string, string | null>();
  const titles = new Map<string, string | null>();
  course.sections?.forEach((section, s) =>
    section.lectures?.forEach((lecture, l) => {
      const id = lecture._id ? String(lecture._id) : undefined;
      const key = lecture.isPreview ? null : (id ?? `${s}-${l}`);
      if (id) ids.set(id, key);
      positions.set(`${s}-${l}`, key);
      titles.set(lecture.title, titles.has(lecture.title) ? null : key);
    }),
  );
  return (m: Record<string, unknown>) => {
    if (m.lectureId && ids.has(String(m.lectureId)))
      return ids.get(String(m.lectureId));
    const position = `${m.sectionIndex}-${m.lectureIndex}`;
    if (positions.has(position)) return positions.get(position);
    return titles.get(String(m.lectureTitle));
  };
}

export function accessedLecturesByEnrollment(
  events: ProgressEvent[],
  courses?: CatalogCourse[],
) {
  const resolvers = new Map(
    courses?.map((c) => [String(c._id), lectureResolver(c)]),
  );
  const enrollments = new Map<string, Set<string>>();
  for (const { userId, courseId, metadata: m } of events) {
    if (!m || m.action === 'ENTER_LEARNING_ROOM') continue;
    const resolve = resolvers.get(String(courseId));
    const key = Object.hasOwn(m, 'billableLectureId')
      ? m.billableLectureId
      : resolve
        ? resolve(m)
        : m.lectureId ||
          (m.sectionIndex != null && m.lectureIndex != null
            ? `${m.sectionIndex}-${m.lectureIndex}`
            : m.lectureTitle);
    if (!key) continue;
    const enrollment = `${userId}_${courseId}`;
    const lectures = enrollments.get(enrollment) ?? new Set<string>();
    lectures.add(String(key));
    enrollments.set(enrollment, lectures);
  }
  return enrollments;
}
