import { pipeline } from '@huggingface/transformers';

const TINY_MODEL_ID = 'onnx-community/whisper-tiny';
const BASE_MODEL_ID = 'onnx-community/whisper-base';
let transcriberPromise;

async function loadTranscriber(modelId, requestId) {
  self.postMessage({ type: 'progress', requestId, message: 'Preparing the offline speech model…' });
  return pipeline('automatic-speech-recognition', modelId, {
    dtype: 'q4',
    progress_callback: (progress) => {
      if (progress.status === 'progress' && progress.total) {
        const percent = Math.round((progress.loaded / progress.total) * 100);
        self.postMessage({
          type: 'progress',
          requestId,
          message: `Downloading the offline speech model (${percent}%). This is needed only the first time.`,
        });
      }
    },
  });
}

async function getTranscriber(requestId) {
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      try {
        return await loadTranscriber(BASE_MODEL_ID, requestId);
      } catch {
        self.postMessage({
          type: 'progress',
          requestId,
          message: 'Whisper base could not be loaded. Trying the smaller Whisper tiny model…',
        });
        return loadTranscriber(TINY_MODEL_ID, requestId);
      }
    })().catch((error) => {
      transcriberPromise = undefined;
      throw error;
    });
  }
  return transcriberPromise;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'preload') {
    try {
      await getTranscriber(data.requestId);
      self.postMessage({ type: 'result', requestId: data.requestId, text: '' });
    } catch (error) {
      self.postMessage({ type: 'error', requestId: data.requestId, message: error.message || 'The offline speech model could not be loaded.' });
    }
    return;
  }
  if (data.type !== 'transcribe') return;
  try {
    const transcriber = await getTranscriber(data.requestId);
    self.postMessage({ type: 'progress', requestId: data.requestId, message: 'Transcribing on this device…' });
    const result = await transcriber(data.audio, {
      task: 'transcribe',
      language: data.language,
      sampling_rate: 16_000,
      temperature: 0,
      num_beams: 5,
      no_speech_threshold: 0.6,
      logprob_threshold: -1,
      condition_on_prev_tokens: false,
    });
    self.postMessage({ type: 'result', requestId: data.requestId, text: result?.text || '' });
  } catch (error) {
    transcriberPromise = undefined;
    self.postMessage({
      type: 'error',
      requestId: data.requestId,
      message: error.message || 'Offline speech recognition could not finish.',
    });
  }
};
