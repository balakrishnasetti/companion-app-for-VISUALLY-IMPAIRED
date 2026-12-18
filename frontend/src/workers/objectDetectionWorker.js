import { pipeline } from '@huggingface/transformers';

const MODEL_ID = 'Xenova/yolos-tiny';
let detectorPromise;

function getDetector(requestId) {
  if (!detectorPromise) {
    detectorPromise = pipeline('object-detection', MODEL_ID, {
      progress_callback: (progress) => {
        if (progress.status === 'progress' && progress.total) {
          const percent = Math.round((progress.loaded / progress.total) * 100);
          self.postMessage({ type: 'progress', requestId, message: `Downloading the on-device vision model (${percent}%). This is needed only the first time.` });
        }
      },
    }).catch((error) => {
      detectorPromise = undefined;
      throw error;
    });
  }
  return detectorPromise;
}

self.onmessage = async ({ data }) => {
  if (data.type !== 'detect') return;
  try {
    const detector = await getDetector(data.requestId);
    const detections = await detector(data.image, { threshold: 0.5 });
    self.postMessage({ type: 'result', requestId: data.requestId, detections });
  } catch (error) {
    self.postMessage({ type: 'error', requestId: data.requestId, message: error.message || 'The on-device vision model could not run.' });
  }
};
