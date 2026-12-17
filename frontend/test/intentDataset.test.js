import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { findVoiceIntent, VOICE_INTENTS } from '../src/services/voiceCommands.js';

function parseCsv(content) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field === '') {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && content[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const csvUrl = new URL('../../ml/data/commands.csv', import.meta.url);
const csv = parseCsv(await readFile(csvUrl, 'utf8'));
const [header, ...examples] = csv;

test('intent dataset covers all app labels with 100 examples per class', () => {
  assert.deepEqual(header, ['text', 'intent', 'language']);
  const counts = new Map();
  for (const [, intent] of examples) counts.set(intent, (counts.get(intent) || 0) + 1);
  assert.deepEqual(new Set(counts.keys()), new Set(VOICE_INTENTS));
  for (const intent of VOICE_INTENTS) assert.ok(counts.get(intent) >= 100, intent);
});

test('MASSIVE examples labeled UNKNOWN do not match an existing app rule', () => {
  const unknownExamples = examples.filter(([, intent]) => intent === 'UNKNOWN');
  assert.equal(unknownExamples.length, 210);
  const languages = new Set(unknownExamples.map(([, , language]) => language));
  assert.deepEqual(languages, new Set(['en-US', 'te-IN', 'hi-IN']));
  for (const [text] of unknownExamples) {
    assert.equal(findVoiceIntent(text), 'UNKNOWN', text);
  }
});
