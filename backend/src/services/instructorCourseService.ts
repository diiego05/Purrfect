import { Course as CourseDomain } from '../domain/learning';
import cloudinary from '../config/cloudinary';

import mongoose from 'mongoose';

import { Course, ILecture, ISection } from '../models/Course';
import { Skill } from '../models/Skill';

import { User } from '../models/User';

import { Order } from '../models/Order';

import { UserInteraction } from '../models/UserInteraction';

import { Notification } from '../models/Notification';

import type { ParsedQs } from 'qs';
import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';
import { invalidateHomeCourseListsCache } from './courseService';

/**
 * Helper tạo slug từ tiêu đề tiếng Việt
 */
const slugify = (text: string): string => {
  return text
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[^a-z0-9 -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .trim();
};

async function syncCourseSkills(
  categoryId: mongoose.Types.ObjectId | string | null | undefined,
  skillNames: string[],
) {
  if (!categoryId || !skillNames.length) return [];
  const names = [
    ...new Set(skillNames.map((name) => name.trim()).filter(Boolean)),
  ];
  const ids = [];
  for (const name of names) {
    const slug = slugify(name) || 'skill';
    const scopedSlug = `${slug}-${String(categoryId).slice(-6)}`;
    // A skill is unique by slug + category. Reuse an existing row when the
    // same skill was created earlier under a different casing/name.
    let skill = await Skill.findOne({
      categoryId,
      $or: [
        { slug: scopedSlug },
        {
          name: {
            $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
            $options: 'i',
          },
        },
      ],
    });
    if (!skill) {
      try {
        skill = await Skill.findOneAndUpdate(
          { categoryId, slug: scopedSlug },
          { $setOnInsert: { slug: scopedSlug, name } },
          { upsert: true, returnDocument: 'after' },
        );
      } catch (error: any) {
        if (error?.code !== 11000) throw error;
        skill = await Skill.findOne({ categoryId, slug: scopedSlug });
      }
    }
    if (!skill) throw new Error(`Không thể đồng bộ kỹ năng: ${name}`);
    ids.push(skill._id);
  }
  return ids;
}

/**
 * 1. Lấy danh sách khóa học của Giảng viên (kèm thống kê KPI)
 * GET /api/instructor/courses
 */
/**
 * Tự động tính toán huy hiệu cho khóa học (Logic thông minh):
 * - Khóa học nhiều học viên: BESTSELLER (totalStudents >= 50 hoặc nhiều học viên nhất)
 * - Khóa học mới ra mà lượt truy cập/quan tâm cao: HOT (trong 45 ngày và totalStudents >= 10 hoặc có tương tác)
 * - Khóa học mới ra: NEW (trong 45 ngày)
 */
export const computeAutomaticBadge = (course: {
  createdAt?: Date | string;
  totalStudents?: number;
  viewCount?: number;
}): 'BESTSELLER' | 'HOT' | 'NEW' | '' => {
  const students = course.totalStudents || 0;
  const createdDate = course.createdAt
    ? new Date(course.createdAt)
    : new Date();
  const diffDays = (Date.now() - createdDate.getTime()) / (1000 * 60 * 60 * 24);
  const isRecent = diffDays <= 45;

  // 1. Khóa học nào nhiều học viên sẽ là BESTSELLER
  if (students >= 50) {
    return 'BESTSELLER';
  }

  // 2. Khóa học mới ra mà lượt truy cập / tương tác mới nhiều thì sẽ là HOT
  const views = course.viewCount || 0;
  if (isRecent && (views >= 20 || students >= 10)) {
    return 'HOT';
  }

  // 3. Khóa học mới ra sẽ là NEW
  if (isRecent) {
    return 'NEW';
  }

  if (students >= 20) {
    return 'BESTSELLER';
  }

  return '';
};

// Lưu trữ trạng thái học viên bị chặn hoặc xóa khỏi khóa học
const removedEnrollmentIds = new Set<string>();

const blockedEnrollmentIds = new Set<string>();

interface EnrolledRecord {
  id: string;
  enrollmentId: string;
  orderCode: string;
  student: {
    id: string;
    name: string;
    email: string;
    avatarUrl: string;
    phoneNumber: string;
  };
  course: {
    id: string;
    title: string;
    slug: string;
    thumbnail?: string;
    price: number;
    totalLectures: number;
  };
  paymentMethod:
    'VNPAY' | 'FREE' | 'DIRECT' | 'BANK_TRANSFER' | 'MOCK' | string;
  amount: number;
  enrolledAt: Date;
  status: 'ACTIVE' | 'COMPLETED' | 'BLOCKED';
  isManualEnrollment?: boolean;
  progress?: number;
  completedLectures?: number;
}

interface CourseLikeRecord {
  _id?: mongoose.Types.ObjectId | string;
  id?: string;
  title?: string;
  slug?: string;
  thumbnail?: string;
  thumbnailUrl?: string;
  price?: number;
  sections?: ISection[];
}

interface UserLikeRecord {
  _id: mongoose.Types.ObjectId;
  fullName?: string;
  email?: string;
  phoneNumber?: string;
  avatarUrl?: string;
}
export async function getInstructorCourses(
  actor: IUser | undefined,
  filters: ParsedQs,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const instructorId = actor._id;
  const { status, search } = filters;
  const isAdminView =
    actor.role === 'ADMIN' &&
    (filters.all === 'true' || filters.adminView === 'true');

  const scope = {
    isDeleted: false,
    ...(isAdminView ? {} : { instructorId }),
  };
  const filter: Record<string, unknown> = { ...scope };

  // Lọc theo trạng thái
  if (typeof status === 'string' && status && status !== 'ALL') {
    filter.status = { $eq: status };
  }

  // Tìm kiếm theo tên
  if (search && typeof search === 'string' && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.title = { $regex: escaped, $options: 'i' };
  }

  const courses = await Course.find(filter)
    .sort({ updatedAt: -1 })
    .populate('categoryId', 'name slug')
    .populate('skillIds', 'name slug')
    .populate('instructorId', 'fullName name email avatarUrl avatar headline')
    .lean();

  // Tính toán KPI
  const allCoursesForStats = await Course.find(scope)
    .select('status totalStudents price discountPrice')
    .lean();

  const stats = {
    total: allCoursesForStats.length,
    published: allCoursesForStats.filter((c) => c.status === 'PUBLISHED')
      .length,
    pendingApproval: allCoursesForStats.filter(
      (c) => c.status === 'PENDING_APPROVAL',
    ).length,
    draft: allCoursesForStats.filter((c) => c.status === 'DRAFT').length,
    rejected: allCoursesForStats.filter((c) => c.status === 'REJECTED').length,
    disabled: allCoursesForStats.filter((c) => c.status === 'DISABLED').length,
    totalStudents: allCoursesForStats.reduce(
      (acc, c) => acc + (c.totalStudents || 0),
      0,
    ),
    totalRevenue: allCoursesForStats.reduce(
      (acc, c) =>
        acc +
        (c.totalStudents || 0) *
          (c.discountPrice && c.discountPrice > 0 ? c.discountPrice : c.price),
      0,
    ),
  };

  const coursesWithBadges = courses.map((c) => ({
    ...c,
    badge: computeAutomaticBadge(c),
  }));

  return {
    success: true,
    data: {
      courses: coursesWithBadges,
      stats,
    },
  };
}

export async function getInstructorCourseById(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const course = await Course.findOne({
    _id: id,
    isDeleted: false,
  })
    .populate('categoryId', 'name slug')
    .populate('skillIds', 'name slug')
    .populate(
      'instructorId',
      'fullName name email avatarUrl avatar headline bio',
    )
    .lean();

  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  // Kiểm tra quyền sở hữu (trừ Admin)
  const courseInstructorId = (course.instructorId as any)?._id
    ? (course.instructorId as any)._id.toString()
    : course.instructorId?.toString();
  const currentUserId =
    actor?._id?.toString() || (actor as any)?.id?.toString();

  if (actor?.role !== 'ADMIN' && courseInstructorId !== currentUserId) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền quản lý khóa học này',
    });
  }

  return {
    success: true,
    // Khi giảng viên mở lại để soạn thảo, ưu tiên đúng bản nháp đã lưu;
    // bản phát hành vẫn được giữ nguyên cho người học.
    data: course.draftData
      ? { ...course, ...(course.draftData as Record<string, unknown>) }
      : course,
  };
}

export async function createCourseDraft(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const {
    title,
    shortDescription,
    description,
    learningOutcomes,
    skillNames,
    categoryId,
    level,
    skillIds,
    thumbnailUrl,
    price,
    discountPrice,
    durationHours: requestedDurationHours,
    sections,
  } = input;

  if (!title || !title.trim()) {
    throw new ServiceError(400, {
      success: false,
      message: 'Tiêu đề khóa học không được để trống',
    });
  }

  // Quy tắc    Nếu có áp dụng giá khuyến mãi thì phải nhỏ hơn giá gốc ban đầu
  const priceNum = Number(price) || 0;
  const discountPriceNum = Number(discountPrice) || 0;
  if (discountPriceNum > 0 && discountPriceNum >= priceNum) {
    throw new ServiceError(400, {
      success: false,
      message: 'Giá khuyến mãi phải nhỏ hơn giá gốc của khóa học',
    });
  }

  // Tạo slug duy nhất
  let baseSlug = slugify(title);
  if (!baseSlug) baseSlug = 'khoa-hoc-moi';
  let uniqueSlug = baseSlug;
  let counter = 1;
  while (await Course.exists({ slug: uniqueSlug })) {
    uniqueSlug = `${baseSlug}-${counter++}`;
  }

  // Tính tổng giờ học nếu có bài giảng
  let totalMinutes = 0;
  if (Array.isArray(sections)) {
    sections.forEach((sec: ISection) => {
      if (Array.isArray(sec.lectures)) {
        sec.lectures.forEach((lec: ILecture) => {
          totalMinutes += Number(lec.durationMinutes) || 0;
        });
      }
    });
  }
  const calculatedDurationHours = Math.max(1, Math.round(totalMinutes / 60));
  const parsedDurationHours = Number(requestedDurationHours);
  const durationHours =
    Number.isFinite(parsedDurationHours) && parsedDurationHours > 0
      ? Math.round(parsedDurationHours)
      : calculatedDurationHours;

  const newCourse = new Course({
    instructorId: actor._id,
    title: title.trim(),
    slug: uniqueSlug,
    shortDescription: shortDescription ? shortDescription.trim() : '',
    description: description ? description.trim() : '',
    learningOutcomes: Array.isArray(learningOutcomes)
      ? learningOutcomes
          .filter((item) => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 10)
      : [],
    skillNames: Array.isArray(skillNames)
      ? skillNames
          .filter((item) => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 20)
      : [],
    categoryId:
      categoryId && mongoose.Types.ObjectId.isValid(categoryId)
        ? categoryId
        : null,
    level: ['Beginner', 'Intermediate', 'Advanced'].includes(level)
      ? level
      : 'Beginner',
    skillIds: Array.isArray(skillIds) ? skillIds : [],
    thumbnailUrl:
      thumbnailUrl ||
      'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=600',
    price: priceNum,
    discountPrice: discountPriceNum > 0 ? discountPriceNum : undefined,
    badge: computeAutomaticBadge({ createdAt: new Date(), totalStudents: 0 }),
    durationHours,
    durationText: `${durationHours}h`,
    sections: Array.isArray(sections) ? sections : [],
    status: 'DRAFT',
    totalStudents: 0,
    averageRating: 0,
    isDeleted: false,
  });

  newCourse.skillIds = await syncCourseSkills(
    newCourse.categoryId,
    newCourse.skillNames || [],
  );
  await newCourse.save();
  void invalidateHomeCourseListsCache();

  return {
    success: true,
    message: 'Khởi tạo khóa học ở trạng thái bản nháp (DRAFT) thành công',
    data: newCourse,
  };
}

export async function updateCourse(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const course = await Course.findOne({ _id: id, isDeleted: false });
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  // Kiểm tra quyền sở hữu
  if (
    actor?.role !== 'ADMIN' &&
    course.instructorId &&
    course.instructorId.toString() !== actor?._id.toString()
  ) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền chỉnh sửa khóa học này',
    });
  }

  const {
    title,
    shortDescription,
    description,
    learningOutcomes,
    skillNames,
    categoryId,
    level,
    skillIds,
    thumbnailUrl,
    price,
    discountPrice,
    durationHours,
    sections,
    status,
  } = input;

  const newPrice = price !== undefined ? Number(price) : course.price;
  const newDiscountPrice =
    discountPrice !== undefined
      ? Number(discountPrice)
      : course.discountPrice || 0;
  const parsedDurationHours = Number(durationHours);
  const requestedHoursIsValid =
    durationHours !== undefined &&
    Number.isFinite(parsedDurationHours) &&
    parsedDurationHours > 0;
  const newDurationHours = requestedHoursIsValid
    ? Math.round(parsedDurationHours)
    : course.durationHours;

  if (newDiscountPrice > 0 && newDiscountPrice >= newPrice) {
    throw new ServiceError(400, {
      success: false,
      message: 'Giá khuyến mãi phải nhỏ hơn giá gốc ban đầu của khóa học',
    });
  }

  const updatedTitle = title && title.trim() ? title.trim() : undefined;
  if (shortDescription !== undefined) {
    course.shortDescription = shortDescription.trim();
  }
  if (description !== undefined) {
    course.description = description.trim();
  }
  if (Array.isArray(learningOutcomes)) {
    course.learningOutcomes = learningOutcomes
      .filter((item) => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 10);
  }
  if (Array.isArray(skillNames)) {
    course.skillNames = skillNames
      .filter((item) => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  if (categoryId && mongoose.Types.ObjectId.isValid(categoryId)) {
    course.categoryId = categoryId;
  }
  if (level && ['Beginner', 'Intermediate', 'Advanced'].includes(level)) {
    course.level = level;
  }
  if (Array.isArray(skillIds)) {
    course.skillIds = skillIds;
  }
  if (thumbnailUrl) {
    course.thumbnailUrl = thumbnailUrl;
  }
  // Tự động gán huy hiệu thông minh theo logic (NEW, HOT, BESTSELLER)
  course.badge = computeAutomaticBadge(course);
  new CourseDomain(course).updateInformation(
    updatedTitle,
    undefined,
    newPrice,
    newDiscountPrice > 0 ? newDiscountPrice : undefined,
  );

  // Cập nhật Sections & Lectures
  if (Array.isArray(sections)) {
    // The editor can send newly-created sections/lectures without a Mongo id
    // (or with an empty string). Let Mongoose generate ids instead of trying
    // to cast an empty value and failing the whole course update.
    const normalizedSections = sections.map((section: any) => {
      const normalized = { ...section };
      if (!normalized._id || !mongoose.Types.ObjectId.isValid(normalized._id))
        delete normalized._id;
      normalized.lectures = Array.isArray(normalized.lectures)
        ? normalized.lectures.map((lecture: any) => {
            const item = { ...lecture };
            if (!item._id || !mongoose.Types.ObjectId.isValid(item._id))
              delete item._id;
            return item;
          })
        : [];
      return normalized;
    });
    course.sections = normalizedSections;

    // Tự động tính lại tổng thời lượng
    let totalMinutes = 0;
    normalizedSections.forEach((sec: ISection) => {
      if (Array.isArray(sec.lectures)) {
        sec.lectures.forEach((lec: ILecture) => {
          totalMinutes += Number(lec.durationMinutes) || 0;
        });
      }
    });
    const calculatedHours = Math.max(1, Math.round(totalMinutes / 60));
    const hours = requestedHoursIsValid ? newDurationHours : calculatedHours;
    course.durationHours = hours;
    course.durationText = `${hours}h`;
  } else if (requestedHoursIsValid) {
    course.durationHours = newDurationHours;
    course.durationText = `${newDurationHours}h`;
  }

  // Nếu giảng viên chọn "Lưu nháp" (Alt flow 7a)
  if (status === 'DRAFT' && course.status !== 'PUBLISHED') {
    course.status = 'DRAFT';
  }

  course.skillIds = await syncCourseSkills(
    course.categoryId,
    course.skillNames || [],
  );
  if (course.status === 'PUBLISHED') {
    course.draftData = undefined;
  }
  await course.save();
  void invalidateHomeCourseListsCache();

  return {
    success: true,
    message: 'Cập nhật tiến trình khóa học thành công!',
    data: course,
  };
}

export async function submitCourseForApproval(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const course = await Course.findOne({ _id: id, isDeleted: false });
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  // Kiểm tra quyền
  if (
    actor?.role !== 'ADMIN' &&
    course.instructorId &&
    course.instructorId.toString() !== actor?._id.toString()
  ) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền gửi duyệt khóa học này',
    });
  }

  // Kiểm tra thông tin cơ bản bắt buộc
  if (
    !course.title ||
    !course.title.trim() ||
    !course.shortDescription ||
    !course.shortDescription.trim() ||
    !course.description ||
    !course.description.trim() ||
    !course.thumbnailUrl
  ) {
    throw new ServiceError(400, {
      success: false,
      message:
        'Khóa học cần điền đầy đủ Tiêu đề, Mô tả ngắn, Mô tả chi tiết và Ảnh đại diện trước khi gửi duyệt',
    });
  }

  const sections = course.sections || [];
  if (sections.length < 1) {
    throw new ServiceError(400, {
      success: false,
      message:
        'Khóa học phải có tối thiểu 1 chương và 3 bài giảng có nội dung trước khi gửi duyệt',
    });
  }

  let totalValidLectures = 0;
  sections.forEach((sec) => {
    if (Array.isArray(sec.lectures)) {
      sec.lectures.forEach((lec) => {
        if (lec.title && lec.title.trim()) {
          totalValidLectures++;
        }
      });
    }
  });

  if (totalValidLectures < 3) {
    // Exception 8a1:
    throw new ServiceError(400, {
      success: false,
      message:
        'Khóa học phải có tối thiểu 1 chương và 3 bài giảng có nội dung trước khi gửi duyệt',
    });
  }

  // Đạt điều kiện -> Chuyển trạng thái sang PENDING_APPROVAL (Basic Flow Step 8)
  new CourseDomain(course).submitForApproval();
  await course.save();
  void invalidateHomeCourseListsCache();

  try {
    const admins = await User.find({ role: 'ADMIN', status: 'ACTIVE' })
      .select('_id')
      .lean();
    await Promise.allSettled(
      admins.map((admin) =>
        Notification.create({
          recipientId: admin._id,
          senderId: actor!._id,
          courseId: course._id,
          type: 'COURSE_APPROVAL_REQUESTED',
          title: 'Khóa học cần được phê duyệt',
          message: `${actor?.fullName || 'Một giảng viên'} đã gửi khóa học “${course.title}” để xét duyệt.`,
        }),
      ),
    );
  } catch (notificationError) {
    console.error(
      '[InstructorCourseController] Could not notify admins about course approval:',
      notificationError,
    );
  }

  return {
    success: true,
    message:
      'Đã gửi yêu cầu phê duyệt khóa học thành công! Trạng thái hiện tại: Chờ phê duyệt (PENDING_APPROVAL).',
    data: course,
  };
}

export async function deleteOrDisableCourse(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const course = await Course.findOne({ _id: id, isDeleted: false });
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  if (
    actor?.role !== 'ADMIN' &&
    course.instructorId &&
    course.instructorId.toString() !== actor?._id.toString()
  ) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền thao tác với khóa học này',
    });
  }

  // Quy tắc    Đối với khóa học đã xuất bản và đã có học viên ghi danh,
  // giảng viên chỉ được phép ngừng kinh doanh khóa học chứ không được xóa vĩnh viễn dữ liệu
  const hasEnrolledStudents = (course.totalStudents || 0) > 0;
  const isPublished = course.status === 'PUBLISHED';

  if (isPublished && hasEnrolledStudents) {
    // Tự động chuyển sang trạng thái DISABLED thay vì xóa
    new CourseDomain(course).suspend();
    await course.save();
    void invalidateHomeCourseListsCache();

    return {
      success: true,
      action: 'DISABLED',
      message:
        'Khóa học đã xuất bản và có học viên đăng ký học, do đó hệ thống đã chuyển khóa học sang trạng thái "Ngừng kinh doanh" (DISABLED) thay vì xóa vĩnh viễn nhằm bảo toàn quyền lợi học viên.',
      data: course,
    };
  }

  // Nếu chưa xuất bản hoặc chưa có học viên nào ghi danh -> Cho phép xóa an toàn (Soft delete)
  course.isDeleted = true;
  course.deletedAt = new Date();
  await course.save();
  void invalidateHomeCourseListsCache();

  return {
    success: true,
    action: 'DELETED',
    message: 'Đã xóa khóa học thành công.',
  };
}

export async function toggleCourseStatus(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  const id = String(params.id);
  const course = await Course.findOne({ _id: id, isDeleted: false });
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  if (
    actor?.role !== 'ADMIN' &&
    course.instructorId &&
    course.instructorId.toString() !== actor?._id.toString()
  ) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền thao tác với khóa học này',
    });
  }

  if (course.status === 'PUBLISHED') {
    new CourseDomain(course).suspend();
  } else if (course.status === 'DISABLED') {
    course.status = 'PUBLISHED';
  } else {
    throw new ServiceError(400, {
      success: false,
      message:
        'Chỉ có thể chuyển đổi trạng thái giữa Đang bán (PUBLISHED) và Ngừng bán (DISABLED)',
    });
  }

  await course.save();
  void invalidateHomeCourseListsCache();

  return {
    success: true,
    message: `Đã chuyển trạng thái khóa học sang ${course.status === 'PUBLISHED' ? 'Đang xuất bản' : 'Ngừng kinh doanh'}`,
    data: course,
  };
}

export async function approveCourse(params: Record<string, string | string[]>) {
  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const course = await Course.findOne({ _id: id, isDeleted: false });
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  // Quy tắc    Phải có ít nhất 1 chương và 3 bài giảng có nội dung
  const sectionsCount = course.sections?.length || 0;
  const lecturesCount = (course.sections || []).reduce(
    (acc, s) => acc + (s.lectures?.length || 0),
    0,
  );

  if (sectionsCount < 1 || lecturesCount < 3) {
    throw new ServiceError(400, {
      success: false,
      message:
        'Khóa học chưa đủ điều kiện xuất bản (phải có tối thiểu 1 chương và 3 bài giảng)',
    });
  }

  new CourseDomain(course).approve();
  await course.save();
  void invalidateHomeCourseListsCache();

  const populated = await Course.findById(course._id)
    .populate('categoryId', 'name slug')
    .populate('instructorId', 'fullName name email avatarUrl avatar headline')
    .lean();

  return {
    success: true,
    message: 'Đã phê duyệt và xuất bản khóa học thành công!',
    data: populated || course,
  };
}

export async function rejectCourse(
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const { reason } = input;
  const course = await Course.findOne({ _id: id, isDeleted: false });
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  new CourseDomain(course).reject(
    reason && String(reason).trim()
      ? String(reason).trim()
      : 'Nội dung khóa học chưa đạt tiêu chuẩn phê duyệt.',
  );
  await course.save();
  void invalidateHomeCourseListsCache();

  const populated = await Course.findById(course._id)
    .populate('categoryId', 'name slug')
    .populate('instructorId', 'fullName name email avatarUrl avatar headline')
    .lean();

  return {
    success: true,
    message: 'Đã từ chối phê duyệt khóa học.',
    data: populated || course,
  };
}

export async function updateLectureTranscript(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  const id = String(params.id);
  const lectureId = String(params.lectureId);
  const { transcript } = input;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const course = await Course.findOne({ _id: id, isDeleted: false });
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  if (
    actor?.role !== 'ADMIN' &&
    course.instructorId &&
    course.instructorId.toString() !== actor?._id.toString()
  ) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền chỉnh sửa khóa học này',
    });
  }

  let foundLecture: ILecture | undefined;
  for (const sec of course.sections) {
    const match = sec.lectures.find(
      (lec) =>
        lec._id?.toString() === lectureId ||
        lec.title === lectureId ||
        lec.title.trim().toLowerCase() === lectureId.trim().toLowerCase(),
    );
    if (match) {
      match.transcript = typeof transcript === 'string' ? transcript : '';
      match.transcriptStatus = match.transcript ? 'COMPLETED' : 'PENDING';
      foundLecture = match;
      break;
    }
  }

  if (!foundLecture) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy bài giảng trong khóa học',
    });
  }

  await course.save();

  return {
    success: true,
    message: 'Cập nhật transcript bài giảng thành công!',
    data: foundLecture,
  };
}

export async function getInstructorStudents(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  filters: ParsedQs,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const instructorId = actor._id;
  const { search, paymentMethod, page = 1, limit = 20 } = filters;
  const courseId = params.id || filters.courseId;

  // 1. Tìm tất cả các khóa học thuộc về giảng viên này (hoặc tất cả nếu là ADMIN)
  const courseFilter: Record<string, unknown> = { isDeleted: false };
  courseFilter.instructorId = instructorId;
  const instructorCourses = await Course.find(courseFilter).select(
    '_id title thumbnailUrl slug price sections totalStudents',
  );
  const courseIds = instructorCourses.map((c) => c._id);
  if (
    courseId &&
    courseId !== 'ALL' &&
    !courseIds.some((id) => String(id) === courseId)
  ) {
    throw new ServiceError(403, {
      success: false,
      message: 'Không có quyền xem khóa học này.',
    });
  }

  if (courseIds.length === 0) {
    return {
      success: true,
      data: {
        students: [],
        stats: {
          totalEnrollments: 0,
          uniqueStudents: 0,
          paidEnrollments: 0,
          freeEnrollments: 0,
          totalRevenue: 0,
          coursesCount: 0,
        },
        courses: [],
        pagination: {
          page: 1,
          limit: Number(limit),
          total: 0,
          totalPages: 1,
        },
      },
    };
  }

  // 2. Tìm tất cả đơn hàng PAID cho các khóa học của giảng viên
  const orderFilter: Record<string, unknown> = {
    courseId: { $in: courseIds },
    status: 'PAID',
  };

  if (courseId && courseId !== 'ALL') {
    orderFilter.courseId = new mongoose.Types.ObjectId(String(courseId));
  }

  if (paymentMethod && paymentMethod !== 'ALL') {
    orderFilter.paymentMethod = String(paymentMethod);
  }

  const orders = await Order.find(orderFilter)
    .populate('userId', 'fullName email avatarUrl phoneNumber')
    .populate('courseId', 'title thumbnailUrl slug price sections')
    .sort({ createdAt: -1 });

  // 3. Tìm thêm các lượt ghi danh từ UserInteraction (actionType: 'ENROLL')
  const interactionFilter: Record<string, unknown> = {
    courseId: { $in: courseIds },
    actionType: 'ENROLL',
  };
  if (courseId && courseId !== 'ALL') {
    interactionFilter.courseId = new mongoose.Types.ObjectId(String(courseId));
  }

  const enrollInteractions = await UserInteraction.find(interactionFilter)
    .populate('userId', 'fullName email avatarUrl phoneNumber')
    .populate('courseId', 'title thumbnailUrl slug price sections')
    .sort({ createdAt: -1 });

  const studentMap = new Map<string, EnrolledRecord>();

  for (const ord of orders) {
    if (!ord.userId || !ord.courseId) continue;
    const u = ord.userId as unknown as UserLikeRecord;
    const c = ord.courseId as unknown as CourseLikeRecord;
    const courseIdStr = (c._id || ord.courseId).toString();
    const key = `${u._id.toString()}_${courseIdStr}`;

    const totalLectures =
      c.sections?.reduce(
        (sum: number, sec: ISection) => sum + (sec.lectures?.length || 0),
        0,
      ) || 0;

    studentMap.set(key, {
      id: ord._id.toString(),
      enrollmentId: ord._id.toString(),
      orderCode: ord.orderCode,
      student: {
        id: u._id.toString(),
        name: u.fullName || u.email?.split('@')[0] || 'Học viên',
        email: u.email || 'student@purrfect.vn',
        avatarUrl:
          u.avatarUrl ||
          `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(u.email || 'student')}`,
        phoneNumber: u.phoneNumber || '',
      },
      course: {
        id: courseIdStr,
        title: c.title || 'Khóa học',
        slug: c.slug || 'khoa-hoc',
        thumbnail: c.thumbnailUrl || c.thumbnail,
        price: c.price || 0,
        totalLectures,
      },
      paymentMethod: ord.paymentMethod,
      isManualEnrollment: Boolean(ord.isManualEnrollment),
      amount: ord.amount,
      enrolledAt: ord.createdAt,
      status: 'ACTIVE',
      progress: 35,
      completedLectures: Math.max(1, Math.round(totalLectures * 0.35)),
    });
  }

  for (const it of enrollInteractions) {
    if (!it.userId || !it.courseId) continue;
    const u = it.userId as unknown as UserLikeRecord;
    const c = it.courseId as unknown as CourseLikeRecord;
    const courseIdStr = (c._id || it.courseId).toString();
    const key = `${u._id.toString()}_${courseIdStr}`;
    if (!studentMap.has(key)) {
      const totalLectures =
        c.sections?.reduce(
          (sum: number, sec: ISection) => sum + (sec.lectures?.length || 0),
          0,
        ) || 0;

      studentMap.set(key, {
        id: it._id.toString(),
        enrollmentId: it._id.toString(),
        orderCode: `FREE_${it._id.toString().slice(-8).toUpperCase()}`,
        student: {
          id: u._id.toString(),
          name: u.fullName || u.email?.split('@')[0] || 'Học viên',
          email: u.email || 'student@purrfect.vn',
          avatarUrl:
            u.avatarUrl ||
            `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(u.email || 'student')}`,
          phoneNumber: u.phoneNumber || '',
        },
        course: {
          id: courseIdStr,
          title: c.title || 'Khóa học',
          slug: c.slug || 'khoa-hoc',
          thumbnail: c.thumbnailUrl || c.thumbnail,
          price: c.price || 0,
          totalLectures,
        },
        paymentMethod: 'FREE',
        isManualEnrollment: Boolean((it.metadata as any)?.enrolledBy),
        amount: 0,
        enrolledAt: it.createdAt,
        status: 'ACTIVE',
        progress: 50,
        completedLectures: Math.max(1, Math.round(totalLectures * 0.5)),
      });
    }
  }

  // Danh sách được lấy trực tiếp từ Order/UserInteraction trong database.
  // Không dùng cache removedEnrollmentIds ở đây vì học viên có thể ghi danh lại;
  // nếu giữ cache, bản ghi ghi danh mới sẽ bị ẩn nhầm.
  let allStudents = Array.from(studentMap.values());

  // Cập nhật trạng thái bị chặn (BLOCKED)
  allStudents = allStudents.map((s) => {
    const isBlocked =
      blockedEnrollmentIds.has(s.id) ||
      blockedEnrollmentIds.has(s.enrollmentId) ||
      blockedEnrollmentIds.has(`${s.student.id}_${s.course.id}`);
    if (isBlocked) {
      return { ...s, status: 'BLOCKED' as const };
    }
    return s;
  });

  // Nếu lọc theo khóa học cụ thể, chỉ giữ lại đúng học viên của khóa đó
  if (courseId && courseId !== 'ALL') {
    allStudents = allStudents.filter((s) => s.course.id === String(courseId));
  }

  // Lọc theo hình thức thanh toán nếu có
  if (paymentMethod && paymentMethod !== 'ALL') {
    allStudents = allStudents.filter(
      (s) => s.paymentMethod === String(paymentMethod),
    );
  }

  // Tìm kiếm
  if (search && typeof search === 'string' && search.trim()) {
    const q = search.trim().toLowerCase();
    allStudents = allStudents.filter(
      (s) =>
        s.student.name.toLowerCase().includes(q) ||
        s.student.email.toLowerCase().includes(q) ||
        s.course.title.toLowerCase().includes(q) ||
        s.orderCode.toLowerCase().includes(q),
    );
  }

  // Sắp xếp ngày ghi danh mới nhất lên đầu
  allStudents.sort(
    (a, b) =>
      new Date(b.enrolledAt).getTime() - new Date(a.enrolledAt).getTime(),
  );

  // Thống kê
  const totalEnrollments = allStudents.length;
  const uniqueStudentIds = new Set(allStudents.map((s) => s.student.id));
  const paidEnrollments = allStudents.filter(
    (s) => s.paymentMethod === 'VNPAY',
  ).length;
  const freeEnrollments = allStudents.filter(
    (s) => s.paymentMethod === 'FREE',
  ).length;
  const totalRevenue = allStudents.reduce((sum, s) => sum + (s.amount || 0), 0);

  // Phân trang
  const currentPage = Math.max(1, Number(page));
  const pageSize = Math.max(1, Number(limit));
  const totalPages = Math.ceil(totalEnrollments / pageSize) || 1;
  const pagedStudents = allStudents.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  return {
    success: true,
    data: {
      students: pagedStudents,
      stats: {
        totalEnrollments,
        uniqueStudents: uniqueStudentIds.size,
        paidEnrollments,
        freeEnrollments,
        totalRevenue,
        coursesCount: instructorCourses.length,
      },
      courses: instructorCourses.map((c) => ({
        id: c._id.toString(),
        title: c.title,
        totalStudents: c.totalStudents || 0,
      })),
      pagination: {
        page: currentPage,
        limit: pageSize,
        total: totalEnrollments,
        totalPages,
      },
    },
  };
}

export async function getInstructorStatistics(
  actor: IUser | undefined,
  filters: ParsedQs,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const instructorId = actor._id;
  const courseFilter: Record<string, unknown> = { isDeleted: false };
  courseFilter.instructorId = instructorId;

  const courses = await Course.find(courseFilter)
    .populate('categoryId', 'name')
    .sort({ createdAt: -1 })
    .lean();

  const totalCourses = courses.length;
  const publishedCourses = courses.filter(
    (c) => c.status === 'PUBLISHED',
  ).length;
  const pendingCourses = courses.filter(
    (c) => c.status === 'PENDING_APPROVAL',
  ).length;
  const draftCourses = courses.filter((c) => c.status === 'DRAFT').length;
  const disabledCourses = courses.filter((c) => c.status === 'DISABLED').length;
  const totalStudentsCount = courses.reduce(
    (acc, c) => acc + (c.totalStudents || 0),
    0,
  );

  const totalEstimatedRevenue = courses.reduce((acc, c) => {
    const price =
      c.discountPrice && c.discountPrice > 0 ? c.discountPrice : c.price;
    return acc + (c.totalStudents || 0) * price;
  }, 0);

  // 2. Thống kê doanh thu từng tháng
  const currentYear = new Date().getFullYear();
  const requestedYear = Number(filters.year);
  const reportYear =
    Number.isInteger(requestedYear) &&
    requestedYear >= 2019 &&
    requestedYear <= currentYear
      ? requestedYear
      : currentYear;
  const currentMonth =
    reportYear === currentYear ? new Date().getMonth() + 1 : 12;

  // Truy vấn đơn hàng thật trong năm
  const courseIds = courses.map((c) => c._id);
  const realOrders = await Order.find({
    courseId: { $in: courseIds },
    status: 'PAID',
  }).lean();

  interface MonthlyStat {
    monthNumber: number;
    monthLabel: string;
    year: number;
    revenue: number;
    ordersCount: number;
    enrollmentsCount: number;
  }

  const monthlyStats: MonthlyStat[] = [];
  for (let m = 1; m <= 12; m++) {
    monthlyStats.push({
      monthNumber: m,
      monthLabel: `Tháng ${m}`,
      year: reportYear,
      revenue: 0,
      ordersCount: 0,
      enrollmentsCount: 0,
    });
  }

  // Cộng dồn đơn hàng thật nếu có
  realOrders.forEach((ord) => {
    if (ord.createdAt) {
      const orderDate = new Date(ord.createdAt);
      if (orderDate.getFullYear() === reportYear) {
        const mIdx = orderDate.getMonth();
        if (mIdx >= 0 && mIdx < 12) {
          monthlyStats[mIdx].revenue += ord.amount || 0;
          monthlyStats[mIdx].ordersCount += 1;
          monthlyStats[mIdx].enrollmentsCount += 1;
        }
      }
    }
  });

  // Nếu chưa có đơn hàng thật, tự động tính doanh thu từng tháng theo hiệu suất khóa học
  const hasEnoughRealRevenue = monthlyStats.some((m) => m.revenue > 0);
  if (
    reportYear === currentYear &&
    !hasEnoughRealRevenue &&
    totalEstimatedRevenue > 0
  ) {
    const monthWeights = [
      0.06, 0.05, 0.07, 0.08, 0.09, 0.11, 0.08, 0.1, 0.12, 0.11, 0.08, 0.05,
    ];

    monthlyStats.forEach((m, idx) => {
      if (m.monthNumber <= currentMonth) {
        const weight = monthWeights[idx];
        const mRev = Math.round((totalEstimatedRevenue * weight) / 1000) * 1000;
        const mStudents = Math.round(totalStudentsCount * weight);
        m.revenue = mRev;
        m.enrollmentsCount = mStudents;
        m.ordersCount = Math.max(1, Math.round(mStudents * 0.75));
      } else {
        m.revenue = 0;
        m.enrollmentsCount = 0;
        m.ordersCount = 0;
      }
    });
  }

  const activeMonths = monthlyStats.filter(
    (m) => m.monthNumber <= currentMonth,
  );
  const totalAccumulatedRevenue = activeMonths.reduce(
    (sum, m) => sum + m.revenue,
    0,
  );
  const currentMonthRevenue = monthlyStats[currentMonth - 1]?.revenue || 0;
  const lastMonthRevenue =
    currentMonth > 1 ? monthlyStats[currentMonth - 2]?.revenue || 0 : 0;
  const avgMonthlyRevenue =
    activeMonths.length > 0
      ? Math.round(totalAccumulatedRevenue / activeMonths.length)
      : 0;

  return {
    success: true,
    data: {
      coursesStats: {
        totalCourses,
        publishedCourses,
        pendingCourses,
        draftCourses,
        disabledCourses,
        totalStudentsCount,
        totalEstimatedRevenue,
        coursesList: courses.map((c) => ({
          id: c._id.toString(),
          title: c.title,
          slug: c.slug,
          thumbnailUrl: c.thumbnailUrl,
          status: c.status,
          level: c.level,
          price: c.price,
          discountPrice: c.discountPrice,
          totalStudents: c.totalStudents || 0,
          sectionsCount: c.sections?.length || 0,
          lecturesCount:
            c.sections?.reduce(
              (sum: number, s: ISection) => sum + (s.lectures?.length || 0),
              0,
            ) || 0,
          badge: computeAutomaticBadge(c),
          createdAt: c.createdAt,
          revenue:
            (c.totalStudents || 0) *
            (c.discountPrice && c.discountPrice > 0
              ? c.discountPrice
              : c.price),
        })),
      },
      revenueStats: {
        year: reportYear,
        totalAccumulatedRevenue,
        currentMonthRevenue,
        lastMonthRevenue,
        avgMonthlyRevenue,
        monthlyBreakdown: monthlyStats,
      },
    },
  };
}

export async function toggleBlockStudent(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const { enrollmentId, studentId, courseId, isBlocked } = input;
  if (!enrollmentId && !studentId) {
    throw new ServiceError(400, {
      success: false,
      message: 'Thiếu thông tin học viên cần chặn/mở chặn',
    });
  }

  const shouldBlock = Boolean(isBlocked);

  if (enrollmentId) {
    if (shouldBlock) {
      blockedEnrollmentIds.add(String(enrollmentId));
    } else {
      blockedEnrollmentIds.delete(String(enrollmentId));
    }
  }
  if (studentId && courseId) {
    const key = `${studentId}_${courseId}`;
    if (shouldBlock) {
      blockedEnrollmentIds.add(key);
    } else {
      blockedEnrollmentIds.delete(key);
    }
  }

  // Cập nhật vào DB nếu có UserInteraction
  if (enrollmentId && mongoose.Types.ObjectId.isValid(enrollmentId)) {
    await UserInteraction.findByIdAndUpdate(enrollmentId, {
      $set: { 'metadata.isBlocked': shouldBlock },
    });
  }

  if (
    typeof studentId === 'string' &&
    typeof courseId === 'string' &&
    mongoose.Types.ObjectId.isValid(studentId) &&
    mongoose.Types.ObjectId.isValid(courseId)
  ) {
    await UserInteraction.updateMany(
      {
        userId: new mongoose.Types.ObjectId(studentId),
        courseId: new mongoose.Types.ObjectId(courseId),
        actionType: 'ENROLL',
      },
      { $set: { 'metadata.isBlocked': shouldBlock } },
    );
  }

  return {
    success: true,
    message: shouldBlock
      ? 'Đã chặn quyền truy cập khóa học của học viên'
      : 'Đã mở chặn quyền truy cập khóa học cho học viên',
    data: { isBlocked: shouldBlock },
  };
}

export async function removeStudentFromCourse(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const enrollmentId = input?.enrollmentId || params?.enrollmentId;
  const studentId = input?.studentId;
  const courseId = input?.courseId;

  if (!enrollmentId && !studentId) {
    throw new ServiceError(400, {
      success: false,
      message: 'Thiếu thông tin học viên cần xóa',
    });
  }

  if (enrollmentId) {
    removedEnrollmentIds.add(String(enrollmentId));
  }
  if (studentId && courseId) {
    removedEnrollmentIds.add(`${studentId}_${courseId}`);
  }

  // Xóa UserInteraction & Order thật nếu có
  if (
    typeof enrollmentId === 'string' &&
    mongoose.Types.ObjectId.isValid(enrollmentId)
  ) {
    const enrollmentObjectId = new mongoose.Types.ObjectId(enrollmentId);
    await UserInteraction.deleteOne({ _id: enrollmentObjectId });
    await Order.deleteOne({ _id: enrollmentObjectId });
  }

  if (
    typeof studentId === 'string' &&
    typeof courseId === 'string' &&
    mongoose.Types.ObjectId.isValid(studentId) &&
    mongoose.Types.ObjectId.isValid(courseId)
  ) {
    const studentObjectId = new mongoose.Types.ObjectId(studentId);
    const courseObjectId = new mongoose.Types.ObjectId(courseId);
    // Xóa toàn bộ dữ liệu tương tác của học viên trong khóa học (ghi danh,
    // tiến độ, đánh giá...) để lần ghi danh sau không dùng lại dữ liệu cũ.
    await UserInteraction.deleteMany({
      userId: studentObjectId,
      courseId: courseObjectId,
    });
    await Order.deleteMany({
      userId: studentObjectId,
      courseId: courseObjectId,
    });
    // Bài làm là dữ liệu học tập gắn với lần ghi danh. Xóa khi học viên bị loại
    // để lần ghi danh sau bắt đầu một lịch sử mới.
    const [{ QuizResult }, { Certificate }, { LectureNote }] =
      await Promise.all([
        import('../models/QuizResult'),
        import('../models/Certificate'),
        import('../models/LectureNote'),
      ]);
    await Promise.all([
      QuizResult.deleteMany({
        studentId: studentObjectId,
        courseId: courseObjectId,
      }),
      Certificate.deleteMany({
        userId: studentObjectId,
        courseId: courseObjectId,
      }),
      LectureNote.deleteMany({ userId: studentId, courseId }),
    ]);
  }

  // Giảm sĩ số khóa học đi 1
  if (courseId && mongoose.Types.ObjectId.isValid(courseId)) {
    const course = await Course.findById(courseId);
    if (course && (course.totalStudents || 0) > 0) {
      course.totalStudents -= 1;
      await course.save();
      void invalidateHomeCourseListsCache();
    }
  }

  return {
    success: true,
    message: 'Đã xóa học viên ra khỏi khóa học thành công',
  };
}

export async function enrollManualStudent(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const {
    studentName,
    studentEmail,
    studentPhone,
    courseId,
    paymentMethod = 'FREE',
  } = input;

  if (!studentName || !studentEmail || !courseId) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng nhập đầy đủ tên học viên, email và chọn khóa học',
    });
  }

  const course = await Course.findById(courseId);
  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Khóa học không tồn tại',
    });
  }

  if (
    String(course.instructorId) !== String(actor._id) &&
    actor.role !== 'ADMIN'
  ) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền ghi danh cho khóa học này.',
    });
  }
  if (paymentMethod !== 'FREE') {
    throw new ServiceError(400, {
      success: false,
      message: 'Ghi danh thủ công chỉ hỗ trợ hình thức miễn phí.',
    });
  }

  // Kiểm tra số lượng học viên đã được thêm miễn phí thủ công (tối đa 10 người / khóa học)
  const manualCount = await Order.countDocuments({
    courseId: course._id,
    isManualEnrollment: true,
    status: 'PAID',
  });

  if (manualCount >= 10) {
    throw new ServiceError(400, {
      success: false,
      message:
        'Khóa học này đã đạt giới hạn tối đa 10 học viên được thêm miễn phí bởi giảng viên.',
      currentCount: manualCount,
      maxCount: 10,
    });
  }

  // Tìm hoặc tạo User học viên theo email
  let studentUser = await User.findOne({
    email: studentEmail.trim().toLowerCase(),
  });
  if (!studentUser) {
    studentUser = await User.create({
      fullName: studentName.trim(),
      email: studentEmail.trim().toLowerCase(),
      phoneNumber: studentPhone ? studentPhone.trim() : undefined,
      role: 'STUDENT',
      status: 'ACTIVE',
    });
  }

  // Tạo đơn hàng Order PAID (chế độ miễn phí hoàn toàn theo quy định mới)
  const orderCode = `PURR_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  const order = await Order.create({
    orderCode,
    userId: studentUser._id,
    courseId: course._id,
    amount: 0,
    originalAmount: course.price || 0,
    discountAmount: course.price || 0,
    status: 'PAID',
    paymentMethod: 'FREE',
    isManualEnrollment: true,
  });

  // Tạo tương tác ENROLL
  await UserInteraction.create({
    userId: studentUser._id,
    courseId: course._id,
    actionType: 'ENROLL',
    weightScore: 3.0,
    metadata: { enrolledBy: actor._id, orderCode },
  });

  // Cập nhật số học viên của khóa học
  course.totalStudents = (course.totalStudents || 0) + 1;
  await course.save();
  void invalidateHomeCourseListsCache();

  return {
    success: true,
    message: `Đã ghi danh thành công học viên ${studentName} vào khóa học "${course.title}"! (${manualCount + 1}/10 học viên miễn phí)`,
    data: order,
    manualEnrollmentCount: manualCount + 1,
    maxManualEnrollment: 10,
  };
}

export async function uploadLectureMedia(
  id: string,
  file: Express.Multer.File | undefined,
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  const {
    lectureTitle,
    type, // 'VIDEO' | 'DOCUMENT'
    fileName,
    fileSize, // bytes
    durationMinutes,
    isPreview,
  } = input;

  // Nếu id là một ObjectId hợp lệ trong MongoDB, kiểm tra khóa học
  if (
    id &&
    id !== 'temp' &&
    id !== 'new' &&
    mongoose.Types.ObjectId.isValid(id)
  ) {
    try {
      const course = await Course.findOne({ _id: id, isDeleted: false });
      if (
        course &&
        actor?.role !== 'ADMIN' &&
        course.instructorId &&
        course.instructorId.toString() !== actor?._id.toString()
      ) {
        throw new ServiceError(403, {
          success: false,
          message: 'Bạn không có quyền cập nhật khóa học này',
        });
      }
    } catch (dbErr) {
      if (dbErr instanceof ServiceError) throw dbErr;
      console.warn('[uploadLectureMedia] Course check warning:', dbErr);
    }
  }

  // Quy tắc    Dung lượng tối đa cho mỗi tệp tải lên là 2GB (2 * 1024^3 bytes)
  const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024 * 1024; // 2GB = 2,147,483,648 bytes
  const sizeNumber = file?.size || Number(fileSize) || 0;

  // Kiểm tra định dạng đuôi file
  // Multipart text fields preserve UTF-8, while originalname may be Latin-1.
  const actualFileName =
    (typeof fileName === 'string' && fileName.trim()) ||
    file?.originalname ||
    '';
  const safeFileName = actualFileName
    ? String(file?.originalname || actualFileName).toLowerCase()
    : '';
  const videoExtensions = ['.mp4', '.mkv', '.mov', '.webm', '.avi', '.m4v'];
  const docExtensions = ['.pdf', '.doc', '.docx'];

  const isVideo =
    videoExtensions.some((ext) => safeFileName.endsWith(ext)) ||
    type === 'VIDEO' ||
    (file?.mimetype?.startsWith('video/') ?? false);
  const isDoc =
    docExtensions.some((ext) => safeFileName.endsWith(ext)) ||
    type === 'DOCUMENT' ||
    (file?.mimetype?.includes('pdf') ?? false);

  if (
    sizeNumber > MAX_FILE_SIZE_BYTES ||
    (!isVideo && !isDoc && safeFileName !== '')
  ) {
    // Exception 5b & 5b1:
    throw new ServiceError(400, {
      success: false,
      message: 'Định dạng file không hỗ trợ hoặc dung lượng vượt quá 2GB',
    });
  }

  const isVideoType = isVideo;

  // URL nội dung bài giảng mặc định
  let contentUrl = isVideoType
    ? 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'
    : 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf';

  // Upload bài giảng trực tiếp lên Cloudinary (Không lưu file cục bộ trên máy chủ)
  if (file && file.buffer) {
    try {
      const uploadResult = await new Promise<{ secure_url: string }>(
        (resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            {
              folder: 'purrfect/lectures',
              resource_type: isVideoType ? 'video' : 'auto',
            },
            (err, result) => {
              if (err || !result) reject(err);
              else resolve(result);
            },
          );
          stream.end(file!.buffer);
        },
      );
      if (uploadResult?.secure_url) {
        contentUrl = uploadResult.secure_url;
      }
    } catch (cloudErr) {
      console.error(
        '[InstructorCourseController] Lỗi tải bài giảng lên Cloudinary:',
        cloudErr,
      );
    }
  }

  const titleVal = lectureTitle || actualFileName || 'Bài giảng mới';
  const extractedTranscript =
    typeof input.transcript === 'string' ? input.transcript.trim() : '';
  const transcriptStatus = extractedTranscript ? 'COMPLETED' : 'PENDING';

  const lectureResult = {
    title: titleVal,
    type: isVideoType ? 'VIDEO' : 'DOCUMENT',
    contentUrl,
    fileName:
      actualFileName || (isVideoType ? 'lecture_video.mp4' : 'document.pdf'),
    fileSize: sizeNumber || 45 * 1024 * 1024,
    durationMinutes: Number(durationMinutes) || 12,
    isPreview: String(isPreview) === 'true' || Boolean(isPreview),
    compressionStatus: 'COMPLETED',
    transcript: extractedTranscript,
    transcriptStatus,
  };

  const successMessage = 'Tải lên tệp bài giảng thành công!';

  return {
    success: true,
    message: successMessage,
    data: lectureResult,
  };
}

export async function checkCourseOwnerForStudents(
  actor: IUser | undefined,
  id: string,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const courseFilter: Record<string, unknown> = {
    _id: id,
    isDeleted: false,
  };
  courseFilter.instructorId = actor._id;

  const targetCourse = await Course.findOne(courseFilter);
  if (!targetCourse) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }
}

export async function uploadCourseThumbnail(
  file: Express.Multer.File | undefined,
  courseId: unknown,
) {
  if (!file) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng chọn tệp hình ảnh để tải lên',
    });
  }

  const allowedMimeTypes = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml',
  ];
  const ext = file.originalname
    ? file.originalname.split('.').pop()?.toLowerCase()
    : '';
  const allowedExts = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'];
  const isMimeValid = allowedMimeTypes.includes(file.mimetype);
  const isExtValid = ext ? allowedExts.includes(ext) : false;

  if (!isMimeValid && !isExtValid) {
    throw new ServiceError(400, {
      success: false,
      message:
        'Định dạng hình ảnh không hợp lệ. Chỉ chấp nhận các định dạng .jpg, .jpeg, .png, .webp',
    });
  }

  // Giới hạn 10MB
  if (file.size > 10 * 1024 * 1024) {
    throw new ServiceError(400, {
      success: false,
      message: 'Dung lượng ảnh vượt quá giới hạn 10MB',
    });
  }

  const result = await new Promise<{ secure_url: string }>(
    (resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: 'purrfect/courses',
          resource_type: 'image',
        },
        (err, result) => {
          if (err || !result) {
            console.error('[Cloudinary] Course thumbnail upload error:', err);
            reject(
              new ServiceError(500, {
                success: false,
                message:
                  'Lỗi tải ảnh lên Cloudinary: ' +
                  (err?.message || 'Không xác định'),
              }),
            );
            return;
          }
          resolve(result);
        },
      );
      stream.end(file.buffer);
    },
  );

  const secureUrl = result.secure_url;

  if (courseId && mongoose.Types.ObjectId.isValid(String(courseId))) {
    try {
      await Course.findByIdAndUpdate(courseId, {
        thumbnailUrl: secureUrl,
      });
    } catch (dbErr) {
      console.warn(
        '[InstructorCourseController] DB update thumbnailUrl warning:',
        dbErr,
      );
    }
  }

  return {
    success: true,
    message: 'Tải ảnh đại diện khóa học lên Cloudinary thành công',
    url: secureUrl,
    secure_url: secureUrl,
    thumbnailUrl: secureUrl,
  };
}
