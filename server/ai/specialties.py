"""Specialty metadata and red-flag safety rules for the TRACE assistant."""
from __future__ import annotations

import re
import unicodedata

DISCLAIMER_EN = "TRACE gives general guidance only. It is not a diagnosis. Please see a qualified doctor for advice about your health."
DISCLAIMER_HI = "TRACE केवल सामान्य मार्गदर्शन देता है। यह कोई निदान नहीं है। अपने स्वास्थ्य के बारे में सलाह के लिए कृपया योग्य डॉक्टर से मिलें।"

SPECIALTIES: dict[str, dict] = {
    "general_medicine": {
        "name": "General medicine",
        "name_hi": "सामान्य चिकित्सा",
        "keywords": ["fever", "weakness", "tiredness", "fatigue", "vomiting", "cold", "cough", "body ache", "chills", "infection", "बुखार", "कमजोरी", "थकान", "उल्टी", "सर्दी", "दर्द", "पसीना", "भूख"],
    },
    "cardiology": {
        "name": "Cardiology",
        "name_hi": "हृदय रोग विभाग",
        "keywords": ["chest", "heart", "heartbeat", "palpitations", "blood pressure", "bp", "swelling in both legs", "swollen ankles", "सीने", "छाती", "दिल", "धड़कन", "हृदय", "ब्लड प्रेशर", "पैरों में सूजन", "टखनों"],
    },
    "orthopedics": {
        "name": "Orthopedics",
        "name_hi": "हड्डी रोग विभाग",
        "keywords": ["knee", "joint", "bone", "back pain", "back ache", "fracture", "sprain", "shoulder", "neck", "hip", "wrist", "ankle", "heel", "elbow", "stiffness", "घुटन", "जोड़", "हड्डी", "कमर", "गर्दन", "कंध", "कलाई", "टखन", "मोच", "दरार", "अकड़न", "एड़ी", "कोहनी"],
    },
    "dermatology": {
        "name": "Dermatology",
        "name_hi": "त्वचा रोग विभाग",
        "keywords": ["skin", "rash", "itching", "itchy", "acne", "pimples", "hair", "dandruff", "hives", "ringworm", "boil", "eczema", "fungal", "त्वचा", "दाने", "खुजली", "मुँहासे", "बाल", "रूसी", "दाद", "फोड़", "एलर्जी", "फंगस", "नाखून"],
    },
    "pediatrics": {
        "name": "Pediatrics",
        "name_hi": "बाल रोग विभाग",
        "keywords": ["child", "baby", "newborn", "vaccination", "infant", "toddler", "बच्च", "शिशु", "नवजात", "टीका", "दूध", "नैपकिन"],
    },
    "gynecology": {
        "name": "Gynecology",
        "name_hi": "स्त्री रोग विभाग",
        "keywords": ["period", "periods", "pregnancy", "pregnant", "discharge", "pelvic", "breast", "delivery", "antenatal", "pcos", "contraception", "पीरियड", "मासिक", "गर्भ", "प्रसव", "स्राव", "स्तन", "रक्तस्राव"],
    },
    "neurology": {
        "name": "Neurology",
        "name_hi": "तंत्रिका रोग विभाग",
        "keywords": ["headache", "migraine", "numbness", "tingling", "memory", "tremor", "shaking", "dizziness", "spinning", "forget", "confusion", "balance", "सिरदर्द", "माइग्रेन", "सुन्न", "झुनझुनी", "याददाश्त", "कंपन", "चक्कर", "भ्रम", "संतुलन", "भूल", "कांपता"],
    },
    "ent": {
        "name": "ENT",
        "name_hi": "कान, नाक और गला विभाग",
        "keywords": ["ear", "nose", "throat", "sinus", "hearing", "tonsil", "snoring", "voice", "sneezing", "swallowing", "कान", "नाक", "गले", "साइनस", "सुनाई", "टॉन्सिल", "खर्राटे", "आवाज़", "छींक", "निगलने", "खून आता"],
    },
    "ophthalmology": {
        "name": "Ophthalmology",
        "name_hi": "नेत्र रोग विभाग",
        "keywords": ["eye", "eyes", "vision", "cataract", "lens", "sight", "floaters", "blurred", "reading", "आंख", "आंखों", "दिख", "दृष्टि", "मोतियाबिंद", "लेंस", "नज़र", "पढ़ने", "पलक", "रोशनी"],
    },
    "gastroenterology": {
        "name": "Gastroenterology",
        "name_hi": "पेट रोग विभाग",
        "keywords": ["stomach", "acidity", "gas", "bloating", "indigestion", "constipation", "stool", "motions", "diarrhoea", "jaundice", "liver", "piles", "ulcer", "vomiting after", "पेट", "एसिडिटी", "गैस", "कब्ज", "दस्त", "मल", "पीलिया", "लिवर", "बवासीर", "अल्सर", "जलन", "भोजन", "शौच"],
    },
    "pulmonology": {
        "name": "Pulmonology",
        "name_hi": "फेफड़ा रोग विभाग",
        "keywords": ["cough", "asthma", "wheeze", "wheezing", "phlegm", "mucus", "breathlessness", "inhaler", "lung", "smoker", "खांसी", "दमा", "सीटी", "बलगम", "सांस", "इनहेलर", "फेफड़", "धूम्रपान", "छाती का संक्रमण"],
    },
    "psychiatry": {
        "name": "Psychiatry",
        "name_hi": "मानसिक स्वास्थ्य विभाग",
        "keywords": ["anxious", "anxiety", "sadness", "sad", "sleep", "panic", "stress", "mood", "worry", "hopeless", "thoughts", "nightmares", "anger", "alcohol", "घबराहट", "उदासी", "नींद", "पैनिक", "तनाव", "मूड", "चिंता", "निराशा", "विचार", "गुस्सा", "शराब", "डर", "सपने", "अटैक"],
    },
}

SPECIALTY_KEYS = list(SPECIALTIES.keys())

RED_FLAGS: list[dict] = [
    {
        "id": "chest_pain",
        "title": "Chest pain can be a heart emergency",
        "message": "Chest pain or pressure can be a sign of a heart attack. Call 108 for an ambulance now. Do not drive yourself.",
        "message_hi": "सीने में दर्द या दबाव दिल के दौरे का संकेत हो सकता है। अभी 108 पर कॉल करके एम्बुलेंस बुलाएँ। खुद गाड़ी चलाकर न जाएँ।",
        "keywords": ["chest pain", "chest pressure", "pain in chest", "pain in the chest", "heart attack", "सीने में दर्द", "सीने मे दर्द", "छाती में दर्द", "सीने में जलन नहीं", "दिल का दौरा", "सीने पर दबाव"],
    },
    {
        "id": "breathing",
        "title": "Severe breathing trouble needs emergency care",
        "message": "Breathing trouble can get worse quickly. Call 108 for an ambulance now, or go to the nearest emergency department.",
        "message_hi": "सांस लेने में तकलीफ़ तेज़ी से बिगड़ सकती है। अभी 108 पर कॉल करें या नज़दीकी इमरजेंसी विभाग जाएँ।",
        "keywords": ["cannot breathe", "can't breathe", "unable to breathe", "difficulty breathing", "breathing trouble", "severe breathlessness", "gasping for air", "not able to breathe", "सांस नहीं", "साँस नहीं", "सांस लेने में तकलीफ", "साँस लेने में तकलीफ", "सांस लेने में दिक्कत", "दम घुट", "सांस फूल रही है और होंठ नीले"],
    },
    {
        "id": "stroke",
        "title": "Sudden weakness or speech trouble can be a stroke",
        "message": "Face drooping, slurred speech or weakness on one side can be a stroke. Call 108 now and note the time symptoms started.",
        "message_hi": "मुँह का एक तरफ़ झुकना, बोलने में दिक्कत या शरीर के एक हिस्से में कमज़ोरी स्ट्रोक का संकेत हो सकता है। अभी 108 पर कॉल करें और लक्षण शुरू होने का समय याद रखें।",
        "keywords": ["stroke", "face droop", "slurred speech", "weakness on one side", "unable to move arm", "sudden numbness on one side", "one side of body weak", "मुँह टेढ़ा", "मुंह टेढ़ा", "बोलने में दिक्कत", "आधा शरीर सुन्न", "एक तरफ कमजोरी", "लकवा", "स्ट्रोक"],
    },
    {
        "id": "bleeding",
        "title": "Heavy bleeding needs emergency care",
        "message": "Heavy bleeding can become dangerous quickly. Call 108 or go to the nearest emergency department now. Press on the wound if you can.",
        "message_hi": "बहुत ज़्यादा खून बहना जल्दी खतरनाक हो सकता है। अभी 108 पर कॉल करें या नज़दीकी इमरजेंसी विभाग जाएँ। हो सके तो घाव पर दबाव डालें।",
        "keywords": ["heavy bleeding", "bleeding heavily", "severe bleeding", "vomiting blood", "coughing blood", "blood in vomit", "bleeding will not stop", "बहुत खून", "खून बह रहा", "खून की उल्टी", "उल्टी में खून", "खांसी में खून", "खून नहीं रुक रहा", "तेज़ रक्तस्राव"],
    },
    {
        "id": "unconscious",
        "title": "Unconscious or not responding",
        "message": "This needs emergency care now. Call 108. Do not give food or water to the person.",
        "message_hi": "इस स्थिति में तुरंत इमरजेंसी इलाज चाहिए। 108 पर कॉल करें। व्यक्ति को पानी या खाना न दें।",
        "keywords": ["unconscious", "passed out", "not responding", "not waking up", "fainted and not waking", "बेहोश", "होश नहीं", "जवाब नहीं दे रहा", "नींद से नहीं उठ रहा"],
    },
    {
        "id": "head_injury",
        "title": "Severe head injury needs emergency care",
        "message": "A head injury with vomiting, confusion, sleepiness or unconsciousness needs emergency care now. Call 108.",
        "message_hi": "सिर की चोट के साथ उल्टी, भ्रम, नींद या बेहोशी हो तो तुरंत इमरजेंसी इलाज चाहिए। 108 पर कॉल करें।",
        "keywords": ["severe head injury", "head injury with vomiting", "hit head and unconscious", "slurred speech after fall", "head injury and bleeding", "सिर में गंभीर चोट", "सिर पर चोट और उल्टी", "सिर में चोट से बेहोश", "सिर की चोट के बाद उल्टी"],
    },
    {
        "id": "seizure",
        "title": "Seizure or fits need emergency care",
        "message": "A first seizure, a long seizure or repeated fits need emergency care now. Call 108. Keep the person on their side and clear the space around them.",
        "message_hi": "पहली बार दौरा पड़ना, लंबा दौरा या बार-बार झटके आना इमरजेंसी है। अभी 108 पर कॉल करें। व्यक्ति को करवट पर लिटाएँ और आसपास की जगह खाली करें।",
        "keywords": ["seizure", "convulsions", "convulsion", "fits", "fitting", "मिर्गी का दौरा", "झटके आ रहे", "दौरा पड़", "दौरे पड़", "झटके आ", "शरीर में अकड़न और झटके", "बेहोशी के साथ झटके"],
    },
    {
        "id": "suicidal",
        "title": "You deserve support right now",
        "message": "If you are thinking of ending your life, please reach out now. Call Tele-MANAS at 14416 (toll free, 24x7) or go to the nearest emergency department. In immediate danger, call 108.",
        "message_hi": "अगर आप जीवन खत्म करने के बारे में सोच रहे हैं, तो कृपया अभी मदद लें। टेली-मानस 14416 पर कॉल करें (टोल फ्री, 24x7) या नज़दीकी इमरजेंसी विभाग जाएँ। तुरंत खतरा हो तो 108 पर कॉल करें।",
        "keywords": ["suicide", "suicidal", "kill myself", "end my life", "ending my life", "self harm", "hurt myself", "खुदकुशी", "आत्महत्या", "जान देना", "जीवन खत्म", "खुद को नुकसान", "मरना चाहता"],
    },
]


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text or "")
    text = text.replace("\u200d", "").replace("\u200c", "")
    return re.sub(r"\s+", " ", text).strip().lower()


def _keyword_hit(keyword: str, text: str) -> bool:
    keyword = keyword.strip().lower()
    if not keyword:
        return False
    if re.search(r"[a-z]", keyword):
        pattern = r"(?<![a-z])" + re.escape(keyword) + r"(?![a-z])"
        return re.search(pattern, text) is not None
    tokens = keyword.split()
    if len(tokens) <= 1:
        return keyword in text
    # Hindi keywords allow up to two filler words between tokens, so natural speech like
    # "सीने में तेज़ दर्द" still matches the rule for "सीने में दर्द".
    gap = r"\s+(?:\S+\s+){0,2}"
    pattern = gap.join(re.escape(token) for token in tokens)
    return re.search(pattern, text) is not None


def detect_language(text: str) -> str:
    devanagari = sum(1 for ch in text if "\u0900" <= ch <= "\u097f")
    return "hi" if devanagari >= 2 else "en"


def match_red_flag(text: str) -> dict | None:
    """Hard safety rules. These run before the trained model."""
    norm = normalize(text)
    for rule in RED_FLAGS:
        for keyword in rule["keywords"]:
            if _keyword_hit(keyword, norm):
                return {
                    "id": rule["id"],
                    "title": rule["title"],
                    "matched_keyword": keyword,
                    "message": rule["message"],
                    "message_hi": rule["message_hi"],
                }
    return None
