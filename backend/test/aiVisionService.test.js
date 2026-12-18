const test = require('node:test');
const assert = require('node:assert/strict');
const { describeImage, retryDelaySeconds, resetProviderCooldown } = require('../src/services/aiVisionService');

test('AI vision features fail explicitly if no provider key is configured', async () => {
  const previous = process.env.AI_API_KEY;
  delete process.env.AI_API_KEY;
  try {
    await assert.rejects(
      describeImage('data:image/jpeg;base64,dGVzdA==', 'Describe the image.'),
      (error) => error.statusCode === 503
        && /photo is selected and previewed/.test(error.message)
        && /backend\/\.env/.test(error.message)
        && /Never put the key in the frontend/.test(error.message),
    );
  } finally {
    if (previous !== undefined) process.env.AI_API_KEY = previous;
  }
});

test('AI vision rejects unsupported image types before contacting a provider', async () => {
  const previous = process.env.AI_API_KEY;
  process.env.AI_API_KEY = 'test-only-placeholder';
  try {
    await assert.rejects(
      describeImage('data:text/plain;base64,dGVzdA==', 'Describe the image.'),
      (error) => error.statusCode === 400,
    );
  } finally {
    if (previous === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous;
  }
});

test('AI vision reports provider rate limits with retry timing', async () => {
  const previous = {
    key: process.env.AI_API_KEY,
    fetch: global.fetch,
  };
  process.env.AI_API_KEY = 'test-only-placeholder';
  resetProviderCooldown();
  global.fetch = async () => ({
    ok: false,
    status: 429,
    headers: new Headers({ 'retry-after': '7' }),
    json: async () => ({ error: { code: 'rate_limit_exceeded' } }),
  });
  try {
    await assert.rejects(
      describeImage('data:image/jpeg;base64,dGVzdA==', 'Describe the image.'),
      (error) => error.statusCode === 503
        && error.details.providerRateLimit === true
        && error.details.retryAfterSeconds === 7
        && /project limits/.test(error.message),
    );
  } finally {
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
    global.fetch = previous.fetch;
    resetProviderCooldown();
  }
});

test('AI vision cooldown prevents repeat requests while the provider limit is active', async () => {
  const previous = {
    key: process.env.AI_API_KEY,
    fetch: global.fetch,
  };
  let requests = 0;
  process.env.AI_API_KEY = 'test-only-placeholder';
  resetProviderCooldown();
  global.fetch = async () => {
    requests += 1;
    return {
      ok: false,
      status: 429,
      headers: new Headers({ 'retry-after': '30' }),
      json: async () => ({ error: { code: 'rate_limit_exceeded' } }),
    };
  };
  try {
    const input = ['data:image/jpeg;base64,dGVzdA==', 'Describe the image.'];
    await assert.rejects(describeImage(...input), (error) => error.details?.retryAfterSeconds === 30);
    await assert.rejects(describeImage(...input), (error) => error.details?.providerRateLimit === true);
    assert.equal(requests, 1);
  } finally {
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
    global.fetch = previous.fetch;
    resetProviderCooldown();
  }
});

test('AI vision distinguishes exhausted quota from a temporary rate limit', async () => {
  const previous = {
    key: process.env.AI_API_KEY,
    fetch: global.fetch,
  };
  process.env.AI_API_KEY = 'test-only-placeholder';
  resetProviderCooldown();
  global.fetch = async () => ({
    ok: false,
    status: 429,
    headers: new Headers(),
    json: async () => ({ error: { code: 'insufficient_quota' } }),
  });
  try {
    await assert.rejects(
      describeImage('data:image/jpeg;base64,dGVzdA==', 'Describe the image.'),
      (error) => error.statusCode === 503
        && /no available API quota/.test(error.message)
        && !error.details,
    );
  } finally {
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
    global.fetch = previous.fetch;
    resetProviderCooldown();
  }
});

test('AI vision reads provider request reset durations', () => {
  const headers = new Headers({ 'x-ratelimit-reset-requests': '1s' });
  assert.equal(retryDelaySeconds({ headers }), 1);
});

test('Gemini receives its documented base64 image payload without the undocumented detail field', async () => {
  const previous = {
    key: process.env.AI_API_KEY,
    baseUrl: process.env.AI_BASE_URL,
    model: process.env.AI_MODEL,
    visionModel: process.env.VISION_MODEL,
    fetch: global.fetch,
  };
  let requestUrl;
  let requestBody;
  process.env.AI_API_KEY = 'test-only-placeholder';
  process.env.AI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
  process.env.AI_MODEL = 'gemini-3.8-flash';
  process.env.VISION_MODEL = 'gemini-2.5-flash';
  global.fetch = async (url, options) => {
    requestUrl = url;
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'A test image description.' }] } }],
      }),
    };
  };
  try {
    const response = await describeImage('data:image/jpeg;base64,dGVzdA==', 'Describe the image.', 'te');
    assert.equal(response.text, 'A test image description.');
    assert.equal(requestUrl, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    assert.deepEqual(requestBody.contents[0].parts[1], {
      inline_data: { mime_type: 'image/jpeg', data: 'dGVzdA==' },
    });
    assert.equal(requestBody.contents[0].parts[0].text.includes('Describe the image.'), true);
  } finally {
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
    if (previous.baseUrl === undefined) delete process.env.AI_BASE_URL;
    else process.env.AI_BASE_URL = previous.baseUrl;
    if (previous.model === undefined) delete process.env.AI_MODEL;
    else process.env.AI_MODEL = previous.model;
    if (previous.visionModel === undefined) delete process.env.VISION_MODEL;
    else process.env.VISION_MODEL = previous.visionModel;
    global.fetch = previous.fetch;
  }
});

test('Gemini image errors are logged with provider details and without the API key', async () => {
  const previous = {
    key: process.env.AI_API_KEY,
    baseUrl: process.env.AI_BASE_URL,
    visionModel: process.env.VISION_MODEL,
    fetch: global.fetch,
    log: console.error,
  };
  const messages = [];
  process.env.AI_API_KEY = 'test-only-secret';
  process.env.AI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
  process.env.VISION_MODEL = 'gemini-test';
  global.fetch = async (_url, options) => {
    assert.equal(options.headers['x-goog-api-key'], 'test-only-secret');
    return {
      ok: false,
      status: 400,
      headers: new Headers(),
      json: async () => ({ error: { code: 400, message: 'Invalid image after test-only-secret validation.' } }),
    };
  };
  console.error = (message) => messages.push(String(message));
  try {
    await assert.rejects(
      describeImage('data:image/jpeg;base64,dGVzdA==', 'Describe the image.'),
      (error) => error.statusCode === 502 && /Invalid image/.test(error.message),
    );
    assert.ok(messages.some((message) => /Invalid image/.test(message)));
    assert.ok(messages.some((message) => /gemini-test/.test(message)));
    assert.ok(messages.every((message) => !message.includes('test-only-secret')));
  } finally {
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
    if (previous.baseUrl === undefined) delete process.env.AI_BASE_URL;
    else process.env.AI_BASE_URL = previous.baseUrl;
    if (previous.visionModel === undefined) delete process.env.VISION_MODEL;
    else process.env.VISION_MODEL = previous.visionModel;
    global.fetch = previous.fetch;
    console.error = previous.log;
  }
});

test('OpenAI-compatible providers retain high image detail and errors stay provider-neutral', async () => {
  const previous = {
    key: process.env.AI_API_KEY,
    baseUrl: process.env.AI_BASE_URL,
    model: process.env.AI_MODEL,
    visionModel: process.env.VISION_MODEL,
    fetch: global.fetch,
  };
  process.env.AI_API_KEY = 'test-only-placeholder';
  process.env.AI_BASE_URL = 'https://api.openai.com/v1';
  process.env.AI_MODEL = 'test-model';
  delete process.env.VISION_MODEL;
  global.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.messages[0].content[1].image_url.detail, 'high');
    return {
      ok: false,
      status: 401,
      headers: new Headers(),
      json: async () => ({ error: { message: 'Unauthorized' } }),
    };
  };
  try {
    await assert.rejects(
      describeImage('data:image/jpeg;base64,dGVzdA==', 'Describe the image.'),
      (error) => error.statusCode === 503
        && /configured vision provider rejected/.test(error.message)
        && !/OpenAI/.test(error.message),
    );
  } finally {
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
    if (previous.baseUrl === undefined) delete process.env.AI_BASE_URL;
    else process.env.AI_BASE_URL = previous.baseUrl;
    if (previous.model === undefined) delete process.env.AI_MODEL;
    else process.env.AI_MODEL = previous.model;
    if (previous.visionModel === undefined) delete process.env.VISION_MODEL;
    else process.env.VISION_MODEL = previous.visionModel;
    global.fetch = previous.fetch;
  }
});

test('AI vision reports provider quota exhaustion separately from temporary rate limits', async () => {
  const previous = {
    key: process.env.AI_API_KEY,
    fetch: global.fetch,
  };
  process.env.AI_API_KEY = 'test-only-placeholder';
  resetProviderCooldown();
  global.fetch = async () => ({
    ok: false,
    status: 429,
    headers: new Headers(),
    json: async () => ({ error: { code: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded.' } }),
  });
  try {
    await assert.rejects(
      describeImage('data:image/jpeg;base64,dGVzdA==', 'Describe the image.'),
      (error) => error.statusCode === 503
        && /no available API quota/.test(error.message)
        && !error.details,
    );
  } finally {
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
    global.fetch = previous.fetch;
    resetProviderCooldown();
  }
});
