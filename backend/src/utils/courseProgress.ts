import { Course as CourseDomain, Enrollment } from '../domain/learning';
import mongoose from 'mongoose';
import { Course, ICourse } from '../models/Course';
import Order from '../models/Order';
import { UserInteraction } from '../models/UserInteraction';

export interface CourseProgressResult {
  totalLectures: number;
  completedCount: number;
  completedKeys: string[];
  progressPercent: number;
  isCompleted100: boolean;
}

/**
 * Kiểm tra học viên có quyền học hợp lệ (đã mua PAID hoặc ghi danh ENROLL miễn phí,
 * và không bị khóa do hoàn tiền REFUND_PENDING / REFUNDED).
 */
export const hasValidCourseEnrollment = async (
  userId: string,
  courseId: string,
): Promise<boolean> => {
  if (
    !mongoose.Types.ObjectId.isValid(userId) ||
    !mongoose.Types.ObjectId.isValid(courseId)
  ) {
    return false;
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const courseObjectId = new mongoose.Types.ObjectId(courseId);
  const latestOrder = await Order.findOne({
    userId: userObjectId,
    courseId: courseObjectId,
  })
    .sort({ createdAt: -1 })
    .lean();

  const blockedOrder =
    latestOrder && ['REFUND_PENDING', 'REFUNDED'].includes(latestOrder.status)
      ? latestOrder
      : null;
  const paidOrder = latestOrder?.status === 'PAID' ? latestOrder : null;

  if (paidOrder || blockedOrder)
    return Enrollment.isAccessible(
      Boolean(paidOrder),
      Boolean(blockedOrder),
      false,
    );

  const enrollInteraction = await UserInteraction.findOne({
    userId: userObjectId,
    courseId: courseObjectId,
    actionType: 'ENROLL',
  }).lean();

  return Enrollment.isAccessible(false, false, Boolean(enrollInteraction));
};

/**
 * Tính toán tiến độ học tập thực tế của học viên cho 1 khóa học
 * dựa trên UserInteraction (actionType: 'PROGRESS').
 * Trả về danh sách key chuẩn hóa dạng `${sectionIndex}-${lectureIndex}`.
 */
export const computeCourseProgress = async (
  userId: string,
  courseInput: ICourse | Record<string, unknown> | string,
  enrolledAt?: Date,
): Promise<CourseProgressResult> => {
  const course =
    typeof courseInput === 'string'
      ? await Course.findById(courseInput).select('sections').lean()
      : courseInput;

  if (
    !course ||
    !Array.isArray((course as { sections?: unknown[] }).sections)
  ) {
    return {
      totalLectures: 0,
      completedCount: 0,
      completedKeys: [],
      progressPercent: 0,
      isCompleted100: false,
    };
  }

  const sections = (
    course as {
      _id?: mongoose.Types.ObjectId;
      sections: Array<{
        lectures?: Array<{ _id?: mongoose.Types.ObjectId; title?: string }>;
      }>;
    }
  ).sections;

  const idToKeyMap = new Map<string, string>();
  const titleToKeyMap = new Map<string, string>();
  const validKeys = new Set<string>();

  CourseDomain.modules(sections).forEach((sec, sIdx) => {
    const lectures = Array.isArray(sec.lectures) ? sec.lectures : [];
    lectures.forEach((lec, lIdx) => {
      const key = `${sIdx}-${lIdx}`;
      validKeys.add(key);
      if (lec.id) {
        idToKeyMap.set(lec.id, key);
      }
      if (lec.title) {
        titleToKeyMap.set(lec.title.trim(), key);
      }
    });
  });

  const totalLectures = validKeys.size;
  const courseId = (course as { _id?: mongoose.Types.ObjectId })._id;

  if (totalLectures === 0 || !courseId) {
    return {
      totalLectures,
      completedCount: 0,
      completedKeys: [],
      progressPercent: 0,
      isCompleted100: false,
    };
  }

  const progressInteractions = await UserInteraction.find({
    userId,
    courseId,
    actionType: 'PROGRESS',
  })
    .sort({ createdAt: 1 })
    .lean();

  const enrollment = new Enrollment(
    userId,
    String(course._id),
    enrolledAt,
    totalLectures,
  );

  for (const pi of progressInteractions) {
    const meta = (pi.metadata || {}) as Record<string, unknown>;
    if (
      meta.action === 'ENTER_LEARNING_ROOM' ||
      (meta.action === 'OPEN_LECTURE' && meta.isCompleted !== true)
    ) {
      continue;
    }

    let resolvedKey: string | undefined;
    if (meta.lectureId && idToKeyMap.has(String(meta.lectureId))) {
      resolvedKey = idToKeyMap.get(String(meta.lectureId));
    } else if (
      meta.sectionIndex !== undefined &&
      meta.lectureIndex !== undefined
    ) {
      const candidate = `${meta.sectionIndex}-${meta.lectureIndex}`;
      if (validKeys.has(candidate)) {
        resolvedKey = candidate;
      }
    } else if (
      typeof meta.lectureTitle === 'string' &&
      titleToKeyMap.has(meta.lectureTitle.trim())
    ) {
      resolvedKey = titleToKeyMap.get(meta.lectureTitle.trim());
    }

    if (!resolvedKey) continue;

    if (
      meta.action === 'UNCOMPLETED_LECTURE' ||
      meta.isCompleted === false ||
      meta.completed === false
    ) {
      enrollment.updateProgress(resolvedKey, false);
      continue;
    }

    const isCompleted =
      meta.isCompleted === true ||
      meta.completed === true ||
      meta.action === 'COMPLETED_LECTURE' ||
      (typeof meta.watchPercent === 'number' && meta.watchPercent >= 80) ||
      (typeof meta.progressPercent === 'number' && meta.progressPercent >= 80);

    if (isCompleted) {
      enrollment.updateProgress(
        resolvedKey,
        true,
        meta.lectureId ? String(meta.lectureId) : undefined,
        typeof meta.lastWatchedSecond === 'number'
          ? meta.lastWatchedSecond
          : undefined,
      );
    }
  }

  const completedCount = enrollment.progress.size;
  const progressPercent = enrollment.progressPercent;

  return {
    totalLectures,
    completedCount,
    completedKeys: Array.from(enrollment.progress.keys()),
    progressPercent,
    isCompleted100: enrollment.isCompleted(),
  };
};
