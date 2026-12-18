const assert = require('node:assert/strict');
const test = require('node:test');
const { LIVE_GUIDE_TASK, sceneImage, sceneTask } = require('../src/controllers/aiController');

test('scene prompts include spoken live-guide questions as short, image-grounded requests', () => {
  const task = sceneTask('What is directly ahead?');
  assert.match(task, /"What is directly ahead\?"/);
  assert.match(task, /using only visible evidence/);
  assert.match(task, /one short sentence/);
  assert.match(task, /never claim that a route is safe/);
});

test('scene prompts keep the standard description when no question is supplied', () => {
  assert.equal(sceneTask('  '), 'Describe objects, layout, people, and visible hazards in the image.');
});

test('live-guide prompts require visible direction, rough distance, and a cautious action', () => {
  const task = sceneTask('', true);
  assert.equal(task, LIVE_GUIDE_TASK);
  assert.match(task, /left, right, or ahead/);
  assert.match(task, /rough distance in steps/);
  assert.match(task, /one cautious action/);
  assert.match(sceneTask('What is ahead?', true), /"What is ahead\?"/);
});

test('scene endpoint accepts stripped JPEG base64 and existing image data URLs', () => {
  assert.equal(sceneImage('dGVzdA=='), 'data:image/jpeg;base64,dGVzdA==');
  assert.equal(sceneImage('data:image/png;base64,dGVzdA=='), 'data:image/png;base64,dGVzdA==');
  assert.throws(() => sceneImage('not an image'), /provide a JPEG camera frame/);
});
