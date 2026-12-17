import { VOICE_INTENTS } from './voiceCommands.js';

let modelPromise;

function isValidModel(model) {
  return model?.formatVersion === 1
    && model.analyzer === 'char'
    && Array.isArray(model.ngramRange)
    && model.ngramRange[0] === 2
    && model.ngramRange[1] === 5
    && model.vocabulary
    && Array.isArray(model.idf)
    && Array.isArray(model.classes)
    && Array.isArray(model.coefficients)
    && Array.isArray(model.intercepts);
}

export function predictWithModel(text, model) {
  if (!isValidModel(model)) throw new Error('The local intent model has an unsupported format.');
  const characters = Array.from(String(text || '').toLowerCase());
  const counts = new Map();
  for (let size = model.ngramRange[0]; size <= model.ngramRange[1]; size += 1) {
    for (let start = 0; start <= characters.length - size; start += 1) {
      const gram = characters.slice(start, start + size).join('');
      if (!Object.prototype.hasOwnProperty.call(model.vocabulary, gram)) continue;
      const index = model.vocabulary[gram];
      counts.set(index, (counts.get(index) || 0) + 1);
    }
  }

  const weighted = [...counts].map(([index, count]) => [index, count * model.idf[index]]);
  const norm = Math.sqrt(weighted.reduce((sum, [, value]) => sum + value * value, 0));
  const scores = model.classes.map((_, classIndex) => {
    let score = model.intercepts[classIndex];
    if (norm) {
      for (const [featureIndex, value] of weighted) {
        score += (value / norm) * model.coefficients[classIndex][featureIndex];
      }
    }
    return score;
  });

  const maximum = Math.max(...scores);
  const exponentials = scores.map((score) => Math.exp(score - maximum));
  const probabilityTotal = exponentials.reduce((sum, value) => sum + value, 0);
  const probabilities = exponentials.map((value) => value / probabilityTotal);
  const orderedIndexes = probabilities
    .map((confidence, index) => ({ confidence, index }))
    .sort((left, right) => right.confidence - left.confidence);
  const top = orderedIndexes[0];
  const second = orderedIndexes[1];
  const intent = model.classes[top.index];
  if (!VOICE_INTENTS.includes(intent)) throw new Error(`The local model returned unknown intent "${intent}".`);

  return {
    intent,
    confidence: top.confidence,
    margin: top.confidence - second.confidence,
    confidenceThreshold: model.confidenceThreshold,
    marginThreshold: model.marginThreshold,
  };
}

export function getModelIntentDecision(prediction) {
  if (
    !prediction
    || prediction.intent === 'UNKNOWN'
    || prediction.confidence < prediction.confidenceThreshold
    || prediction.margin < prediction.marginThreshold
  ) return 'REPEAT';
  if (['SOS', 'CALL_CONTACT'].includes(prediction.intent)) return 'CONFIRM';
  return 'ROUTE';
}

async function loadModel() {
  if (!modelPromise) {
    const baseUrl = import.meta.env?.BASE_URL || '/';
    const modelUrl = `${baseUrl.replace(/\/?$/, '/')}models/intent.json`;
    modelPromise = fetch(modelUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`Intent model request failed with HTTP ${response.status}.`);
        return response.json();
      })
      .then((model) => {
        if (!isValidModel(model)) throw new Error('The downloaded intent model has an unsupported format.');
        return model;
      })
      .catch((error) => {
        modelPromise = undefined;
        throw error;
      });
  }
  return modelPromise;
}

export async function predictVoiceIntent(text) {
  return predictWithModel(text, await loadModel());
}
