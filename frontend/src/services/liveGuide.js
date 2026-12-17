export function firstShortSentence(text) {
  const normalized = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  const punctuation = normalized.search(/[.!?।॥]/u);
  const sentence = punctuation >= 0 ? normalized.slice(0, punctuation + 1) : normalized;
  return sentence.split(/\s+/).slice(0, 24).join(' ').slice(0, 240);
}

export function millisecondsUntilNextFrame(now, nextFrameAt) {
  return Math.max(0, nextFrameAt - now);
}
