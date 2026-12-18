// Spoken replies for the wake-word flow and the most common command results.
// Telugu and Hindi users previously heard English sentences read by a Telugu/Hindi voice, which
// sounds like noise or stays silent. These replies are written in the person's own language.

export const WAKE_ACKNOWLEDGEMENT = {
  en: 'Yes, I am listening.',
  te: 'చెప్పండి, నేను వింటున్నాను.',
  hi: 'जी, बताइए, मैं सुन रहा हूँ।',
  es: 'Dime, te escucho.',
};

export const GREETING_WITH_WAKE_WORD = {
  en: 'Hello! I am BALA. Say “Hey BALA” or “Activate BALA”, then tell me what you need. Say “Hey BALA, help” to hear what I can do.',
  te: 'నమస్కారం! నేను బాలా. “హే బాలా” లేదా “యాక్టివేట్ బాలా” అని చెప్పి, మీకు కావలసిన పని చెప్పండి. నేను ఏమి చేయగలనో తెలుసుకోవడానికి “హే బాలా, హెల్ప్” అనండి.',
  hi: 'नमस्ते! मैं बाला हूँ। “हे बाला” या “एक्टिवेट बाला” कहकर अपना काम बताइए। मैं क्या कर सकता हूँ, यह सुनने के लिए “हे बाला, हेल्प” कहिए।',
  es: '¡Hola! Soy BALA. Di “Hey BALA” o “Activate BALA” y luego dime qué necesitas. Di “Hey BALA, ayuda” para saber qué puedo hacer.',
};

export const LISTENING_STOPPED = {
  en: 'Listening is stopped.',
  te: 'వినడం ఆపేశాను.',
  hi: 'सुनना बंद कर दिया है।',
  es: 'He dejado de escuchar.',
};

export const NOT_UNDERSTOOD = {
  te: 'నాకు సరిగ్గా అర్థం కాలేదు. దయచేసి వేరే మాటల్లో మళ్ళీ చెప్పండి, లేదా “హెల్ప్” అనండి.',
  hi: 'मुझे ठीक से समझ नहीं आया। कृपया दूसरे शब्दों में फिर से कहिए, या “हेल्प” कहिए।',
};

export const VOICE_HELP = {
  te: '“హే బాలా” లేదా “యాక్టివేట్ బాలా” అని చెప్పిన తర్వాత మీరు ఇలా అడగవచ్చు: కెమెరా తెరువు, ఫోటో తీయి, నా పరిసరాలను వివరించు, డాక్యుమెంట్ చదువు, నోటు చదువు, వాలంటీర్ కావాలి, నా లొకేషన్ చెప్పు, లేదా అత్యవసర సహాయం. పంపడం, కాల్ చేయడం, సేవ్ చేయడం వంటి వాటికి ముందు నేను మిమ్మల్ని నిర్ధారణ అడుగుతాను. రద్దు చేయడానికి “వద్దు” అనండి.',
  hi: '“हे बाला” या “एक्टिवेट बाला” कहने के बाद आप ऐसे कह सकते हैं: कैमरा खोलो, फोटो लो, मेरे आसपास क्या है, दस्तावेज़ पढ़ो, नोट पढ़ो, वॉलंटियर चाहिए, मेरी लोकेशन बताओ, या आपातकालीन मदद। भेजने, कॉल करने या सेव करने से पहले मैं आपसे पुष्टि पूछूँगा। रद्द करने के लिए “रद्द करो” कहिए।',
};

const INTENT_NAMES = {
  te: {
    SCENE_DESCRIPTION: 'పరిసరాల వివరణ', OBSTACLE_DETECTION: 'అడ్డంకుల గుర్తింపు', DOCUMENT_READER: 'డాక్యుమెంట్ రీడర్',
    BILL_READER: 'కరెన్సీ రీడర్', AI_LIVE_GUIDE: 'AI లైవ్ గైడ్', VOLUNTEER_REQUEST: 'వాలంటీర్లు', REPORT_HAZARD: 'ప్రమాద నివేదిక',
    CURRENT_LOCATION: 'మీ లొకేషన్', START_NAVIGATION: 'నావిగేషన్', NAVIGATION: 'నావిగేషన్', STOP_NAVIGATION: 'నావిగేషన్',
    HAZARD_MAP: 'ప్రమాదాల మ్యాప్', SOS: 'అత్యవసర సహాయం', DASHBOARD: 'హోమ్ పేజీ', CALL_CONTACT: 'మీ విశ్వసనీయ కాంటాక్ట్‌లు',
    TRUSTED_CONTACTS: 'మీ విశ్వసనీయ కాంటాక్ట్‌లు', NOTIFICATIONS: 'నోటిఫికేషన్లు', SETTINGS: 'సెట్టింగ్స్',
    KNOWLEDGE_LOOKUP: 'నాలెడ్జ్ లైబ్రరీ', ADMIN_DASHBOARD: 'అడ్మిన్ పేజీ',
  },
  hi: {
    SCENE_DESCRIPTION: 'आसपास का विवरण', OBSTACLE_DETECTION: 'बाधा की पहचान', DOCUMENT_READER: 'दस्तावेज़ रीडर',
    BILL_READER: 'करेंसी रीडर', AI_LIVE_GUIDE: 'AI लाइव गाइड', VOLUNTEER_REQUEST: 'वॉलंटियर', REPORT_HAZARD: 'खतरे की रिपोर्ट',
    CURRENT_LOCATION: 'आपकी लोकेशन', START_NAVIGATION: 'नेविगेशन', NAVIGATION: 'नेविगेशन', STOP_NAVIGATION: 'नेविगेशन',
    HAZARD_MAP: 'खतरों का नक्शा', SOS: 'आपातकालीन सहायता', DASHBOARD: 'होम पेज', CALL_CONTACT: 'आपके भरोसेमंद संपर्क',
    TRUSTED_CONTACTS: 'आपके भरोसेमंद संपर्क', NOTIFICATIONS: 'सूचनाएँ', SETTINGS: 'सेटिंग्स',
    KNOWLEDGE_LOOKUP: 'नॉलेज लाइब्रेरी', ADMIN_DASHBOARD: 'एडमिन पेज',
  },
};

// Safety-relevant notes that must still be spoken when the page opens.
const INTENT_NOTES = {
  te: {
    SOS: 'ఇంకా ఏదీ పంపలేదు. వివరాలు చూసి, పంపే ముందు నిర్ధారించండి.',
    CALL_CONTACT: 'సరైన వ్యక్తిని ఎంచుకుని కాల్ నొక్కి నిర్ధారించండి. నేను ఆటోమేటిక్‌గా కాల్ చేయను.',
    AI_LIVE_GUIDE: 'AI తప్పు చెప్పవచ్చు; ఇది తెల్లకర్ర, మార్గదర్శక కుక్క లేదా మనిషికి బదులు కాదు.',
    OBSTACLE_DETECTION: 'దీన్ని భద్రతా వ్యవస్థగా నమ్మవద్దు.',
    BILL_READER: 'ముఖ్యమైన మొత్తాలను ఒకసారి సరిచూసుకోండి.',
  },
  hi: {
    SOS: 'अभी कुछ भी भेजा नहीं गया है। विवरण देखकर भेजने से पहले पुष्टि कीजिए।',
    CALL_CONTACT: 'सही व्यक्ति चुनकर कॉल दबाकर पुष्टि कीजिए। मैं अपने-आप कॉल नहीं करूँगा।',
    AI_LIVE_GUIDE: 'AI गलत हो सकता है; यह छड़ी, गाइड डॉग या किसी व्यक्ति का विकल्प नहीं है।',
    OBSTACLE_DETECTION: 'इसे सुरक्षा प्रणाली की तरह भरोसा न करें।',
    BILL_READER: 'ज़रूरी रकम एक बार ज़रूर जाँच लीजिए।',
  },
};

// A localized "I heard …, opening …" reply for Telugu and Hindi; null for other languages so the
// caller keeps the existing English reply.
export function getOpeningMessage(language, intent, phrase) {
  const names = INTENT_NAMES[language];
  const name = names?.[intent];
  if (!name) return null;
  const note = INTENT_NOTES[language]?.[intent];
  const body = language === 'te'
    ? `“${phrase}” అని విన్నాను. ${name} తెరుస్తున్నాను.`
    : `मैंने सुना: “${phrase}”। ${name} खोल रहा हूँ।`;
  return note ? `${body} ${note}` : body;
}
