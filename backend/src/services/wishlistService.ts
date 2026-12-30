import mongoose from 'mongoose';

import WishlistItem from '../models/Wishlist';

import { Course } from '../models/Course';
import { ServiceError } from '../utils/ServiceError';

export async function getWishlist(actor: { id: string } | undefined) {
  const userId = actor?.id;
  if (!userId) {
    throw new ServiceError(401, { message: 'Vui lòng đăng nhập.' });
  }

  const items = await WishlistItem.find({ userId })
    .populate(
      'courseId',
      'title slug thumbnailUrl price discountPrice level durationText durationHours averageRating badge',
    )
    .sort({ createdAt: -1 });

  const validItems = items.filter((item) => item.courseId !== null);

  return {
    items: validItems,
    totalCount: validItems.length,
  };
}

export async function toggleWishlist(
  actor: { id: string } | undefined,
  input: { courseId: string },
) {
  const userId = actor?.id;
  if (!userId) {
    throw new ServiceError(401, {
      message: 'Vui lòng đăng nhập để lưu khóa học yêu thích.',
    });
  }

  const { courseId } = input;
  if (!courseId) {
    throw new ServiceError(400, { message: 'Thiếu mã khóa học (courseId).' });
  }
  if (!mongoose.Types.ObjectId.isValid(courseId)) {
    throw new ServiceError(400, { message: 'Mã khóa học không hợp lệ.' });
  }
  const safeCourseId = new mongoose.Types.ObjectId(courseId);

  const course = await Course.findById(safeCourseId);
  if (!course) {
    throw new ServiceError(404, { message: 'Không tìm thấy khóa học này.' });
  }

  const existing = await WishlistItem.findOne({
    userId,
    courseId: safeCourseId,
  });

  if (existing) {
    await WishlistItem.findByIdAndDelete(existing._id);
    const totalCount = await WishlistItem.countDocuments({ userId });
    return {
      success: true,
      isWishlisted: false,
      message: 'Đã xóa khóa học khỏi danh sách yêu thích.',
      totalCount,
    };
  }

  const newItem = new WishlistItem({
    userId: new mongoose.Types.ObjectId(userId),
    courseId: course._id,
  });
  await newItem.save();

  const totalCount = await WishlistItem.countDocuments({ userId });

  return {
    success: true,
    isWishlisted: true,
    message: 'Đã lưu khóa học vào danh sách yêu thích!',
    totalCount,
  };
}

export async function checkWishlistStatus(
  actor: { id: string } | undefined,
  params: Record<string, string | string[]>,
) {
  const userId = actor?.id;
  const { courseId } = params;

  if (!userId || !courseId) {
    return { isWishlisted: false };
  }

  const existing = await WishlistItem.findOne({ userId, courseId });
  return { isWishlisted: Boolean(existing) };
}
