import mongoose from 'mongoose';
import { Course } from '../models/Course';
import { LectureNote } from '../models/LectureNote';
import Order from '../models/Order';
import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

const getLecture = async (courseId: string, lectureId: string) => {
  if (
    !mongoose.Types.ObjectId.isValid(courseId) ||
    !mongoose.Types.ObjectId.isValid(lectureId)
  )
    return null;
  const course = await Course.findOne({
    _id: courseId,
    'sections.lectures._id': lectureId,
    isDeleted: false,
  });
  if (!course) return null;
  const lecture = course.sections
    .flatMap((section) => section.lectures || [])
    .find((item) => String(item._id) === lectureId);
  return lecture ? { course, lecture } : null;
};

const canManageNotes = async (user: IUser | undefined, courseId: string) => {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  return Boolean(
    await Order.findOne({ userId: user._id, courseId, status: 'PAID' }),
  );
};

export async function getLectureNotes(
  actor: IUser | undefined,
  courseId: string,
  lectureId: string,
) {
  const userId = actor?._id;

  if (!userId) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập.',
    });
  }
  if (!(await canManageNotes(actor, courseId))) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền xem ghi chú này.',
    });
  }
  const notes = await LectureNote.find({ userId, courseId, lectureId })
    .sort({ timestampSeconds: 1, createdAt: 1 })
    .lean();
  return { success: true, data: notes };
}

export async function createLectureNote(
  actor: IUser | undefined,
  courseId: string,
  lectureId: string,
  input: Record<string, unknown>,
) {
  const userId = actor?._id;

  const content = String(input.content || '').trim();
  const timestampSeconds = Number(input.timestampSeconds);
  if (!userId) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập.',
    });
  }
  if (!content) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng nhập nội dung ghi chú trước khi lưu.',
    });
  }
  const found = await getLecture(courseId, lectureId);
  if (!found) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy bài giảng.',
    });
  }
  if (!(await canManageNotes(actor, courseId))) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền tạo ghi chú.',
    });
  }
  const maxSeconds = Math.max(0, (found.lecture.durationMinutes || 0) * 60);
  if (
    !Number.isFinite(timestampSeconds) ||
    timestampSeconds < 0 ||
    (maxSeconds > 0 && timestampSeconds > maxSeconds)
  ) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mốc thời gian ghi chú không hợp lệ.',
    });
  }
  const note = await LectureNote.create({
    userId,
    courseId,
    lectureId,
    content,
    timestampSeconds: Math.floor(timestampSeconds),
  });
  return { success: true, data: note };
}

export async function updateLectureNote(
  actor: IUser | undefined,
  noteId: string,
  input: Record<string, unknown>,
) {
  const content = String(input.content || '').trim();
  if (!content) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng nhập nội dung ghi chú trước khi lưu.',
    });
  }
  const note = await LectureNote.findOneAndUpdate(
    { _id: noteId, userId: actor?._id },
    { content },
    { new: true },
  );
  if (!note) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy ghi chú hoặc bạn không có quyền sửa.',
    });
  }
  return { success: true, data: note };
}

export async function deleteLectureNote(
  actor: IUser | undefined,
  noteId: string,
) {
  const note = await LectureNote.findOneAndDelete({
    _id: noteId,
    userId: actor?._id,
  });
  if (!note) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy ghi chú hoặc bạn không có quyền xóa.',
    });
  }
  return { success: true, message: 'Đã xóa ghi chú.' };
}
