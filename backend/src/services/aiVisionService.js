const ApiError = require('../utils/ApiError');
const { LANGUAGE_NAMES } = require('../constants/languages');
let providerCooldownUntil = 0;

function rateLimitError(retryAfterSeconds) {
  const delayMessage = retryAfterSeconds
    ? ` Try again in about ${retryAfterSeconds} seconds.`
    : ' Wait briefly before trying again.';
  return new ApiError(
    503,
    `The configured vision provider's rate limit has been reached. This is a provider usage limit, not a BALA login error.${delayMessage} If it continues, check the provider's project limits and usage; repeated requests will not clear an exhausted limit.`,
    { providerRateLimit: true, retryAfterSeconds },
  );
}

function retryDelaySeconds(response) {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const delay = Number.isFinite(seconds)
      ? seconds
      : Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
    if (delay > 0) return Math.min(300, delay);
  }

  const reset = response.headers.get('x-ratelimit-reset-requests')
    || response.headers.get('x-ratelimit-reset-tokens');
  if (reset) {
    const duration = [...reset.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)]
      .reduce((total, [, amount, unit]) => total + Number(amount) * ({
        ms: 0.001,
        s: 1,
        m: 60,
        h: 3600,
      })[unit], 0);
    if (duration > 0) return Math.min(300, Math.ceil(duration));
  }
  return undefined;
}

function candidateModels(isGemini) {
  const primary = process.env.AI_MODEL || (isGemini ? 'gemini-2.5-flash' : 'gpt-4o-mini');
  const fallback = process.env.AI_FALLBACK_MODEL || (isGemini ? 'gemini-2.5-flash' : 'gpt-4o-mini');
  return [...new Set([primary, fallback])];
}

async function describeImage(imageData, task, language = 'en') {
  if (!process.env.AI_API_KEY) {
    throw new ApiError(503, 'Your photo is selected and previewed, but it has not been analyzed: this server has no AI_API_KEY configured. Add your provider key to backend/.env, restart the backend, then choose Ask BALA again. Never put the key in the frontend or share it in chat.');
  }
  if (typeof imageData !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(imageData)) {
    throw new ApiError(400, 'Please provide a JPEG, PNG, or WebP image.');
  }
  const cooldownRemaining = Math.ceil((providerCooldownUntil - Date.now()) / 1000);
  if (cooldownRemaining > 0) throw rateLimitError(cooldownRemaining);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const baseUrl = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    const isGemini = new URL(baseUrl).hostname === 'generativelanguage.googleapis.com';
    const imageUrl = { url: imageData };
    if (!isGemini) imageUrl.detail = 'high';
    const models = candidateModels(isGemini);
    const request = (model) => fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.AI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        // Gemini 2.5+ models count hidden "thinking" tokens against this limit; 250 could
        // leave an empty answer, which the app reported as "returned no description".
        max_tokens: isGemini ? 1200 : 400,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: `${task} Answer concisely for a visually impaired person, in language code "${language}" (${LANGUAGE_NAMES[language] || 'English'}). State uncertainty; never claim a scene or safety prediction is certain, and never invent financial amounts.` },
            { type: 'image_url', image_url: imageUrl },
          ],
        }],
      }),
    });
    let response;
    for (const model of models) {
      response = await request(model);
      // A wrong/retired model name (404) or an overloaded model (500/503) can be fixed by another model.
      if (![404, 500, 503].includes(response.status)) break;
      console.error(`AI model "${model}" returned HTTP ${response.status}; trying the next configured model.`);
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(`AI image provider returned HTTP ${response.status}${result.error?.code ? ` (${result.error.code})` : ''}.`);
      if (response.status === 401) throw new ApiError(503, 'The configured vision provider rejected the API key. Check that AI_API_KEY in backend/.env is current, has no surrounding quotes or spaces, and then restart the backend.');
      if (response.status === 403) throw new ApiError(503, 'This API key or project does not have permission to use the configured image model. Check provider project access and model availability.');
      const providerError = `${result.error?.code || ''} ${result.error?.message || ''}`;
      if (response.status === 429 && (
        ['insufficient_quota', 'billing_hard_limit_reached'].includes(result.error?.code)
        || /quota.{0,40}(?:exceed|exhaust|unavailable)|(?:exceed|exhaust).{0,40}quota/i.test(providerError)
      )) {
        throw new ApiError(503, 'The API key was accepted, but this project has no available API quota. Check the configured provider’s quota or billing, then try again.');
      }
      if (response.status === 429) {
        const retryAfterSeconds = retryDelaySeconds(response) || 5;
        providerCooldownUntil = Date.now() + retryAfterSeconds * 1000;
        throw rateLimitError(retryAfterSeconds);
      }
      if (response.status === 404) throw new ApiError(503, 'The configured vision model was not found. Check AI_MODEL in backend/.env and confirm that the model supports image input.');
      if (response.status === 400) throw new ApiError(502, 'The configured vision provider rejected the image request. Check the model settings and try a different, clear JPEG photo.');
      throw new ApiError(502, 'The AI service could not process this image. Please try again.');
    }
    const text = result.choices?.[0]?.message?.content?.trim();
    if (!text) throw new ApiError(502, 'The AI service returned no description. Please try again.');
    return { text, uncertain: true };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error.name === 'AbortError') throw new ApiError(504, 'Image analysis took too long. Please retry with a smaller image.');
    throw new ApiError(502, 'The AI service is temporarily unavailable. Please try again.');
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  describeImage,
  retryDelaySeconds,
  candidateModels,
  resetProviderCooldown: () => { providerCooldownUntil = 0; },
};
