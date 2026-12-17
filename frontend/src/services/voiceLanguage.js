import { LANGUAGE_BY_CODE } from '../constants/languages.js';

const SPEECH_RECOGNITION_LOCALES = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN',
  es: 'es-ES',
};

export function getSpeechRecognitionLocale(language) {
  return SPEECH_RECOGNITION_LOCALES[language] || SPEECH_RECOGNITION_LOCALES.en;
}

export function getWhisperLanguage(language) {
  return LANGUAGE_BY_CODE[language]?.whisper || LANGUAGE_BY_CODE.en.whisper;
}
