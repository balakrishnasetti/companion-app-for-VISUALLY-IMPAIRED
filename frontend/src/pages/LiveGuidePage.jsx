import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Camera, CameraOff, CircleHelp, Square } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.jsx';
import { useVoiceAssistant } from '../context/VoiceAssistantContext.jsx';
import api, { apiMessage } from '../services/api.js';
import {
  captureJpegFrame,
  cocoDetectionDescription,
  firstTwoShortSentences,
  localObstacleAlert,
  millisecondsUntilNextFrame,
} from '../services/liveGuide.js';

const GUIDE_INTERVAL_MS = 3000;
const LOCAL_OBSTACLE_INTERVAL_MS = 1200;
const LOCAL_ALERT_COOLDOWN_MS = 10_000;
const AI_RETRY_INTERVAL_MS = 30_000;
const START_GUIDE = /\b(?:start|begin|activate|turn on)\s+(?:(?:the|ai)\s+)?(?:live\s+)?guide\b|iniciar gu[ií]a|gu[ií]a de ia|गाइड शुरू करें|मार्गदर्शक शुरू|గైడ్ ప్రారంభించు/i;
const STOP_GUIDE = /\b(?:stop|end|turn off|cancel|quit)\b|detener gu[ií]a|parar gu[ií]a|cancelar|गाइड बंद करें|रोकें|రద్దు|ఆపు|ఆపండి/i;
const GUIDE_VOICE_COPY = {
  en: {
    warning: 'The AI live guide can be wrong and must not replace a cane, guide dog, or person. If you say start guide, the camera stays on and sends frames to BALA’s AI provider for descriptions. An approximate object detector also runs on this device and may download a model the first time. Say start guide to begin, or say cancel to leave.',
    started: 'The AI live guide is on. Say what you want to know, or say stop to turn off the camera.',
    stopped: 'The AI live guide is stopped.',
    leaving: 'Leaving the AI live guide.',
    question: 'Please ask a question about what is ahead, or say stop.',
  },
  te: {
    warning: 'AI లైవ్ గైడ్ తప్పు చెప్పవచ్చు. ఇది తెల్లకర్ర, మార్గదర్శక కుక్క లేదా వ్యక్తికి బదులు కాదు. “గైడ్ ప్రారంభించు” అని చెబితే కెమెరా ఆన్‌లో ఉండి ఫ్రేమ్‌లు BALA AI సేవకు పంపబడతాయి. ఈ పరికరంలో సుమారు వస్తు గుర్తింపు కూడా జరుగుతుంది; మొదటిసారి మోడల్ డౌన్‌లోడ్ కావచ్చు. ప్రారంభించడానికి “గైడ్ ప్రారంభించు” అని లేదా బయటకు రావడానికి “రద్దు” అని చెప్పండి.',
    started: 'AI లైవ్ గైడ్ ప్రారంభమైంది. మీకు కావలసిన ప్రశ్న అడగండి లేదా కెమెరా ఆపడానికి “ఆపు” అని చెప్పండి.',
    stopped: 'AI లైవ్ గైడ్ ఆగింది.',
    leaving: 'AI లైవ్ గైడ్ నుండి బయటకు వెళ్తున్నాను.',
    question: 'ముందు ఏముందో అడగండి లేదా ఆపడానికి “ఆపు” అని చెప్పండి.',
  },
  hi: {
    warning: 'AI लाइव गाइड गलत हो सकती है। यह छड़ी, गाइड डॉग या किसी व्यक्ति का विकल्प नहीं है। “गाइड शुरू करें” कहने पर कैमरा चालू रहेगा और तस्वीरें BALA की AI सेवा को भेजी जाएँगी। इस डिवाइस पर अनुमानित वस्तु पहचान भी होगी; पहली बार मॉडल डाउनलोड हो सकता है। शुरू करने के लिए “गाइड शुरू करें” या बाहर जाने के लिए “रोकें” कहें।',
    started: 'AI लाइव गाइड चालू है। अपना सवाल पूछें या कैमरा बंद करने के लिए “रोकें” कहें।',
    stopped: 'AI लाइव गाइड बंद है।',
    leaving: 'AI लाइव गाइड से बाहर जा रहा हूँ।',
    question: 'आगे क्या है, यह पूछें या रोकने के लिए “रोकें” कहें।',
  },
  es: {
    warning: 'La guía de IA puede equivocarse y no sustituye al bastón, al perro guía ni a una persona. Si dices “iniciar guía”, la cámara seguirá encendida y enviará imágenes al proveedor de IA de BALA. También se ejecutará una detección aproximada de objetos en este dispositivo; la primera vez puede descargar un modelo. Di “iniciar guía” para comenzar o “cancelar” para salir.',
    started: 'La guía de IA está activa. Haz una pregunta o di “detener guía” para apagar la cámara.',
    stopped: 'La guía de IA está detenida.',
    leaving: 'Saliendo de la guía de IA.',
    question: 'Pregunta qué hay delante o di “detener guía”.',
  },
};

async function waitForVideo(video, isCancelled) {
  const deadline = Date.now() + 10_000;
  while (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) {
    if (isCancelled()) throw new Error('Camera setup was cancelled.');
    if (Date.now() >= deadline) throw new Error('The camera preview did not become ready. Please try again.');
    await new Promise((resolve) => window.setTimeout(resolve, 100));
  }
}

export default function LiveGuidePage() {
  const navigate = useNavigate();
  const { language } = useLanguage();
  const voiceCopy = GUIDE_VOICE_COPY[language] || GUIDE_VOICE_COPY.en;
  const voice = useVoiceAssistant();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const modelRef = useRef(null);
  const modelLoadingRef = useRef(false);
  const mountedRef = useRef(false);
  const activeRef = useRef(false);
  const startingRef = useRef(false);
  const busyRef = useRef(false);
  const timerRef = useRef(null);
  const abortRef = useRef(null);
  const localTimerRef = useRef(null);
  const localBusyRef = useRef(false);
  const localDisabledRef = useRef(false);
  const localGenerationRef = useRef(0);
  const pendingLocalAlertRef = useRef('');
  const lastLocalAlertAtRef = useRef(0);
  const pendingQuestionRef = useRef('');
  const nextFrameAtRef = useRef(0);
  const runCycleRef = useRef(null);
  const runLocalCycleRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [status, setStatus] = useState('The camera is off.');
  const [description, setDescription] = useState('');
  const [localAlert, setLocalAlert] = useState('');
  const [localStatus, setLocalStatus] = useState('Approximate on-device object alerts run only while the guide is active.');
  const [error, setError] = useState('');

  const loadLocalDetector = useCallback(async () => {
    if (modelRef.current || modelLoadingRef.current || localDisabledRef.current) return;
    modelLoadingRef.current = true;
    setLocalStatus('Loading COCO-SSD on this device. The first use may download the model.');
    try {
      const [tf, cocoSsd] = await Promise.all([
        import('@tensorflow/tfjs'),
        import('@tensorflow-models/coco-ssd'),
      ]);
      await tf.ready();
      const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      if (!mountedRef.current || !activeRef.current) {
        model.dispose();
        return;
      }
      modelRef.current = model;
      setLocalStatus('COCO-SSD checks camera frames locally. Results are approximate and may miss hazards.');
      runLocalCycleRef.current?.();
    } catch (problem) {
      if (activeRef.current && mountedRef.current) {
        localDisabledRef.current = true;
        setLocalStatus(`On-device COCO-SSD alerts are unavailable: ${problem.message || 'The detector could not load.'}`);
      }
    } finally {
      modelLoadingRef.current = false;
    }
  }, []);

  const releaseCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const announceLocalAlert = useCallback(() => {
    if (!activeRef.current || busyRef.current || window.speechSynthesis?.speaking) return;
    const alert = pendingLocalAlertRef.current;
    const now = Date.now();
    if (!alert || now - lastLocalAlertAtRef.current < LOCAL_ALERT_COOLDOWN_MS) return;
    pendingLocalAlertRef.current = '';
    lastLocalAlertAtRef.current = now;
    voice.speak(alert);
  }, [voice.speak]);

  const stopGuide = useCallback((message = voiceCopy.stopped, announce = true) => {
    activeRef.current = false;
    startingRef.current = false;
    busyRef.current = false;
    localGenerationRef.current += 1;
    pendingLocalAlertRef.current = '';
    pendingQuestionRef.current = '';
    nextFrameAtRef.current = 0;
    window.clearTimeout(timerRef.current);
    window.clearTimeout(localTimerRef.current);
    abortRef.current?.abort();
    abortRef.current = null;
    modelRef.current?.dispose();
    modelRef.current = null;
    releaseCamera();
    setActive(false);
    setStarting(false);
    setLocalAlert('');
    setLocalStatus('On-device object alerts are stopped.');
    setStatus(message);
    if (announce) voice.speak(message);
  }, [releaseCamera, voice.speak, voiceCopy]);

  const runLocalObstacleCheck = useCallback(async () => {
    if (!activeRef.current || localBusyRef.current || localDisabledRef.current) return;
    const video = videoRef.current;
    if (!video) {
      localTimerRef.current = window.setTimeout(
        () => runLocalCycleRef.current?.(),
        LOCAL_OBSTACLE_INTERVAL_MS,
      );
      return;
    }
    const generation = localGenerationRef.current;
    localBusyRef.current = true;
    try {
      if (!modelRef.current) {
        void loadLocalDetector();
        return;
      }
      const predictions = await modelRef.current.detect(video);
      const result = cocoDetectionDescription(predictions, video.videoWidth, video.videoHeight);
      if (!activeRef.current || generation !== localGenerationRef.current) return;
      const alert = localObstacleAlert(result);
      setLocalAlert(alert);
      pendingLocalAlertRef.current = alert;
      setLocalStatus('On-device object detection is approximate and may miss hazards.');
      announceLocalAlert();
    } catch (problem) {
      if (activeRef.current && generation === localGenerationRef.current) {
        localDisabledRef.current = true;
        pendingLocalAlertRef.current = '';
        setLocalAlert('');
        setLocalStatus(`On-device object alerts are unavailable: ${problem.message || 'The detector could not run.'}`);
      }
    } finally {
      localBusyRef.current = false;
      if (activeRef.current && !localDisabledRef.current) {
        localTimerRef.current = window.setTimeout(
          () => runLocalCycleRef.current?.(),
          LOCAL_OBSTACLE_INTERVAL_MS,
        );
      }
    }
  }, [announceLocalAlert, loadLocalDetector]);
  runLocalCycleRef.current = runLocalObstacleCheck;

  const runCycle = useCallback(async () => {
    if (!activeRef.current || busyRef.current) return;
    if (window.speechSynthesis?.speaking) {
      timerRef.current = window.setTimeout(() => runCycleRef.current?.(), 500);
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    busyRef.current = true;
    const question = pendingQuestionRef.current;
    pendingQuestionRef.current = '';
    setStatus(question ? 'Answering your question…' : 'Looking ahead…');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const image = captureJpegFrame(video);
      nextFrameAtRef.current = Date.now() + GUIDE_INTERVAL_MS;
      const response = await api.post('/ai/scene-description', {
        image,
        language,
        guideMode: true,
        ...(question ? { question } : {}),
      }, { signal: controller.signal, timeout: 30_000 });
      if (!activeRef.current || controller.signal.aborted) return;
      const reply = firstTwoShortSentences(response.data.data.text);
      if (!reply) throw new Error('The AI provider returned no useful description. Try again.');
      setError('');
      setDescription(reply);
      setStatus(reply);
      voice.speak(reply, () => {
        busyRef.current = false;
        if (!activeRef.current) return;
        announceLocalAlert();
        const delay = millisecondsUntilNextFrame(Date.now(), nextFrameAtRef.current);
        timerRef.current = window.setTimeout(() => runCycleRef.current?.(), delay);
      });
    } catch (problem) {
      if (controller.signal.aborted || !activeRef.current) return;
      const message = problem.isAxiosError || problem.response
        ? apiMessage(problem)
        : problem.message || apiMessage(problem);
      setError(`AI descriptions are unavailable: ${message} On-device object alerts may continue.`);
      setStatus('AI descriptions are unavailable. On-device object detection continues when available.');
      voice.speak('AI descriptions are unavailable. Approximate on-device object alerts will continue when the detector is available.', () => {
        if (!activeRef.current) return;
        busyRef.current = false;
        announceLocalAlert();
        timerRef.current = window.setTimeout(
          () => runCycleRef.current?.(),
          AI_RETRY_INTERVAL_MS,
        );
      });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [announceLocalAlert, language, voice.speak]);
  runCycleRef.current = runCycle;

  const startGuide = useCallback(async () => {
    if (startingRef.current || activeRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      const message = 'Camera access is not available in this browser. Use a current browser over HTTPS.';
      setError(message);
      setStatus(message);
      voice.speak(message);
      return;
    }
    startingRef.current = true;
    localGenerationRef.current += 1;
    localDisabledRef.current = false;
    pendingLocalAlertRef.current = '';
    lastLocalAlertAtRef.current = 0;
    setStarting(true);
    setError('');
    setDescription('');
    setLocalAlert('');
    setLocalStatus('Starting the on-device object detector…');
    setStatus('Requesting camera access…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' } },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (!videoRef.current) throw new Error('The camera preview is unavailable.');
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      await waitForVideo(videoRef.current, () => !mountedRef.current || !startingRef.current);
      if (!mountedRef.current || !startingRef.current) return;
      startingRef.current = false;
      activeRef.current = true;
      setStarting(false);
      setActive(true);
      void loadLocalDetector();
      const message = voiceCopy.started;
      setStatus(message);
      voice.speak(message, () => {
        timerRef.current = window.setTimeout(() => runCycleRef.current?.(), 0);
        localTimerRef.current = window.setTimeout(() => runLocalCycleRef.current?.(), 0);
      });
    } catch (problem) {
      releaseCamera();
      if (!mountedRef.current) return;
      startingRef.current = false;
      setStarting(false);
      const message = problem.name === 'NotAllowedError' || problem.name === 'PermissionDeniedError'
        ? 'Camera access was denied. Allow camera access in your browser settings, then try again.'
        : problem.message || 'The camera could not be started. Please try again.';
      setError(message);
      setStatus(message);
      voice.speak(message);
    }
  }, [loadLocalDetector, releaseCamera, voice.speak, voiceCopy]);

  const handleVoiceCommand = useCallback((transcript) => {
    const phrase = transcript.replace(/^\s*(?:hey\s+)?(?:bala|mala|baila|baala|balah)[\s,.:;-]*/i, '').trim();
    if (!activeRef.current && START_GUIDE.test(phrase)) {
      void startGuide();
      return true;
    }
    if (!activeRef.current && STOP_GUIDE.test(phrase)) {
      voice.speak(voiceCopy.leaving);
      navigate('/app/volunteers');
      return true;
    }
    if (!activeRef.current) return false;
    if (STOP_GUIDE.test(phrase)) {
      stopGuide();
      return true;
    }
    if (!phrase) {
      voice.speak(voiceCopy.question);
      return true;
    }
    pendingQuestionRef.current = phrase.slice(0, 500);
    if (busyRef.current) {
      setStatus('I will answer your question after the current description.');
    } else {
      window.clearTimeout(timerRef.current);
      const delay = millisecondsUntilNextFrame(Date.now(), nextFrameAtRef.current);
      timerRef.current = window.setTimeout(() => runCycleRef.current?.(), delay);
    }
    return true;
  }, [navigate, startGuide, stopGuide, voice.speak, voiceCopy]);

  useEffect(() => {
    mountedRef.current = true;
    voice.speak(voiceCopy.warning, () => setReady(true));
    const unregister = voice.setCommandHandler(handleVoiceCommand);
    return () => {
      mountedRef.current = false;
      activeRef.current = false;
      startingRef.current = false;
      busyRef.current = false;
      localGenerationRef.current += 1;
      window.clearTimeout(timerRef.current);
      window.clearTimeout(localTimerRef.current);
      abortRef.current?.abort();
      releaseCamera();
      modelRef.current?.dispose();
      modelRef.current = null;
      window.speechSynthesis?.cancel();
      unregister();
    };
  }, [handleVoiceCommand, releaseCamera, voice.setCommandHandler, voice.speak, voiceCopy]);

  return (
    <div className="tool-page live-guide-page">
      <button type="button" className="back-link" onClick={() => navigate('/app/volunteers')}><ArrowLeft size={15} />Back to assistance</button>
      <header className="live-guide-heading">
        <div><span className="eyebrow">AI LIVE GUIDE</span><h1>What is ahead?</h1><p>Ask a question by voice at any time. The guide gives brief descriptions, not safety guarantees.</p></div>
        <span className={`live-guide-status ${active ? 'live-guide-status-active' : ''}`} role="status">{active ? 'Guide on' : starting ? 'Starting…' : 'Camera off'}</span>
      </header>
      <section className="tool-card live-guide-card">
        <div className="live-guide-warning" role="note"><AlertTriangle size={19} /><p>The AI can be wrong. It must not replace a cane, guide dog, or a person. Keep using your usual mobility support.</p></div>
        <p className="live-guide-privacy"><CircleHelp size={17} />When active, the rear camera stays on. BALA sends no more than one 640px JPEG frame every three seconds to its AI provider and checks frames locally with COCO-SSD for possible objects. Local alerts are approximate, can miss hazards, and are not safety guidance. The on-device model may download the first time. Frames are not saved to BALA history; provider data terms apply.</p>
        <div className="live-guide-video">
          <video ref={videoRef} autoPlay playsInline muted aria-label="Live guide rear camera preview" />
          {!active && !starting && <div className="live-guide-video-placeholder"><CameraOff size={25} /><span>Camera is off</span></div>}
        </div>
        {error && <div className="inline-error" role="alert"><AlertTriangle size={16} /><span>{error}</span></div>}
        {description && <p className="live-guide-description" role="status" aria-live="polite">{description}</p>}
        {localAlert && <p className="live-guide-description" role="status" aria-live="polite">{localAlert}</p>}
        <p className="live-guide-status-copy" role="status" aria-live="polite">{status}</p>
        <p className="live-guide-status-copy" role="status" aria-live="polite">{localStatus}</p>
        <div className="button-row live-guide-controls">
          {!active
            ? <button type="button" className="button button-lime" onClick={() => void startGuide()} disabled={!ready || starting}><Camera size={16} />{starting ? 'Starting camera…' : 'I understand — start guide'}</button>
            : <button type="button" className="button button-dark" onClick={() => stopGuide()}><Square size={15} />Stop guide and camera</button>}
          <button type="button" className="button button-outline" onClick={() => navigate('/app/volunteers')} disabled={starting}><ArrowLeft size={15} />{active ? 'Leave guide' : 'Cancel'}</button>
        </div>
      </section>
    </div>
  );
}
