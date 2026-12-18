import { useCallback, useEffect, useRef, useState } from 'react';
import { getSpeechRecognitionLocale } from '../services/voiceLanguage.js';

function isSpeechSynthesisActive() {
  return Boolean(window.speechSynthesis?.speaking || window.speechSynthesis?.pending);
}

export function getContinuousVoiceFailure(error) {
  if (error === 'network') {
    return {
      fallbackToOffline: true,
      message: 'Browser speech recognition could not connect. Switching to on-device Whisper automatically.',
    };
  }
  if (error === 'not-allowed' || error === 'service-not-allowed') {
    return {
      fallbackToOffline: false,
      message: 'Microphone permission was denied. Allow microphone access for this site, then press Activate BALA to try again.',
    };
  }
  if (error === 'audio-capture') {
    return {
      fallbackToOffline: false,
      message: 'No microphone is available. Connect or enable a microphone, then press Activate BALA to try again.',
    };
  }
  return {
    fallbackToOffline: false,
    message: 'Browser speech recognition stopped unexpectedly. Press Activate BALA to try again.',
  };
}

export function useContinuousVoice({ language, paused = false, onTranscript, onError }) {
  const Recognition = typeof window === 'undefined'
    ? undefined
    : window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = typeof Recognition === 'function';
  const locale = getSpeechRecognitionLocale(language);
  const recognitionRef = useRef(null);
  const languageRef = useRef(locale);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);
  const desiredRef = useRef(false);
  const pausedRef = useRef(paused);
  const blockedRef = useRef(false);
  const startingRef = useRef(false);
  const startedRef = useRef(false);
  const stoppingRef = useRef(false);
  const restartTimerRef = useRef(null);
  const [state, setState] = useState('IDLE');
  const [message, setMessage] = useState('');
  const [transcript, setTranscript] = useState('');
  const [offlineFallback, setOfflineFallback] = useState(false);

  languageRef.current = locale;
  onTranscriptRef.current = onTranscript;
  onErrorRef.current = onError;
  pausedRef.current = paused;

  const reportFailure = useCallback((text) => {
    blockedRef.current = true;
    desiredRef.current = false;
    startingRef.current = false;
    setState('ERROR');
    setMessage(text);
    onErrorRef.current?.(text);
  }, []);

  const startRecognition = useCallback(() => {
    if (
      !supported
      || offlineFallback
      || !desiredRef.current
      || pausedRef.current
      || blockedRef.current
      || isSpeechSynthesisActive()
      || startingRef.current
      || startedRef.current
    ) return;

    window.clearTimeout(restartTimerRef.current);
    let recognition;
    try {
      recognition = new Recognition();
      recognition.lang = languageRef.current;
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognitionRef.current = recognition;
      startingRef.current = true;
      setState('REQUESTING');
      setMessage('');

      recognition.onstart = () => {
        startingRef.current = false;
        startedRef.current = true;
        stoppingRef.current = false;
        if (!desiredRef.current || pausedRef.current || isSpeechSynthesisActive()) {
          setState(pausedRef.current || isSpeechSynthesisActive() ? 'PAUSED' : 'IDLE');
          recognition.stop();
          stoppingRef.current = true;
          return;
        }
        setState('LISTENING');
      };

      recognition.onresult = (event) => {
        if (pausedRef.current || isSpeechSynthesisActive()) return;
        let transcript = '';
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          if (event.results[index].isFinal) transcript += event.results[index][0].transcript;
        }
        const command = transcript.trim();
        if (!command) return;

        setTranscript(command);
        setState('PROCESSING');
        Promise.resolve()
          .then(() => onTranscriptRef.current?.(command))
          .catch((error) => {
            const text = error?.message || 'I could not process that voice command. Please try again.';
            setMessage(text);
            onErrorRef.current?.(text);
          })
          .finally(() => {
            if (desiredRef.current && !blockedRef.current && !pausedRef.current && !isSpeechSynthesisActive()) {
              setState('LISTENING');
            }
          });
      };

      recognition.onerror = (event) => {
        startingRef.current = false;
        startedRef.current = false;
        stoppingRef.current = false;
        if (event.error === 'no-speech' || event.error === 'aborted') return;
        const failure = getContinuousVoiceFailure(event.error);
        if (failure.fallbackToOffline) setOfflineFallback(true);
        reportFailure(failure.message);
      };

      recognition.onend = () => {
        startingRef.current = false;
        startedRef.current = false;
        stoppingRef.current = false;
        if (recognitionRef.current === recognition) recognitionRef.current = null;
        if (blockedRef.current) {
          setState('ERROR');
        } else if (!desiredRef.current) {
          setState('IDLE');
        } else if (pausedRef.current || isSpeechSynthesisActive()) {
          setState('PAUSED');
        } else {
          setState('REQUESTING');
          restartTimerRef.current = window.setTimeout(startRecognition, 250);
        }
      };

      recognition.start();
    } catch (error) {
      startingRef.current = false;
      if (recognition && recognitionRef.current === recognition) recognitionRef.current = null;
      const text = error?.name === 'NotAllowedError'
        ? 'Microphone permission was denied. Allow microphone access for this site, then press Activate BALA to try again.'
        : 'Browser speech recognition could not start. Check microphone access, then press Activate BALA to try again.';
      reportFailure(text);
    }
  }, [Recognition, offlineFallback, reportFailure, supported]);

  const start = useCallback(() => {
    if (!supported || offlineFallback) return;
    window.clearTimeout(restartTimerRef.current);
    desiredRef.current = true;
    blockedRef.current = false;
    setTranscript('');
    setMessage('');
    if (pausedRef.current || isSpeechSynthesisActive()) {
      setState('PAUSED');
      return;
    }
    startRecognition();
  }, [offlineFallback, startRecognition, supported]);

  const stop = useCallback(() => {
    desiredRef.current = false;
    blockedRef.current = false;
    window.clearTimeout(restartTimerRef.current);
    setMessage('Listening is stopped.');
    setState('IDLE');
    if (startedRef.current && !stoppingRef.current) {
      stoppingRef.current = true;
      recognitionRef.current?.stop();
    }
  }, []);

  const pause = useCallback(() => {
    pausedRef.current = true;
    if (startedRef.current && !stoppingRef.current) {
      stoppingRef.current = true;
      setState('PAUSED');
      recognitionRef.current?.stop();
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const speechIsActive = isSpeechSynthesisActive();
      if (pausedRef.current || speechIsActive) {
        if (startedRef.current && !stoppingRef.current) {
          stoppingRef.current = true;
          setState('PAUSED');
          recognitionRef.current?.stop();
        }
        return;
      }
      if (desiredRef.current && !blockedRef.current && !startedRef.current && !startingRef.current) {
        startRecognition();
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [startRecognition]);

  useEffect(() => {
    if (recognitionRef.current && recognitionRef.current.lang !== locale && startedRef.current && !stoppingRef.current) {
      stoppingRef.current = true;
      recognitionRef.current.stop();
    }
  }, [locale]);

  useEffect(() => () => {
    desiredRef.current = false;
    window.clearTimeout(restartTimerRef.current);
    if (startedRef.current && !stoppingRef.current) {
      stoppingRef.current = true;
      recognitionRef.current?.stop();
    }
  }, []);

  return { supported: supported && !offlineFallback, offlineFallback, state, message, transcript, locale, start, stop, pause };
}
