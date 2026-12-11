
export const config = { runtime: 'edge' };

const MAX_JSON_BYTES = 120_000;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MAX_OUTPUT_TOKENS = 8192;

const CHAT_MODELS = new Set(['openai/gpt-oss-120b']);
const GRADING_MODEL = 'liquid/lfm-3-1.7b:free';

const CHAT_PATH = 'groq/chat/completions';
const AUDIO_PATH = 'groq/audio/transcriptions';
const OPENROUTER_PATH = 'openrouter/chat/completions';
const AIRLABS_PATH = 'airlabs/flights';

const AIRLABS_AIRPORTS = new Set([
  'AMS', 'LHR', 'CDG', 'FRA', 'JFK', 'SIN', 'HND', 'YYZ'
]);

const AIRLABS_MAX_RESULTS = 30;

// All limits are enforced by Unkey.
// Unkey v3 requires durations between 10 seconds and 24 hours.
const UNKEY_LIMITS = {
  planner: {
    namespace: 'studyq.ai.planner',
    limit: 5,
    duration: 60_000
  },
  grading: {
    namespace: 'studyq.ai.grading',
    limit: 10,
    duration: 60_000
  },
  transcription: {
    namespace: 'studyq.ai.transcription',
    limit: 3,
    duration: 60_000
  },
  airlabs: {
    namespace: 'studyq.airlabs',
    limit: 10,
    duration: 60_000
  }
};

function json(data, status, cors = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...cors
    }
  });
}

function allowedOrigins() {
  const configured = (
    process.env.ALLOWED_ORIGIN ||
    'https://studyq-nu.vercel.app'
  )
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);

  return new Set(configured);
}

function corsFor(request) {
  const origin = request.headers.get('origin');

  if (!origin) return {};

  if (!allowedOrigins().has(origin)) return null;

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Credentials': 'true',
    'Vary': 'Origin'
  };
}

function fail(status, code, cors) {
  return json({ error: { code } }, status, cors || {});
}

// --------------------------------------------------
// ANONYMOUS CLIENT IDENTIFICATION
// --------------------------------------------------

function getAnonymousClient(request) {
  const cookies = request.headers.get('cookie') || '';

  const match = cookies.match(
    /(?:^|;\s*)studyq_client_id=([a-f0-9]{32})(?:;|$)/
  );

  if (match) {
    return {
      id: match[1],
      cookie: null
    };
  }

  const id = crypto.randomUUID().replace(/-/g, '');

  return {
    id,
    cookie:
      `studyq_client_id=${id}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`
  };
}

function decorateResponse(response, cookie, extraHeaders = {}) {
  const headers = new Headers(response.headers);

  for (const [name, value] of Object.entries(extraHeaders)) {
    if (value !== undefined && value !== null) {
      headers.set(name, String(value));
    }
  }

  if (cookie) {
    headers.append('Set-Cookie', cookie);
  }

  headers.set('Cache-Control', 'no-store');

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

// --------------------------------------------------
// UNKEY RATE LIMITING
// --------------------------------------------------

async function withUnkeyRateLimit(request, feature, operation, cors) {
  const config = UNKEY_LIMITS[feature];

  if (!config) {
    console.error('[StudyQ] Unknown Unkey feature:', feature);
    return fail(503, 'RATE_LIMIT_CONFIG_MISSING', cors);
  }

  if (!process.env.UNKEY_ROOT_KEY) {
    console.error('[StudyQ] UNKEY_ROOT_KEY is missing in this deployment');
    return fail(503, 'UNKEY_KEY_MISSING', cors);
  }

  const client = getAnonymousClient(request);

  let result;

  try {
    const upstream = await fetch(
      'https://api.unkey.com/v3/ratelimit.limit',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.UNKEY_ROOT_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          namespace: config.namespace,
          identifier: client.id,
          limit: config.limit,
          duration: config.duration
        }),
        signal: AbortSignal.timeout(3000),
        redirect: 'manual'
      }
    );

    if (!upstream.ok) {
      const errorBody = await upstream.text();

      console.error('[StudyQ] Unkey HTTP error:', {
        status: upstream.status,
        body: errorBody.slice(0, 1500)
      });

      throw new Error(`UNKEY_HTTP_${upstream.status}`);
    }

    const payload = await upstream.json();

    result = payload?.data;

    if (
      !result ||
      typeof result.allowed !== 'boolean' ||
      !Number.isFinite(result.remaining) ||
      !Number.isFinite(result.retryAfter)
    ) {
      throw new Error('INVALID_UNKEY_RESPONSE');
    }

  } catch (error) {
    console.error('[StudyQ] Unkey failure:', error);

    return decorateResponse(
      fail(503, error?.message || 'UNKEY_UNKNOWN_ERROR', cors),
      client.cookie
    );
  }

  // Request exceeded its feature limit.
  if (!result.allowed) {
    const retryAfter = Math.max(
      1,
      Math.ceil(result.retryAfter / 1000)
    );

    const response = json(
      {
        error: {
          code: 'FEATURE_RATE_LIMIT',
          feature
        }
      },
      429,
      cors || {}
    );

    return decorateResponse(response, client.cookie, {
      'Retry-After': retryAfter,
      'X-RateLimit-Limit': config.limit,
      'X-RateLimit-Remaining': 0
    });
  }

  // Request is allowed. Execute the actual AI/API operation.
  let response;

  try {
    response = await operation();
  } catch {
    response = fail(502, 'UPSTREAM_UNAVAILABLE', cors);
  }

  return decorateResponse(response, client.cookie, {
    'X-RateLimit-Limit': config.limit,
    'X-RateLimit-Remaining': result.remaining
  });
}

// --------------------------------------------------
// REQUEST VALIDATION
// --------------------------------------------------

function validMessages(messages, maxMessages = 24, maxChars = 90_000) {
  if (
    !Array.isArray(messages) ||
    messages.length < 1 ||
    messages.length > maxMessages
  ) {
    return false;
  }

  let total = 0;

  for (const message of messages) {
    if (
      !message ||
      typeof message !== 'object' ||
      Array.isArray(message)
    ) {
      return false;
    }

    if (!['system', 'user', 'assistant'].includes(message.role)) {
      return false;
    }

    if (
      typeof message.content !== 'string' ||
      !message.content.trim() ||
      message.content.length > 60_000
    ) {
      return false;
    }

    total += message.content.length;

    if (total > maxChars) return false;

    for (const key of Object.keys(message)) {
      if (!['role', 'content'].includes(key)) return false;
    }
  }

  return true;
}

async function readJsonBody(request, cors) {
  const type = (
    request.headers.get('content-type') || ''
  )
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (type !== 'application/json') {
    return {
      response: fail(415, 'UNSUPPORTED_MEDIA_TYPE', cors)
    };
  }

  const declared = Number(
    request.headers.get('content-length') || 0
  );

  if (declared > MAX_JSON_BYTES) {
    return {
      response: fail(413, 'REQUEST_TOO_LARGE', cors)
    };
  }

  const text = await request.text();

  if (
    new TextEncoder().encode(text).byteLength >
    MAX_JSON_BYTES
  ) {
    return {
      response: fail(413, 'REQUEST_TOO_LARGE', cors)
    };
  }

  let body;

  try {
    body = JSON.parse(text);
  } catch {
    return {
      response: fail(400, 'INVALID_JSON', cors)
    };
  }

  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body)
  ) {
    return {
      response: fail(400, 'INVALID_BODY', cors)
    };
  }

  return { body };
}

function validateChat(body, grading = false) {
  const allowed = grading
    ? new Set([
        'model',
        'messages',
        'max_tokens',
        'temperature'
      ])
    : new Set([
        'model',
        'messages',
        'stream',
        'max_tokens',
        'max_completion_tokens',
        'reasoning_effort',
        'response_format'
      ]);

  if (
    Object.keys(body).some(key => !allowed.has(key))
  ) {
    return false;
  }

  if (
    !validMessages(
      body.messages,
      grading ? 4 : 24,
      grading ? 45_000 : 90_000
    )
  ) {
    return false;
  }

  if (grading) {
    if (body.model !== GRADING_MODEL) return false;

    if (
      !Number.isInteger(body.max_tokens) ||
      body.max_tokens < 1 ||
      body.max_tokens > 2400
    ) {
      return false;
    }

    if (
      typeof body.temperature !== 'number' ||
      body.temperature < 0 ||
      body.temperature > 1
    ) {
      return false;
    }

  } else {
    if (!CHAT_MODELS.has(body.model)) return false;

    if (
      body.stream !== undefined &&
      typeof body.stream !== 'boolean'
    ) {
      return false;
    }

    if (
      body.reasoning_effort !== undefined &&
      !['low', 'medium', 'high'].includes(
        body.reasoning_effort
      )
    ) {
      return false;
    }

    const tokens =
      body.max_tokens ?? body.max_completion_tokens;

    if (
      tokens !== undefined &&
      (
        !Number.isInteger(tokens) ||
        tokens < 1 ||
        tokens > MAX_OUTPUT_TOKENS
      )
    ) {
      return false;
    }

    if (
      body.max_tokens !== undefined &&
      body.max_completion_tokens !== undefined
    ) {
      return false;
    }

    if (
      body.response_format !== undefined &&
      (
        body.response_format?.type !== 'json_object' ||
        Object.keys(body.response_format).some(
          key => key !== 'type'
        )
      )
    ) {
      return false;
    }
  }

  return true;
}

// --------------------------------------------------
// UPSTREAM AI REQUESTS
// --------------------------------------------------

async function boundedFetch(url, init, cors) {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    55_000
  );

  try {
    const upstream = await fetch(url, {
      ...init,
      signal: controller.signal,
      redirect: 'manual'
    });

    const headers = new Headers(cors || {});

    const contentType =
      upstream.headers.get('content-type') ||
      'application/json';

    headers.set('Content-Type', contentType);
    headers.set('Cache-Control', 'no-store');

    for (const name of [
      'retry-after',
      'x-ratelimit-limit-requests',
      'x-ratelimit-limit-tokens',
      'x-ratelimit-remaining-requests',
      'x-ratelimit-remaining-tokens',
      'x-ratelimit-reset-requests',
      'x-ratelimit-reset-tokens'
    ]) {
      const value = upstream.headers.get(name);

      if (value) headers.set(name, value);
    }

    if (!upstream.ok) {
      try {
        await upstream.body?.cancel();
      } catch {}

      const status =
        upstream.status === 429
          ? 429
          : upstream.status >= 500
            ? 502
            : upstream.status;

      return json(
        {
          error: {
            code:
              status === 429
                ? 'UPSTREAM_RATE_LIMIT'
                : 'UPSTREAM_REQUEST_FAILED'
          }
        },
        status,
        Object.fromEntries(headers)
      );
    }

    if (!upstream.body) {
      return json(
        { error: { code: 'EMPTY_UPSTREAM_RESPONSE' } },
        502,
        Object.fromEntries(headers)
      );
    }

    const reader = upstream.body.getReader();

    const chunks = [];
    let size = 0;

    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.byteLength;

      if (size > 2_000_000) {
        await reader.cancel();

        return json(
          { error: { code: 'UPSTREAM_RESPONSE_TOO_LARGE' } },
          502,
          Object.fromEntries(headers)
        );
      }

      chunks.push(value);
    }

    const output = new Uint8Array(size);

    let offset = 0;

    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return new Response(output, {
      status: upstream.status,
      headers
    });

  } catch (error) {
    return json(
      {
        error: {
          code:
            error?.name === 'AbortError'
              ? 'UPSTREAM_TIMEOUT'
              : 'UPSTREAM_UNAVAILABLE'
        }
      },
      error?.name === 'AbortError' ? 504 : 502,
      cors || {}
    );

  } finally {
    clearTimeout(timeout);
  }
}

// --------------------------------------------------
// AIRLABS
// --------------------------------------------------

async function airlabsSearch(url, cors) {
  const origin = url.searchParams.get('origin');
  const destination = url.searchParams.get('destination');
  const departure = url.searchParams.get('departure');

  if (
    !AIRLABS_AIRPORTS.has(origin) ||
    !AIRLABS_AIRPORTS.has(destination) ||
    origin === destination ||
    !['airborne', 'soon'].includes(departure)
  ) {
    return fail(400, 'INVALID_REQUEST', cors);
  }

  if (!process.env.AIRLABS_API_KEY) {
    return fail(503, 'SERVICE_NOT_CONFIGURED', cors);
  }

  const mode =
    departure === 'airborne'
      ? 'flights'
      : 'schedules';

  const upstreamUrl = new URL(
    `https://airlabs.co/api/v9/${mode}`
  );

  upstreamUrl.searchParams.set('dep_iata', origin);
  upstreamUrl.searchParams.set('arr_iata', destination);
  upstreamUrl.searchParams.set(
    'api_key',
    process.env.AIRLABS_API_KEY
  );

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    15_000
  );

  try {
    const upstream = await fetch(upstreamUrl, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      redirect: 'manual'
    });

    if (upstream.status === 429) {
      return fail(
        429,
        'RATE_LIMITED',
        {
          ...(cors || {}),
          'Retry-After':
            upstream.headers.get('retry-after') || '60'
        }
      );
    }

    let payload;

    try {
      payload = await upstream.json();
    } catch {
      return fail(502, 'UPSTREAM_REQUEST_FAILED', cors);
    }

    if (payload?.error) {
      const text =
        `${payload.error.code || ''} ` +
        `${payload.error.message || ''}`;

      return /limit|quota|exceed/i.test(text)
        ? fail(
            429,
            'RATE_LIMITED',
            {
              ...(cors || {}),
              'Retry-After': '60'
            }
          )
        : fail(502, 'UPSTREAM_REQUEST_FAILED', cors);
    }

    if (
      !upstream.ok ||
      !Array.isArray(payload?.response)
    ) {
      return fail(502, 'UPSTREAM_REQUEST_FAILED', cors);
    }

    let flights = payload.response;

    if (mode === 'flights') {
      flights = flights.filter(
        flight => flight.status === 'en-route'
      );
    }

    return json(
      {
        mode,
        flights: flights.slice(0, AIRLABS_MAX_RESULTS)
      },
      200,
      cors || {}
    );

  } catch (error) {
    return fail(
      error?.name === 'AbortError' ? 504 : 502,
      error?.name === 'AbortError'
        ? 'UPSTREAM_TIMEOUT'
        : 'UPSTREAM_UNAVAILABLE',
      cors
    );

  } finally {
    clearTimeout(timeout);
  }
}

// --------------------------------------------------
// AUDIO VALIDATION
// --------------------------------------------------

function validateAudioForm(form) {
  const file = form.get('file');

  if (
    !file ||
    typeof file.arrayBuffer !== 'function' ||
    typeof file.size !== 'number' ||
    file.size < 1 ||
    file.size > MAX_AUDIO_BYTES
  ) {
    return null;
  }

  const mimeType = String(file.type || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  const allowedTypes = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/flac',
    'audio/m4a',
    'audio/x-m4a'
  ]);

  if (mimeType && !allowedTypes.has(mimeType)) {
    return null;
  }

  const model = form.get('model') || 'whisper-large-v3';
  const responseFormat = form.get('response_format') || 'json';
  const temperatureRaw = form.get('temperature');
  const temperature = temperatureRaw === null || temperatureRaw === ''
    ? 0
    : Number(temperatureRaw);

  const languageRaw = form.get('language');
  const language = languageRaw
    ? String(languageRaw).trim().toLowerCase()
    : '';

  const prompt = form.get('prompt');

  if (
    !['whisper-large-v3', 'whisper-large-v3-turbo'].includes(model) ||
    !['json', 'verbose_json'].includes(responseFormat) ||
    !Number.isFinite(temperature) ||
    temperature < 0 ||
    temperature > 1 ||
    (language && language !== 'auto' && !/^[a-z]{2}$/.test(language)) ||
    (prompt !== null && (typeof prompt !== 'string' || prompt.length > 1000))
  ) {
    return null;
  }

  return {
    file,
    model,
    responseFormat,
    temperature: String(temperature),
    language: language === 'auto' ? '' : language,
    prompt: prompt || ''
  };
}

// --------------------------------------------------
// MAIN HANDLER
// --------------------------------------------------

export default async function handler(req) {
  const cors = corsFor(req);

  if (cors === null) {
    return fail(403, 'ORIGIN_NOT_ALLOWED');
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: cors || {}
    });
  }

  if (
    req.method !== 'POST' &&
    req.method !== 'GET'
  ) {
    return fail(405, 'METHOD_NOT_ALLOWED', cors);
  }

  const url = new URL(req.url);

  if (url.searchParams.getAll('path').length !== 1) {
    return fail(400, 'INVALID_QUERY', cors);
  }

  const path = url.searchParams.get('path');

  // ------------------------------------------------
  // AIRLABS — UNKEY
  // ------------------------------------------------

  if (path === AIRLABS_PATH) {
    if (req.method !== 'GET') {
      return fail(405, 'METHOD_NOT_ALLOWED', cors);
    }

    const allowed = new Set([
      'path',
      'origin',
      'destination',
      'departure'
    ]);

    if (
      [...url.searchParams.keys()].some(
        key => !allowed.has(key)
      )
    ) {
      return fail(400, 'INVALID_QUERY', cors);
    }

    return withUnkeyRateLimit(
      req,
      'airlabs',
      () => airlabsSearch(url, cors),
      cors
    );
  }

  if (req.method !== 'POST') {
    return fail(405, 'METHOD_NOT_ALLOWED', cors);
  }

  if (
    [...url.searchParams.keys()].some(
      key => key !== 'path'
    )
  ) {
    return fail(400, 'INVALID_QUERY', cors);
  }

  // ------------------------------------------------
  // CHAT + GRADING
  // ------------------------------------------------

  if (
    path === CHAT_PATH ||
    path === OPENROUTER_PATH
  ) {
    const parsed = await readJsonBody(req, cors);

    if (parsed.response) return parsed.response;

    const grading = path === OPENROUTER_PATH;

    if (!validateChat(parsed.body, grading)) {
      return fail(400, 'INVALID_REQUEST', cors);
    }

    if (grading) {
      if (!process.env.OPENROUTER_API_KEY) {
        return fail(503, 'SERVICE_UNAVAILABLE', cors);
      }

      parsed.body.model = GRADING_MODEL;

      return withUnkeyRateLimit(
        req,
        'grading',
        () =>
          boundedFetch(
            'https://openrouter.ai/api/v1/chat/completions',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization:
                  `Bearer ${process.env.OPENROUTER_API_KEY}`
              },
              body: JSON.stringify(parsed.body)
            },
            cors
          ),
        cors
      );
    }

    if (!process.env.GROQ_API_KEY) {
      return fail(503, 'SERVICE_UNAVAILABLE', cors);
    }

    return withUnkeyRateLimit(
      req,
      'planner',
      () =>
        boundedFetch(
          'https://api.groq.com/openai/v1/chat/completions',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization:
                `Bearer ${process.env.GROQ_API_KEY}`
            },
            body: JSON.stringify(parsed.body)
          },
          cors
        ),
      cors
    );
  }

  // ------------------------------------------------
  // VOICE TRANSCRIPTION — UNKEY
  // ------------------------------------------------

  if (path === AUDIO_PATH) {
    const type = (
      req.headers.get('content-type') || ''
    ).toLowerCase();

    if (!type.startsWith('multipart/form-data;')) {
      return fail(415, 'UNSUPPORTED_MEDIA_TYPE', cors);
    }

    const declared = Number(
      req.headers.get('content-length') || 0
    );

    if (declared > MAX_AUDIO_BYTES + 32_000) {
      return fail(413, 'REQUEST_TOO_LARGE', cors);
    }

    let form;

    try {
      form = await req.formData();
    } catch {
      return fail(400, 'INVALID_FORM', cors);
    }

    const audio = validateAudioForm(form);

    if (!audio) {
      return fail(400, 'INVALID_AUDIO_REQUEST', cors);
    }

    if (!process.env.GROQ_API_KEY) {
      return fail(503, 'SERVICE_UNAVAILABLE', cors);
    }

    const upstreamForm = new FormData();

    upstreamForm.append(
      'file',
      audio.file,
      audio.file.name || 'voice.webm'
    );

    upstreamForm.append('model', audio.model);
    upstreamForm.append(
      'response_format',
      audio.responseFormat
    );
    upstreamForm.append(
      'temperature',
      audio.temperature
    );
    upstreamForm.append('language', audio.language);

    if (audio.prompt) {
      upstreamForm.append('prompt', audio.prompt);
    }

    return withUnkeyRateLimit(
      req,
      'transcription',
      () =>
        boundedFetch(
          'https://api.groq.com/openai/v1/audio/transcriptions',
          {
            method: 'POST',
            headers: {
              Authorization:
                `Bearer ${process.env.GROQ_API_KEY}`
            },
            body: upstreamForm
          },
          cors
        ),
      cors
    );
  }

  return fail(404, 'NOT_FOUND', cors);
}
