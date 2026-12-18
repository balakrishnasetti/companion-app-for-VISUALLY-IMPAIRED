import { describeDetections } from './detectionDescription.js';

export function captureJpegFrame(video, createCanvas = () => document.createElement('canvas')) {
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) {
    throw new Error('The camera preview is not ready yet.');
  }
  const canvas = createCanvas();
  canvas.width = 640;
  canvas.height = Math.round(video.videoHeight * (canvas.width / video.videoWidth));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not prepare the camera frame.');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
  const prefix = 'data:image/jpeg;base64,';
  if (!dataUrl.startsWith(prefix)) throw new Error('This browser could not encode the camera frame as JPEG.');
  return dataUrl.slice(prefix.length);
}

export function firstShortSentence(text) {
  const normalized = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  const punctuation = normalized.search(/[.!?।॥]/u);
  const sentence = punctuation >= 0 ? normalized.slice(0, punctuation + 1) : normalized;
  return sentence.split(/\s+/).slice(0, 24).join(' ').slice(0, 240);
}

export function firstTwoShortSentences(text) {
  const normalized = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  const sentences = normalized.match(/[^.!?।॥]+[.!?।॥]?/gu) || [];
  return sentences
    .slice(0, 2)
    .map((sentence) => sentence.trim())
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 40)
    .join(' ')
    .slice(0, 400);
}

export function cocoDetectionDescription(predictions, width, height) {
  const detections = Array.isArray(predictions)
    ? predictions.filter((prediction) => (
      typeof prediction?.class === 'string'
      && Number.isFinite(prediction.score)
      && Array.isArray(prediction.bbox)
      && prediction.bbox.length === 4
      && prediction.bbox.every(Number.isFinite)
      && prediction.bbox[2] > 0
      && prediction.bbox[3] > 0
    )).map((prediction) => ({
      label: prediction.class,
      score: prediction.score,
      box: {
        xmin: prediction.bbox[0],
        ymin: prediction.bbox[1],
        xmax: prediction.bbox[0] + prediction.bbox[2],
        ymax: prediction.bbox[1] + prediction.bbox[3],
      },
    }))
    : [];
  return describeDetections(detections, width, height, { mode: 'obstacles' });
}

export function localObstacleAlert(description) {
  const sentence = firstShortSentence(description);
  if (!sentence.startsWith('Possible obstacles:')) return '';
  return `${sentence} This on-device result is approximate and is not a safety guarantee. Keep using your usual mobility support.`;
}

export function millisecondsUntilNextFrame(now, nextFrameAt) {
  return Math.max(0, nextFrameAt - now);
}
