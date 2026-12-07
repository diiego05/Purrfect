import { createClient, type RedisClientType } from 'redis';

let client: RedisClientType | null = null;
let connectPromise: Promise<void> | null = null;

const getClient = async (): Promise<RedisClientType | null> => {
  const url = process.env.REDIS_URL;
  if (!url) return null;

  if (!client) {
    client = createClient({ url });
    client.on('error', (error: Error) => {
      console.warn('[Redis] Cache unavailable:', error.message);
    });
  }

  if (!client.isOpen) {
    connectPromise ||= client
      .connect()
      .then(() => undefined)
      .catch((error: Error) => {
        console.warn(
          '[Redis] Connection failed; continuing without cache:',
          error.message,
        );
        client = null;
        connectPromise = null;
      });
    await connectPromise;
  }

  return client?.isOpen ? client : null;
};

export const getRedisJson = async <T>(key: string): Promise<T | null> => {
  try {
    const redis = await getClient();
    if (!redis) return null;
    const value = await redis.get(key);
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
};

export const setRedisJson = async (
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> => {
  try {
    const redis = await getClient();
    if (redis) await redis.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch {
    // Cache is optional. The caller will keep using the primary database.
  }
};

export const deleteRedisKey = async (key: string): Promise<void> => {
  try {
    const redis = await getClient();
    if (redis) await redis.del(key);
  } catch {
    // Cache invalidation must not make a course update fail.
  }
};
