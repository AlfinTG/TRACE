"""Plain-language reader for pasted synthetic lab reports. Rule based, no diagnosis."""
from __future__ import annotations

import json
import re
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[2] / "data"

DISCLAIMER_EN = "This is not a diagnosis. These lines explain the numbers in plain words. Show this report to your doctor before you change any medicine or treatment."
DISCLAIMER_HI = "यह कोई निदान नहीं है। ये पंक्तियाँ संख्याओं को आसान शब्दों में समझाती हैं। कोई भी दवा या इलाज बदलने से पहले यह रिपोर्ट अपने डॉक्टर को दिखाएँ।"


def _ex(low: str, high: str, normal: str, low_hi: str, high_hi: str, normal_hi: str) -> dict:
    return {"low": (low, low_hi), "high": (high, high_hi), "normal": (normal, normal_hi)}


ANALYTES: list[dict] = [
    {
        "id": "haemoglobin", "name": "Haemoglobin", "name_hi": "हीमोग्लोबिन", "unit": "g/dL", "low": 13.0, "high": 17.0,
        "aliases": ["haemoglobin", "hemoglobin", "hb", "हीमोग्लोबिन", "हिमोग्लोबिन"],
        "explain": _ex(
            "Low haemoglobin usually points to anaemia. It can cause tiredness and breathlessness.",
            "High haemoglobin is less common. It can be linked to dehydration, smoking or lung problems.",
            "Haemoglobin is inside the usual adult range printed on the sample chart.",
            "कम हीमोग्लोबिन आम तौर पर खून की कमी (एनीमिया) की ओर इशारा करता है। इससे थकान और सांस फूलना हो सकता है।",
            "ज़्यादा हीमोग्लोबिन कम देखा जाता है। यह पानी की कमी, धूम्रपान या फेफड़ों की समस्या से जुड़ सकता है।",
            "हीमोग्लोबिन नमूना चार्ट में दी गई सामान्य वयस्क रेंज में है।",
        ),
    },
    {
        "id": "wbc", "name": "White blood cells (WBC)", "name_hi": "श्वेत रक्त कोशिकाएँ (डब्ल्यूबीसी)", "unit": "/µL", "low": 4000, "high": 11000,
        "aliases": ["wbc count", "wbc", "white blood cells", "white blood cell count", "total leucocyte count", "tlc", "श्वेत रक्त कोशिकाएँ", "डब्ल्यूबीसी"],
        "explain": _ex(
            "A low white cell count can follow some viral illnesses or medicines.",
            "A high white cell count often means the body is fighting an infection.",
            "White cells are in the usual range, with no strong sign of infection here.",
            "कम श्वेत रक्त कोशिकाएँ कुछ वायरल बीमारियों या दवाओं के बाद हो सकती हैं।",
            "ज़्यादा श्वेत रक्त कोशिकाएँ अक्सर बताती हैं कि शरीर किसी संक्रमण से लड़ रहा है।",
            "श्वेत रक्त कोशिकाएँ सामान्य रेंज में हैं, यहाँ संक्रमण का कोई बड़ा संकेत नहीं दिखता।",
        ),
    },
    {
        "id": "platelets", "name": "Platelets", "name_hi": "प्लेटलेट्स", "unit": "/µL", "low": 150000, "high": 450000,
        "aliases": ["platelet count", "platelets", "platelet", "प्लेटलेट्स", "प्लेटलेट"],
        "explain": _ex(
            "Low platelets can raise bleeding risk. Dengue and some infections can lower them.",
            "High platelets can come with inflammation or infection.",
            "Platelets are in the usual range and help blood clot.",
            "कम प्लेटलेट्स से खून बहने का खतरा बढ़ सकता है। डेंगू और कुछ संक्रमण इन्हें कम कर सकते हैं।",
            "ज़्यादा प्लेटलेट्स सूजन या संक्रमण के साथ हो सकती हैं।",
            "प्लेटलेट्स सामान्य रेंज में हैं और खून जमने में मदद करती हैं।",
        ),
    },
    {
        "id": "fasting_glucose", "name": "Fasting blood glucose", "name_hi": "खाली पेट शुगर", "unit": "mg/dL", "low": 70, "high": 100,
        "aliases": ["fasting blood glucose", "fasting glucose", "fasting blood sugar", "fasting sugar", "fbs", "खाली पेट शुगर", "फास्टिंग शुगर"],
        "explain": _ex(
            "Low fasting sugar can cause weakness or sweating. It needs a doctor's look, especially if you take sugar medicines.",
            "Fasting sugar above 100 mg/dL can be a sign of pre-diabetes or diabetes. A repeat test and a doctor visit are wise.",
            "Fasting sugar is in the usual range.",
            "कम खाली पेट शुगर से कमजोरी या पसीना हो सकता है। डॉक्टर से जांच ज़रूरी है, खासकर अगर आप शुगर की दवा लेते हैं।",
            "खाली पेट शुगर 100 mg/dL से ऊपर प्री-डायबिटीज़ या डायबिटीज़ का संकेत हो सकती है। दोबारा जांच और डॉक्टर से मिलना समझदारी है।",
            "खाली पेट शुगर सामान्य रेंज में है।",
        ),
    },
    {
        "id": "hba1c", "name": "HbA1c", "name_hi": "एचबीए1सी", "unit": "%", "low": 4.0, "high": 5.6,
        "aliases": ["hba1c", "hb a1c", "glycosylated hemoglobin", "glycated hemoglobin", "एचबीए1सी"],
        "explain": _ex(
            "HbA1c below the usual range is uncommon. It can appear with anaemia or after low sugar.",
            "HbA1c shows the average sugar of the last 2 to 3 months. Above 5.6 percent is above the usual range and needs a doctor's review.",
            "HbA1c is in the usual range for the last 2 to 3 months.",
            "HbA1c सामान्य से कम कम देखा जाता है। यह खून की कमी या कम शुगर के बाद हो सकता है।",
            "HbA1c पिछले 2 से 3 महीनों की औसत शुगर बताता है। 5.6 प्रतिशत से ऊपर सामान्य रेंज से बाहर है और डॉक्टर से जांच चाहिए।",
            "HbA1c पिछले 2 से 3 महीनों के लिए सामान्य रेंज में है।",
        ),
    },
    {
        "id": "tsh", "name": "Thyroid stimulating hormone (TSH)", "name_hi": "थायरॉइड उत्तेजक हार्मोन (टीएसएच)", "unit": "mIU/L", "low": 0.4, "high": 4.0,
        "aliases": ["thyroid stimulating hormone", "tsh", "थायरॉइड उत्तेजक हार्मोन", "टीएसएच"],
        "explain": _ex(
            "A low TSH often means the thyroid is working fast (hyperthyroidism).",
            "A high TSH often means the thyroid is working slowly (hypothyroidism).",
            "TSH is in the usual range, which suggests the thyroid signal is balanced.",
            "कम TSH अक्सर बताता है कि थायरॉइड तेज़ काम कर रहा है (हाइपरथायरॉइडिज़्म)।",
            "ज़्यादा TSH अक्सर बताता है कि थायरॉइड धीमा काम कर रहा है (हाइपोथायरॉइडिज़्म)।",
            "TSH सामान्य रेंज में है, यानी थायरॉइड का संकेत संतुलित लगता है।",
        ),
    },
    {
        "id": "vitamin_d", "name": "Vitamin D (25-OH)", "name_hi": "विटामिन डी", "unit": "ng/mL", "low": 30, "high": 100,
        "aliases": ["vitamin d", "25-oh vitamin d", "25 hydroxy vitamin d", "विटामिन डी"],
        "explain": _ex(
            "Low vitamin D is common. It can cause bone and muscle aches. Ask your doctor about supplements.",
            "High vitamin D is usually from supplements. Ask your doctor before taking more.",
            "Vitamin D is in the usual range.",
            "विटामिन डी की कमी आम है। इससे हड्डियों और मांसपेशियों में दर्द हो सकता है। सप्लीमेंट के बारे में डॉक्टर से पूछें।",
            "ज़्यादा विटामिन डी आम तौर पर सप्लीमेंट से होता है। और न लें, पहले डॉक्टर से पूछें।",
            "विटामिन डी सामान्य रेंज में है।",
        ),
    },
    {
        "id": "ldl", "name": "LDL cholesterol", "name_hi": "एलडीएल कोलेस्ट्रॉल", "unit": "mg/dL", "low": 40, "high": 100,
        "aliases": ["ldl cholesterol", "ldl-c", "ldl", "एलडीएल कोलेस्ट्रॉल", "एलडीएल"],
        "explain": _ex(
            "LDL below the usual range is uncommon. It is usually not a worry on its own.",
            "LDL is the 'bad' cholesterol. Above 100 mg/dL adds to heart risk over time.",
            "LDL cholesterol is in the usual range.",
            "एलडीएल सामान्य से कम कम देखा जाता है। अकेले में यह आम तौर पर चिंता की बात नहीं है।",
            "एलडीएल को 'खराब' कोलेस्ट्रॉल कहा जाता है। 100 mg/dL से ऊपर समय के साथ दिल का खतरा बढ़ाता है।",
            "एलडीएल कोलेस्ट्रॉल सामान्य रेंज में है।",
        ),
    },
    {
        "id": "total_cholesterol", "name": "Total cholesterol", "name_hi": "कुल कोलेस्ट्रॉल", "unit": "mg/dL", "low": 125, "high": 200,
        "aliases": ["total cholesterol", "cholesterol total", "cholesterol", "कुल कोलेस्ट्रॉल", "कोलेस्ट्रॉल"],
        "skip_if": ["ldl", "hdl", "vldl"],
        "explain": _ex(
            "Total cholesterol below the usual range is uncommon and can need a doctor's review.",
            "Total cholesterol above 200 mg/dL is higher than advised for heart health.",
            "Total cholesterol is inside the usual range.",
            "कुल कोलेस्ट्रॉल सामान्य से कम कम देखा जाता है और डॉक्टर से जांच चाहिए।",
            "कुल कोलेस्ट्रॉल 200 mg/dL से ऊपर दिल की सेहत के लिए सलाह से ज़्यादा है।",
            "कुल कोलेस्ट्रॉल सामान्य रेंज में है।",
        ),
    },
    {
        "id": "triglycerides", "name": "Triglycerides", "name_hi": "ट्राइग्लिसराइड्स", "unit": "mg/dL", "low": 50, "high": 150,
        "aliases": ["triglycerides", "triglyceride", "tg", "ट्राइग्लिसराइड्स"],
        "explain": _ex(
            "Low triglycerides are usually not a worry.",
            "High triglycerides are linked to diet, sugar and alcohol. Exercise and food changes often help.",
            "Triglycerides are in the usual range.",
            "कम ट्राइग्लिसराइड्स आम तौर पर चिंता की बात नहीं हैं।",
            "ज़्यादा ट्राइग्लिसराइड्स खानपान, शुगर और शराब से जुड़े होते हैं। व्यायाम और खानपान में बदलाव अक्सर मदद करते हैं।",
            "ट्राइग्लिसराइड्स सामान्य रेंज में हैं।",
        ),
    },
    {
        "id": "creatinine", "name": "Creatinine", "name_hi": "क्रिएटिनिन", "unit": "mg/dL", "low": 0.6, "high": 1.2,
        "aliases": ["serum creatinine", "creatinine", "क्रिएटिनिन"],
        "explain": _ex(
            "Low creatinine is often linked to low muscle mass and is rarely a worry on its own.",
            "High creatinine can mean the kidneys are not filtering as well as usual. Dehydration can also raise it.",
            "Creatinine is in the usual range, a simple sign of kidney filtering.",
            "कम क्रिएटिनिन अक्सर कम मांसपेशियों से जुड़ा होता है और अकेले में शायद ही चिंता की बात है।",
            "ज़्यादा क्रिएटिनिन बता सकता है कि गुर्दे सामान्य से कम छान रहे हैं। पानी की कमी से भी यह बढ़ सकता है।",
            "क्रिएटिनिन सामान्य रेंज में है, गुर्दे की छनाई का एक सरल संकेत।",
        ),
    },
    {
        "id": "alt", "name": "ALT (SGPT)", "name_hi": "एएलटी (एसजीपीटी)", "unit": "U/L", "low": 7, "high": 56,
        "aliases": ["alt (sgpt)", "sgpt", "alt", "alanine aminotransferase", "एएलटी", "एसजीपीटी"],
        "explain": _ex(
            "Low ALT is usually not a worry.",
            "High ALT can point to liver irritation from fat, alcohol or medicines.",
            "ALT is in the usual range.",
            "कम ALT आम तौर पर चिंता की बात नहीं है।",
            "ज़्यादा ALT लिवर में चिड़चिड़ाहट की ओर इशारा कर सकता है, जो चर्बी, शराब या दवाओं से हो सकती है।",
            "ALT सामान्य रेंज में है।",
        ),
    },
    {
        "id": "hdl", "name": "HDL cholesterol", "name_hi": "एचडीएल कोलेस्ट्रॉल", "unit": "mg/dL", "low": 40, "high": 60,
        "aliases": ["hdl cholesterol", "hdl-c", "hdl", "एचडीएल कोलेस्ट्रॉल", "एचडीएल"],
        "explain": _ex(
            "HDL is the 'good' cholesterol that helps clear excess fat. Low HDL can add to heart risk; regular exercise helps raise it.",
            "Higher HDL is generally protective for heart health.",
            "HDL cholesterol is in the usual range.",
            "एचडीएल 'अच्छा' कोलेस्ट्रॉल है। कम एचडीएल से दिल का खतरा बढ़ सकता है; नियमित व्यायाम इसे बढ़ाने में मदद करता है।",
            "ज़्यादा एचडीएल आम तौर पर दिल की सेहत के लिए सुरक्षात्मक माना जाता है।",
            "एचडीएल कोलेस्ट्रॉल सामान्य रेंज में है।",
        ),
    },
    {
        "id": "vitamin_b12", "name": "Vitamin B12", "name_hi": "विटामिन बी12", "unit": "pg/mL", "low": 200, "high": 900,
        "aliases": ["vitamin b12", "vit b12", "b12", "विटामिन बी12"],
        "explain": _ex(
            "Low vitamin B12 is very common and can cause fatigue, tingling in hands/feet or anaemia.",
            "High vitamin B12 is usually from supplements. Ask your doctor before taking more.",
            "Vitamin B12 is in the usual range.",
            "विटामिन बी12 की कमी आम है और इससे थकान, हाथ-पैर में झुनझुनी या खून की कमी हो सकती है।",
            "ज़्यादा विटामिन बी12 आम तौर पर सप्लीमेंट से होता है। और न लें, पहले डॉक्टर से पूछें।",
            "विटामिन बी12 सामान्य रेंज में है।",
        ),
    },
    {
        "id": "uric_acid", "name": "Uric acid", "name_hi": "यूरिक एसिड", "unit": "mg/dL", "low": 3.5, "high": 7.2,
        "aliases": ["serum uric acid", "uric acid", "यूरिक एसिड"],
        "explain": _ex(
            "Low uric acid is rarely a concern on its own.",
            "High uric acid can lead to joint pain (gout) or kidney stones. Hydration and diet review with a doctor help.",
            "Uric acid is in the usual range.",
            "कम यूरिक एसिड अकेले में शायद ही चिंता की बात है।",
            "ज़्यादा यूरिक एसिड से जोड़ों में दर्द (गाउट) या पथरी हो सकती है। पानी और खानपान के बारे में डॉक्टर से सलाह लें।",
            "यूरिक एसिड सामान्य रेंज में है।",
        ),
    },
]


def _load_sample_reports() -> list[dict]:
    path = DATA_DIR / "sample_reports.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    return data["samples"]


SAMPLE_REPORTS: list[dict] = _load_sample_reports()


CRITICAL_THRESHOLDS: dict[str, tuple[float | None, float | None]] = {
    "haemoglobin": (7.0, None),
    "wbc": (None, 30000.0),
    "platelets": (20000.0, None),
    "fasting_glucose": (50.0, 400.0),
    "creatinine": (None, 4.0),
}


def _fmt(value: float) -> str:
    """Format numeric lab values cleanly without trailing .0."""
    num = float(value)
    if num.is_integer():
        return f"{int(num):,}"
    return f"{round(num, 2):g}"


def _alias_pattern(alias: str) -> re.Pattern:
    escaped = re.escape(alias.lower())
    if re.search(r"[a-z]", alias):
        return re.compile(r"(?<![a-z0-9])" + escaped + r"(?![a-z0-9])")
    return re.compile(escaped)


def _first_number(text: str) -> float | None:
    cleaned = re.sub(r"\([^)]*\)", " ", text)
    cleaned = re.sub(r"\b25[\s-]*oh\b|\b25[\s-]*hydroxy\b", " ", cleaned)
    match = re.search(r"(?<![\d.,])(\d[\d,]*(?:\.\d+)?)", cleaned)
    if not match:
        return None
    try:
        return float(match.group(1).replace(",", ""))
    except ValueError:
        return None


def summarize_report(text: str) -> dict:
    if not text or len(text.strip()) < 5:
        raise ValueError("Paste a lab report with test names and numbers.")
    found: dict[str, float] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip().lower()
        if not line or len(found) == len(ANALYTES):
            continue
        for analyte in ANALYTES:
            if analyte["id"] in found:
                continue
            for alias in analyte["aliases"]:
                match = _alias_pattern(alias).search(line)
                if not match:
                    continue
                window = line[max(0, match.start() - 12):min(len(line), match.end() + 12)]
                if any(_alias_pattern(stop).search(window) for stop in analyte.get("skip_if", [])):
                    continue
                value = _first_number(line[match.end():])
                if value is not None:
                    found[analyte["id"]] = value
                break
    if not found:
        raise ValueError("No lab values found. Paste a report that has test names and numbers, such as 'Hemoglobin 11.2 g/dL'.")

    values: list[dict] = []
    abnormal: list[dict] = []
    critical_items: list[dict] = []
    for analyte in ANALYTES:
        if analyte["id"] not in found:
            continue
        value = found[analyte["id"]]
        if value < analyte["low"]:
            status = "low"
        elif value > analyte["high"]:
            status = "high"
        else:
            status = "normal"
        crit_low, crit_high = CRITICAL_THRESHOLDS.get(analyte["id"], (None, None))
        is_critical = bool((crit_low is not None and value < crit_low) or (crit_high is not None and value > crit_high))
        explanation, explanation_hi = analyte["explain"][status]
        entry = {
            "id": analyte["id"],
            "name": analyte["name"],
            "name_hi": analyte["name_hi"],
            "value": int(value) if float(value).is_integer() else value,
            "value_text": _fmt(value),
            "unit": analyte["unit"],
            "status": status,
            "critical": is_critical,
            "reference_low": analyte["low"],
            "reference_high": analyte["high"],
            "reference_text": f"{_fmt(analyte['low'])} to {_fmt(analyte['high'])} {analyte['unit']}",
            "reference_text_hi": f"{_fmt(analyte['low'])} से {_fmt(analyte['high'])} {analyte['unit']}",
            "explanation": explanation,
            "explanation_hi": explanation_hi,
        }
        values.append(entry)
        if status != "normal":
            abnormal.append(entry)
        if is_critical:
            critical_items.append(entry)

    total = len(values)
    count = len(abnormal)
    crit_count = len(critical_items)
    if count:
        names_en = ", ".join(v["name"].split(" (")[0] for v in abnormal)
        names_hi = ", ".join(v["name_hi"].split(" (")[0] for v in abnormal)
        summary = f"Found {total} key values in the sample chart. {count} are outside the usual range: {names_en}. Show this to your doctor and ask what they mean for you."
        summary_hi = f"नमूना चार्ट में {total} मुख्य मान मिले। इनमें से {count} सामान्य रेंज से बाहर हैं: {names_hi}। यह रिपोर्ट डॉक्टर को दिखाएँ और पूछें कि आपके लिए इनका क्या मतलब है।"
    else:
        summary = f"Found {total} key values in the sample chart. All are inside the usual adult ranges. Keep the report for your next doctor visit."
        summary_hi = f"नमूना चार्ट में {total} मुख्य मान मिले। सभी सामान्य वयस्क रेंज के अंदर हैं। अगली डॉक्टर मुलाकात के लिए रिपोर्ट संभालकर रखें।"
    if crit_count:
        crit_en = ", ".join(v["name"].split(" (")[0] for v in critical_items)
        crit_hi = ", ".join(v["name_hi"].split(" (")[0] for v in critical_items)
        summary = f"Urgent: {crit_en} {'is' if crit_count == 1 else 'are'} in a very high or very low range. Please seek prompt medical attention. " + summary
        summary_hi = f"तुरंत ध्यान दें: {crit_hi} का स्तर बहुत कम या बहुत ज़्यादा है। कृपया जल्द से जल्द डॉक्टर से मिलें। " + summary_hi
    summary += " Reference ranges differ by lab, age and sex."
    summary_hi += " संदर्भ रेंज लैब, उम्र और लिंग के अनुसार बदल सकती हैं।"

    return {
        "values": values,
        "abnormal_count": count,
        "critical_count": crit_count,
        "total_count": total,
        "summary": summary,
        "summary_hi": summary_hi,
        "disclaimer": DISCLAIMER_EN,
        "disclaimer_hi": DISCLAIMER_HI,
    }
