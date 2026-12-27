import mongoose from 'mongoose';

import CartItem from '../models/Cart';

import { Course } from '../models/Course';

import Order from '../models/Order';

import { UserInteraction } from '../models/UserInteraction';
import { ServiceError } from '../utils/ServiceError';

export async function getCart(actor: { id: string } | undefined) {
  const userId = actor?.id;
  if (!userId) {
    throw new ServiceError(401, { message: 'Vui lòng đăng nhập.' });
  }

  const items = await CartItem.find({ userId })
    .populate(
      'courseId',
      'title slug thumbnailUrl price discountPrice level durationText durationHours averageRating badge',
    )
    .sort({ createdAt: -1 });

  // Lọc bỏ những mục khóa học có thể đã bị xóa khỏi hệ thống
  const validItems = items.filter((item) => item.courseId !== null);

  // Tính tổng tiền giỏ hàng
  let totalAmount = 0;
  for (const item of validItems) {
    const c = item.courseId as unknown as {
      price: number;
      discountPrice?: number;
    };
    const effectivePrice =
      c.discountPrice && c.discountPrice > 0 && c.discountPrice < c.price
        ? c.discountPrice
        : c.price;
    totalAmount += effectivePrice || 0;
  }

  return {
    items: validItems,
    totalCount: validItems.length,
    totalAmount,
  };
}

export async function addToCart(
  actor: { id: string } | undefined,
  input: { courseId: string },
) {
  const userId = actor?.id;
  if (!userId) {
    throw new ServiceError(401, {
      message: 'Vui lòng đăng nhập để thêm vào giỏ hàng.',
    });
  }

  const { courseId } = input;
  if (!courseId) {
    throw new ServiceError(400, { message: 'Thiếu mã khóa học (courseId).' });
  }

  const course = await Course.findById(courseId);
  if (!course) {
    throw new ServiceError(404, { message: 'Không tìm thấy khóa học này.' });
  }

  // Kiểm tra học viên đã sở hữu khóa học này chưa
  const alreadyEnrolled = await Order.findOne({
    userId,
    courseId: course._id,
    status: 'PAID',
  });

  if (alreadyEnrolled) {
    throw new ServiceError(400, {
      message: 'Bạn đã đăng ký khóa học này trước đó rồi.',
      isEnrolled: true,
    });
  }

  // Thêm vào giỏ hàng nếu chưa có (idempotent)
  const cartItem = await CartItem.findOneAndUpdate(
    { userId, courseId: course._id },
    { userId: new mongoose.Types.ObjectId(userId), courseId: course._id },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  // Ghi nhận tương tác CART cho hệ thống AI gợi ý khóa học (trọng số 2.0)
  await UserInteraction.create({
    userId: new mongoose.Types.ObjectId(userId),
    courseId: course._id,
    actionType: 'CART',
    weightScore: 2.0,
  });

  const totalCount = await CartItem.countDocuments({ userId });

  return {
    success: true,
    message: 'Đã thêm khóa học vào giỏ hàng!',
    cartItem,
    totalCount,
  };
}

export async function removeFromCart(
  actor: { id: string } | undefined,
  params: Record<string, string | string[]>,
) {
  const userId = actor?.id;
  const { courseId } = params;

  if (!userId || !courseId) {
    throw new ServiceError(400, {
      message: 'Thiếu thông tin người dùng hoặc khóa học.',
    });
  }

  await CartItem.findOneAndDelete({ userId, courseId });
  const totalCount = await CartItem.countDocuments({ userId });

  return {
    success: true,
    message: 'Đã xóa khóa học khỏi giỏ hàng.',
    totalCount,
  };
}

export async function clearCart(actor: { id: string } | undefined) {
  const userId = actor?.id;
  if (!userId) {
    throw new ServiceError(401, { message: 'Vui lòng đăng nhập.' });
  }

  await CartItem.deleteMany({ userId });

  return {
    success: true,
    message: 'Đã dọn sạch giỏ hàng.',
    totalCount: 0,
  };
}
