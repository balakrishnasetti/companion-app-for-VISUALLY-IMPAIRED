import { describeDetections } from './detectionDescription.js';

let worker;
let requestId = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../workers/objectDetectionWorker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const request = pending.get(data.requestId);
    if (!request) return;
    if (data.type === 'progress') { request.onProgress?.(data.message); return; }
    pending.delete(data.requestId);
    if (data.type === 'result') request.resolve(data.detections);
    else request.reject(new Error(data.message));
  };
  worker.onerror = () => {
    for (const request of pending.values()) request.reject(new Error('The on-device vision model could not start.'));
    pending.clear();
    worker?.terminate();
    worker = undefined;
  };
  return worker;
}

function imageSize(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('This image could not be opened.'));
    image.src = dataUrl;
  });
}

// Works with no server, no API key and no quota: objects are found in the browser.
export async function describeOnDevice(dataUrl, mode, onProgress) {
  const { width, height } = await imageSize(dataUrl);
  const detections = await new Promise((resolve, reject) => {
    const id = ++requestId;
    pending.set(id, { resolve, reject, onProgress });
    try {
      getWorker().postMessage({ type: 'detect', requestId: id, image: dataUrl });
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
  return describeDetections(detections, width, height, { mode });
}
