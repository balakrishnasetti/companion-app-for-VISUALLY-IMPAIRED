import assert from 'node:assert/strict';
import test from 'node:test';
import { getContinuousVoiceFailure } from '../src/hooks/useContinuousVoice.js';

test('browser speech network failures switch voice control to on-device Whisper', () => {
  assert.deepEqual(getContinuousVoiceFailure('network'), {
    fallbackToOffline: true,
    message: 'Browser speech recognition could not connect. Press Activate BALA to use on-device Whisper.',
  });
});

test('microphone permission failures do not pretend Whisper can bypass permission', () => {
  assert.deepEqual(getContinuousVoiceFailure('not-allowed'), {
    fallbackToOffline: false,
    message: 'Microphone permission was denied. Allow microphone access for this site, then press Activate BALA to try again.',
  });
});
