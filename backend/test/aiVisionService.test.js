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
        && /project rate limits/.test(error.message),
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
