import argparse
import csv
import json
import random
import re
import subprocess
import tarfile
from pathlib import Path
from typing import Iterable


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "ml" / "data"
RAW_DIR = DATA_DIR / "raw"
DEFAULT_ARCHIVE = RAW_DIR / "amazon-massive-dataset-1.1.tar.gz"
OUTPUT = DATA_DIR / "commands.csv"
RANDOM_SEED = 41

INTENT_PHRASES = {
    "SCENE_DESCRIPTION": {
        "en-US": [
            "Describe the scene in front of me",
            "Tell me about the space around me",
            "Explain what is in this area",
            "Give me a quick picture of my surroundings",
            "Tell me what the room looks like",
        ],
        "te-IN": [
            "నా ముందు ఉన్న దృశ్యాన్ని వివరించండి",
            "నా చుట్టూ ఉన్న ప్రదేశం గురించి చెప్పండి",
            "ఈ ప్రాంతంలో ఏముందో వివరించండి",
            "నా పరిసరాల గురించి కొంచెం చెప్పండి",
            "ఈ గది ఎలా ఉందో చెప్పండి",
        ],
        "te-Latn": [
            "Na mundu unna drushyam vivarinchandi",
            "Na chuttu unna pradesam gurinchi cheppandi",
            "Ee pradesamlo emundo vivarinchandi",
            "Na parisaraala gurinchi konchem cheppandi",
            "Ee gadi ela undo cheppandi",
        ],
    },
    "AI_LIVE_GUIDE": {
        "en-US": [
            "Start the live camera guide",
            "Help me use the AI guide as I move",
            "Begin live descriptions of what is ahead",
            "Turn on the live scene helper",
            "Guide me with short camera updates",
        ],
        "te-IN": [
            "కెమెరాతో లైవ్ గైడ్ ప్రారంభించండి",
            "నేను కదులుతున్నప్పుడు AI గైడ్ సహాయం చేయండి",
            "ముందున్న దాని గురించి లైవ్ వివరణలు మొదలుపెట్టండి",
            "లైవ్ దృశ్య సహాయకాన్ని ఆన్ చేయండి",
            "కెమెరా ద్వారా చిన్న సూచనలతో దారి చూపండి",
        ],
        "te-Latn": [
            "Kameratho live guide prarambhinchandi",
            "Nenu kadulutunnappudu AI guide sahayam cheyandi",
            "Mundunna dani gurinchi live vivaranalu modalu pettandi",
            "Live drushya sahayakanni on cheyandi",
            "Kamera dwara chinna suchanalatho daari chupandi",
        ],
    },
    "OBSTACLE_DETECTION": {
        "en-US": [
            "Check whether anything blocks my walking path",
            "Look for objects I might trip over",
            "Tell me if the way ahead is obstructed",
            "Inspect the ground in front of me for barriers",
            "Check if I can walk through this space",
        ],
        "te-IN": [
            "నా నడక దారిలో ఏదైనా అడ్డుగా ఉందో చూడండి",
            "నేను తడబడే వస్తువులు ఉన్నాయేమో చెప్పండి",
            "ముందున్న దారికి ఆటంకం ఉందో వివరించండి",
            "నా ముందు నేలపై అడ్డంకులు ఉన్నాయేమో చూడండి",
            "ఈ దారిలో నడవగలనా చెప్పండి",
        ],
        "te-Latn": [
            "Na nadaka daarilo edaina addanga undo chudandi",
            "Nenu tadabade vastuvulu unnayemo cheppandi",
            "Mundunna daariki aatankam undo vivarinchandi",
            "Na mundu nelapai addankulu unnayemo chudandi",
            "Ee daarilo nadavagalana cheppandi",
        ],
    },
    "DOCUMENT_READER": {
        "en-US": [
            "Read the words printed on this page",
            "Tell me what this letter says",
            "Read the writing in front of me",
            "Speak the text from this paper",
            "Help me understand the printed page",
        ],
        "te-IN": [
            "ఈ పేజీపై ఉన్న అక్షరాలను చదవండి",
            "ఈ ఉత్తరంలో ఏముందో చెప్పండి",
            "నా ముందు ఉన్న రాతను చదవండి",
            "ఈ కాగితంలోని వచనాన్ని వినిపించండి",
            "ఈ ముద్రించిన పేజీని అర్థం చేసుకోవడంలో సహాయం చేయండి",
        ],
        "te-Latn": [
            "Ee pagepai unna aksharalanu chadavandi",
            "Ee uttaramlo emundo cheppandi",
            "Na mundu unna raathanu chadavandi",
            "Ee kaagithamloni vachananni vinipinchandi",
            "Ee mudrinchina page ni artham chesukovadaniki sahayam cheyandi",
        ],
    },
    "BILL_READER": {
        "en-US": [
            "Tell me the amount shown on this note",
            "Identify the value written on this money",
            "Read the total on this receipt",
            "What denomination is in my hand",
            "Explain the amount printed on this bill",
        ],
        "te-IN": [
            "ఈ నోటుపై ఉన్న విలువ ఎంత చెప్పండి",
            "ఈ డబ్బు విలువను గుర్తించండి",
            "ఈ రసీదుపై ఉన్న మొత్తాన్ని చదవండి",
            "నా చేతిలో ఉన్న నోటు విలువ ఏంటో చెప్పండి",
            "ఈ బిల్లుపై ముద్రించిన మొత్తాన్ని వివరించండి",
        ],
        "te-Latn": [
            "Ee notupai unna viluva ento cheppandi",
            "Ee dabbu viluvanu gurthinchandi",
            "Ee rasidupai unna mothanni chadavandi",
            "Na chethilo unna notu viluva ento cheppandi",
            "Ee billupai mudrinchina mothanni vivarinchandi",
        ],
    },
    "VOLUNTEER_REQUEST": {
        "en-US": [
            "I would like a person to assist me",
            "Find someone who can guide me",
            "Connect me with a real helper",
            "I need a human companion for this task",
            "Let me speak with a support person",
        ],
        "te-IN": [
            "నాకు సహాయం చేయగల వ్యక్తిని కలపండి",
            "నాకు దారి చూపగల వారిని కనుగొనండి",
            "నిజమైన సహాయకుడితో నన్ను కలపండి",
            "ఈ పనికి ఒక వ్యక్తి తోడు కావాలి",
            "సహాయక వ్యక్తితో మాట్లాడే అవకాశం ఇవ్వండి",
        ],
        "te-Latn": [
            "Naaku sahayam cheyagala vyakthini kalapandi",
            "Naaku daari chupagala vaarini kanugonandi",
            "Nijamaina sahayakuditho nannu kalapandi",
            "Ee paniki oka vyakthi thodu kaavali",
            "Sahayaka vyakthitho maatlade avakaasam ivvandi",
        ],
    },
    "REPORT_HAZARD": {
        "en-US": [
            "Record that this walkway is unsafe",
            "Send a note about the broken pavement",
            "Document the dangerous spot I found",
            "Mark this place as a safety problem",
            "Create a report about the blocked footpath",
        ],
        "te-IN": [
            "ఈ నడక దారి సురక్షితం కాదని నమోదు చేయండి",
            "పాడైన కాలిబాట గురించి సమాచారం పంపండి",
            "నేను చూసిన ప్రమాదకర ప్రాంతాన్ని నమోదు చేయండి",
            "ఈ ప్రదేశాన్ని భద్రతా సమస్యగా గుర్తించండి",
            "మూసుకుపోయిన కాలిబాటపై నివేదిక తయారు చేయండి",
        ],
        "te-Latn": [
            "Ee nadaka daari surakshitham kaadani namodu cheyandi",
            "Paadaina kaalibaata gurinchi samachaaram pampandi",
            "Nenu chusina pramadakara pradesanni namodu cheyandi",
            "Ee pradesanni bhadratha samasyaga gurthin chandi",
            "Moosukupoyina kaalibaata pai nivedika tayaru cheyandi",
        ],
    },
    "CURRENT_LOCATION": {
        "en-US": [
            "Tell me the place where I am standing",
            "Identify my present position",
            "Which location am I currently at",
            "Give me the name of this place",
            "Work out where I am right now",
        ],
        "te-IN": [
            "నేను నిలబడి ఉన్న ప్రదేశం చెప్పండి",
            "నా ప్రస్తుత స్థానాన్ని గుర్తించండి",
            "నేను ఇప్పుడు ఏ చోట ఉన్నాను",
            "ఈ ప్రదేశం పేరు నాకు చెప్పండి",
            "నేను ఎక్కడ ఉన్నానో కనుక్కోండి",
        ],
        "te-Latn": [
            "Nenu nilabadi unna pradesam cheppandi",
            "Na prasthutha sthaananni gurthin chandi",
            "Nenu ippudu ye chota unnanu",
            "Ee pradesam peru naaku cheppandi",
            "Nenu ekkada unnano kanukkondi",
        ],
    },
    "START_NAVIGATION": {
        "en-US": [
            "Plan a walking route to the nearest library",
            "Show me how to reach the bus station",
            "Guide my journey to the market",
            "Find a path from here to the clinic",
            "Help me travel to the railway entrance",
        ],
        "te-IN": [
            "దగ్గరలోని గ్రంథాలయానికి నడక మార్గం చూపండి",
            "బస్ స్టేషన్‌కు ఎలా చేరాలో చెప్పండి",
            "మార్కెట్‌కు వెళ్లే దారిలో నన్ను నడిపించండి",
            "ఇక్కడి నుంచి క్లినిక్‌కు మార్గం కనుగొనండి",
            "రైల్వే ప్రవేశద్వారం వరకు వెళ్లే దారి చూపండి",
        ],
        "te-Latn": [
            "Daggaraloni granthaalayaaniki nadaka margam chupandi",
            "Bus stationku ela cheraalo cheppandi",
            "Marketku velle daarilo nannu nadipinchandi",
            "Ikkadi nunchi clinic ku margam kanugonandi",
            "Railway pravesadwaram varaku velle daari chupandi",
        ],
    },
    "NAVIGATION": {
        "en-US": [
            "Keep me informed about route conditions",
            "Turn on walking route updates",
            "Follow nearby path notifications",
            "Check travel alerts as I move around",
            "Show updates for my walking journey",
        ],
        "te-IN": [
            "మార్గ పరిస్థితుల గురించి నాకు సమాచారం ఇవ్వండి",
            "నడక మార్గ నవీకరణలు ఆన్ చేయండి",
            "దగ్గరలోని దారి సూచనలను అనుసరించండి",
            "నేను వెళ్తున్నప్పుడు ప్రయాణ హెచ్చరికలు చూడండి",
            "నా నడక ప్రయాణానికి తాజా సమాచారం చూపండి",
        ],
        "te-Latn": [
            "Marga paristhithula gurinchi naaku samacharam ivvandi",
            "Nadaka marga naveekaranalu on cheyandi",
            "Daggaraloni daari suchanalanu anusarinchandi",
            "Nenu velthunnappudu prayana heccharikalu chudandi",
            "Na nadaka prayananiki taaja samacharam chupandi",
        ],
    },
    "STOP_NAVIGATION": {
        "en-US": [
            "End the route alert session",
            "Switch off location updates for now",
            "Stop tracking my walking route",
            "Close the ongoing path guidance",
            "Pause route notifications until later",
        ],
        "te-IN": [
            "మార్గ హెచ్చరికల సెషన్ ముగించండి",
            "ప్రస్తుతానికి స్థాన నవీకరణలు ఆపండి",
            "నా నడక మార్గాన్ని అనుసరించడం నిలిపివేయండి",
            "ఇప్పుడు జరుగుతున్న దారి సూచనను ముగించండి",
            "మార్గ సమాచారం కొంతసేపు నిలిపివేయండి",
        ],
        "te-Latn": [
            "Marga heccharikala session mugichandi",
            "Prasthuthaniki sthana naveekaranalu aapandi",
            "Na nadaka marganni anusarinchadam nilipiveyandi",
            "Ippudu jaruguthunna daari suchananu mugichandi",
            "Marga samacharam konthasepu nilipiveyandi",
        ],
    },
    "HAZARD_MAP": {
        "en-US": [
            "Show a map of nearby safety concerns",
            "Display reported dangers around this area",
            "Open the view of local walking risks",
            "Find a map with nearby problem spots",
            "Let me see hazards reported close by",
        ],
        "te-IN": [
            "దగ్గరలోని భద్రతా సమస్యల పటం చూపండి",
            "ఈ ప్రాంతంలో నమోదైన ప్రమాదాలు చూపండి",
            "స్థానిక నడక ప్రమాదాల దృశ్యాన్ని తెరవండి",
            "దగ్గరలోని సమస్యల పటాన్ని కనుగొనండి",
            "సమీపంలో నివేదించిన ప్రమాదాలు చూపండి",
        ],
        "te-Latn": [
            "Daggaraloni bhadratha samasyala patam chupandi",
            "Ee pradesamlo namodaina pramadaalu chupandi",
            "Sthaanika nadaka pramadaala drushyanni theravandi",
            "Daggaraloni samasyala patanni kanugonandi",
            "Sameepamlo nivedinchina pramadaalu chupandi",
        ],
    },
    "SOS": {
        "en-US": [
            "I need urgent emergency assistance",
            "Get immediate help because I am in danger",
            "Send an emergency alert for me",
            "I am unsafe and need urgent support",
            "Start the emergency help process",
        ],
        "te-IN": [
            "నాకు అత్యవసరంగా సహాయం కావాలి",
            "నేను ప్రమాదంలో ఉన్నాను వెంటనే సహాయం పొందండి",
            "నా తరఫున అత్యవసర హెచ్చరిక పంపండి",
            "నేను సురక్షితంగా లేను తక్షణ సహాయం కావాలి",
            "అత్యవసర సహాయ ప్రక్రియ ప్రారంభించండి",
        ],
        "te-Latn": [
            "Naaku athyavasaranga sahayam kaavali",
            "Nenu pramadamlo unnanu ventane sahayam pondandi",
            "Na tharafuna athyavasara heccharika pampandi",
            "Nenu surakshithanga lenu thakshana sahayam kaavali",
            "Athyavasara sahaya prakriya prarambhinchandi",
        ],
    },
    "DASHBOARD": {
        "en-US": [
            "Return me to the main BALA screen",
            "Take me back to the starting page",
            "Show the application home area",
            "Go to my personal overview",
            "Bring up the main workspace",
        ],
        "te-IN": [
            "నన్ను BALA ప్రధాన తెరపైకి తీసుకెళ్లండి",
            "ప్రారంభ పేజీకి నన్ను తిరిగి తీసుకెళ్లండి",
            "అప్లికేషన్ మొదటి భాగాన్ని చూపండి",
            "నా ప్రధాన వివరాల పేజీకి వెళ్లండి",
            "ముఖ్యమైన పని ప్రదేశాన్ని తెరవండి",
        ],
        "te-Latn": [
            "Nannu BALA pradhana terapayiki theesukellandi",
            "Prarambha pageki nannu thirigi theesukellandi",
            "Application modati bhaaganni chupandi",
            "Na pradhana vivarala pageki vellandi",
            "Mukhyamaina pani pradesanni theravandi",
        ],
    },
    "CALL_CONTACT": {
        "en-US": [
            "Place a voice call to someone I trust",
            "Open the people I can phone for support",
            "Help me reach a family member by phone",
            "Start a call with my chosen contact",
            "Let me contact someone from my saved people",
        ],
        "te-IN": [
            "నేను నమ్మే వ్యక్తికి వాయిస్ కాల్ చేయండి",
            "ఫోన్ ద్వారా సహాయం చేసే వ్యక్తులను తెరవండి",
            "కుటుంబ సభ్యుడిని ఫోన్‌లో సంప్రదించండి",
            "నేను ఎంచుకున్న పరిచయంతో కాల్ ప్రారంభించండి",
            "నా సేవ్ చేసిన వ్యక్తుల్లో ఒకరిని సంప్రదించండి",
        ],
        "te-Latn": [
            "Nenu namme vyakthiki voice call cheyandi",
            "Phone dwara sahayam chese vyakthulanu theravandi",
            "Kutumba sabhyudini phonelo sampradinchandi",
            "Nenu enchukunna parichayatho call prarambhinchandi",
            "Na save chesina vyakthullo okarini sampradinchandi",
        ],
    },
    "TRUSTED_CONTACTS": {
        "en-US": [
            "Show the people I have saved for support",
            "Open my list of important people",
            "Display my personal contact directory",
            "Bring up the people I can reach",
            "Find the list of people I trust",
        ],
        "te-IN": [
            "సహాయం కోసం నేను భద్రపరచిన వ్యక్తులను చూపండి",
            "నా ముఖ్యమైన వ్యక్తుల జాబితాను తెరవండి",
            "నా వ్యక్తిగత పరిచయాల పట్టిక చూపండి",
            "నేను సంప్రదించగల వ్యక్తుల వివరాలు తెరవండి",
            "నేను నమ్మే వారి జాబితాను కనుగొనండి",
        ],
        "te-Latn": [
            "Sahayam kosam nenu bhadraparichina vyakthulanu chupandi",
            "Na mukhyamaina vyakthula jaabitanu theravandi",
            "Na vyakthigatha parichayala pattika chupandi",
            "Nenu sampradinchagala vyakthula vivaralu theravandi",
            "Nenu namme vaari jaabitanu kanugonandi",
        ],
    },
    "NOTIFICATIONS": {
        "en-US": [
            "Tell me about the latest messages for me",
            "Show updates that I have not read",
            "Open my recent activity notices",
            "Check whether anything new arrived",
            "Display my latest account updates",
        ],
        "te-IN": [
            "నాకు వచ్చిన తాజా సందేశాల గురించి చెప్పండి",
            "నేను చదవని నవీకరణలు చూపండి",
            "నా ఇటీవలి కార్యాచరణ సూచనలు తెరవండి",
            "కొత్తగా ఏమైనా వచ్చాయో చూడండి",
            "నా ఖాతా తాజా నవీకరణలు చూపండి",
        ],
        "te-Latn": [
            "Naaku vachina taaja sandesala gurinchi cheppandi",
            "Nenu chadavani naveekaranalu chupandi",
            "Na iteevali kaaryacharana suchanalu theravandi",
            "Kothaga emaina vachayo chudandi",
            "Na khaatha taaja naveekaranalu chupandi",
        ],
    },
    "SETTINGS": {
        "en-US": [
            "Adjust the way this application works",
            "Change my accessibility preferences",
            "Open the controls for personal options",
            "Let me customize my experience",
            "Show the choices for how BALA behaves",
        ],
        "te-IN": [
            "ఈ అప్లికేషన్ పనిచేసే విధానాన్ని మార్చండి",
            "నా అందుబాటు ప్రాధాన్యతలను మార్చండి",
            "వ్యక్తిగత ఎంపికల నియంత్రణలు తెరవండి",
            "నా అనుభవాన్ని అనుకూలంగా మార్చుకోనివ్వండి",
            "BALA ఎలా పనిచేయాలో ఎంపికలు చూపండి",
        ],
        "te-Latn": [
            "Ee application panichese vidhaananni marchandi",
            "Na andubaatu praadhanyathalanu marchandi",
            "Vyakthigatha empikala niyantranalu theravandi",
            "Na anubhavaanni anukoolanga marchukonivvandi",
            "BALA ela panicheyalo empikalu chupandi",
        ],
    },
    "KNOWLEDGE_LOOKUP": {
        "en-US": [
            "Explain what a solar eclipse means",
            "Give me useful facts about the red panda",
            "Teach me about how bridges are built",
            "Tell me the meaning of photosynthesis",
            "What should I know about the planet Mars",
        ],
        "te-IN": [
            "సూర్యగ్రహణం అంటే ఏమిటో వివరించండి",
            "ఎర్ర పాండా గురించి ఉపయోగకరమైన విషయాలు చెప్పండి",
            "వంతెనలు ఎలా నిర్మిస్తారో నేర్పండి",
            "కిరణజన్య సంయోగక్రియ అర్థం చెప్పండి",
            "అంగారక గ్రహం గురించి తెలుసుకోవాల్సిన విషయాలు చెప్పండి",
        ],
        "te-Latn": [
            "Suryagrahanam ante emito vivarinchandi",
            "Erra panda gurinchi upayogakaramaina vishayalu cheppandi",
            "Vantenalu ela nirmistharo nerpandi",
            "Kiranajanya samyoga kriya artham cheppandi",
            "Angaaraka graham gurinchi thelusukovalsina vishayalu cheppandi",
        ],
    },
    "ADMIN_DASHBOARD": {
        "en-US": [
            "Open the moderation workspace for staff",
            "Show the tools used by an administrator",
            "Take me to the platform management area",
            "Display the screen for reviewing volunteers",
            "Bring up the operations control panel",
        ],
        "te-IN": [
            "సిబ్బంది కోసం పర్యవేక్షణ పని ప్రదేశాన్ని తెరవండి",
            "నిర్వాహకుడు ఉపయోగించే సాధనాలు చూపండి",
            "వేదిక నిర్వహణ ప్రాంతానికి నన్ను తీసుకెళ్లండి",
            "వాలంటీర్లను పరిశీలించే తెర చూపండి",
            "కార్యాచరణ నియంత్రణ ప్యానెల్ తెరవండి",
        ],
        "te-Latn": [
            "Sibbandi kosam paryavekshana pani pradesanni theravandi",
            "Nirvahakudu upayoginche saadhanalu chupandi",
            "Vedika nirvahaka praanthaaniki nannu theesukellandi",
            "Volunteersni parisheelinche tera chupandi",
            "Kaaryacharana niyantrana panel theravandi",
        ],
    },
    "STOP": {
        "en-US": [
            "Pause listening to my voice",
            "Stop accepting my spoken commands",
            "Turn off voice command detection",
            "Cease listening until I wake you",
            "Make the voice assistant inactive",
        ],
        "te-IN": [
            "నా మాటలు వినడం కొంతసేపు ఆపండి",
            "నేను చెప్పే ఆదేశాలను స్వీకరించడం నిలిపివేయండి",
            "వాయిస్ ఆదేశాల గుర్తింపును ఆపండి",
            "నేను మళ్లీ పిలిచే వరకు వినడం ఆపండి",
            "వాయిస్ సహాయకాన్ని తాత్కాలికంగా నిలిపివేయండి",
        ],
        "te-Latn": [
            "Na maatalu vinadam konthasepu aapandi",
            "Nenu cheppe aadesalanu sweekarinchadam nilipiveyandi",
            "Voice aadesala gurthimpunu aapandi",
            "Nenu malli piliche varaku vinadam aapandi",
            "Voice sahayakanni thaathkaalikanga nilipiveyandi",
        ],
    },
    "HELP": {
        "en-US": [
            "List the things you are capable of doing",
            "Explain the ways I can use this assistant",
            "Give me examples of commands you understand",
            "Show me how to ask for different services",
            "Teach me what features are available here",
        ],
        "te-IN": [
            "మీరు చేయగలిగే పనుల జాబితా చెప్పండి",
            "ఈ సహాయకాన్ని ఎలా ఉపయోగించాలో వివరించండి",
            "మీకు అర్థమయ్యే ఆదేశాల ఉదాహరణలు ఇవ్వండి",
            "వేర్వేరు సేవలు ఎలా అడగాలో చూపండి",
            "ఇక్కడ అందుబాటులో ఉన్న లక్షణాలు నేర్పండి",
        ],
        "te-Latn": [
            "Meeru cheyagalige panula jaabitha cheppandi",
            "Ee sahayakanni ela upayoginchalo vivarinchandi",
            "Meeku arthamayye aadesala udaharanalu ivvandi",
            "Veruveru sevalu ela adagalo chupandi",
            "Ikkada andubaatulo unna lakshanalu nerpandi",
        ],
    },
}

EXTRA_INTENT_PHRASES = {
    "SCENE_DESCRIPTION": {
        "en-US": [
            "Describe the layout of this room",
            "Explain what I am facing",
            "Tell me about the nearby objects",
            "Give a short verbal overview of this place",
            "Summarize the visible surroundings",
        ],
        "te-IN": [
            "ఈ గది అమరికను వివరించండి",
            "నా ఎదురుగా ఏముందో చెప్పండి",
            "దగ్గరలోని వస్తువుల గురించి చెప్పండి",
            "ఈ ప్రదేశం గురించి చిన్న వివరణ ఇవ్వండి",
            "కనిపిస్తున్న పరిసరాలను సంగ్రహంగా చెప్పండి",
        ],
        "te-Latn": [
            "Ee gadi amarikanu vivarinchandi",
            "Na eduruga emundo cheppandi",
            "Daggaraloni vasthuvula gurinchi cheppandi",
            "Ee pradesam gurinchi chinna vivarana ivvandi",
            "Kanipisthunna parisaraalanu sangrahamga cheppandi",
        ],
    },
    "AI_LIVE_GUIDE": {
        "en-US": [
            "Keep describing the walkway through the camera",
            "Run a live visual companion while I move",
            "Use the camera to tell me what is coming",
            "Provide spoken scene updates as I walk",
            "Begin ongoing descriptions while I travel",
        ],
        "te-IN": [
            "కెమెరాతో నడక దారిని వివరిస్తూ ఉండండి",
            "నేను కదులుతున్నప్పుడు లైవ్ దృశ్య తోడుగా ఉండండి",
            "ముందు ఏమి వస్తుందో కెమెరాతో చెప్పండి",
            "నేను నడిచేటప్పుడు దృశ్య సూచనలు వినిపించండి",
            "నేను వెళ్తున్నంతసేపు వివరణలు కొనసాగించండి",
        ],
        "te-Latn": [
            "Kameratho nadaka daarini vivaristhu undandi",
            "Nenu kaduluthunnappudu live drushya thoduga undandi",
            "Mundu em vasthundo kameratho cheppandi",
            "Nenu nadichetappudu drushya suchanalu vinipinchandi",
            "Nenu velthunnanthasepu vivaranalu konasaginchandi",
        ],
    },
    "OBSTACLE_DETECTION": {
        "en-US": [
            "Warn me about objects across the floor",
            "Check the walkway for something in the way",
            "Tell me if there is a barrier near my feet",
            "Find anything that could stop me from walking",
            "Look ahead for something blocking the passage",
        ],
        "te-IN": [
            "నేలపై అడ్డంగా ఉన్న వస్తువుల గురించి హెచ్చరించండి",
            "నడక దారిలో ఏదైనా ఉందో చూడండి",
            "నా కాళ్ల దగ్గర అడ్డంకి ఉందో చెప్పండి",
            "నేను నడవకుండా ఆపే వస్తువులు కనుగొనండి",
            "దారిని మూసే వస్తువు ముందుందేమో చూడండి",
        ],
        "te-Latn": [
            "Nelapai addanga unna vasthuvula gurinchi heccharinchandi",
            "Nadaka daarilo edaina undo chudandi",
            "Na kaalla daggara addanki undo cheppandi",
            "Nenu nadavakunda aape vasthuvulu kanugonandi",
            "Daarini moose vasthuvu mundundemo chudandi",
        ],
    },
    "DOCUMENT_READER": {
        "en-US": [
            "Speak the contents of this printed notice",
            "Read the label in front of me",
            "Tell me the message written on this sheet",
            "Convert the print on this card into speech",
            "Read the details from this form",
        ],
        "te-IN": [
            "ఈ ముద్రించిన ప్రకటనలోని విషయాలు వినిపించండి",
            "నా ముందు ఉన్న లేబుల్ చదవండి",
            "ఈ కాగితంపై రాసిన సందేశం చెప్పండి",
            "ఈ కార్డుపై అక్షరాలను మాటలుగా వినిపించండి",
            "ఈ ఫారంలోని వివరాలు చదవండి",
        ],
        "te-Latn": [
            "Ee mudrinchina prakatana loni vishayalu vinipinchandi",
            "Na mundu unna label chadavandi",
            "Ee kaagithampai raasina sandesam cheppandi",
            "Ee cardupai aksharalanu maataluga vinipinchandi",
            "Ee form loni vivaralu chadavandi",
        ],
    },
    "BILL_READER": {
        "en-US": [
            "Check how much cash I am holding",
            "Tell me the number on this banknote",
            "Read the price on this payment slip",
            "Find the amount printed on the invoice",
            "Say what value this currency has",
        ],
        "te-IN": [
            "నా చేతిలో ఉన్న నగదు విలువ ఎంత చూడండి",
            "ఈ నోటుపై ఉన్న సంఖ్య చెప్పండి",
            "ఈ చెల్లింపు రసీదుపై ధర చదవండి",
            "ఇన్వాయిస్‌పై ముద్రించిన మొత్తాన్ని కనుగొనండి",
            "ఈ కరెన్సీ విలువ ఏమిటో చెప్పండి",
        ],
        "te-Latn": [
            "Na chethilo unna nagadu viluva ento chudandi",
            "Ee notupai unna sankhya cheppandi",
            "Ee chellimpu rasidupai dhara chadavandi",
            "Invoicepai mudrinchina mothanni kanugonandi",
            "Ee currency viluva emito cheppandi",
        ],
    },
    "VOLUNTEER_REQUEST": {
        "en-US": [
            "Find a person who can look at this with me",
            "Let me ask a human guide for help",
            "Connect me to someone available to assist",
            "I want a person to help me understand this",
            "Could a volunteer talk me through this",
        ],
        "te-IN": [
            "నాతో కలిసి ఇది చూడగల వ్యక్తిని కనుగొనండి",
            "సహాయం కోసం మానవ గైడ్‌ను అడిగేలా చేయండి",
            "సహాయం చేయడానికి అందుబాటులో ఉన్న వారిని కలపండి",
            "దీన్ని అర్థం చేసుకోవడానికి ఒక వ్యక్తి కావాలి",
            "వాలంటీర్ దీనిని నాకు వివరించగలరా",
        ],
        "te-Latn": [
            "Naatho kalisi idi chudagala vyakthini kanugonandi",
            "Sahayam kosam maanava guide ni adigela cheyandi",
            "Sahayam cheyadaniki andubaatulo unna vaarini kalapandi",
            "Dinni artham chesukovadaniki oka vyakthi kaavali",
            "Volunteer dinni naaku vivarinchagalara",
        ],
    },
    "REPORT_HAZARD": {
        "en-US": [
            "Add this unsafe crossing to the reports",
            "Log a problem with the pavement here",
            "Submit a notice about this dangerous area",
            "Save a record of the damaged walkway",
            "Mark this obstacle for the community",
        ],
        "te-IN": [
            "ఈ ప్రమాదకరమైన దాటే చోటును నివేదికల్లో చేర్చండి",
            "ఇక్కడి కాలిబాట సమస్యను నమోదు చేయండి",
            "ఈ ప్రమాదకర ప్రాంతం గురించి సమాచారం పంపండి",
            "దెబ్బతిన్న నడక దారి వివరాలు భద్రపరచండి",
            "ఈ అడ్డంకిని సమాజం కోసం గుర్తించండి",
        ],
        "te-Latn": [
            "Ee pramadakaramaina daate chotunu nivedikallo cherchandi",
            "Ikkadi kaalibaata samasyanu namodu cheyandi",
            "Ee pramadakara pradesam gurinchi samacharam pampandi",
            "Debbathinna nadaka daari vivaralu bhadraparachandi",
            "Ee addankini samajam kosam gurthin chandi",
        ],
    },
    "CURRENT_LOCATION": {
        "en-US": [
            "Name the area that I am in",
            "Tell me my current whereabouts",
            "Figure out my position on the map",
            "Describe the place I have arrived at",
            "Locate me and say where I am",
        ],
        "te-IN": [
            "నేను ఉన్న ప్రాంతం పేరు చెప్పండి",
            "నా ప్రస్తుత ఉన్నచోటు వివరించండి",
            "పటంలో నా స్థానాన్ని కనుగొనండి",
            "నేను చేరుకున్న ప్రదేశం గురించి చెప్పండి",
            "నా స్థానం గుర్తించి ఎక్కడున్నానో చెప్పండి",
        ],
        "te-Latn": [
            "Nenu unna praantham peru cheppandi",
            "Na prasthutha unnachotu vivarinchandi",
            "Patamlo na sthaananni kanugonandi",
            "Nenu cherukunna pradesam gurinchi cheppandi",
            "Na sthaanam gurthinchi ekkadunnano cheppandi",
        ],
    },
    "START_NAVIGATION": {
        "en-US": [
            "Find a route from my location to the pharmacy",
            "Show the way to the nearest train platform",
            "Take me along a path to the post office",
            "Work out how I can reach the park entrance",
            "Give me a walking route to the main gate",
        ],
        "te-IN": [
            "నా స్థానం నుంచి మందుల దుకాణానికి దారి కనుగొనండి",
            "దగ్గరలోని రైలు ప్లాట్‌ఫారమ్‌కు మార్గం చూపండి",
            "పోస్ట్ ఆఫీసుకు వెళ్లే దారిలో నన్ను తీసుకెళ్లండి",
            "పార్కు ప్రవేశద్వారం ఎలా చేరాలో కనుగొనండి",
            "ప్రధాన గేటు వరకు నడక మార్గం ఇవ్వండి",
        ],
        "te-Latn": [
            "Na sthaanam nunchi mandula dukananiki daari kanugonandi",
            "Daggaraloni railu platformku margam chupandi",
            "Post officeku velle daarilo nannu theesukellandi",
            "Parku pravesadwaram ela cheraalo kanugonandi",
            "Pradhana gate varaku nadaka margam ivvandi",
        ],
    },
    "NAVIGATION": {
        "en-US": [
            "Keep checking for updates along my route",
            "Show live information about my journey",
            "Follow the route and tell me about alerts",
            "Enable travel notifications while I walk",
            "Monitor local warnings during my trip",
        ],
        "te-IN": [
            "నా మార్గంలో వచ్చే నవీకరణలు చూస్తూ ఉండండి",
            "నా ప్రయాణం గురించి ప్రత్యక్ష సమాచారం చూపండి",
            "దారిని అనుసరిస్తూ హెచ్చరికలు చెప్పండి",
            "నేను నడిచేటప్పుడు ప్రయాణ సూచనలు ప్రారంభించండి",
            "నా ప్రయాణంలో స్థానిక హెచ్చరికలు గమనించండి",
        ],
        "te-Latn": [
            "Na margamlo vache naveekaranalu chusthu undandi",
            "Na prayanam gurinchi prathyaksha samacharam chupandi",
            "Daarini anusaristhu heccharikalu cheppandi",
            "Nenu nadichetappudu prayana suchanalu prarambhinchandi",
            "Na prayanamlo sthaanika heccharikalu gamaninchandi",
        ],
    },
    "STOP_NAVIGATION": {
        "en-US": [
            "Disable the route reminders I started",
            "Stop sharing location for route alerts",
            "Turn off ongoing travel notifications",
            "Finish the current walking guidance session",
            "Close location monitoring for this trip",
        ],
        "te-IN": [
            "నేను ప్రారంభించిన మార్గ గుర్తింపులను నిలిపివేయండి",
            "దారి హెచ్చరికల కోసం స్థానాన్ని పంచడం ఆపండి",
            "ప్రయాణ సూచనలను ఇప్పుడు ఆపివేయండి",
            "ప్రస్తుత నడక మార్గదర్శక సెషన్ ముగించండి",
            "ఈ ప్రయాణానికి స్థాన పర్యవేక్షణ మూసివేయండి",
        ],
        "te-Latn": [
            "Nenu prarambhinchina marga gurthimpulanu nilipiveyandi",
            "Daari heccharikala kosam sthaananni panchadam aapandi",
            "Prayana suchanalanu ippudu aapiveyandi",
            "Prasthutha nadaka margadarsaka session mugichandi",
            "Ee prayananiki sthana paryavekshananu moosiveyandi",
        ],
    },
    "HAZARD_MAP": {
        "en-US": [
            "Locate a map showing unsafe walking places",
            "Display nearby reports about damaged paths",
            "Show a visual guide to local hazards",
            "Open the map of reported street problems",
            "Let me browse risks people reported nearby",
        ],
        "te-IN": [
            "సురక్షితం కాని నడక ప్రదేశాల పటం కనుగొనండి",
            "దెబ్బతిన్న దారుల దగ్గరి నివేదికలు చూపండి",
            "స్థానిక ప్రమాదాల దృశ్య మార్గదర్శిని చూపండి",
            "నమోదైన వీధి సమస్యల పటం తెరవండి",
            "చుట్టుపక్కల నివేదించిన ప్రమాదాలు చూడనివ్వండి",
        ],
        "te-Latn": [
            "Surakshitham kaani nadaka pradesala patam kanugonandi",
            "Debbathinna daarula daggari nivedikalu chupandi",
            "Sthaanika pramadaala drushya margadarsini chupandi",
            "Namodaina veedhi samasyala patam theravandi",
            "Chuttu pakkala nivedinchina pramadaalu chudanivvandi",
        ],
    },
    "SOS": {
        "en-US": [
            "Alert my emergency contacts that I need help",
            "I feel unsafe and want urgent assistance",
            "Start a request for immediate emergency support",
            "Notify someone that I may be in danger",
            "Get urgent help for a dangerous situation",
        ],
        "te-IN": [
            "నాకు సహాయం కావాలని అత్యవసర పరిచయాలకు తెలియజేయండి",
            "నాకు సురక్షితంగా లేదు తక్షణ సహాయం కావాలి",
            "వెంటనే అత్యవసర సహాయం కోసం అభ్యర్థన ప్రారంభించండి",
            "నేను ప్రమాదంలో ఉండవచ్చని ఎవరికైనా తెలియజేయండి",
            "ప్రమాదకర పరిస్థితికి అత్యవసర సహాయం పొందండి",
        ],
        "te-Latn": [
            "Naaku sahayam kaavalani athyavasara parichayalaku theliyajeyandi",
            "Naaku surakshithanga ledu thakshana sahayam kaavali",
            "Ventane athyavasara sahayam kosam abhyarthana prarambhinchandi",
            "Nenu pramadamlo undavachani evarikaina theliyajeyandi",
            "Pramadakara paristhithiki athyavasara sahayam pondandi",
        ],
    },
    "DASHBOARD": {
        "en-US": [
            "Take me to the overview page",
            "Show me the main page for my account",
            "Return to the first screen of the app",
            "Open the home workspace again",
            "Go back to my main BALA area",
        ],
        "te-IN": [
            "వివరాల ప్రధాన పేజీకి నన్ను తీసుకెళ్లండి",
            "నా ఖాతా మొదటి పేజీ చూపండి",
            "యాప్ ప్రారంభ తెరకు తిరిగి వెళ్లండి",
            "హోమ్ పని ప్రదేశాన్ని మళ్లీ తెరవండి",
            "నా ప్రధాన BALA భాగానికి తిరిగి వెళ్లండి",
        ],
        "te-Latn": [
            "Vivaraala pradhana pageki nannu theesukellandi",
            "Na khaatha modati page chupandi",
            "App prarambha teraku thirigi vellandi",
            "Home pani pradesanni malli theravandi",
            "Na pradhana BALA bhaagaaniki thirigi vellandi",
        ],
    },
    "CALL_CONTACT": {
        "en-US": [
            "Open the calling option for my family",
            "Help me phone a person in my address list",
            "I want to make a call to a saved person",
            "Reach someone from my personal contact list",
            "Let me call one of my trusted people",
        ],
        "te-IN": [
            "నా కుటుంబానికి కాల్ చేసే ఎంపిక తెరవండి",
            "నా పరిచయాల జాబితాలోని వ్యక్తికి ఫోన్ చేయండి",
            "నేను సేవ్ చేసిన వ్యక్తికి కాల్ చేయాలి",
            "నా వ్యక్తిగత పరిచయాల్లో ఒకరిని సంప్రదించండి",
            "నేను నమ్మే వారిలో ఒకరికి కాల్ చేయనివ్వండి",
        ],
        "te-Latn": [
            "Na kutumbaniki call chese empika theravandi",
            "Na parichayala jaabiloni vyakthiki phone cheyandi",
            "Nenu save chesina vyakthiki call cheyaali",
            "Na vyakthigatha parichayallo okarini sampradinchandi",
            "Nenu namme vaarilo okariki call cheyanivvandi",
        ],
    },
    "TRUSTED_CONTACTS": {
        "en-US": [
            "Open my saved list of support people",
            "Show the directory of my close contacts",
            "Find my personal phone book",
            "Display my list of people to reach",
            "Bring up the contacts I added earlier",
        ],
        "te-IN": [
            "నేను భద్రపరచిన సహాయకుల జాబితా తెరవండి",
            "నా దగ్గరి పరిచయాల పట్టిక చూపండి",
            "నా వ్యక్తిగత ఫోన్ పుస్తకం కనుగొనండి",
            "నేను సంప్రదించాల్సిన వారి జాబితా చూపండి",
            "నేను ముందుగా చేర్చిన పరిచయాలు తెరవండి",
        ],
        "te-Latn": [
            "Nenu bhadraparichina sahayakula jaabitha theravandi",
            "Na daggari parichayala pattika chupandi",
            "Na vyakthigatha phone pusthakam kanugonandi",
            "Nenu sampradinchaalsina vaari jaabitha chupandi",
            "Nenu munduga cherchhina parichayalu theravandi",
        ],
    },
    "NOTIFICATIONS": {
        "en-US": [
            "Check my inbox for new updates",
            "Tell me if I have any recent notices",
            "Show the latest alerts on my account",
            "Read out new activity from the app",
            "Open the page with my recent messages",
        ],
        "te-IN": [
            "కొత్త నవీకరణల కోసం నా ఇన్‌బాక్స్ చూడండి",
            "నాకు ఇటీవలి ప్రకటనలు ఏమైనా ఉన్నాయో చెప్పండి",
            "నా ఖాతాలోని తాజా హెచ్చరికలు చూపండి",
            "యాప్‌లోని కొత్త కార్యకలాపాలు చదివి వినిపించండి",
            "నా తాజా సందేశాల పేజీ తెరవండి",
        ],
        "te-Latn": [
            "Kotha naveekaranala kosam na inbox chudandi",
            "Naaku iteevali prakatanaalu emaina unnayo cheppandi",
            "Na khaathaloni taaja heccharikalu chupandi",
            "App loni kotha kaaryakalaapalu chadivi vinipinchandi",
            "Na taaja sandesala page theravandi",
        ],
    },
    "SETTINGS": {
        "en-US": [
            "Open the page where I can change options",
            "Let me set up the app to suit me",
            "Show controls for my preferred experience",
            "Change how BALA responds to me",
            "Adjust the application configuration",
        ],
        "te-IN": [
            "ఎంపికలు మార్చుకునే పేజీ తెరవండి",
            "నాకు అనుకూలంగా యాప్ ఏర్పాటు చేసుకునేలా చేయండి",
            "నా ఇష్టమైన అనుభవానికి నియంత్రణలు చూపండి",
            "BALA నాకు స్పందించే విధానం మార్చండి",
            "అప్లికేషన్ అమరికలను సర్దుబాటు చేయండి",
        ],
        "te-Latn": [
            "Empikalu marchukune page theravandi",
            "Naaku anukoolanga app erpaatu chesukune la cheyandi",
            "Na ishtamaina anubhavaniki niyantranalu chupandi",
            "BALA naaku spandinche vidhaanam marchandi",
            "Application amrikalanu sardubaatu cheyandi",
        ],
    },
    "KNOWLEDGE_LOOKUP": {
        "en-US": [
            "Share a few facts about coral reefs",
            "What is the purpose of a telescope",
            "Teach me how a rainbow is formed",
            "Give me information about ancient Rome",
            "Explain why leaves change color",
        ],
        "te-IN": [
            "పగడపు దిబ్బల గురించి కొన్ని విషయాలు చెప్పండి",
            "టెలిస్కోప్ ఉపయోగం ఏమిటో చెప్పండి",
            "ఇంద్రధనస్సు ఎలా ఏర్పడుతుందో నేర్పండి",
            "ప్రాచీన రోమ్ గురించి సమాచారం ఇవ్వండి",
            "ఆకుల రంగు ఎందుకు మారుతుందో వివరించండి",
        ],
        "te-Latn": [
            "Pagadapu dibbala gurinchi konni vishayalu cheppandi",
            "Telescope upayogam emito cheppandi",
            "Indradhanassu ela erpaduthundo nerpandi",
            "Prachina Rome gurinchi samacharam ivvandi",
            "Aakula rangu enduku maaruthundo vivarinchandi",
        ],
    },
    "ADMIN_DASHBOARD": {
        "en-US": [
            "Open the staff review console",
            "Show administrative controls for this service",
            "Take me to the volunteer verification area",
            "Display the management tools for BALA",
            "Bring up the platform oversight page",
        ],
        "te-IN": [
            "సిబ్బంది సమీక్ష కన్సోల్ తెరవండి",
            "ఈ సేవకు నిర్వాహక నియంత్రణలు చూపండి",
            "వాలంటీర్ ధృవీకరణ ప్రాంతానికి తీసుకెళ్లండి",
            "BALA నిర్వహణ సాధనాలు చూపండి",
            "వేదిక పర్యవేక్షణ పేజీ తెరవండి",
        ],
        "te-Latn": [
            "Sibbandi sameeksha console theravandi",
            "Ee sevaku nirvahaka niyantranalu chupandi",
            "Volunteer dhruveekarana praanthaaniki theesukellandi",
            "BALA nirvahaka saadhanalu chupandi",
            "Vedika paryavekshana page theravandi",
        ],
    },
    "STOP": {
        "en-US": [
            "Disable voice input for a while",
            "Do not listen to me anymore",
            "Pause the voice control feature",
            "Make BALA stop hearing commands",
            "Wait silently until I activate you again",
        ],
        "te-IN": [
            "కొంతసేపు వాయిస్ ఇన్‌పుట్ నిలిపివేయండి",
            "ఇకపై నా మాటలు వినవద్దు",
            "వాయిస్ నియంత్రణ లక్షణాన్ని ఆపండి",
            "ఆదేశాలు వినడం BALA ఆపాలి",
            "నేను మళ్లీ ప్రారంభించే వరకు నిశ్శబ్దంగా ఉండండి",
        ],
        "te-Latn": [
            "Konthasepu voice input nilipiveyandi",
            "Ikapai na maatalu vinavaddhu",
            "Voice niyantrana lakshananni aapandi",
            "Aadesalu vinadam BALA aapaali",
            "Nenu malli prarambhinche varaku nisshabdhanga undandi",
        ],
    },
    "HELP": {
        "en-US": [
            "Show a guide to using BALA",
            "What can I ask this voice tool to do",
            "Give me a tour of the available actions",
            "Explain how to control this application",
            "List examples of requests that work here",
        ],
        "te-IN": [
            "BALA ఉపయోగించే విధానం చూపండి",
            "ఈ వాయిస్ సాధనాన్ని ఏ పనులు అడగవచ్చు",
            "అందుబాటులో ఉన్న చర్యల గురించి వివరించండి",
            "ఈ అప్లికేషన్‌ను ఎలా నియంత్రించాలో చెప్పండి",
            "ఇక్కడ పనిచేసే అభ్యర్థనల ఉదాహరణలు ఇవ్వండి",
        ],
        "te-Latn": [
            "BALA upayoginche vidhaanam chupandi",
            "Ee voice saadhananni ye panulu adagavachchu",
            "Andubaatulo unna charyala gurinchi vivarinchandi",
            "Ee application ni ela niyantrinchalo cheppandi",
            "Ikkada panichese abhyarthanala udaharanalu ivvandi",
        ],
    },
}

EN_VARIANTS = (
    lambda phrase: phrase,
    lambda phrase: f"BALA, {phrase[0].lower()}{phrase[1:]}",
    lambda phrase: f"Please {phrase[0].lower()}{phrase[1:]}",
    lambda phrase: f"Could you {phrase[0].lower()}{phrase[1:]}",
    lambda phrase: f"Can you {phrase[0].lower()}{phrase[1:]}",
    lambda phrase: f"I would like you to {phrase[0].lower()}{phrase[1:]}",
    lambda phrase: f"Would you {phrase[0].lower()}{phrase[1:]}",
)
TE_VARIANTS = (
    lambda phrase: phrase,
    lambda phrase: f"బాలా, {phrase}",
    lambda phrase: f"దయచేసి {phrase}",
    lambda phrase: f"బాలా, దయచేసి {phrase}",
    lambda phrase: f"దయచేసి బాలా {phrase}",
    lambda phrase: f"ఇప్పుడు {phrase}",
    lambda phrase: f"బాలా ఇప్పుడు {phrase}",
)
TE_LATN_VARIANTS = (
    lambda phrase: phrase,
    lambda phrase: f"Bala, {phrase}",
    lambda phrase: f"Dayachesi {phrase}",
    lambda phrase: f"Bala, dayachesi {phrase}",
    lambda phrase: f"Dayachesi Bala {phrase}",
    lambda phrase: f"Ippudu {phrase}",
    lambda phrase: f"Bala ippudu {phrase}",
)
VARIANTS = {
    "en-US": EN_VARIANTS,
    "te-IN": TE_VARIANTS,
    "te-Latn": TE_LATN_VARIANTS,
}
PER_INTENT_LANGUAGE_COUNTS = {"en-US": 70, "te-IN": 70, "te-Latn": 70}
UNKNOWN_LANGUAGE_COUNTS = {"en-US": 70, "te-IN": 70, "hi-IN": 70}

UNKNOWN_BLOCKLIST = re.compile(
    r"\b(?:bala|camera|photo|picture|scene|surroundings|obstacle|path|route|"
    r"navigate|navigation|direction|location|volunteer|hazard|pothole|sidewalk|"
    r"report|sos|emergency|currency|money|banknote|invoice|receipt|document|"
    r"read|text|letter|book|map|notification|alert|settings|dashboard|contact|"
    r"call|phone|dial|administrator|moderator|knowledge|library|help|home|"
    r"voice command|voice assistant|tell me about|what is|who is|explain|"
    r"define|identify|facts about|information about|learn about)\b"
    r"|వాలంటీర్|సహాయం|పరిసరాలు|చుట్టూ|వివరించు|అడ్డంకి|చదవు|పత్రం|డబ్బు|నోటు|బిల్లు|"
    r"మ్యాప్|ప్రమాదం|గుంత|నివేదించు|ఎక్కడ|నా స్థానం|నావిగేషన్|నోటిఫికేషన్లు|"
    r"సెట్టింగులు|హోమ్|అత్యవసర|పరిచయాలు|బాలా|ఆపు|ఆపండి"
    r"|स्वयंसेवक|मदद|आसपास|बाधा|पढ़ें|दस्तावेज़|पैसे|नोट|बिल|नक्शा|खतरे|"
    r"रिपोर्ट|कहाँ|मेरी जगह|नेविगेशन|सूचनाएं|सेटिंग्स|होम|आपातकालीन|संपर्क|बाला|रोकें",
    re.IGNORECASE,
)
UNKNOWN_VALIDATOR = """
import fs from 'node:fs';
import { findVoiceIntent } from './frontend/src/services/voiceCommands.js';
const candidates = JSON.parse(fs.readFileSync(0, 'utf8'));
const unknown = candidates.filter(({ text }) => findVoiceIntent(text) === 'UNKNOWN');
process.stdout.write(JSON.stringify(unknown));
"""


def build_intent_examples() -> list[dict[str, str]]:
    examples = []
    rng = random.Random(RANDOM_SEED)
    if set(EXTRA_INTENT_PHRASES) != set(INTENT_PHRASES):
        raise ValueError("Every intent must have a matching set of extra seed phrases.")
    for intent, language_phrases in INTENT_PHRASES.items():
        if set(language_phrases) != set(VARIANTS) or set(EXTRA_INTENT_PHRASES[intent]) != set(VARIANTS):
            raise ValueError(f"{intent} must have English, Telugu, and transliterated Telugu examples.")
        for language, phrases in language_phrases.items():
            all_phrases = phrases + EXTRA_INTENT_PHRASES[intent][language]
            if len(all_phrases) != 10 or len(set(all_phrases)) != len(all_phrases):
                raise ValueError(f"{intent}/{language} must define ten distinct seed phrases.")
            candidates = [
                variant(phrase).strip()
                for phrase in all_phrases
                for variant in VARIANTS[language]
            ]
            rng.shuffle(candidates)
            for text in candidates[:PER_INTENT_LANGUAGE_COUNTS[language]]:
                examples.append({"text": text, "intent": intent, "language": language})
    return examples


def is_unknown_candidate(text: str) -> bool:
    normalized = " ".join(text.split())
    return 3 <= len(normalized) <= 180 and UNKNOWN_BLOCKLIST.search(normalized) is None


def massive_unknowns(archive_path: Path) -> list[dict[str, str]]:
    candidates: dict[str, list[str]] = {language: [] for language in UNKNOWN_LANGUAGE_COUNTS}
    seen: set[tuple[str, str]] = set()
    with tarfile.open(archive_path, mode="r:gz") as archive:
        for language in UNKNOWN_LANGUAGE_COUNTS:
            member = archive.extractfile(f"1.1/data/{language}.jsonl")
            if member is None:
                raise FileNotFoundError(f"Dataset archive has no {language} data file.")
            for line in member:
                row = json.loads(line)
                text = row.get("utt", "").strip()
                key = (language, text.casefold())
                if key in seen or not is_unknown_candidate(text):
                    continue
                seen.add(key)
                candidates[language].append(" ".join(text.split()))
    candidate_rows = [
        {"language": language, "text": text}
        for language, texts in candidates.items()
        for text in texts
    ]
    validation = subprocess.run(
        ["node", "--input-type=module", "-e", UNKNOWN_VALIDATOR],
        cwd=ROOT,
        input=json.dumps(candidate_rows, ensure_ascii=False),
        capture_output=True,
        check=True,
        text=True,
        encoding="utf-8",
    )
    filtered_rows = json.loads(validation.stdout)
    candidates = {language: [] for language in UNKNOWN_LANGUAGE_COUNTS}
    for row in filtered_rows:
        candidates[row["language"]].append(row["text"])
    rng = random.Random(RANDOM_SEED)
    result = []
    for language, count in UNKNOWN_LANGUAGE_COUNTS.items():
        rng.shuffle(candidates[language])
        if len(candidates[language]) < count:
            raise ValueError(
                f"Only {len(candidates[language])} usable {language} UNKNOWN phrases were found; "
                f"{count} are required."
            )
        result.extend(
            {"text": text, "intent": "UNKNOWN", "language": language}
            for text in candidates[language][:count]
        )
    return result


def copy_dataset_notices(archive_path: Path) -> None:
    with tarfile.open(archive_path, mode="r:gz") as archive:
        for source_name, target_name in (
            ("1.1/LICENSE", "LICENSE"),
            ("1.1/CITATION.md", "CITATION.md"),
            ("1.1/NOTICE.md", "NOTICE.md"),
        ):
            content = archive.extractfile(source_name)
            if content is None:
                raise FileNotFoundError(f"Dataset archive is missing {source_name}.")
            (DATA_DIR / target_name).write_bytes(content.read())


def write_csv(examples: Iterable[dict[str, str]], output_path: Path) -> int:
    rows = list(examples)
    seen_texts: dict[str, str] = {}
    for row in rows:
        key = row["text"].casefold()
        previous_intent = seen_texts.get(key)
        if previous_intent is not None and previous_intent != row["intent"]:
            raise ValueError(
                f"Phrase has conflicting labels ({previous_intent}, {row['intent']}): {row['text']}"
            )
        seen_texts[key] = row["intent"]
    rng = random.Random(RANDOM_SEED)
    rng.shuffle(rows)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8", newline="") as output_file:
        writer = csv.DictWriter(output_file, fieldnames=("text", "intent", "language"))
        writer.writeheader()
        writer.writerows(rows)
    return len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare BALA intent-classifier training data.")
    parser.add_argument(
        "--massive-archive",
        type=Path,
        default=DEFAULT_ARCHIVE,
        help="Path to the locally stored MASSIVE 1.1 archive.",
    )
    parser.add_argument("--output", type=Path, default=OUTPUT, help="Output CSV path.")
    args = parser.parse_args()
    archive_path = args.massive_archive.resolve()
    if not archive_path.is_file():
        raise FileNotFoundError(
            f"MASSIVE archive not found at {archive_path}. Put the supplied archive in ml/data/raw."
        )
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    copy_dataset_notices(archive_path)
    examples = build_intent_examples()
    examples.extend(massive_unknowns(archive_path))
    count = write_csv(examples, args.output)
    print(f"Wrote {count} examples to {args.output.resolve()}.")
    print(f"Wrote MASSIVE license, citation, and notice to {DATA_DIR.resolve()}.")


if __name__ == "__main__":
    main()
