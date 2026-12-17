import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { getModelIntentDecision, predictWithModel } from '../src/services/intentModel.js';
import { VOICE_INTENTS } from '../src/services/voiceCommands.js';

const modelUrl = new URL('../public/models/intent.json', import.meta.url);
const model = JSON.parse(await readFile(modelUrl, 'utf8'));

test('browser model artifact contains the complete app intent list', () => {
  assert.deepEqual(new Set(model.classes), new Set(VOICE_INTENTS));
  assert.equal(model.analyzer, 'char');
  assert.deepEqual(model.ngramRange, [2, 5]);
});

test('browser intent model returns a valid class and confidence values', () => {
  const prediction = predictWithModel('BALA, tell me about the space around me', model);
  assert.equal(VOICE_INTENTS.includes(prediction.intent), true);
  assert.ok(prediction.confidence >= prediction.margin);
  assert.ok(prediction.confidence >= 0 && prediction.confidence <= 1);
});

test('model-only emergency and contact intents require confirmation', () => {
  const confident = { confidence: 0.9, margin: 0.7, confidenceThreshold: 0.55, marginThreshold: 0.08 };
  assert.equal(getModelIntentDecision({ ...confident, intent: 'SOS' }), 'CONFIRM');
  assert.equal(getModelIntentDecision({ ...confident, intent: 'CALL_CONTACT' }), 'CONFIRM');
  assert.equal(getModelIntentDecision({ ...confident, intent: 'SCENE_DESCRIPTION' }), 'ROUTE');
  assert.equal(getModelIntentDecision({ ...confident, intent: 'UNKNOWN' }), 'REPEAT');
  assert.equal(getModelIntentDecision({ ...confident, confidence: 0.54, intent: 'SETTINGS' }), 'REPEAT');
  assert.equal(getModelIntentDecision({ ...confident, margin: 0.07, intent: 'SETTINGS' }), 'REPEAT');
});
