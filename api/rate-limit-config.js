export function rateLimitStoreConfig() {
  const secret = process.env.STUDYQ_RATE_LIMIT_HMAC_SECRET;
  if (!secret || secret.length < 32) return null;

  const candidates = [
    { url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN },
    { url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN }
  ];

  for (const candidate of candidates) {
    if (!candidate.url || !candidate.token) continue;
    try {
      const parsed = new URL(candidate.url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) continue;
    } catch {
      continue;
    }
    return { url: candidate.url.replace(/\/$/, ''), token: candidate.token, hmacSecret: secret };
  }

  return null;
}
