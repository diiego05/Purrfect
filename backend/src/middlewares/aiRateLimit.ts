import type { NextFunction, Request, Response } from 'express';

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  keyPrefix?: string;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function createAiRateLimiter(options: RateLimitOptions = {}) {
  const buckets = new Map<string, RateLimitBucket>();

  const getWindowMs = () => options.windowMs ?? 60 * 1000;
  const getMaxRequests = () => {
    if (typeof options.maxRequests === 'number' && options.maxRequests > 0) {
      return options.maxRequests;
    }
    const envVal = Number(process.env.AI_CHAT_RATE_LIMIT_PER_MIN);
    return Number.isFinite(envVal) && envVal > 0 ? Math.floor(envVal) : 10;
  };
  const keyPrefix = options.keyPrefix || 'ai_chat';

  const cleanupExpired = (now: number) => {
    if (buckets.size < 500) return;
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= now) {
        buckets.delete(k);
      }
    }
  };

  const middleware = (
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    const now = Date.now();
    cleanupExpired(now);

    const windowMs = getWindowMs();
    const maxRequests = getMaxRequests();
    const ip = extractClientIp(req);
    const key = `${keyPrefix}:${ip}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, maxRequests - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        success: false,
        code: 'RATE_LIMIT_EXCEEDED',
        message: `Bạn gửi câu hỏi quá nhanh. Vui lòng thử lại sau ${retryAfterSec} giây.`,
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    next();
  };

  return {
    middleware,
    reset: () => buckets.clear(),
  };
}

const defaultAiChatLimiter = createAiRateLimiter({ keyPrefix: 'ai_chat' });

export const aiChatRateLimiter = defaultAiChatLimiter.middleware;
export const resetDefaultAiChatRateLimiter = defaultAiChatLimiter.reset;
