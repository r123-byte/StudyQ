import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { rateLimitStoreConfig } from '../api/rate-limit-config.js';

const keys = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'STUDYQ_RATE_LIMIT_HMAC_SECRET'
];
const originalValues = Object.fromEntries(keys.map(key => [key, process.env[key]]));

beforeEach(() => {
  keys.forEach(key => delete process.env[key]);
});

afterEach(() => {
  keys.forEach(key => {
    if (originalValues[key] === undefined) delete process.env[key];
    else process.env[key] = originalValues[key];
  });
});

test('falls back to a complete Vercel KV pair when explicit Upstash settings are partial', () => {
  process.env.UPSTASH_REDIS_REST_URL = 'https://partial.upstash.io';
  process.env.KV_REST_API_URL = 'https://configured.upstash.io/';
  process.env.KV_REST_API_TOKEN = 'kv-test-token';
  process.env.STUDYQ_RATE_LIMIT_HMAC_SECRET = 's'.repeat(32);

  assert.deepEqual(rateLimitStoreConfig(), {
    url: 'https://configured.upstash.io',
    token: 'kv-test-token',
    hmacSecret: 's'.repeat(32)
  });
});

test('rejects rate-limit configuration without a valid secret and complete REST credentials', () => {
  process.env.UPSTASH_REDIS_REST_URL = 'http://insecure.upstash.io';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'upstash-test-token';
  process.env.STUDYQ_RATE_LIMIT_HMAC_SECRET = 'too-short';

  assert.equal(rateLimitStoreConfig(), null);
});
