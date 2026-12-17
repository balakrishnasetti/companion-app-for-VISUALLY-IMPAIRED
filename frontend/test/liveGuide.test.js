import assert from 'node:assert/strict';
import test from 'node:test';
import { firstShortSentence, millisecondsUntilNextFrame } from '../src/services/liveGuide.js';

test('live-guide speech uses one short sentence', () => {
  assert.equal(firstShortSentence('A chair is ahead. There is a wall beyond it.'), 'A chair is ahead.');
  assert.equal(firstShortSentence('A chair is ahead'), 'A chair is ahead');
  assert.equal(firstShortSentence(''), '');
});

test('live-guide frames wait until the four-second minimum interval', () => {
  assert.equal(millisecondsUntilNextFrame(1000, 4000), 3000);
  assert.equal(millisecondsUntilNextFrame(4000, 4000), 0);
  assert.equal(millisecondsUntilNextFrame(5000, 4000), 0);
});
