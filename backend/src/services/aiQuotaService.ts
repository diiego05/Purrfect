import crypto from 'crypto';
import mongoose from 'mongoose';
import type { Request } from 'express';
import { AiQuota, type AiQuotaSubjectType } from '../models/AiQuota';
import SystemConfig from '../models/SystemConfig';
import type { AuthRequest } from '../middlewares/auth';
import { extractClientIp } from '../middlewares/aiRateLimit';

export interface AiQuotaSubject {
  subjectKey: string;
  subjectType: AiQuotaSubjectType;
  userId: mongoose.Types.ObjectId | null;
  isAdmin: boolean;
}

export interface AiQuotaSnapshot {
  used: number;
  limit: number | null;
  remaining: number | null;
  unlimited: boolean;
  periodKey: string;
  monthYear: string;
  subjectType: AiQuotaSubjectType;
}

export interface ReserveQuotaResult {
  allowed: boolean;
  reserved: boolean;
  quota: AiQuotaSnapshot;
}

const LIMITS_CACHE_TTL_MS = 60 * 1000;
let cachedLimits: { guest: number; user: number; expiresAt: number } | null =
  null;

export function clearAiQuotaLimitsCache(): void {
  cachedLimits = null;
}

/**
 * Tính ngày hiện tại theo múi giờ Việt Nam (UTC+7) -> YYYY-MM-DD
 */
export function getVietnamDateKey(date = new Date()): string {
  const vnTime = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const year = vnTime.getUTCFullYear();
  const month = String(vnTime.getUTCMonth() + 1).padStart(2, '0');
  const day = String(vnTime.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function hashGuestIp(ip: string): string {
  const salt = process.env.JWT_SECRET || 'purrfect_ai_guest_salt';
  return crypto
    .createHash('sha256')
    .update(`${salt}:${ip}`)
    .digest('hex')
    .slice(0, 32);
}

export function resolveAiQuotaSubject(req: AuthRequest | Request): AiQuotaSubject {
  const authReq = req as AuthRequest;
  if (authReq.user?._id) {
    const uid = new mongoose.Types.ObjectId(String(authReq.user._id));
    return {
      subjectKey: `user:${uid.toString()}`,
      subjectType: 'USER',
      userId: uid,
      isAdmin: authReq.user.role === 'ADMIN',
    };
  }

  const clientIp = extractClientIp(req);
  return {
    subjectKey: `guest:${hashGuestIp(clientIp)}`,
    subjectType: 'GUEST',
    userId: null,
    isAdmin: false,
  };
}

export async function getDailyAiChatLimits(): Promise<{
  guest: number;
  user: number;
}> {
  const now = Date.now();
  if (cachedLimits && cachedLimits.expiresAt > now) {
    return { guest: cachedLimits.guest, user: cachedLimits.user };
  }

  const envGuest = Number(process.env.AI_CHAT_DAILY_LIMIT_GUEST);
  const envUser = Number(process.env.AI_CHAT_DAILY_LIMIT_USER);
  let guestLimit =
    Number.isFinite(envGuest) && envGuest > 0 ? Math.floor(envGuest) : 10;
  let userLimit =
    Number.isFinite(envUser) && envUser > 0 ? Math.floor(envUser) : 50;

  try {
    const configs = await SystemConfig.find({
      keyName: {
        $in: ['AI_CHAT_DAILY_LIMIT_GUEST', 'AI_CHAT_DAILY_LIMIT_USER'],
      },
    })
      .select('keyName valueText')
      .lean();

    for (const cfg of configs) {
      const val = Number(cfg.valueText);
      if (!Number.isFinite(val) || val <= 0) continue;
      if (cfg.keyName === 'AI_CHAT_DAILY_LIMIT_GUEST') {
        guestLimit = Math.floor(val);
      } else if (cfg.keyName === 'AI_CHAT_DAILY_LIMIT_USER') {
        userLimit = Math.floor(val);
      }
    }
  } catch {
    // Fallback sang biến môi trường / mặc định
  }

  cachedLimits = {
    guest: guestLimit,
    user: userLimit,
    expiresAt: now + LIMITS_CACHE_TTL_MS,
  };
  return { guest: guestLimit, user: userLimit };
}

export async function getAiQuotaStatus(
  subject: AiQuotaSubject,
  periodKey = getVietnamDateKey(),
): Promise<AiQuotaSnapshot> {
  const monthYear = periodKey.slice(0, 7);

  if (subject.isAdmin) {
    return {
      used: 0,
      limit: null,
      remaining: null,
      unlimited: true,
      periodKey,
      monthYear,
      subjectType: subject.subjectType,
    };
  }

  const limits = await getDailyAiChatLimits();
  const limit = subject.subjectType === 'GUEST' ? limits.guest : limits.user;

  const doc = await AiQuota.findOne({
    subjectKey: subject.subjectKey,
    periodKey,
  }).lean();

  const used = doc?.aiChatUsed || 0;
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    unlimited: false,
    periodKey,
    monthYear,
    subjectType: subject.subjectType,
  };
}

/**
 * Atomic quota reservation: chống race condition khi nhiều request gửi đồng thời.
 */
export async function reserveAiQuota(
  subject: AiQuotaSubject,
  overrideLimit?: number,
  periodKey = getVietnamDateKey(),
): Promise<ReserveQuotaResult> {
  const monthYear = periodKey.slice(0, 7);

  if (subject.isAdmin) {
    return {
      allowed: true,
      reserved: false,
      quota: {
        used: 0,
        limit: null,
        remaining: null,
        unlimited: true,
        periodKey,
        monthYear,
        subjectType: subject.subjectType,
      },
    };
  }

  const limits = await getDailyAiChatLimits();
  const limit =
    typeof overrideLimit === 'number' && overrideLimit > 0
      ? Math.floor(overrideLimit)
      : subject.subjectType === 'GUEST'
        ? limits.guest
        : limits.user;

  // Bước 1: Đảm bảo bản ghi tồn tại (chịu được tranh chấp upsert E11000)
  try {
    await AiQuota.updateOne(
      { subjectKey: subject.subjectKey, periodKey },
      {
        $setOnInsert: {
          subjectKey: subject.subjectKey,
          subjectType: subject.subjectType,
          userId: subject.userId,
          periodKey,
          monthYear,
          aiChatUsed: 0,
          aiChatLimit: limit,
        },
      },
      { upsert: true },
    );
  } catch (err: unknown) {
    const mongoErr = err as { code?: number };
    if (mongoErr?.code !== 11000) {
      throw err;
    }
  }

  // Bước 2: Atomic check-and-increment ở tầng document MongoDB
  const updated = await AiQuota.findOneAndUpdate(
    {
      subjectKey: subject.subjectKey,
      periodKey,
      aiChatUsed: { $lt: limit },
    },
    {
      $inc: { aiChatUsed: 1 },
      $set: { aiChatLimit: limit },
    },
    { returnDocument: 'after' },
  ).lean();

  if (updated) {
    return {
      allowed: true,
      reserved: true,
      quota: {
        used: updated.aiChatUsed,
        limit,
        remaining: Math.max(0, limit - updated.aiChatUsed),
        unlimited: false,
        periodKey,
        monthYear,
        subjectType: subject.subjectType,
      },
    };
  }

  const current = await AiQuota.findOne({
    subjectKey: subject.subjectKey,
    periodKey,
  }).lean();

  return {
    allowed: false,
    reserved: false,
    quota: {
      used: current?.aiChatUsed ?? limit,
      limit,
      remaining: 0,
      unlimited: false,
      periodKey,
      monthYear,
      subjectType: subject.subjectType,
    },
  };
}

/**
 * Hoàn lại 1 lượt quota nếu hệ thống AI gặp sự cố 503 sau khi đã trừ lượt
 */
export async function refundAiQuota(
  subject: AiQuotaSubject,
  periodKey = getVietnamDateKey(),
): Promise<void> {
  if (subject.isAdmin) return;
  try {
    await AiQuota.updateOne(
      {
        subjectKey: subject.subjectKey,
        periodKey,
        aiChatUsed: { $gt: 0 },
      },
      { $inc: { aiChatUsed: -1 } },
    );
  } catch (err) {
    console.warn('[AiQuota] Không thể hoàn lại quota:', err);
  }
}

export async function resetAiQuotaForSubject(
  subjectKey: string,
  periodKey = getVietnamDateKey(),
): Promise<void> {
  await AiQuota.updateOne(
    { subjectKey, periodKey },
    { $set: { aiChatUsed: 0 } },
  );
}
