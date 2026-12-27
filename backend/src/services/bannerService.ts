import Banner from '../models/Banner';

import { recordAuditLog } from '../utils/auditLogger';
import { ServiceError } from '../utils/ServiceError';

export async function getActiveBanners() {
  const banners = await Banner.find({ isActive: true }).sort({
    orderIndex: 1,
  });
  return { banners };
}

export async function getAllBanners() {
  const banners = await Banner.find().sort({ orderIndex: 1 });
  return { banners };
}

export async function createBanner(
  actor: { id: string } | undefined,
  input: {
    imageUrl: string;
    title?: string;
    linkUrl?: string;
    orderIndex?: number;
    isActive?: boolean;
  },
  ipAddress: string | undefined,
) {
  const { imageUrl, title, linkUrl, orderIndex, isActive } = input;

  if (!imageUrl || !imageUrl.trim()) {
    throw new ServiceError(400, {
      message: 'URL hình ảnh không được để trống.',
    });
  }

  // Determine next orderIndex if not provided
  let order = orderIndex;
  if (order === undefined || order === null) {
    const lastBanner = await Banner.findOne().sort({ orderIndex: -1 });
    order = lastBanner ? lastBanner.orderIndex + 1 : 0;
  }

  const banner = new Banner({
    imageUrl: imageUrl.trim(),
    title: title?.trim() || '',
    linkUrl: linkUrl?.trim() || '',
    orderIndex: order,
    isActive: isActive !== undefined ? isActive : true,
  });

  await banner.save();

  await recordAuditLog({
    adminId: actor?.id || 'unknown',
    action: 'CREATE_BANNER',
    targetType: 'Banner',
    targetId: String(banner._id),
    details: { title: banner.title, imageUrl: banner.imageUrl },
    ipAddress: ipAddress || '',
  });

  return { message: 'Tạo banner thành công.', banner };
}

export async function updateBanner(
  actor: { id: string } | undefined,
  params: Record<string, string | string[]>,
  input: {
    imageUrl?: string;
    title?: string;
    linkUrl?: string;
    orderIndex?: number;
    isActive?: boolean;
  },
  ipAddress: string | undefined,
) {
  const { id } = params;
  const { imageUrl, title, linkUrl, orderIndex, isActive } = input;

  const banner = await Banner.findById(id);
  if (!banner) {
    throw new ServiceError(404, { message: 'Không tìm thấy banner.' });
  }

  if (imageUrl !== undefined) banner.imageUrl = imageUrl.trim();
  if (title !== undefined) banner.title = title.trim();
  if (linkUrl !== undefined) banner.linkUrl = linkUrl.trim();
  if (orderIndex !== undefined) banner.orderIndex = orderIndex;
  if (isActive !== undefined) banner.isActive = isActive;

  await banner.save();

  await recordAuditLog({
    adminId: actor?.id || 'unknown',
    action: 'UPDATE_BANNER',
    targetType: 'Banner',
    targetId: String(banner._id),
    details: { title: banner.title },
    ipAddress: ipAddress || '',
  });

  return { message: 'Cập nhật banner thành công.', banner };
}

export async function deleteBanner(
  actor: { id: string } | undefined,
  params: Record<string, string | string[]>,
  ipAddress: string | undefined,
) {
  const { id } = params;
  const banner = await Banner.findByIdAndDelete(id);
  if (!banner) {
    throw new ServiceError(404, { message: 'Không tìm thấy banner.' });
  }

  await recordAuditLog({
    adminId: actor?.id || 'unknown',
    action: 'DELETE_BANNER',
    targetType: 'Banner',
    targetId: String(id),
    details: { title: banner.title },
    ipAddress: ipAddress || '',
  });

  return { message: 'Xóa banner thành công.' };
}

export async function toggleBanner(
  actor: { id: string } | undefined,
  params: Record<string, string | string[]>,
  ipAddress: string | undefined,
) {
  const { id } = params;
  const banner = await Banner.findById(id);
  if (!banner) {
    throw new ServiceError(404, { message: 'Không tìm thấy banner.' });
  }

  banner.isActive = !banner.isActive;
  await banner.save();

  await recordAuditLog({
    adminId: actor?.id || 'unknown',
    action: 'TOGGLE_BANNER',
    targetType: 'Banner',
    targetId: String(banner._id),
    details: { isActive: banner.isActive },
    ipAddress: ipAddress || '',
  });

  return {
    message: `Banner đã được ${banner.isActive ? 'kích hoạt' : 'tắt'} thành công.`,
    banner,
  };
}

export async function reorderBanners(input: {
  orders: Array<{ id: string; orderIndex: number }>;
}) {
  const { orders } = input;

  if (!Array.isArray(orders) || orders.length === 0) {
    throw new ServiceError(400, { message: 'Dữ liệu sắp xếp không hợp lệ.' });
  }

  const bulkOps = orders.map((item) => ({
    updateOne: {
      filter: { _id: item.id },
      update: { $set: { orderIndex: item.orderIndex } },
    },
  }));

  await Banner.bulkWrite(bulkOps);

  return { message: 'Sắp xếp banner thành công.' };
}
