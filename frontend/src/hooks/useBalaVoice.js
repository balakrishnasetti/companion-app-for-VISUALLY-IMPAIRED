import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.jsx';
import { useContinuousVoice } from './useContinuousVoice.js';
import { useOfflineSpeech } from './useOfflineSpeech.js';
import api from '../services/api.js';
import { findVoiceIntent, getVolunteerConnectionChoice, isVolunteerConnectionRequest, normalizeVoiceCommand, VOICE_INTENT_PATHS } from '../services/voiceCommands.js';
import { activateConfirmedVoiceControl, executeVoiceUiCommand, parseVoiceUiCommand } from '../services/voiceUiCommands.js';
import { getModelIntentDecision, predictVoiceIntent } from '../services/intentModel.js';
import { decideWakeAction, detectScriptLocale, stripWakeWord } from '../services/wakeWord.js';
import {
  GREETING_WITH_WAKE_WORD, LISTENING_STOPPED, NOT_UNDERSTOOD, VOICE_HELP, WAKE_ACKNOWLEDGEMENT, getOpeningMessage,
} from '../services/voiceMessages.js';

const INTENT_LABELS = {
  SCENE_DESCRIPTION: 'the scene description tool',
  OBSTACLE_DETECTION: 'the obstacle detection tool',
  DOCUMENT_READER: 'the document reader',
  BILL_READER: 'the currency reader',
  AI_LIVE_GUIDE: 'the AI live guide',
  VOLUNTEER_REQUEST: 'available volunteers',
  REPORT_HAZARD: 'hazard reporting',
  CURRENT_LOCATION: 'your location',
  START_NAVIGATION: 'navigation alerts',
  NAVIGATION: 'navigation alerts',
  STOP_NAVIGATION: 'navigation alerts',
  HAZARD_MAP: 'the hazard map',
  SOS: 'emergency assistance',
  DASHBOARD: 'the dashboard',
  CALL_CONTACT: 'your trusted contacts',
  TRUSTED_CONTACTS: 'your trusted contacts',
  NOTIFICATIONS: 'your notifications',
  SETTINGS: 'your settings',
  KNOWLEDGE_LOOKUP: 'the offline knowledge library',
  ADMIN_DASHBOARD: 'the administrator workspace',
};
const VOICE_HELP_MESSAGE = 'First say “Hey BALA” or “Activate BALA”, then you can ask me to open a BALA page, open the camera, take a photo, ask BALA, describe your surroundings, read a document, connect to a volunteer, or get directions. Say “connect volunteer” and choose “AI volunteer” or “human volunteer”. Say “go back”, “read this screen”, “scroll down”, “stop”, or “sign out”. During a call, say “mute”, “accept call”, or “end call”. I ask you to confirm before sending, saving, calling, deleting, accepting, or ending a call. Say “cancel that” to cancel a pending action.';
// BALA only acts on speech that starts with “Activate BALA” / “Hey BALA” (any language). After
// a bare wake phrase it waits this long for the command; a command given in the same sentence
// runs immediately. Confirmation questions it asks (“say confirm”) are answered without it.
const WAKE_WINDOW_MS = 15_000;
// While a page is in a continuous conversation (for example the AI live guide) every answer
// keeps the conversation open this long, so people are not asked to say the wake phrase again.
const CONVERSATION_WINDOW_MS = 30_000;
const helpFor = (language) => VOICE_HELP[language] || VOICE_HELP_MESSAGE;
const VOLUNTEER_CHOICE_PROMPTS = {
  en: 'Would you like an AI volunteer or a human volunteer? Say “AI volunteer” or “human volunteer”.',
  te: 'మీకు AI లైవ్ గైడ్ కావాలా లేదా మానవ వాలంటీర్ కావాలా? “AI గైడ్” లేదా “మానవ వాలంటీర్” అని చెప్పండి.',
  hi: 'आप AI लाइव गाइड चाहते हैं या मानव स्वयंसेवक? “AI गाइड” या “मानव स्वयंसेवक” कहें।',
  es: '¿Prefieres la guía de IA o una persona voluntaria? Di “guía de IA” o “voluntario humano”.',
};
const VOLUNTEER_CHOICE_RESPONSES = {
  en: {
    AI: 'Opening the AI live guide. It can be wrong and cannot replace a cane, guide dog, or person. The guide will explain its camera use before it starts.',
    HUMAN: 'Sending a request to verified human volunteers. I will connect you automatically when someone accepts.',
  },
  te: {
    AI: 'AI లైవ్ గైడ్‌ను తెరుస్తున్నాను. ఇది తప్పు చెప్పవచ్చు; తెల్లకర్ర, మార్గదర్శక కుక్క లేదా వ్యక్తికి బదులు కాదు. ప్రారంభించే ముందు కెమెరా వినియోగాన్ని వివరిస్తాను.',
    HUMAN: 'ధృవీకరించిన మానవ వాలంటీర్లకు అభ్యర్థన పంపుతున్నాను. ఎవరైనా అంగీకరించిన వెంటనే మిమ్మల్ని కలుపుతాను.',
  },
  hi: {
    AI: 'AI लाइव गाइड खोल रहा हूँ। यह गलत हो सकता है और छड़ी, गाइड डॉग या व्यक्ति का विकल्प नहीं है। शुरू करने से पहले कैमरे के उपयोग की जानकारी दूँगा।',
    HUMAN: 'सत्यापित मानव स्वयंसेवकों को अनुरोध भेज रहा हूँ। कोई स्वीकार करेगा तो आपको अपने-आप जोड़ दूँगा।',
  },
  es: {
    AI: 'Abriendo la guía de IA. Puede equivocarse y no sustituye al bastón, al perro guía ni a una persona. La guía explicará el uso de la cámara antes de empezar.',
    HUMAN: 'Enviando la solicitud a voluntarios humanos verificados. Te conectaré automáticamente cuando alguien la acepte.',
  },
};

export function useBalaVoice(onIntent, onBack) {
  const { language, locale } = useLanguage();
  const [message, setMessage] = useState('');
  const [speaking, setSpeaking] = useState(false);
  // Whisper runs as a hands-free loop (re-arms after every command) and pauses while BALA talks.
  const speech = useOfflineSpeech({ paused: speaking });
  const speakingRef = useRef(false);
  const continuousVoiceRef = useRef(null);
  const speechRef = useRef(null);
  const greetingGenerationRef = useRef(0);
  const pendingActionRef = useRef(null);
  const pendingModelIntentRef = useRef(null);
  const pendingVolunteerChoiceRef = useRef(0);
  const commandHandlerRef = useRef(null);
  const commandGenerationRef = useRef(0);
  const lastHandledTranscriptRef = useRef('');
  const lastSpokenRef = useRef('');
  const awakeUntilRef = useRef(0);
  const [wakeDetected, setWakeDetected] = useState(false);
  const [awake, setAwake] = useState(false);
  const awakeTimerRef = useRef(null);

  const openAwakeWindow = useCallback((milliseconds) => {
    awakeUntilRef.current = Date.now() + milliseconds;
    setAwake(true);
    window.clearTimeout(awakeTimerRef.current);
    awakeTimerRef.current = window.setTimeout(() => setAwake(false), milliseconds);
  }, []);

  const closeAwakeWindow = useCallback(() => {
    awakeUntilRef.current = 0;
    window.clearTimeout(awakeTimerRef.current);
    setAwake(false);
  }, []);

  const speak = useCallback((text, onEnd) => {
    lastSpokenRef.current = text;
    if (!window.speechSynthesis || !text) {
      onEnd?.();
      return;
    }
    continuousVoiceRef.current?.pause();
    window.speechSynthesis.cancel();
    speakingRef.current = true;
    setSpeaking(true);
    const utterance = new SpeechSynthesisUtterance(text.replace(/\bBALA\b/gi, 'Bah-lah'));
    utterance.lang = detectScriptLocale(text, locale);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      speakingRef.current = false;
      setSpeaking(false);
      onEnd?.();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
  }, [locale]);

  const setCommandHandler = useCallback((handler) => {
    commandHandlerRef.current = handler;
    return () => {
      if (commandHandlerRef.current === handler) commandHandlerRef.current = null;
    };
  }, []);

  const routeVolunteerChoice = useCallback((choice, phrase) => {
    pendingVolunteerChoiceRef.current = 0;
    const isAi = choice === 'AI';
    const response = VOLUNTEER_CHOICE_RESPONSES[language]?.[choice]
      || VOLUNTEER_CHOICE_RESPONSES.en[choice];
    setMessage(response);
    speak(response);
    onIntent(
      isAi ? '/app/live-guide' : '/app/volunteers',
      isAi ? 'AI_LIVE_GUIDE' : 'VOLUNTEER_REQUEST',
      phrase,
      isAi ? undefined : 'REQUEST_HUMAN_VOLUNTEER',
    );
  }, [language, onIntent, speak]);

  const runCommand = useCallback(async (phrase) => {
    const commandGeneration = ++commandGenerationRef.current;
    const normalizedPhrase = normalizeVoiceCommand(phrase);
    if (commandHandlerRef.current?.(normalizedPhrase)) {
      openAwakeWindow(CONVERSATION_WINDOW_MS);
      return;
    }
    const cleaned = stripWakeWord(normalizedPhrase);
    const uiCommand = parseVoiceUiCommand(normalizedPhrase);
    if (pendingModelIntentRef.current && !['CONFIRM', 'CANCEL'].includes(uiCommand?.action)) {
      pendingModelIntentRef.current = null;
    }
    if (pendingVolunteerChoiceRef.current && Date.now() > pendingVolunteerChoiceRef.current) {
      pendingVolunteerChoiceRef.current = 0;
    }
    if (pendingVolunteerChoiceRef.current) {
      if (
        ['CANCEL', 'GO_BACK', 'STOP_LISTENING'].includes(uiCommand?.action)
        || findVoiceIntent(normalizedPhrase) === 'STOP'
      ) {
        pendingVolunteerChoiceRef.current = 0;
      } else {
        const choice = getVolunteerConnectionChoice(normalizedPhrase);
        if (choice) {
          routeVolunteerChoice(choice, normalizedPhrase);
        } else {
          const prompt = VOLUNTEER_CHOICE_PROMPTS[language] || VOLUNTEER_CHOICE_PROMPTS.en;
          setMessage(prompt);
          speak(prompt);
        }
        return;
      }
    }
    const volunteerChoice = getVolunteerConnectionChoice(normalizedPhrase);
    if (volunteerChoice && isVolunteerConnectionRequest(normalizedPhrase)) {
      routeVolunteerChoice(volunteerChoice, normalizedPhrase);
      return;
    }
    if (isVolunteerConnectionRequest(normalizedPhrase)) {
      pendingVolunteerChoiceRef.current = Date.now() + 30_000;
      const prompt = VOLUNTEER_CHOICE_PROMPTS[language] || VOLUNTEER_CHOICE_PROMPTS.en;
      setMessage(prompt);
      speak(prompt);
      return;
    }

    if (uiCommand?.action === 'STOP_SPEAKING') {
      pendingActionRef.current = null;
      window.speechSynthesis?.cancel();
      speakingRef.current = false;
      setSpeaking(false);
      setMessage('Speech stopped.');
      return;
    }
    if (uiCommand?.action === 'STOP_LISTENING') {
      pendingActionRef.current = null;
      continuousVoiceRef.current?.stop();
      speechRef.current?.unlisten();
      setMessage(LISTENING_STOPPED[language] || LISTENING_STOPPED.en);
      return;
    }
    if (uiCommand?.action === 'ACTIVATE_CONTROL' && ['camera', 'capture photo'].includes(uiCommand.target)) {
      pendingActionRef.current = null;
      const captureAndAnalyze = uiCommand.target === 'capture photo';
      const confirmation = captureAndAnalyze
        ? 'Opening the camera. I will take a photo when it is ready, analyze it, and tell you what I can see.'
        : 'Opening the camera. Allow camera access if your browser asks.';
      setMessage(confirmation);
      speak(confirmation);
      onIntent('/app/scene', 'SCENE_DESCRIPTION', normalizedPhrase, captureAndAnalyze ? 'CAPTURE_AND_ANALYZE' : 'OPEN_CAMERA');
      return;
    }
    if (uiCommand?.action === 'GREETING') {
      pendingActionRef.current = null;
      const greeting = 'Hello! I’m BALA, ready to help you navigate the application. Say “help” to hear what I can do.';
      setMessage(greeting);
      speak(greeting);
      return;
    }
    if (uiCommand?.action === 'REPEAT_RESPONSE') {
      if (lastSpokenRef.current) {
        const previousResponse = lastSpokenRef.current;
        setMessage(previousResponse);
        speak(previousResponse);
      } else {
        const response = 'I have not spoken a response yet.';
        setMessage(response);
        speak(response);
      }
      return;
    }
    if (uiCommand?.action === 'GO_BACK') {
      pendingActionRef.current = null;
      onBack?.();
      const response = 'Going back to your previous page.';
      setMessage(response);
      speak(response);
      return;
    }
    if (uiCommand?.action === 'CANCEL') {
      pendingActionRef.current = null;
      pendingModelIntentRef.current = null;
      pendingVolunteerChoiceRef.current = 0;
      setMessage('Cancelled. No control was activated.');
      speak('Cancelled. No control was activated.');
      return;
    }
    if (uiCommand?.action === 'CONFIRM') {
      const pendingModelIntent = pendingModelIntentRef.current;
      pendingModelIntentRef.current = null;
      if (pendingModelIntent) {
        if (Date.now() > pendingModelIntent.expiresAt) {
          setMessage('That confirmation expired. Please repeat the action if you still want to continue.');
          speak('That confirmation expired. Please repeat the action if you still want to continue.');
          return;
        }
        const path = VOICE_INTENT_PATHS[pendingModelIntent.intent];
        const confirmation = `Confirmed. Opening ${INTENT_LABELS[pendingModelIntent.intent]}. Nothing will be sent or called automatically.`;
        setMessage(confirmation);
        speak(confirmation);
        onIntent(path, pendingModelIntent.intent, pendingModelIntent.phrase);
        return;
      }
      const pendingAction = pendingActionRef.current;
      pendingActionRef.current = null;
      if (!pendingAction) {
        setMessage('There is no pending action to confirm.');
        speak('There is no pending action to confirm.');
        return;
      }
      if (Date.now() > pendingAction.expiresAt) {
        setMessage('That confirmation expired. Please repeat the action if you still want to continue.');
        speak('That confirmation expired. Please repeat the action if you still want to continue.');
        return;
      }
      const result = activateConfirmedVoiceControl(pendingAction.element);
      const response = result.error || result.message;
      setMessage(response);
      speak(response);
      return;
    }
    if (uiCommand) {
      const result = executeVoiceUiCommand(uiCommand);
      if (
        result.notFound
        && uiCommand.action === 'ACTIVATE_CONTROL'
        && uiCommand.target === 'ask bala'
      ) {
        const response = 'There is no photo ready to analyze. Opening the camera; take a photo, then ask BALA to describe it.';
        setMessage(response);
        speak(response);
        onIntent('/app/scene', 'SCENE_DESCRIPTION', normalizedPhrase, 'OPEN_CAMERA');
        return;
      }
      if (result.confirmationRequired) {
        pendingActionRef.current = { element: result.element, expiresAt: Date.now() + 60_000 };
        const confirmation = `This may ${result.label.toLowerCase()}. Say “confirm” to continue, or “cancel that” to leave it unchanged.`;
        setMessage(confirmation);
        speak(confirmation);
        return;
      }
      if (!result.notFound) {
        const response = result.error || result.message;
        setMessage(response);
        speak(response);
        return;
      }
    }

    pendingActionRef.current = null;
    if (findVoiceIntent(normalizedPhrase) === 'STOP') {
      pendingActionRef.current = null;
      window.speechSynthesis?.cancel();
      speakingRef.current = false;
      setSpeaking(false);
      continuousVoiceRef.current?.stop();
      speechRef.current?.unlisten();
      speech.stop();
      setMessage(LISTENING_STOPPED[language] || LISTENING_STOPPED.en);
      return;
    }
    if (!cleaned) {
      speak('BALA is ready. Choose a tool, or tell me what you need.');
      return;
    }
    if (findVoiceIntent(normalizedPhrase) === 'HELP') {
      setMessage(helpFor(language));
      speak(helpFor(language));
      return;
    }

    setMessage('');
    let modelLoadError = null;
    try {
      let intent = findVoiceIntent(normalizedPhrase);
      if (intent === 'UNKNOWN') {
        try {
          const prediction = await predictVoiceIntent(normalizedPhrase);
          if (commandGeneration !== commandGenerationRef.current) return;
          const decision = getModelIntentDecision(prediction);
          if (decision === 'REPEAT') {
            const repeat = NOT_UNDERSTOOD[language]
              || `I am not confident about “${normalizedPhrase}”. Please repeat your request with different words.`;
            setMessage(repeat);
            speak(repeat);
            return;
          }
          intent = prediction.intent;
          if (decision === 'CONFIRM') {
            pendingModelIntentRef.current = {
              intent,
              phrase: normalizedPhrase,
              expiresAt: Date.now() + 60_000,
            };
            const confirmation = `I think you may mean ${INTENT_LABELS[intent]}. Say “confirm” to open that page, or “cancel” to leave it unchanged. Nothing will be sent or called automatically.`;
            setMessage(confirmation);
            speak(confirmation);
            return;
          }
        } catch (problem) {
          modelLoadError = problem;
        }
      }
      if (intent === 'UNKNOWN' && navigator.onLine) {
        const response = await api.post('/voice/command', { phrase: normalizedPhrase, language: locale.slice(0, 2) });
        if (commandGeneration !== commandGenerationRef.current) return;
        const serverIntent = response.data.data.intent;
        if (VOICE_INTENT_PATHS[serverIntent]) intent = serverIntent;
      }
      if (intent === 'STOP') {
        window.speechSynthesis?.cancel();
        speakingRef.current = false;
        setSpeaking(false);
        continuousVoiceRef.current?.stop();
        speechRef.current?.unlisten();
        speech.stop();
        setMessage(LISTENING_STOPPED[language] || LISTENING_STOPPED.en);
        return;
      }
      if (intent === 'HELP') {
        setMessage(VOICE_HELP_MESSAGE);
        speak(VOICE_HELP_MESSAGE);
        return;
      }
      const path = VOICE_INTENT_PATHS[intent];
      if (path) {
        const label = INTENT_LABELS[intent];
        const instructions = {
          SCENE_DESCRIPTION: 'Opening the camera. I will take a photo and tell you what I can see.',
          OBSTACLE_DETECTION: 'Opening the camera. I will take a photo and tell you what obstacles I can see. Do not rely on this as a safety system.',
          DOCUMENT_READER: 'Take a photo or choose a document image, and I will read the text aloud.',
          BILL_READER: 'Opening the camera. Hold the note or bill steady; I will take a photo and read it. Please verify important amounts.',
          AI_LIVE_GUIDE: 'The AI can be wrong and cannot replace a cane, guide dog, or person. The live guide will explain its camera use before starting.',
          VOLUNTEER_REQUEST: isVolunteerConnectionRequest(normalizedPhrase)
            ? 'Choose the AI live guide or a human volunteer when I ask.'
            : 'Here are verified volunteers. Say “connect volunteer” to choose the AI live guide or request a human.',
          REPORT_HAZARD: 'I opened the hazard report. Tell me the hazard description, then say “activate button use my current location”. I will not submit a public report without your confirmation.',
          START_NAVIGATION: 'Share your location to check nearby hazard alerts, then open the walking route in Google Maps. Google Maps provides the directions; BALA cannot guarantee that a route is accessible or safe.',
          NAVIGATION: 'Share your location to check nearby hazard alerts, then open the walking route in Google Maps. Google Maps provides the directions; BALA cannot guarantee that a route is accessible or safe.',
          STOP_NAVIGATION: 'I will stop your BALA location-alert session and clear its saved location.',
          KNOWLEDGE_LOOKUP: 'I will look up the item in BALA’s offline starter library.',
          CURRENT_LOCATION: 'I will get your current location and check nearby verified hazard alerts.',
          CALL_CONTACT: 'Your trusted contacts are open. Choose the right person and press Call to confirm. I will not place a call automatically.',
          SOS: 'The SOS page is open. Nothing has been sent. Review the details and confirm before sending.',
        };
        const instruction = instructions[intent] || '';
        const modelNotice = modelLoadError
          ? 'The local intent model was unavailable, so I used server classification. '
          : '';
        const confirmation = getOpeningMessage(language, intent, normalizedPhrase)
          || `${modelNotice}I heard: “${normalizedPhrase}”. Opening ${label}.${instruction ? ` ${instruction}` : ''}`;
        setMessage(confirmation);
        const openRoute = () => {
          if (commandGeneration !== commandGenerationRef.current) return;
          const autoCamera = ['SCENE_DESCRIPTION', 'OBSTACLE_DETECTION', 'BILL_READER'].includes(intent);
          onIntent(path, intent, normalizedPhrase, autoCamera ? 'CAPTURE_AND_ANALYZE' : undefined);
        };
        speak(confirmation);
        openRoute();
      } else {
        const modelMessage = modelLoadError
          ? `The local intent model could not be loaded: ${modelLoadError.message} `
          : '';
        const help = NOT_UNDERSTOOD[language]
          || `${modelMessage}I heard: “${normalizedPhrase}”, but could not confidently match it to a BALA feature or visible control. Please repeat it with different words, or say “help” for examples.`;
        setMessage(help);
        speak(help);
      }
    } catch (error) {
      if (commandGeneration !== commandGenerationRef.current) return;
      const fallbackIntent = findVoiceIntent(normalizedPhrase);
      const fallbackPath = VOICE_INTENT_PATHS[fallbackIntent];
      if (!error.response && fallbackPath) {
        const fallbackMessage = `I heard: “${normalizedPhrase}”. The server is unavailable, but I am opening ${INTENT_LABELS[fallbackIntent]}. This tool may need an internet connection.`;
        setMessage(fallbackMessage);
        const openFallbackRoute = () => {
          if (commandGeneration !== commandGenerationRef.current) return;
          onIntent(fallbackPath, fallbackIntent, normalizedPhrase);
        };
        speak(fallbackMessage);
        openFallbackRoute();
      } else {
        const errorMessage = error.response?.data?.message || error.message || 'The command could not be processed.';
        const modelNotice = modelLoadError
          ? `The local intent model also failed to load: ${modelLoadError.message}. `
          : '';
        const message = `${modelNotice}${errorMessage} You can repeat the command or choose a tool below.`;
        setMessage(message);
        speak(message);
      }
    }
  }, [language, locale, onBack, onIntent, openAwakeWindow, routeVolunteerChoice, speak, speech.stop]);

  // Every recognizer result (browser speech or on-device Whisper) comes through here first.
  // Nothing runs unless the person said “Activate BALA” / “Hey BALA” (or is answering a question
  // BALA just asked, or pressed the microphone button themselves).
  const handleHeard = useCallback((transcript) => {
    const now = Date.now();
    const answeringBala = Boolean(
      (pendingActionRef.current && pendingActionRef.current.expiresAt > now)
      || (pendingModelIntentRef.current && pendingModelIntentRef.current.expiresAt > now)
      || pendingVolunteerChoiceRef.current > now,
    );
    const action = decideWakeAction({ transcript, now, awakeUntil: awakeUntilRef.current, answeringBala });
    setWakeDetected(action.wake);
    if (action.type === 'IGNORE') return undefined; // ordinary speech nearby: do nothing

    if (action.type === 'WAKE_ONLY') {
      pendingActionRef.current = null;
      pendingModelIntentRef.current = null;
      pendingVolunteerChoiceRef.current = 0;
      closeAwakeWindow();
      const acknowledgement = WAKE_ACKNOWLEDGEMENT[language] || WAKE_ACKNOWLEDGEMENT.en;
      setMessage(acknowledgement);
      speak(acknowledgement, () => openAwakeWindow(WAKE_WINDOW_MS));
      return undefined;
    }

    if (action.wake || action.usedWindow) closeAwakeWindow(); // one command per wake-up
    return runCommand(action.command);
  }, [closeAwakeWindow, language, openAwakeWindow, runCommand, speak]);

  const handleContinuousTranscript = handleHeard;

  const handleContinuousError = useCallback((error) => {
    setMessage(error);
    speak(error);
  }, [speak]);

  const continuousVoice = useContinuousVoice({
    language,
    paused: speaking,
    onTranscript: handleContinuousTranscript,
    onError: handleContinuousError,
  });
  continuousVoiceRef.current = continuousVoice;
  speechRef.current = speech;

  // Chrome's SpeechRecognition needs Google's servers and often fails with "network"
  // (offline, firewall, Brave, some regions). Switch to on-device Whisper by itself.
  const switchedToWhisperRef = useRef(false);
  useEffect(() => {
    if (!continuousVoice.offlineFallback || switchedToWhisperRef.current) return;
    switchedToWhisperRef.current = true;
    setMessage('Browser speech recognition is unavailable here, so I switched to on-device Whisper. The first run downloads the model once.');
    speech.preload().catch(() => {});
    speech.listen();
  }, [continuousVoice.offlineFallback, speech.listen, speech.preload]);

  const stop = useCallback(() => {
    commandGenerationRef.current += 1;
    greetingGenerationRef.current += 1;
    pendingActionRef.current = null;
    pendingModelIntentRef.current = null;
    pendingVolunteerChoiceRef.current = 0;
    closeAwakeWindow();
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
    continuousVoice.stop();
    speech.unlisten();
    speech.stop();
  }, [closeAwakeWindow, continuousVoice.stop, speech.stop, speech.unlisten]);

  const cancel = useCallback(() => {
    commandGenerationRef.current += 1;
    pendingActionRef.current = null;
    pendingModelIntentRef.current = null;
    pendingVolunteerChoiceRef.current = 0;
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
    speech.cancel();
    setMessage('Cancelled. No control was activated.');
  }, [speech.cancel]);

  useEffect(() => {
    if (continuousVoice.supported) return;
    if (!speech.transcript) {
      lastHandledTranscriptRef.current = '';
      return;
    }
    if (speech.transcript === lastHandledTranscriptRef.current) return;
    lastHandledTranscriptRef.current = speech.transcript;
    void handleHeard(speech.transcript);
  }, [continuousVoice.supported, handleHeard, speech.transcript]);

  useEffect(() => () => {
    window.speechSynthesis?.cancel();
    window.clearTimeout(awakeTimerRef.current);
  }, []);

  const startAfterLogin = useCallback(() => {
    const generation = ++greetingGenerationRef.current;
    const greeting = GREETING_WITH_WAKE_WORD[language] || GREETING_WITH_WAKE_WORD.en;
    setMessage(greeting);
    speak(greeting, () => {
      if (generation !== greetingGenerationRef.current) return;
      const currentContinuousVoice = continuousVoiceRef.current;
      if (currentContinuousVoice.supported) {
        currentContinuousVoice.start();
      } else {
        setMessage('Starting on-device speech recognition. The first time, the Whisper model downloads once; please wait.');
        speechRef.current?.preload().catch(() => {});
        speechRef.current?.listen();
      }
    });
  }, [language, speak]);

  const start = useCallback(() => {
    commandGenerationRef.current += 1;
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
    setWakeDetected(false);
    setMessage('');
    openAwakeWindow(WAKE_WINDOW_MS); // pressing the microphone is an explicit activation
    if (continuousVoice.supported) {
      continuousVoice.start();
    } else {
      speech.listen();
    }
  }, [continuousVoice.start, continuousVoice.supported, openAwakeWindow, speech.listen]);

  const state = continuousVoice.supported
    ? speaking || speakingRef.current || continuousVoice.state === 'PAUSED'
      ? 'SPEAKING'
      : continuousVoice.state === 'LISTENING'
        ? 'LISTENING_FOR_BALA'
        : continuousVoice.state === 'PROCESSING' || continuousVoice.state === 'REQUESTING'
          ? 'PROCESSING'
          : continuousVoice.state === 'ERROR'
            ? 'ERROR'
            : 'IDLE'
    : speech.state === 'RECORDING' || (speech.listening && speech.state === 'IDLE' && !speaking)
      ? 'LISTENING_FOR_BALA'
      : speech.state === 'REQUESTING' || speech.state === 'TRANSCRIBING'
        ? 'PROCESSING'
        : speaking || speakingRef.current
          ? 'SPEAKING'
          : speech.state === 'ERROR'
            ? 'ERROR'
            : 'IDLE';

  return {
    state,
    message: message || continuousVoice.message || speech.message,
    recordingSeconds: speech.recordingSeconds,
    inputLevel: speech.inputLevel,
    transcript: normalizeVoiceCommand(continuousVoice.supported ? continuousVoice.transcript : speech.transcript),
    continuous: continuousVoice.supported,
    supported: continuousVoice.supported || Boolean(navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode && (window.AudioContext || window.webkitAudioContext)),
    wakeDetected,
    awake,
    canRepeat: Boolean(lastSpokenRef.current),
    setCommandHandler,
    start,
    startAfterLogin,
    stop,
    cancel,
    repeat: () => {
      if (lastSpokenRef.current) speak(lastSpokenRef.current);
    },
    speak,
  };
}
