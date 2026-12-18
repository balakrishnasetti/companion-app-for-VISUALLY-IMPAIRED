import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decideWakeAction, detectScriptLocale, detectWakeWord, normalizeSpeechText, stripWakeWord,
} from '../src/services/wakeWord.js';
import { extractNavigationDestination, findVoiceIntent, normalizeVoiceCommand } from '../src/services/voiceCommands.js';
import { parseVoiceUiCommand } from '../src/services/voiceUiCommands.js';
import { validateVoiceTranscript } from '../src/services/voiceTranscript.js';

const intentOf = (phrase) => findVoiceIntent(normalizeVoiceCommand(phrase));

test('“Activate BALA” and “Hey BALA” wake the assistant in English spellings', () => {
  for (const phrase of [
    'activate bala', 'Activate BALA', 'hey bala', 'Hey Bala!', 'hay baala', 'hey, bala', 'activate Bhala',
    'activated bala', 'heybala', 'hey bye',
  ]) {
    const wake = detectWakeWord(phrase);
    assert.equal(wake.detected, true, phrase);
    assert.equal(wake.wakeOnly, true, phrase);
  }
});

test('“Activate BALA” and “Hey BALA” wake the assistant in Telugu spellings', () => {
  for (const phrase of [
    'యాక్టివేట్ బాలా', 'హే బాలా', 'హేయ్ బాలా', 'హే బాల', 'ఆక్టివేట్ బాల', 'యాక్టివేట్ బాలా.', 'హాయ్ బాలా',
  ]) {
    assert.equal(detectWakeWord(phrase).detected, true, phrase);
  }
});

test('“Activate BALA” and “Hey BALA” wake the assistant in Hindi spellings', () => {
  for (const phrase of [
    'एक्टिवेट बाला', 'हे बाला', 'हे बाला।', 'ऐक्टिवेट बाला', 'हेलो बाला', 'सक्रिय बाला', 'हे बाल',
  ]) {
    assert.equal(detectWakeWord(phrase).detected, true, phrase);
  }
});

test('the command said after the wake phrase is returned', () => {
  assert.deepEqual(detectWakeWord('Hey BALA, open the camera'), { detected: true, command: 'open the camera', wakeOnly: false });
  assert.equal(detectWakeWord('హే బాలా కెమెరా ఓపెన్ చేయి').command, 'కెమెరా ఓపెన్ చేయి');
  assert.equal(detectWakeWord('हे बाला मेरे आसपास क्या है').command, 'मेरे आसपास क्या है');
  assert.equal(detectWakeWord('activate bala read this document').command, 'read this document');
});

test('speech without the wake phrase never counts as a wake-up', () => {
  for (const phrase of [
    'open the camera', 'bala', 'my friend bala is coming', 'what is a dog', 'take a photo', 'hello there',
    'బాలుడు బడికి వెళ్ళాడు', 'బాల కథలు చదువు', 'నేను కెమెరా తెరుస్తున్నాను', 'बाल कटवाने हैं', 'यह है। बाल सुंदर हैं',
    'the activation code is ready', 'he went to the ballroom',
  ]) {
    assert.equal(detectWakeWord(phrase).detected, false, phrase);
  }
});

test('Hindi nukta, chandrabindu and joiner variants normalize to one spelling', () => {
  assert.equal(normalizeSpeechText('पढ़ें'), normalizeSpeechText('पढ़ें'));
  assert.equal(normalizeSpeechText('कहाँ हूँ'), normalizeSpeechText('कहां हूं'));
  assert.equal(normalizeSpeechText('చదవ\u200cండి'), 'చదవండి');
  assert.equal(normalizeSpeechText('खोलो।'), 'खोलो.');
});

test('stripWakeWord removes a leading wake phrase but keeps the command', () => {
  assert.equal(stripWakeWord('Hey BALA open settings'), 'open settings');
  assert.equal(stripWakeWord('BALA open settings'), 'open settings');
  assert.equal(stripWakeWord('हे बाला सेटिंग्स खोलो'), 'सेटिंग्स खोलो');
  assert.equal(stripWakeWord('open settings'), 'open settings');
});

test('ordinary speech is ignored while BALA is asleep', () => {
  const now = 1_000_000;
  for (const transcript of ['open the camera', 'call my mother', 'emergency', 'కెమెరా తెరువు', 'कैमरा खोलो', 'what is the weather']) {
    assert.equal(decideWakeAction({ transcript, now, awakeUntil: 0 }).type, 'IGNORE', transcript);
  }
});

test('a wake phrase with a command runs that command straight away', () => {
  const action = decideWakeAction({ transcript: 'Hey BALA describe my surroundings', now: 1, awakeUntil: 0 });
  assert.deepEqual(action, { type: 'RUN', command: 'describe my surroundings', wake: true });
  assert.equal(decideWakeAction({ transcript: 'యాక్టివేట్ బాలా కెమెరా తెరువు' }).command, 'కెమెరా తెరువు');
  assert.equal(decideWakeAction({ transcript: 'एक्टिवेट बाला फोटो लो' }).command, 'फोटो लो');
});

test('a bare wake phrase waits for the next sentence, then goes back to sleep', () => {
  const now = 5_000;
  assert.equal(decideWakeAction({ transcript: 'hey bala', now, awakeUntil: 0 }).type, 'WAKE_ONLY');
  const inWindow = decideWakeAction({ transcript: 'open settings', now, awakeUntil: now + 10_000 });
  assert.equal(inWindow.type, 'RUN');
  assert.equal(inWindow.command, 'open settings');
  assert.equal(inWindow.usedWindow, true);
  assert.equal(decideWakeAction({ transcript: 'open settings', now: now + 20_000, awakeUntil: now + 10_000 }).type, 'IGNORE');
});

test('answers to a question BALA asked (“say confirm”) work without the wake phrase', () => {
  assert.equal(decideWakeAction({ transcript: 'confirm', awakeUntil: 0, answeringBala: true }).type, 'RUN');
  assert.equal(decideWakeAction({ transcript: 'అవును', awakeUntil: 0, answeringBala: true }).type, 'RUN');
  assert.equal(decideWakeAction({ transcript: 'confirm', awakeUntil: 0, answeringBala: false }).type, 'IGNORE');
});

test('Telugu commands (native script, loan words and different verb endings) reach the right feature', () => {
  const examples = [
    ['నా పరిసరాలను వివరించు', 'SCENE_DESCRIPTION'],
    ['నా చుట్టూ ఏముంది', 'SCENE_DESCRIPTION'],
    ['నా ముందు ఏం కనిపిస్తోంది', 'SCENE_DESCRIPTION'],
    ['ఈ డాక్యుమెంట్ చదవండి', 'DOCUMENT_READER'],
    ['పత్రం చదువు', 'DOCUMENT_READER'],
    ['ఈ నోటు చదువు', 'BILL_READER'],
    ['కరెన్సీ చెక్ చేయి', 'BILL_READER'],
    ['అడ్డంకులు ఉన్నాయా', 'OBSTACLE_DETECTION'],
    ['వాలంటీర్ కావాలి', 'VOLUNTEER_REQUEST'],
    ['నా లొకేషన్ చెప్పు', 'CURRENT_LOCATION'],
    ['నేను ఎక్కడ ఉన్నాను', 'CURRENT_LOCATION'],
    ['అత్యవసర సహాయం కావాలి', 'SOS'],
    ['ఎమర్జెన్సీ', 'SOS'],
    ['సెట్టింగ్స్ తెరువు', 'SETTINGS'],
    ['నోటిఫికేషన్లు చూపించు', 'NOTIFICATIONS'],
    ['హోమ్ కి వెళ్ళు', 'DASHBOARD'],
    ['మ్యాప్ చూపించు', 'HAZARD_MAP'],
    ['లైబ్రరీకి దారి చూపించు', 'START_NAVIGATION'],
    ['వినడం ఆపు', 'STOP'],
    ['కమాండ్స్ చెప్పు', 'HELP'],
  ];
  for (const [phrase, intent] of examples) assert.equal(intentOf(phrase), intent, phrase);
});

test('Hindi commands (Devanagari, loan words, different verb endings) reach the right feature', () => {
  const examples = [
    ['मेरे आसपास क्या है', 'SCENE_DESCRIPTION'],
    ['मेरे सामने क्या दिख रहा है', 'SCENE_DESCRIPTION'],
    ['आसपास का वर्णन करो', 'SCENE_DESCRIPTION'],
    ['यह दस्तावेज़ पढ़ो', 'DOCUMENT_READER'],
    ['डॉक्यूमेंट पढ़ें', 'DOCUMENT_READER'],
    ['यह पेज पढ़कर सुनाओ', 'DOCUMENT_READER'],
    ['ये नोट कितने का है', 'BILL_READER'],
    ['करेंसी पढ़ो', 'BILL_READER'],
    ['रास्ते में कोई बाधा है', 'OBSTACLE_DETECTION'],
    ['रास्ता साफ़ है क्या', 'OBSTACLE_DETECTION'],
    ['मुझे वॉलंटियर चाहिए', 'VOLUNTEER_REQUEST'],
    ['स्वयंसेवक से बात कराओ', 'VOLUNTEER_REQUEST'],
    ['मैं कहाँ हूँ', 'CURRENT_LOCATION'],
    ['मैं कहां हूं', 'CURRENT_LOCATION'],
    ['मेरी लोकेशन बताओ', 'CURRENT_LOCATION'],
    ['आपातकालीन मदद चाहिए', 'SOS'],
    ['बचाओ', 'SOS'],
    ['इमरजेंसी', 'SOS'],
    ['सेटिंग्स खोलो', 'SETTINGS'],
    ['नोटिफिकेशन दिखाओ', 'NOTIFICATIONS'],
    ['होम पेज पर जाओ', 'DASHBOARD'],
    ['खतरों का नक्शा दिखाओ', 'HAZARD_MAP'],
    ['गड्ढे की रिपोर्ट करो', 'REPORT_HAZARD'],
    ['लाइब्रेरी का रास्ता बताओ', 'START_NAVIGATION'],
    ['सुनना बंद करो', 'STOP'],
    ['तुम क्या क्या कर सकते हो', 'HELP'],
    ['एआई गाइड शुरू करो', 'AI_LIVE_GUIDE'],
  ];
  for (const [phrase, intent] of examples) assert.equal(intentOf(phrase), intent, phrase);
});

test('Telugu and Hindi sentences that are not BALA commands stay unknown', () => {
  for (const phrase of [
    'నోట్ బుక్ ఆడియో ప్లే చేయి ప్లీజ్', 'ఈ శతాబ్దంలో అత్యంత అందమైన నటి ఎవరు', 'నా చదవని ఇమెయిల్‌లు ఉన్నాయి',
    'रिलायंस स्टॉक की कीमत क्या है', 'तीस मिनट के लिए चुप रहो', 'मीटिंग शेड्यूल क्या है',
  ]) {
    assert.equal(intentOf(phrase), 'UNKNOWN', phrase);
  }
});

test('Telugu and Hindi navigation destinations are extracted', () => {
  assert.equal(extractNavigationDestination('లైబ్రరీకి దారి చూపించు'), 'లైబ్రరీ');
  assert.equal(extractNavigationDestination('స్టేషన్ కు వెళ్ళాలి'), 'స్టేషన్');
  assert.equal(extractNavigationDestination('लाइब्रेरी का रास्ता बताओ'), 'लाइब्रेरी');
  assert.equal(extractNavigationDestination('रेलवे स्टेशन तक ले चलो'), 'रेलवे स्टेशन');
  assert.equal(extractNavigationDestination('navigate to the library'), 'library');
});

test('Telugu and Hindi UI commands (camera, photo, confirm, cancel, back) are understood', () => {
  assert.deepEqual(parseVoiceUiCommand('కెమెరా తెరువు'), { action: 'ACTIVATE_CONTROL', target: 'camera' });
  assert.deepEqual(parseVoiceUiCommand('कैमरा खोलो'), { action: 'ACTIVATE_CONTROL', target: 'camera' });
  assert.deepEqual(parseVoiceUiCommand('ఫోటో తీయి'), { action: 'ACTIVATE_CONTROL', target: 'capture photo' });
  assert.deepEqual(parseVoiceUiCommand('फोटो लो'), { action: 'ACTIVATE_CONTROL', target: 'capture photo' });
  assert.deepEqual(parseVoiceUiCommand('हां'), { action: 'CONFIRM' });
  assert.deepEqual(parseVoiceUiCommand('రద్దు చేయి'), { action: 'CANCEL' });
  assert.deepEqual(parseVoiceUiCommand('पीछे जाओ'), { action: 'GO_BACK' });
  assert.deepEqual(parseVoiceUiCommand('हे बाला कैमरा खोलो'), { action: 'ACTIVATE_CONTROL', target: 'camera' });
});

test('Hindi danda and Indic joiners no longer make a valid transcript get discarded', () => {
  assert.equal(validateVoiceTranscript('कैमरा खोलो।'), 'कैमरा खोलो।');
  assert.equal(validateVoiceTranscript('పరిసరాలను\u200c వివరించు'), 'పరిసరాలను\u200c వివరించు');
  assert.equal(validateVoiceTranscript('hello 😀'), '');
});

test('spoken replies use a voice that matches their script', () => {
  assert.equal(detectScriptLocale('కెమెరా తెరుస్తున్నాను', 'te-IN'), 'te-IN');
  assert.equal(detectScriptLocale('कैमरा खोल रहा हूँ', 'hi-IN'), 'hi-IN');
  assert.equal(detectScriptLocale('Opening the camera.', 'te-IN'), 'en-IN');
  assert.equal(detectScriptLocale('Opening the camera.', 'hi-IN'), 'en-IN');
  assert.equal(detectScriptLocale('Opening the camera.', 'en-US'), 'en-US');
  assert.equal(detectScriptLocale('Abriendo la cámara.', 'es-ES'), 'es-ES');
});
