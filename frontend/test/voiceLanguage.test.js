import assert from 'node:assert/strict';
import test from 'node:test';
import { getSpeechRecognitionLocale, getWhisperLanguage } from '../src/services/voiceLanguage.js';

test('speech recognition uses the requested locale for each supported language', () => {
  assert.equal(getSpeechRecognitionLocale('en'), 'en-IN');
  assert.equal(getSpeechRecognitionLocale('te'), 'te-IN');
  assert.equal(getSpeechRecognitionLocale('hi'), 'hi-IN');
  assert.equal(getSpeechRecognitionLocale('es'), 'es-ES');
});

test('speech language helpers fall back to English for unknown preferences', () => {
  assert.equal(getSpeechRecognitionLocale('unknown'), 'en-IN');
  assert.equal(getWhisperLanguage('unknown'), 'english');
});

test('Whisper receives the matching language for offline transcription', () => {
  assert.equal(getWhisperLanguage('en'), 'english');
  assert.equal(getWhisperLanguage('te'), 'telugu');
  assert.equal(getWhisperLanguage('hi'), 'hindi');
  assert.equal(getWhisperLanguage('es'), 'spanish');
});
