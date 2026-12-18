const { LANGUAGE_NAMES } = require('../constants/languages');

// Intents the front end already knows how to open (see VOICE_INTENT_PATHS in the front end).
const ALLOWED_INTENTS = new Set([
  'SCENE_DESCRIPTION', 'OBSTACLE_DETECTION', 'DOCUMENT_READER', 'BILL_READER', 'AI_LIVE_GUIDE',
  'VOLUNTEER_REQUEST', 'REPORT_HAZARD', 'CURRENT_LOCATION', 'START_NAVIGATION', 'NAVIGATION',
  'STOP_NAVIGATION', 'HAZARD_MAP', 'SOS', 'DASHBOARD', 'CALL_CONTACT', 'TRUSTED_CONTACTS',
  'NOTIFICATIONS', 'SETTINGS', 'KNOWLEDGE_LOOKUP', 'STOP', 'HELP',
]);

// Plain English commands the front end's own parser understands. The model rewrites a
// spoken request (in any language, including Telugu written in English letters) into one of
// these, and the front end then runs it through the normal, confirmation-protected path.
const CANONICAL_COMMANDS = [
  'open the camera', 'take a photo', 'ask BALA', 'describe my surroundings', 'detect obstacles',
  'read a document', 'read currency', 'go back', 'stop', 'help', 'read this screen',
  'scroll down', 'scroll up', 'connect volunteer', 'where am I', 'open settings', 'go home',
  'show the hazard map', 'report a hazard', 'navigate to <place>', 'what is <thing>',
  'open notifications', 'open trusted contacts', 'open emergency SOS',
];

function buildPrompt(phrase, language) {
  return [
    'You turn one spoken command for a voice assistant used by blind and low-vision people into a structured result.',
    'The assistant is called BALA. The speech was transcribed automatically, so it may contain mistakes, and it may be in',
    `${LANGUAGE_NAMES[language] || 'English'}, English, or a mix (for example Telugu or Hindi written in English letters).`,
    `Allowed intents: ${[...ALLOWED_INTENTS].join(', ')}, UNKNOWN.`,
    `Canonical English commands: ${CANONICAL_COMMANDS.join('; ')}.`,
    'Reply with JSON only, no markdown: {"intent":"<allowed intent or UNKNOWN>","rewrite":"<one canonical English command, with <place>/<thing> filled in, or empty>"}.',
    'Use rewrite for button-like actions (camera, photo, ask BALA, scrolling, going back, reading the screen) and for navigation or "what is" questions.',
    'If you are not sure what the person wants, answer {"intent":"UNKNOWN","rewrite":""}. Never invent a destination or a contact name.',
    `Spoken command: ${JSON.stringify(phrase)}`,
  ].join('\n');
}

function parseModelJson(text) {
  if (typeof text !== 'string') return null;
  const match = text.replace(/```(?:json)?/gi, '').match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

function sanitizeInterpretation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const intent = typeof raw.intent === 'string' ? raw.intent.trim().toUpperCase() : 'UNKNOWN';
  const rewrite = typeof raw.rewrite === 'string'
    ? raw.rewrite.replace(/[^\p{L}\p{N}\s.,'’?-]/gu, '').trim().slice(0, 120)
    : '';
  const safeIntent = ALLOWED_INTENTS.has(intent) ? intent : 'UNKNOWN';
  if (safeIntent === 'UNKNOWN' && !rewrite) return null;
  return { intent: safeIntent, rewrite };
}

/**
 * Ask the configured text model what a spoken command means. Returns null whenever the
 * model is not configured, is slow, or gives an unusable answer; callers keep their
 * existing rule-based behaviour in that case.
 */
async function interpretVoiceCommand(phrase, language = 'en') {
  if (!process.env.AI_API_KEY || typeof phrase !== 'string' || !phrase.trim()) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const baseUrl = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    const isGemini = new URL(baseUrl).hostname === 'generativelanguage.googleapis.com';
    const model = process.env.AI_TEXT_MODEL || process.env.AI_MODEL || (isGemini ? 'gemini-2.5-flash' : 'gpt-4o-mini');
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.AI_API_KEY}`, 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: isGemini ? 600 : 120,
        messages: [{ role: 'user', content: buildPrompt(phrase.slice(0, 300), language) }],
      }),
    });
    if (!response.ok) return null;
    const result = await response.json().catch(() => ({}));
    return sanitizeInterpretation(parseModelJson(result.choices?.[0]?.message?.content));
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { interpretVoiceCommand, sanitizeInterpretation, parseModelJson, ALLOWED_INTENTS };
