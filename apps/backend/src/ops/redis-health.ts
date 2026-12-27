import IORedis from 'ioredis';

export async function pingRedis(redisUrl = process.env.REDIS_URL): Promise<boolean> {
  if (!redisUrl?.trim()) {
    return false;
  }
  const client = new IORedis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    lazyConnect: true,
  });
  try {
    await client.connect();
    const pong = await client.ping();
    return pong === 'PONG';
  } catch {
    return false;
  } finally {
    client.disconnect();
  }
}
