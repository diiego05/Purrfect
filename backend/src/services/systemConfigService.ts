import SystemConfig from '../models/SystemConfig';

import { recordAuditLog } from '../utils/auditLogger';
import { ServiceError } from '../utils/ServiceError';

// Default config values
export const DEFAULT_CONFIGS = [
  {
    keyName: 'COMMISSION_RATE_PERCENT',
    valueText: '15',
    group: 'FINANCE' as const,
    description: 'Tỷ lệ hoa hồng nền tảng (%)',
  },
  {
    keyName: 'MIN_WITHDRAWAL_AMOUNT',
    valueText: '200000',
    group: 'FINANCE' as const,
    description: 'Số tiền rút tối thiểu (VND)',
  },
  {
    keyName: 'PURR_POINT_RATE_VND',
    valueText: '1000',
    group: 'FINANCE' as const,
    description: 'Tỷ lệ quy đổi điểm PurrPoint khi hoàn tiền (VNĐ / 1 Point)',
  },
  {
    keyName: 'MAX_REFUND_TIMES_PER_USER',
    valueText: '3',
    group: 'FINANCE' as const,
    description: 'Số lần hoàn tiền tối đa cho mỗi tài khoản học viên',
  },
  {
    keyName: 'HOME_HERO_TITLE',
    valueText: 'Nền tảng học trực tuyến hàng đầu',
    group: 'UI' as const,
    description: 'Tiêu đề banner trang chủ',
  },
  {
    keyName: 'HOME_HERO_SUBTITLE',
    valueText: 'Khám phá hàng nghìn khóa học chất lượng cao',
    group: 'UI' as const,
    description: 'Mô tả banner trang chủ',
  },
  {
    keyName: 'FOOTER_EMAIL',
    valueText: 'support@purrfect.vn',
    group: 'UI' as const,
    description: 'Email liên hệ footer',
  },
  {
    keyName: 'FOOTER_PHONE',
    valueText: '1900 1234',
    group: 'UI' as const,
    description: 'Hotline footer',
  },
  {
    keyName: 'FOOTER_ADDRESS',
    valueText: 'TP. Hồ Chí Minh, Việt Nam',
    group: 'UI' as const,
    description: 'Địa chỉ footer',
  },
  {
    keyName: 'FOOTER_FACEBOOK',
    valueText: '',
    group: 'UI' as const,
    description: 'Link Facebook',
  },
  {
    keyName: 'FOOTER_YOUTUBE',
    valueText: '',
    group: 'UI' as const,
    description: 'Link YouTube',
  },
  {
    keyName: 'FOOTER_ZALO',
    valueText: '',
    group: 'UI' as const,
    description: 'Link Zalo',
  },
  {
    keyName: 'PLATFORM_NAME',
    valueText: 'Purrfect',
    group: 'SYSTEM' as const,
    description: 'Tên nền tảng',
  },
];
export async function getPublicConfigs() {
  const configs = await SystemConfig.find({ group: 'UI' }).sort({
    keyName: 1,
  });
  const result: Record<string, string> = {};
  configs.forEach((c) => {
    result[c.keyName] = c.valueText;
  });
  return { configs: result };
}

export async function getAllConfigs() {
  const configs = await SystemConfig.find().sort({ group: 1, keyName: 1 });
  return { configs };
}

export async function updateConfigs(
  adminId: string | undefined,
  input: {
    updates: Array<{ keyName: string; valueText: string }>;
  },
  ipAddress: string | undefined,
) {
  const { updates } = input;

  if (!Array.isArray(updates) || updates.length === 0) {
    throw new ServiceError(400, { message: 'Dữ liệu cập nhật không hợp lệ.' });
  }

  // Validate business rules
  for (const item of updates) {
    if (item.keyName === 'COMMISSION_RATE_PERCENT') {
      const val = Number.parseFloat(item.valueText);
      if (Number.isNaN(val) || val < 0 || val > 100) {
        throw new ServiceError(400, {
          message: 'Tỷ lệ hoa hồng phải nằm trong khoảng 0 đến 100.',
        });
      }
    }
    if (item.keyName === 'MIN_WITHDRAWAL_AMOUNT') {
      const val = Number.parseFloat(item.valueText);
      if (Number.isNaN(val) || val < 0) {
        throw new ServiceError(400, {
          message: 'Số tiền rút tối thiểu phải lớn hơn hoặc bằng 0.',
        });
      }
    }
  }

  const bulkOps = updates.map((item) => ({
    updateOne: {
      filter: { keyName: item.keyName },
      update: { $set: { valueText: item.valueText } },
      upsert: true,
    },
  }));

  await SystemConfig.bulkWrite(bulkOps);

  await recordAuditLog({
    adminId: adminId || 'unknown',
    action: 'UPDATE_SYSTEM_CONFIGS',
    targetType: 'SystemConfig',
    targetId: 'batch',
    details: { updatedKeys: updates.map((u) => u.keyName) },
    ipAddress: ipAddress || '',
  });

  return { message: 'Cấu hình đã được lưu thành công.' };
}

export async function resetToDefaults(
  adminId: string | undefined,
  ipAddress: string | undefined,
) {
  const bulkOps = DEFAULT_CONFIGS.map((cfg) => ({
    updateOne: {
      filter: { keyName: cfg.keyName },
      update: {
        $set: {
          valueText: cfg.valueText,
          group: cfg.group,
          description: cfg.description,
        },
      },
      upsert: true,
    },
  }));

  await SystemConfig.bulkWrite(bulkOps);

  await recordAuditLog({
    adminId: adminId || 'unknown',
    action: 'RESET_SYSTEM_CONFIGS',
    targetType: 'SystemConfig',
    targetId: 'all',
    details: { resetCount: DEFAULT_CONFIGS.length },
    ipAddress: ipAddress || '',
  });

  return { message: 'Đã khôi phục cài đặt mặc định thành công.' };
}

// POST /api/system-configs/seed - seed default configs (only if missing)
export const seedDefaultConfigs = async (): Promise<void> => {
  for (const cfg of DEFAULT_CONFIGS) {
    await SystemConfig.updateOne(
      { keyName: cfg.keyName },
      { $setOnInsert: cfg },
      { upsert: true },
    );
  }
  await SystemConfig.updateOne(
    { keyName: 'PLATFORM_NAME', valueText: 'Purrfect' },
    { $set: { valueText: 'Purrfect' } },
  );
  await SystemConfig.updateOne(
    { keyName: 'FOOTER_EMAIL', valueText: 'support@learnova.vn' },
    { $set: { valueText: 'support@purrfect.vn' } },
  );
};
