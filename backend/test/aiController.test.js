const assert = require('node:assert/strict');
const test = require('node:test');
const { sceneTask } = require('../src/controllers/aiController');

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
