const test = require('node:test');
const assert = require('node:assert/strict');
const { interpretVoiceCommand, sanitizeInterpretation, parseModelJson } = require('../src/services/voiceAgent');
const { candidateModels, describeImage, resetProviderCooldown } = require('../src/services/aiVisionService');
const { OBSTACLE_TASK } = require('../src/controllers/aiController');
const { isAllowedOrigin } = require('../src/config/clientOrigins');

function withEnv(values, fn) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const restore = () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  return Promise.resolve(fn()).finally(restore);
}

test('model replies with markdown fences are still parsed', () => {
  assert.deepEqual(parseModelJson('```json\n{"intent":"SOS","rewrite":""}\n```'), { intent: 'SOS', rewrite: '' });
  assert.equal(parseModelJson('no json here'), null);
});

test('interpretations only keep allowed intents and plain-text rewrites', () => {
  assert.deepEqual(sanitizeInterpretation({ intent: 'sos', rewrite: '' }), { intent: 'SOS', rewrite: '' });
  assert.deepEqual(sanitizeInterpretation({ intent: 'DELETE_ACCOUNT', rewrite: 'take a photo <script>' }), { intent: 'UNKNOWN', rewrite: 'take a photo script' });
  assert.equal(sanitizeInterpretation({ intent: 'DELETE_ACCOUNT', rewrite: '' }), null);
});

test('a Telugu-in-English-letters request is rewritten to a canonical command by the model', async () => {
  const previousFetch = global.fetch;
  let sentBody;
  global.fetch = async (url, options) => {
    sentBody = JSON.parse(options.body);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"intent":"UNKNOWN","rewrite":"take a photo"}' } }] }) };
  };
  try {
    await withEnv({ AI_API_KEY: 'test-only-placeholder', AI_BASE_URL: 'https://example.test/v1', AI_MODEL: 'm' }, async () => {
      const result = await interpretVoiceCommand('photo teeyi cheppu', 'te');
      assert.deepEqual(result, { intent: 'UNKNOWN', rewrite: 'take a photo' });
      assert.match(sentBody.messages[0].content, /photo teeyi cheppu/);
    });
  } finally {
    global.fetch = previousFetch;
  }
});

test('voice interpretation returns null without a key, on provider errors, and on garbage', async () => {
  const previousFetch = global.fetch;
  try {
    await withEnv({ AI_API_KEY: undefined }, async () => assert.equal(await interpretVoiceCommand('hello'), null));
    global.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    await withEnv({ AI_API_KEY: 'k', AI_BASE_URL: 'https://example.test/v1' }, async () => assert.equal(await interpretVoiceCommand('hello'), null));
    global.fetch = async () => { throw new Error('offline'); };
    await withEnv({ AI_API_KEY: 'k', AI_BASE_URL: 'https://example.test/v1' }, async () => assert.equal(await interpretVoiceCommand('hello'), null));
  } finally {
    global.fetch = previousFetch;
  }
});

test('vision tries the fallback model when the primary model name is not found', async () => {
  const previousFetch = global.fetch;
  const modelsTried = [];
  global.fetch = async (url, options) => {
    const model = new URL(url).pathname.match(/\/models\/([^:]+):generateContent$/)?.[1];
    const { generationConfig } = JSON.parse(options.body);
    modelsTried.push({ model, maxTokens: generationConfig.maxOutputTokens });
    if (model === 'does-not-exist') return { ok: false, status: 404, headers: new Headers(), json: async () => ({ error: { code: 404 } }) };
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'A chair ahead on the left.' }] } }] }),
    };
  };
  resetProviderCooldown();
  try {
    await withEnv({
      AI_API_KEY: 'k', AI_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai/', AI_MODEL: 'does-not-exist', AI_FALLBACK_MODEL: 'gemini-2.5-flash',
      VISION_MODEL: undefined,
    }, async () => {
      const result = await describeImage('data:image/jpeg;base64,dGVzdA==', OBSTACLE_TASK, 'en');
      assert.equal(result.text, 'A chair ahead on the left.');
    });
    assert.deepEqual(modelsTried.map((entry) => entry.model), ['does-not-exist', 'gemini-2.5-flash']);
    assert.ok(modelsTried.every((entry) => entry.maxTokens >= 1000), 'Gemini needs room for thinking tokens');
  } finally {
    global.fetch = previousFetch;
    resetProviderCooldown();
  }
});

test('candidate models are de-duplicated', () => {
  withEnv({ AI_MODEL: 'a', AI_FALLBACK_MODEL: 'a' }, () => assert.deepEqual(candidateModels(false), ['a']));
});

test('obstacle prompt asks for the photo contents plus position and distance', () => {
  assert.match(OBSTACLE_TASK, /what the photo shows/);
  assert.match(OBSTACLE_TASK, /left, ahead, or right/);
});

test('development origins on localhost and the LAN are allowed, other sites are not', async () => {
  await withEnv({ NODE_ENV: 'development' }, () => {
    assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), true);
    assert.equal(isAllowedOrigin('http://192.168.1.20:5173'), true);
    assert.equal(isAllowedOrigin('https://evil.example'), false);
  });
  await withEnv({ NODE_ENV: 'production' }, () => {
    assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), false);
    assert.equal(isAllowedOrigin('https://companion-app-for-visually-impaired-n9tp.onrender.com'), true);
  });
});
