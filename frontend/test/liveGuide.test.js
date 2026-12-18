import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureJpegFrame,
  cocoDetectionDescription,
  firstShortSentence,
  firstTwoShortSentences,
  localObstacleAlert,
  millisecondsUntilNextFrame,
} from '../src/services/liveGuide.js';

test('live-guide captures a ready video as a 640px JPEG and sends base64 without its data URL prefix', () => {
  const drawCalls = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: (...args) => drawCalls.push(args) }),
    toDataURL: (mimeType, quality) => {
      assert.equal(mimeType, 'image/jpeg');
      assert.equal(quality, 0.72);
      return 'data:image/jpeg;base64,ZmFrZS1qcGVn';
    },
  };
  const video = { videoWidth: 1280, videoHeight: 720, readyState: 2 };

  assert.equal(captureJpegFrame(video, () => canvas), 'ZmFrZS1qcGVn');
  assert.equal(canvas.width, 640);
  assert.equal(canvas.height, 360);
  assert.equal(drawCalls[0][0], video);
  assert.deepEqual(drawCalls[0].slice(1), [0, 0, 640, 360]);
});

test('live-guide does not capture before the camera frame is ready', () => {
  assert.throws(
    () => captureJpegFrame({ videoWidth: 1280, videoHeight: 720, readyState: 1 }, () => ({})),
    /camera preview is not ready/,
  );
});

test('live-guide speech uses one short sentence', () => {
  assert.equal(firstShortSentence('A chair is ahead. There is a wall beyond it.'), 'A chair is ahead.');
  assert.equal(firstShortSentence('A chair is ahead'), 'A chair is ahead');
  assert.equal(firstShortSentence(''), '');
});

test('live-guide keeps the observation and cautious action in at most two short sentences', () => {
  assert.equal(
    firstTwoShortSentences('A person is ahead, a few steps away. Stop and check your surroundings. A wall is on the left.'),
    'A person is ahead, a few steps away. Stop and check your surroundings.',
  );
  assert.equal(firstTwoShortSentences(''), '');
});

test('live-guide frames wait until the three-second minimum interval', () => {
  assert.equal(millisecondsUntilNextFrame(1000, 3000), 2000);
  assert.equal(millisecondsUntilNextFrame(3000, 3000), 0);
  assert.equal(millisecondsUntilNextFrame(4000, 3000), 0);
});

test('local alerts only report possible obstacles and never give movement instructions', () => {
  const alert = localObstacleAlert('Possible obstacles: a person ahead, very close. This is approximate.');
  assert.match(alert, /Possible obstacles: a person ahead, very close/);
  assert.match(alert, /approximate and is not a safety guarantee/);
  assert.match(alert, /Keep using your usual mobility support/);
  assert.doesNotMatch(alert, /\b(?:keep walking|move (?:left|right)|path is clear)\b/i);
  assert.equal(localObstacleAlert('I could not clearly recognise any object.'), '');
  assert.equal(localObstacleAlert('I do not see a clear walking obstacle.'), '');
});

test('COCO-SSD predictions are converted into cautious offline obstacle descriptions', () => {
  const description = cocoDetectionDescription([
    { class: 'person', score: 0.9, bbox: [10, 20, 200, 300] },
    { class: 'car', score: 0.2, bbox: [0, 0, 100, 100] },
  ], 640, 480);
  assert.match(description, /Possible obstacles: a person on your left/);
  assert.match(description, /approximate/);
  assert.match(cocoDetectionDescription([], 640, 480), /cannot say the way is clear/);
});
