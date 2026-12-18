import assert from 'node:assert/strict';
import test from 'node:test';
import { describeDetections, distanceHint, horizontalPosition } from '../src/services/detectionDescription.js';

const box = (xmin, ymin, xmax, ymax) => ({ xmin, ymin, xmax, ymax });

test('position uses the horizontal centre of the box', () => {
  assert.equal(horizontalPosition(box(0, 0, 100, 100), 1000), 'on your left');
  assert.equal(horizontalPosition(box(450, 0, 550, 100), 1000), 'ahead');
  assert.equal(horizontalPosition(box(850, 0, 950, 100), 1000), 'on your right');
});

test('distance reflects how much of the frame the object fills', () => {
  assert.equal(distanceHint(box(0, 0, 800, 800), 1000, 1000), 'very close');
  assert.equal(distanceHint(box(0, 0, 300, 300), 1000, 1000), 'a few steps away');
  assert.equal(distanceHint(box(0, 0, 50, 50), 1000, 1000), 'further away');
});

test('obstacle mode names hazards with position and never claims safety', () => {
  const text = describeDetections([
    { label: 'person', score: 0.92, box: box(50, 100, 450, 900) },
    { label: 'chair', score: 0.8, box: box(700, 500, 760, 560) },
    { label: 'book', score: 0.7, box: box(480, 600, 520, 640) },
  ], 1000, 1000, { mode: 'obstacles' });
  assert.match(text, /a person on your left, very close/);
  assert.match(text, /a chair on your right/);
  assert.match(text, /Also visible: book/);
  assert.match(text, /not a safety guarantee/);
});

test('low-confidence results are dropped and an empty result is never called clear', () => {
  const text = describeDetections([{ label: 'car', score: 0.2, box: box(0, 0, 500, 500) }], 1000, 1000, { mode: 'obstacles' });
  assert.match(text, /cannot say the way is clear/);
});

test('scene mode groups repeated objects', () => {
  const text = describeDetections([
    { label: 'dog', score: 0.9, box: box(0, 0, 400, 400) },
    { label: 'dog', score: 0.9, box: box(500, 0, 900, 400) },
    { label: 'bench', score: 0.9, box: box(0, 500, 300, 700) },
  ], 1000, 1000);
  assert.match(text, /2 dogs, a bench|a bench, 2 dogs/);
});
