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
        "keywords": ["fever", "weakness", "tiredness", "fatigue", "vomiting", "cold", "cough", "body ache", "chills", "infection", "bukhar", "kamzori", "thakan", "ulti", "sardi", "badan dard", "बुखार", "कमजोरी", "थकान", "उल्टी", "सर्दी", "दर्द", "पसीना", "भूख"],
    },
    "cardiology": {
        "name": "Cardiology",
        "name_hi": "हृदय रोग विभाग",
        "keywords": ["chest", "heart", "heartbeat", "palpitations", "blood pressure", "bp", "swelling in both legs", "swollen ankles", "seene", "chhati", "dil", "dhadkan", "pairon me sujan", "सीने", "छाती", "दिल", "धड़कन", "हृदय", "ब्लड प्रेशर", "पैरों में सूजन", "टखनों"],
    },
    "orthopedics": {
        "name": "Orthopedics",
        "name_hi": "हड्डी रोग विभाग",
        "keywords": ["knee", "joint", "bone", "back pain", "back ache", "fracture", "sprain", "shoulder", "neck", "hip", "wrist", "ankle", "heel", "elbow", "stiffness", "ghutna", "ghutne", "jod", "haddi", "kamar", "gardan", "kandha", "moch", "घुटन", "जोड़", "हड्डी", "कमर", "गर्दन", "कंध", "कलाई", "टखन", "मोच", "दरार", "अकड़न", "एड़ी", "कोहनी"],
    },
    "dermatology": {
        "name": "Dermatology",
        "name_hi": "त्वचा रोग विभाग",
        "keywords": ["skin", "rash", "itching", "itchy", "acne", "pimples", "hair", "dandruff", "hives", "ringworm", "boil", "eczema", "fungal", "khujli", "daane", "dane", "muhase", "baal", "daad", "twacha", "त्वचा", "दाने", "खुजली", "मुँहासे", "बाल", "रूसी", "दाद", "फोड़", "एलर्जी", "फंगस", "नाखून"],
    },
    "pediatrics": {
        "name": "Pediatrics",
        "name_hi": "बाल रोग विभाग",
        "keywords": ["child", "baby", "newborn", "vaccination", "infant", "toddler", "baccha", "bacha", "bachche", "shishu", "teeka", "बच्च", "शिशु", "नवजात", "टीका", "दूध", "नैपकिन"],
    },
    "gynecology": {
        "name": "Gynecology",
        "name_hi": "स्त्री रोग विभाग",
        "keywords": ["period", "periods", "pregnancy", "pregnant", "discharge", "pelvic", "breast", "delivery", "antenatal", "pcos", "contraception", "mahavari", "garbh", "prasav", "pet ke niche", "पीरियड", "मासिक", "गर्भ", "प्रसव", "स्राव", "स्तन", "रक्तस्राव"],
    },
    "neurology": {
        "name": "Neurology",
        "name_hi": "तंत्रिका रोग विभाग",
        "keywords": ["headache", "migraine", "numbness", "tingling", "memory", "tremor", "shaking", "dizziness", "spinning", "forget", "confusion", "balance", "sar dard", "sir dard", "chakkar", "sunn", "jhunjhuni", "yaaddasht", "सिरदर्द", "माइग्रेन", "सुन्न", "झुनझुनी", "याददाश्त", "कंपन", "चक्कर", "भ्रम", "संतुलन", "भूल", "कांपता"],
    },
    "ent": {
        "name": "ENT",
        "name_hi": "कान, नाक और गला विभाग",
        "keywords": ["ear", "nose", "throat", "sinus", "hearing", "tonsil", "snoring", "voice", "sneezing", "swallowing", "kaan", "naak", "gala", "gale", "kharrate", "chheenk", "sunai", "कान", "नाक", "गले", "साइनस", "सुनाई", "टॉन्सिल", "खर्राटे", "आवाज़", "छींक", "निगलने", "खून आता"],
    },
    "ophthalmology": {
        "name": "Ophthalmology",
        "name_hi": "नेत्र रोग विभाग",
        "keywords": ["eye", "eyes", "vision", "cataract", "lens", "sight", "floaters", "blurred", "reading", "aankh", "aankhon", "ankh", "dhundhla", "motiyabind", "nazar", "आंख", "आंखों", "दिख", "दृष्टि", "मोतियाबिंद", "लेंस", "नज़र", "पढ़ने", "पलक", "रोशनी"],
    },
    "gastroenterology": {
        "name": "Gastroenterology",
        "name_hi": "पेट रोग विभाग",
        "keywords": ["stomach", "acidity", "gas", "bloating", "indigestion", "constipation", "stool", "motions", "diarrhoea", "jaundice", "liver", "piles", "ulcer", "vomiting after", "pet", "kabz", "dast", "piliya", "bawasir", "jalan", "पेट", "एसिडिटी", "गैस", "कब्ज", "दस्त", "मल", "पीलिया", "लिवर", "बवासीर", "अल्सर", "जलन", "भोजन", "शौच"],
    },
    "pulmonology": {
        "name": "Pulmonology",
        "name_hi": "फेफड़ा रोग विभाग",
        "keywords": ["cough", "asthma", "wheeze", "wheezing", "phlegm", "mucus", "breathlessness", "inhaler", "lung", "smoker", "khansi", "dama", "balgam", "saans", "sans", "fefde", "खांसी", "दमा", "सीटी", "बलगम", "सांस", "इनहेलर", "फेफड़", "धूम्रपान", "छाती का संक्रमण"],
    },
    "psychiatry": {
        "name": "Psychiatry",
        "name_hi": "मानसिक स्वास्थ्य विभाग",
        "keywords": ["anxious", "anxiety", "sadness", "sad", "sleep", "panic", "stress", "mood", "worry", "hopeless", "thoughts", "nightmares", "anger", "alcohol", "ghabrahat", "udaasi", "neend", "tanav", "chinta", "gussa", "sharab", "घबराहट", "उदासी", "नींद", "पैनिक", "तनाव", "मूड", "चिंता", "निराशा", "विचार", "गुस्सा", "शराब", "डर", "सपने", "अटैक"],
    },
}

SPECIALTY_KEYS = list(SPECIALTIES.keys())

RED_FLAGS: list[dict] = [
    {
        "id": "chest_pain",
        "title": "Chest pain can be a heart emergency",
        "title_hi": "सीने में दर्द दिल की इमरजेंसी हो सकती है",
        "message": "Chest pain or pressure can be a sign of a heart attack. Call 108 for an ambulance now. Do not drive yourself.",
        "message_hi": "सीने में दर्द या दबाव दिल के दौरे का संकेत हो सकता है। अभी 108 पर कॉल करके एम्बुलेंस बुलाएँ। खुद गाड़ी चलाकर न जाएँ।",
        "keywords": ["chest pain", "chest pressure", "pain in chest", "pain in the chest", "heart attack", "seene me dard", "seene mein dard", "chhati me dard", "chhati mein dard", "dil ka daura", "सीने में दर्द", "सीने मे दर्द", "छाती में दर्द", "दिल का दौरा", "सीने पर दबाव"],
    },
    {
        "id": "breathing",
        "title": "Severe breathing trouble needs emergency care",
        "title_hi": "सांस लेने में गंभीर तकलीफ़ को तुरंत इमरजेंसी इलाज चाहिए",
        "message": "Breathing trouble can get worse quickly. Call 108 for an ambulance now, or go to the nearest emergency department.",
        "message_hi": "सांस लेने में तकलीफ़ तेज़ी से बिगड़ सकती है। अभी 108 पर कॉल करें या नज़दीकी इमरजेंसी विभाग जाएँ।",
        "keywords": ["cannot breathe", "can't breathe", "unable to breathe", "difficulty breathing", "breathing trouble", "severe breathlessness", "gasping for air", "not able to breathe", "saans nahi aa rahi", "sans nahi aa rahi", "saans lene me dikkat", "saans lene mein takleef", "dam ghut raha", "सांस नहीं", "साँस नहीं", "सांस लेने में तकलीफ", "साँस लेने में तकलीफ", "सांस लेने में दिक्कत", "दम घुट", "सांस फूल रही है और होंठ नीले"],
    },
    {
        "id": "stroke",
        "title": "Sudden weakness or speech trouble can be a stroke",
        "title_hi": "अचानक कमज़ोरी या बोलने में दिक्कत स्ट्रोक का संकेत हो सकता है",
        "message": "Face drooping, slurred speech or weakness on one side can be a stroke. Call 108 now and note the time symptoms started.",
        "message_hi": "मुँह का एक तरफ़ झुकना, बोलने में दिक्कत या शरीर के एक हिस्से में कमज़ोरी स्ट्रोक का संकेत हो सकता है। अभी 108 पर कॉल करें और लक्षण शुरू होने का समय याद रखें।",
        "keywords": ["stroke", "face droop", "slurred speech", "weakness on one side", "unable to move arm", "sudden numbness on one side", "one side of body weak", "muh tedha", "bolne me dikkat", "aadha sharir sunn", "lakwa", "मुँह टेढ़ा", "मुंह टेढ़ा", "बोलने में दिक्कत", "आधा शरीर सुन्न", "एक तरफ कमजोरी", "लकवा", "स्ट्रोक"],
    },
    {
        "id": "bleeding",
        "title": "Heavy bleeding needs emergency care",
        "title_hi": "बहुत ज़्यादा खून बहने पर तुरंत इमरजेंसी इलाज चाहिए",
        "message": "Heavy bleeding can become dangerous quickly. Call 108 or go to the nearest emergency department now. Press on the wound if you can.",
        "message_hi": "बहुत ज़्यादा खून बहना जल्दी खतरनाक हो सकता है। अभी 108 पर कॉल करें या नज़दीकी इमरजेंसी विभाग जाएँ। हो सके तो घाव पर दबाव डालें।",
        "keywords": ["heavy bleeding", "bleeding heavily", "severe bleeding", "vomiting blood", "coughing blood", "blood in vomit", "bleeding will not stop", "bahut khoon", "khoon beh raha", "khoon ki ulti", "ulti me khoon", "khoon nahi ruk raha", "बहुत खून", "खून बह रहा", "खून की उल्टी", "उल्टी में खून", "खांसी में खून", "खून नहीं रुक रहा", "तेज़ रक्तस्राव"],
    },
    {
        "id": "unconscious",
        "title": "Unconscious or not responding",
        "title_hi": "बेहोश होना या जवाब न देना",
        "message": "This needs emergency care now. Call 108. Do not give food or water to the person.",
        "message_hi": "इस स्थिति में तुरंत इमरजेंसी इलाज चाहिए। 108 पर कॉल करें। व्यक्ति को पानी या खाना न दें।",
        "keywords": ["unconscious", "passed out", "not responding", "not waking up", "fainted and not waking", "behosh", "hosh nahi", "jawab nahi de raha", "बेहोश", "होश नहीं", "जवाब नहीं दे रहा", "नींद से नहीं उठ रहा"],
    },
    {
        "id": "head_injury",
        "title": "Severe head injury needs emergency care",
        "title_hi": "सिर की गंभीर चोट को तुरंत इमरजेंसी इलाज चाहिए",
        "message": "A head injury with vomiting, confusion, sleepiness or unconsciousness needs emergency care now. Call 108.",
        "message_hi": "सिर की चोट के साथ उल्टी, भ्रम, नींद या बेहोशी हो तो तुरंत इमरजेंसी इलाज चाहिए। 108 पर कॉल करें।",
        "keywords": ["severe head injury", "head injury with vomiting", "hit head and unconscious", "slurred speech after fall", "head injury and bleeding", "sir par chot aur ulti", "sar me gambhir chot", "सिर में गंभीर चोट", "सिर पर चोट और उल्टी", "सिर में चोट से बेहोश", "सिर की चोट के बाद उल्टी"],
    },
    {
        "id": "seizure",
        "title": "Seizure or fits need emergency care",
        "title_hi": "दौरा या झटके आने पर तुरंत इमरजेंसी इलाज चाहिए",
        "message": "A first seizure, a long seizure or repeated fits need emergency care now. Call 108. Keep the person on their side and clear the space around them.",
        "message_hi": "पहली बार दौरा पड़ना, लंबा दौरा या बार-बार झटके आना इमरजेंसी है। अभी 108 पर कॉल करें। व्यक्ति को करवट पर लिटाएँ और आसपास की जगह खाली करें।",
        "keywords": ["seizure", "convulsions", "convulsion", "fits", "fitting", "mirgi ka daura", "jhatke aa rahe", "daura pad raha", "मिर्गी का दौरा", "झटके आ रहे", "दौरा पड़", "दौरे पड़", "झटके आ", "शरीर में अकड़न और झटके", "बेहोशी के साथ झटके"],
    },
    {
        "id": "suicidal",
        "title": "You deserve support right now",
        "title_hi": "आपको अभी मदद और सहारे की ज़रूरत है",
        "message": "If you are thinking of ending your life, please reach out now. Call Tele-MANAS at 14416 (toll free, 24x7) or go to the nearest emergency department. In immediate danger, call 108.",
        "message_hi": "अगर आप जीवन खत्म करने के बारे में सोच रहे हैं, तो कृपया अभी मदद लें। टेली-मानस 14416 पर कॉल करें (टोल फ्री, 24x7) या नज़दीकी इमरजेंसी विभाग जाएँ। तुरंत खतरा हो तो 108 पर कॉल करें।",
        "keywords": ["suicide", "suicidal", "kill myself", "end my life", "ending my life", "self harm", "hurt myself", "khudkushi", "aatmahatya", "jaan dena", "marna chahta", "खुदकुशी", "आत्महत्या", "जान देना", "जीवन खत्म", "खुद को नुकसान", "मरना चाहता"],
    },
    {
        "id": "high_fever_confusion",
        "title": "High fever with confusion needs urgent care",
        "title_hi": "तेज़ बुखार के साथ भ्रम को तुरंत इमरजेंसी इलाज चाहिए",
        "message": "High fever with confusion, stiff neck or extreme drowsiness can be a serious infection. Call 108 or 112 or go to the nearest emergency department now.",
        "message_hi": "तेज़ बुखार के साथ भ्रम, गर्दन में अकड़न या अत्यधिक सुस्ती गंभीर संक्रमण का संकेत हो सकता है। अभी 108 या 112 पर कॉल करें या नज़दीकी इमरजेंसी विभाग जाएँ।",
        "keywords": ["high fever with confusion", "fever and confusion", "fever with delirium", "tez bukhar aur bhram", "तेज़ बुखार और भ्रम", "बुखार के साथ बेहोशी"],
    },
    {
        "id": "snake_bite",
        "title": "Snake bite is a medical emergency",
        "title_hi": "सांप का काटना मेडिकल इमरजेंसी है",
        "message": "Keep the person calm and still, immobilize the limb below heart level, and call 108 or 112 immediately for anti-venom care. Do not cut or suck the wound.",
        "message_hi": "व्यक्ति को शांत और स्थिर रखें और एंटी-वेनम इलाज के लिए तुरंत 108 या 112 पर कॉल करें। घाव को न काटें और न चूसें।",
        "keywords": ["snake bite", "snakebite", "bitten by snake", "saamp ne kata", "saamp kata", "सांप ने काटा", "साँप ने काटा"],
    },
    {
        "id": "serious_accident",
        "title": "Serious accident or trauma needs emergency care",
        "title_hi": "गंभीर दुर्घटना या चोट को तुरंत इमरजेंसी इलाज चाहिए",
        "message": "A serious road accident, major fall or crush injury needs immediate trauma care. Call 108 or 112 now. Do not move the neck or spine unless there is immediate danger.",
        "message_hi": "गंभीर सड़क दुर्घटना या बड़ी चोट में तुरंत ट्रॉमा केयर चाहिए। अभी 108 या 112 पर कॉल करें।",
        "keywords": ["serious accident", "road accident", "major accident", "severe trauma", "bike accident", "car accident", "bada hadsa", "सड़क दुर्घटना", "गंभीर दुर्घटना", "एक्सीडेंट"],
    },
]


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text or "")
    text = text.replace("\u200d", "").replace("\u200c", "")
    return re.sub(r"\s+", " ", text).strip().lower()


_NEGATION_BEFORE = re.compile(
    r"(?:^|\s)(?:no|not|without|never|denies|denied|don't have|doesn't have|didn't have|नहीं|नही|nahi|nahin)\s+$"
)
_NEGATION_AFTER = re.compile(r"^\s*(?:नहीं|नही|nahi|nahin)(?=\s|$|[.,!?।])")


def _keyword_hit(keyword: str, text: str) -> bool:
    keyword = keyword.strip().lower()
    if not keyword:
        return False
    if re.search(r"[a-z]", keyword):
        pattern = r"(?<![a-z])" + re.escape(keyword) + r"(?![a-z])"
        match = re.search(pattern, text)
    else:
        tokens = keyword.split()
        if len(tokens) <= 1:
            idx = text.find(keyword)
            if idx == -1:
                return False
            match_start, match_end = idx, idx + len(keyword)
            return not _is_negated(keyword, text, match_start, match_end)
        # Hindi keywords allow up to two filler words between tokens, so natural speech like
        # "सीने में तेज़ दर्द" still matches the rule for "सीने में दर्द".
        gap = r"\s+(?:\S+\s+){0,2}"
        pattern = gap.join(re.escape(token) for token in tokens)
        match = re.search(pattern, text)
    if match is None:
        return False
    return not _is_negated(keyword, text, match.start(), match.end())


def _is_negated(keyword: str, text: str, start: int, end: int) -> bool:
    if any(neg in keyword for neg in ("not ", "can't", "cannot", "नहीं", "नही", "nahi")):
        return False
    before = text[max(0, start - 24):start]
    after = text[end:min(len(text), end + 16)]
    return bool(_NEGATION_BEFORE.search(before) or _NEGATION_AFTER.search(after))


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
                    "title_hi": rule["title_hi"],
                    "matched_keyword": keyword,
                    "message": rule["message"],
                    "message_hi": rule["message_hi"],
                }
    return None
