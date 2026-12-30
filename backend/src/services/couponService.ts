import type { IUser } from '../models/User';

import { Coupon as DomainCoupon } from '../domain/commerce';
import { discountError } from '../utils/discount';

import { hasCouponCapacity } from './couponHolds';
import mongoose from 'mongoose';

import Coupon from '../models/Coupon';

import { Course } from '../models/Course';

import { recordAuditLog } from '../utils/auditLogger';

import type { ParsedQs } from 'qs';
import { ServiceError } from '../utils/ServiceError';

export async function getAllCoupons(filters: ParsedQs) {
  const { search, discountType, status } = filters as {
    search?: string;
    discountType?: string;
    status?: string;
  };

  const filter: Record<string, unknown> = {};

  if (typeof search === 'string' && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ code: regex }, { description: regex }];
  }

  if (
    discountType &&
    (discountType === 'PERCENT' || discountType === 'FIXED_AMOUNT')
  ) {
    filter.discountType = discountType;
  }

  const now = new Date();
  if (status === 'ACTIVE') {
    filter.isActive = true;
    filter.validFrom = { $lte: now };
    filter.validTo = { $gte: now };
  } else if (status === 'INACTIVE') {
    filter.isActive = false;
  } else if (status === 'EXPIRED') {
    filter.validTo = { $lt: now };
  }

  const coupons = await Coupon.find(filter).sort({ createdAt: -1 });

  return { coupons };
}

export async function getCouponById(params: Record<string, string | string[]>) {
  const { id } = params;
  const coupon = await Coupon.findById(id);
  if (!coupon) {
    throw new ServiceError(404, { message: 'Không tìm thấy mã giảm giá.' });
  }
  return { coupon };
}

export async function createCoupon(
  actor: IUser | undefined,
  input: {
    code: string;
    description?: string;
    discountType: 'PERCENT' | 'FIXED_AMOUNT';
    discountValue: number;
    maxDiscountAmount?: number | null;
    minOrderAmount?: number;
    totalUsageLimit?: number;
    validFrom: string;
    validTo: string;
    isActive?: boolean;
  },
  ipAddress: string | undefined,
) {
  const {
    code,
    description,
    discountType,
    discountValue,
    maxDiscountAmount,
    minOrderAmount,
    totalUsageLimit,
    validFrom,
    validTo,
    isActive,
  } = input;

  // 1. Validate Code
  if (!code || !code.trim()) {
    throw new ServiceError(400, {
      message: 'Mã giảm giá không được để trống.',
    });
  }

  const normalizedCode = code.trim().toUpperCase();

  // Check duplicate code
  const existing = await Coupon.findOne({ code: normalizedCode });
  if (existing) {
    throw new ServiceError(409, {
      message: 'Mã giảm giá này đã tồn tại. Vui lòng đặt mã khác.',
    });
  }

  // 2. Validate Discount Type & Value
  if (!discountType || !['PERCENT', 'FIXED_AMOUNT'].includes(discountType)) {
    throw new ServiceError(400, {
      message: 'Loại giảm giá không hợp lệ (PERCENT hoặc FIXED_AMOUNT).',
    });
  }

  const numDiscountValue = Number(discountValue);
  if (Number.isNaN(numDiscountValue) || numDiscountValue <= 0) {
    throw new ServiceError(400, {
      message: 'Giá trị giảm giá phải lớn hơn 0.',
    });
  }

  if (discountType === 'PERCENT' && numDiscountValue > 100) {
    throw new ServiceError(400, {
      message: 'Tỷ lệ phần trăm giảm giá không được vượt quá 100%.',
    });
  }

  // 3. Validate Date Range
  if (!validFrom || !validTo) {
    throw new ServiceError(400, {
      message: 'Vui lòng chọn ngày bắt đầu và ngày kết thúc.',
    });
  }

  const startDate = new Date(validFrom);
  const endDate = new Date(validTo);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new ServiceError(400, { message: 'Định dạng ngày không hợp lệ.' });
  }

  if (endDate <= startDate) {
    throw new ServiceError(400, {
      message: 'Ngày kết thúc phải lớn hơn ngày bắt đầu có hiệu lực.',
    });
  }

  // 4. Validate other constraints
  const numMinOrder = Number(minOrderAmount) || 0;
  if (numMinOrder < 0) {
    throw new ServiceError(400, {
      message: 'Giá trị đơn hàng tối thiểu không thể âm.',
    });
  }

  const numUsageLimit = Number(totalUsageLimit) || 100;
  if (numUsageLimit < 1) {
    throw new ServiceError(400, {
      message: 'Giới hạn số lượt dùng phải ít nhất là 1.',
    });
  }

  const numMaxDiscount =
    maxDiscountAmount !== undefined && maxDiscountAmount !== null
      ? Number(maxDiscountAmount)
      : null;

  if (numMaxDiscount !== null && numMaxDiscount < 0) {
    throw new ServiceError(400, { message: 'Mức giảm tối đa không thể âm.' });
  }

  const coupon = new Coupon({
    code: normalizedCode,
    description: description?.trim() || '',
    discountType,
    discountValue: numDiscountValue,
    maxDiscountAmount: discountType === 'PERCENT' ? numMaxDiscount : null,
    minOrderAmount: numMinOrder,
    totalUsageLimit: numUsageLimit,
    usedCount: 0,
    validFrom: startDate,
    validTo: endDate,
    isActive: isActive !== undefined ? isActive : true,
  });

  await coupon.save();

  await recordAuditLog({
    adminId: actor?._id || 'unknown',
    action: 'CREATE_COUPON',
    targetType: 'Coupon',
    targetId: String(coupon._id),
    details: {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
    },
    ipAddress: ipAddress || '',
  });

  return { message: 'Tạo mã giảm giá thành công.', coupon };
}

export async function updateCoupon(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: {
    code?: string;
    description?: string;
    discountType?: 'PERCENT' | 'FIXED_AMOUNT';
    discountValue?: number;
    maxDiscountAmount?: number | null;
    minOrderAmount?: number;
    totalUsageLimit?: number;
    validFrom?: string;
    validTo?: string;
    isActive?: boolean;
  },
  ipAddress: string | undefined,
) {
  const { id } = params;
  const {
    code,
    description,
    discountType,
    discountValue,
    maxDiscountAmount,
    minOrderAmount,
    totalUsageLimit,
    validFrom,
    validTo,
    isActive,
  } = input;

  const coupon = await Coupon.findById(id);
  if (!coupon) {
    throw new ServiceError(404, { message: 'Không tìm thấy mã giảm giá.' });
  }

  // Code update & check uniqueness
  if (code !== undefined) {
    const normalizedCode = code.trim().toUpperCase();
    if (!normalizedCode) {
      throw new ServiceError(400, {
        message: 'Mã giảm giá không được để trống.',
      });
    }
    if (normalizedCode !== coupon.code) {
      const existing = await Coupon.findOne({
        code: normalizedCode,
        _id: { $ne: id },
      });
      if (existing) {
        throw new ServiceError(409, {
          message: 'Mã giảm giá này đã tồn tại. Vui lòng đặt mã khác.',
        });
      }
      coupon.code = normalizedCode;
    }
  }

  if (description !== undefined) coupon.description = description.trim();

  // Discount type & value
  const finalType = discountType || coupon.discountType;
  const finalValue =
    discountValue !== undefined ? Number(discountValue) : coupon.discountValue;

  if (Number.isNaN(finalValue) || finalValue <= 0) {
    throw new ServiceError(400, {
      message: 'Giá trị giảm giá phải lớn hơn 0.',
    });
  }

  if (finalType === 'PERCENT' && finalValue > 100) {
    throw new ServiceError(400, {
      message: 'Tỷ lệ phần trăm giảm giá không được vượt quá 100%.',
    });
  }

  coupon.discountType = finalType;
  coupon.discountValue = finalValue;

  // Date range validation
  const startDate = validFrom ? new Date(validFrom) : coupon.validFrom;
  const endDate = validTo ? new Date(validTo) : coupon.validTo;

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new ServiceError(400, { message: 'Định dạng ngày không hợp lệ.' });
  }

  if (endDate <= startDate) {
    throw new ServiceError(400, {
      message: 'Ngày kết thúc phải lớn hơn ngày bắt đầu có hiệu lực.',
    });
  }

  coupon.validFrom = startDate;
  coupon.validTo = endDate;

  if (minOrderAmount !== undefined) {
    const numMinOrder = Number(minOrderAmount);
    if (numMinOrder < 0) {
      throw new ServiceError(400, {
        message: 'Giá trị đơn hàng tối thiểu không thể âm.',
      });
    }
    coupon.minOrderAmount = numMinOrder;
  }

  if (totalUsageLimit !== undefined) {
    const numLimit = Number(totalUsageLimit);
    if (numLimit < coupon.usedCount) {
      throw new ServiceError(400, {
        message: `Giới hạn số lượt dùng không được nhỏ hơn số lượt đã dùng (${coupon.usedCount}).`,
      });
    }
    coupon.totalUsageLimit = numLimit;
  }

  if (maxDiscountAmount !== undefined) {
    const numMax =
      maxDiscountAmount !== null ? Number(maxDiscountAmount) : null;
    if (numMax !== null && numMax < 0) {
      throw new ServiceError(400, { message: 'Mức giảm tối đa không thể âm.' });
    }
    coupon.maxDiscountAmount = finalType === 'PERCENT' ? numMax : null;
  }

  if (isActive !== undefined) {
    coupon.isActive = isActive;
  }

  await coupon.save();

  await recordAuditLog({
    adminId: actor?._id || 'unknown',
    action: 'UPDATE_COUPON',
    targetType: 'Coupon',
    targetId: String(coupon._id),
    details: {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
    },
    ipAddress: ipAddress || '',
  });

  return { message: 'Cập nhật mã giảm giá thành công.', coupon };
}

export async function deleteCoupon(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  ipAddress: string | undefined,
) {
  const { id } = params;
  const coupon = await Coupon.findByIdAndDelete(id);
  if (!coupon) {
    throw new ServiceError(404, { message: 'Không tìm thấy mã giảm giá.' });
  }

  await recordAuditLog({
    adminId: actor?._id || 'unknown',
    action: 'DELETE_COUPON',
    targetType: 'Coupon',
    targetId: String(id),
    details: { code: coupon.code },
    ipAddress: ipAddress || '',
  });

  return { message: 'Xóa mã giảm giá thành công.' };
}

export async function toggleCouponStatus(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  ipAddress: string | undefined,
) {
  const { id } = params;
  const coupon = await Coupon.findById(id);
  if (!coupon) {
    throw new ServiceError(404, { message: 'Không tìm thấy mã giảm giá.' });
  }

  if (coupon.isActive) new DomainCoupon(coupon).deactivate();
  else coupon.isActive = true;
  await coupon.save();

  await recordAuditLog({
    adminId: actor?._id || 'unknown',
    action: 'TOGGLE_COUPON',
    targetType: 'Coupon',
    targetId: String(coupon._id),
    details: { code: coupon.code, isActive: coupon.isActive },
    ipAddress: ipAddress || '',
  });

  return {
    message: `Mã giảm giá đã được ${coupon.isActive ? 'kích hoạt' : 'tạm dừng'} thành công.`,
    coupon,
  };
}

export async function validateCoupon(input: {
  code: string;
  orderAmount: number;
  courseId?: string;
}) {
  const { code, orderAmount, courseId } = input;

  if (!code || !code.trim()) {
    throw new ServiceError(400, {
      valid: false,
      message: 'Vui lòng nhập mã giảm giá.',
    });
  }

  const numOrderAmount = Number(orderAmount);
  if (Number.isNaN(numOrderAmount) || numOrderAmount < 0) {
    throw new ServiceError(400, {
      valid: false,
      message: 'Giá trị đơn hàng không hợp lệ.',
    });
  }

  const normalizedCode = code.trim().toUpperCase();
  const coupon = await Coupon.findOne({ code: normalizedCode });

  if (!coupon) {
    throw new ServiceError(404, {
      valid: false,
      message:
        'Mã giảm giá không tồn tại, đã hết hạn hoặc không áp dụng cho đơn hàng này.',
    });
  }

  // Check active status
  if (!coupon.isActive) {
    throw new ServiceError(400, {
      valid: false,
      message: 'Mã giảm giá hiện đang tạm ngừng kích hoạt.',
    });
  }

  // Check course-specific restriction if applicable
  if (coupon.courseId) {
    if (!courseId || coupon.courseId.toString() !== courseId.toString()) {
      throw new ServiceError(400, {
        valid: false,
        message: 'Mã giảm giá này chỉ áp dụng cho khóa học được chỉ định.',
      });
    }
  }

  const now = new Date();

  // Check validity window
  if (now < coupon.validFrom) {
    throw new ServiceError(400, {
      valid: false,
      message: `Mã giảm giá chưa đến ngày có hiệu lực (bắt đầu từ ${coupon.validFrom.toLocaleDateString('vi-VN')}).`,
    });
  }

  if (now > coupon.validTo) {
    throw new ServiceError(400, {
      valid: false,
      message: 'Mã giảm giá đã hết hạn sử dụng.',
    });
  }

  // Check usage limit
  if (!(await hasCouponCapacity(coupon))) {
    throw new ServiceError(400, {
      valid: false,
      message: 'Mã giảm giá đã hết lượt sử dụng tối đa.',
    });
  }

  // Check minimum order amount
  if (numOrderAmount < coupon.minOrderAmount) {
    throw new ServiceError(400, {
      valid: false,
      message: `Đơn hàng chưa đạt giá trị tối thiểu ${new Intl.NumberFormat('vi-VN').format(coupon.minOrderAmount)} VND để áp dụng mã này.`,
    });
  }

  const discountAmount = new DomainCoupon(coupon).calculateDiscount(
    numOrderAmount,
  );
  if (discountAmount === null) {
    throw new ServiceError(400, { valid: false, message: discountError });
  }
  const finalAmount = numOrderAmount - discountAmount;

  return {
    valid: true,
    message: 'Áp dụng mã giảm giá thành công!',
    discountAmount,
    finalAmount,
    coupon: {
      _id: coupon._id,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      maxDiscountAmount: coupon.maxDiscountAmount,
      minOrderAmount: coupon.minOrderAmount,
      description: coupon.description,
      courseId: coupon.courseId,
    },
  };
}

export async function getInstructorCourseCoupons(
  actor: { id: string } | undefined,
  params: Record<string, string | string[]>,
) {
  const courseId = String(params.courseId);
  const instructorId = (actor as any)?._id?.toString() || actor?.id?.toString();

  if (!instructorId) {
    throw new ServiceError(401, {
      message: 'Không xác định được danh tính giảng viên.',
    });
  }

  if (!mongoose.Types.ObjectId.isValid(courseId)) {
    throw new ServiceError(400, { message: 'Mã khóa học không hợp lệ.' });
  }

  const course = await Course.findById(courseId);
  if (!course) {
    throw new ServiceError(404, { message: 'Không tìm thấy khóa học.' });
  }

  const isOwner = course.instructorId?.toString() === instructorId;
  const isAdmin = (actor as any)?.role === 'ADMIN';

  if (!isOwner && !isAdmin) {
    throw new ServiceError(403, {
      message: 'Bạn không có quyền quản lý mã giảm giá của khóa học này.',
    });
  }

  const coupons = await Coupon.find({ courseId }).sort({ createdAt: -1 });

  return {
    coupons,
    totalCount: coupons.length,
    maxCoupons: 5,
  };
}

export async function createInstructorCourseCoupon(
  actor: { id: string } | undefined,
  params: Record<string, string | string[]>,
  input: {
    code: string;
    description?: string;
  },
) {
  const courseId = String(params.courseId);
  const instructorId = (actor as any)?._id?.toString() || actor?.id?.toString();
  const { code, description } = input;

  if (!instructorId) {
    throw new ServiceError(401, {
      message: 'Không xác định được danh tính giảng viên.',
    });
  }

  if (!mongoose.Types.ObjectId.isValid(courseId)) {
    throw new ServiceError(400, { message: 'Mã khóa học không hợp lệ.' });
  }

  const course = await Course.findById(courseId);
  if (!course) {
    throw new ServiceError(404, { message: 'Không tìm thấy khóa học.' });
  }

  const isOwner = course.instructorId?.toString() === instructorId;
  const isAdmin = (actor as any)?.role === 'ADMIN';

  if (!isOwner && !isAdmin) {
    throw new ServiceError(403, {
      message: 'Bạn không có quyền tạo mã giảm giá cho khóa học này.',
    });
  }

  // Check count of coupons for this course (max 5)
  const currentCount = await Coupon.countDocuments({ courseId });
  if (currentCount >= 5) {
    throw new ServiceError(400, {
      message: 'Khóa học này đã tạo tối đa 5 mã giảm giá. Không thể tạo thêm.',
    });
  }

  // Validate Code format according to platform rules: 4-20 uppercase alphanumeric
  if (!code || !code.trim()) {
    throw new ServiceError(400, {
      message: 'Mã giảm giá không được để trống.',
    });
  }

  const normalizedCode = code.trim().toUpperCase();
  const codeRegex = /^[A-Z0-9]{4,20}$/;
  if (!codeRegex.test(normalizedCode)) {
    throw new ServiceError(400, {
      message:
        'Mã giảm giá chỉ được chứa chữ cái in hoa và chữ số, độ dài từ 4 đến 20 ký tự (Ví dụ: PURR10, PYTHON10).',
    });
  }

  // Check unique code in DB
  const existingCoupon = await Coupon.findOne({ code: normalizedCode });
  if (existingCoupon) {
    throw new ServiceError(409, {
      message:
        'Mã giảm giá này đã tồn tại trên hệ thống. Vui lòng đặt mã khác.',
    });
  }

  const now = new Date();
  const oneYearLater = new Date();
  oneYearLater.setFullYear(oneYearLater.getFullYear() + 1);

  const newCoupon = new Coupon({
    code: normalizedCode,
    description:
      description?.trim() || `Mã giảm giá 10% cho khóa học "${course.title}"`,
    discountType: 'PERCENT',
    discountValue: 10, // Giảm cố định 10% theo quy định nền tảng
    maxDiscountAmount: null,
    minOrderAmount: 0,
    totalUsageLimit: 5, // Cố định mỗi mã chỉ sử dụng tối đa 5 lần
    usedCount: 0,
    validFrom: now,
    validTo: oneYearLater,
    isActive: true,
    courseId: new mongoose.Types.ObjectId(courseId),
    instructorId: new mongoose.Types.ObjectId(instructorId),
  });

  await newCoupon.save();

  await recordAuditLog({
    action: 'INSTRUCTOR_CREATE_COUPON',
    adminId: instructorId,
    targetType: 'COUPON',
    targetId: newCoupon._id.toString(),
    details: {
      code: normalizedCode,
      courseId,
      discountValue: 10,
      discountType: 'PERCENT',
      totalUsageLimit: 5,
    },
  });

  return {
    message: 'Tạo mã giảm giá 10% cho khóa học thành công!',
    coupon: newCoupon,
    remainingSlots: 5 - (currentCount + 1),
  };
}

export async function deleteInstructorCoupon(
  actor: { id: string } | undefined,
  params: Record<string, string | string[]>,
) {
  const id = String(params.id);
  const instructorId = (actor as any)?._id?.toString() || actor?.id?.toString();

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, { message: 'ID mã giảm giá không hợp lệ.' });
  }

  const coupon = await Coupon.findById(id);
  if (!coupon) {
    throw new ServiceError(404, { message: 'Không tìm thấy mã giảm giá.' });
  }

  const isOwner = coupon.instructorId?.toString() === instructorId;
  const isAdmin = (actor as any)?.role === 'ADMIN';

  if (!isOwner && !isAdmin) {
    throw new ServiceError(403, {
      message: 'Bạn không có quyền xóa mã giảm giá này.',
    });
  }

  await Coupon.findByIdAndDelete(id);

  await recordAuditLog({
    action: 'INSTRUCTOR_DELETE_COUPON',
    adminId: instructorId || 'UNKNOWN',
    targetType: 'COUPON',
    targetId: id,
    details: { code: coupon.code, courseId: coupon.courseId },
  });

  return { message: 'Xóa mã giảm giá thành công.' };
}
