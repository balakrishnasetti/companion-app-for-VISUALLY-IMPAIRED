// Wake-word detection for BALA ("Activate BALA" / "Hey BALA") in English, Telugu and Hindi.
//
// Speech recognizers spell the same sound many ways: Chrome's te-IN recognizer writes
// "హే బాలా", the hi-IN one writes "हे बाला", and the en-IN one may write "hey Bala",
// "hay baala" or "Activate Bhala". Every spelling below maps to the same wake phrase.

// Normalizes text coming from a speech recognizer so one regex per word is enough:
//  - NFC (Devanagari nukta letters such as ढ़ can arrive precomposed or decomposed)
//  - zero-width joiners/non-joiners that Telugu/Hindi recognizers sprinkle in are removed
//  - chandrabindu (ँ) and anusvara (ं) are treated as the same sound (कहाँ / कहां)
//  - danda punctuation becomes a normal full stop
export function normalizeSpeechText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/\u0901/g, '\u0902')
    .replace(/[\u0964\u0965]/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

const ACTIVATE_WORDS = [
  // English
  'activate', 'activated', 'activating', 'active',
  // Telugu
  'యాక్టివేట్', 'ఆక్టివేట్', 'యాక్టివేటు', 'యాక్టివ్', 'యాక్టివేట్ చేయి',
  // Hindi
  'एक्टिवेट', 'ऐक्टिवेट', 'एक्टीवेट', 'एक्टिव', 'सक्रिय',
];
const HEY_WORDS = [
  // English
  'hey', 'hay', 'hei', 'heya', 'hi', 'he',
  // Telugu
  'హే', 'హేయ్', 'హెయ్', 'హై', 'ఏయ్', 'ఓయ్', 'హాయ్',
  // Hindi
  'हे', 'हेय', 'हेय्', 'हाय', 'हैलो', 'हेलो',
];
const NAME_WORDS = [
  // English / recognizer mis-spellings
  'baalaa', 'bhaala', 'baala', 'balaa', 'balah', 'bhala', 'bahla', 'balla', 'baila', 'bala', 'walla', 'waala', 'bye',
  // Telugu
  'బాలా', 'భాలా', 'బాళా', 'బాల', 'భాల', 'బాళ', 'బాలాః',
  // Hindi
  'बाला', 'भाला', 'बालाह', 'बाल', 'भाल', 'बालो',
];

const byLongestFirst = (words) => [...words]
  .map((word) => normalizeSpeechText(word))
  .sort((left, right) => right.length - left.length)
  .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
  .join('|');

const NOT_PART_OF_WORD_BEFORE = '(?<![\\p{L}\\p{M}\\p{N}])';
const NOT_PART_OF_WORD_AFTER = '(?![\\p{L}\\p{M}\\p{N}])';
const SEPARATOR = '[\\s,.:;!?\\-–—]*';

const activator = `(?:${byLongestFirst(ACTIVATE_WORDS)}|${byLongestFirst(HEY_WORDS)})`;
const name = `(?:${byLongestFirst(NAME_WORDS)})`;

// "<activate|hey> <bala>" — the activator is mandatory so ordinary sentences that merely
// contain a word like "bala" (a name, "bale", Telugu "బాలుడు") never wake the assistant.
const WAKE_PHRASE = new RegExp(`${NOT_PART_OF_WORD_BEFORE}${activator}${SEPARATOR}${name}${NOT_PART_OF_WORD_AFTER}`, 'iu');

// Used by the command parsers to drop a leading wake phrase (activator optional there so that
// "BALA open settings" and the existing "hey BALA ..." phrases keep working).
export const WAKE_WORD_PREFIX = new RegExp(`^\\s*(?:${activator}${SEPARATOR})?${name}${NOT_PART_OF_WORD_AFTER}[\\s,.:;!?\\-–—]*`, 'iu');

// Returns { detected, command, wakeOnly }.
//  detected  – the transcript contains "Activate BALA" / "Hey BALA"
//  command   – whatever the person said after the wake phrase ('' when they only woke BALA)
//  wakeOnly  – true when there is nothing after the wake phrase
export function detectWakeWord(transcript) {
  const text = normalizeSpeechText(transcript);
  const match = WAKE_PHRASE.exec(text);
  if (!match) return { detected: false, command: text, wakeOnly: false };
  const command = text
    .slice(match.index + match[0].length)
    .replace(/^[\s,.:;!?\-–—]+/, '')
    .trim();
  return { detected: true, command, wakeOnly: !command };
}

export function stripWakeWord(transcript) {
  return normalizeSpeechText(transcript).replace(WAKE_WORD_PREFIX, '').trim();
}

// The script a sentence is written in, used to pick the right speech-synthesis voice.
export function detectScriptLocale(text, fallback) {
  const value = String(text ?? '');
  const telugu = (value.match(/\p{Script=Telugu}/gu) || []).length;
  const devanagari = (value.match(/\p{Script=Devanagari}/gu) || []).length;
  const latin = (value.match(/\p{Script=Latin}/gu) || []).length;
  if (telugu > latin && telugu >= devanagari) return 'te-IN';
  if (devanagari > latin && devanagari > telugu) return 'hi-IN';
  if (!telugu && !devanagari && /^(?:te|hi)(?:-|$)/i.test(fallback || '')) return 'en-IN';
  return fallback;
}

// Decides what to do with one recognized utterance. Kept free of React so it can be tested:
//  IGNORE    – ordinary speech nearby; do nothing at all
//  WAKE_ONLY – only “Hey BALA” was said; acknowledge and wait for the command
//  RUN       – run `command` (said with the wake phrase, inside the wake window, or as the
//              answer to a question BALA asked)
export function decideWakeAction({ transcript, now = Date.now(), awakeUntil = 0, answeringBala = false }) {
  const heard = normalizeSpeechText(transcript);
  if (!heard) return { type: 'IGNORE', command: '', wake: false };
  const wake = detectWakeWord(heard);
  if (wake.detected) {
    return wake.wakeOnly
      ? { type: 'WAKE_ONLY', command: '', wake: true }
      : { type: 'RUN', command: wake.command, wake: true };
  }
  const windowOpen = awakeUntil > now;
  if (windowOpen || answeringBala) return { type: 'RUN', command: heard, wake: false, usedWindow: windowOpen };
  return { type: 'IGNORE', command: '', wake: false };
}
