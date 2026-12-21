"""Bill Check: compare a hospital quote against TRACE benchmark ranges."""
from __future__ import annotations

import difflib
import re

from .cost_model import estimate_cost, load_treatments

DISCLAIMER_EN = "Bill Check compares your quote with a synthetic sample benchmark. It is not proof of overcharging. Use it to ask the hospital for a written breakdown."
DISCLAIMER_HI = "बिल चेक आपके कोटेशन की तुलना नमूना अनुमान से करता है। यह ज़्यादा वसूली का सबूत नहीं है। इसका उपयोग अस्पताल से लिखित ब्योरा मांगने के लिए करें।"
FLAG_THRESHOLD = 1.20  # more than 20 percent above the top of the benchmark range

CATEGORY_PATTERNS: list[tuple[str, list[str]]] = [
    ("follow_up", [r"follow[\s-]?up", r"physio\w*", r"review", r"dressing", r"rehab\w*", r"फॉलो", r"फिजियो", r"दोबारा"]),
    ("room", [r"\broom\b", r"\bbed\b", r"\bward\b", r"\bicu\b", r"nursing", r"admission", r"कमरा", r"वार्ड", r"बेड", r"आईसीयू"]),
    ("consultation", [r"consult\w*", r"\bopd\b", r"doctor fee", r"physician fee", r"visit", r"परामर्श", r"डॉक्टर"]),
    ("medicines", [r"medicine\w*", r"\bdrugs?\b", r"pharmacy", r"injection\w*", r"\biv\b", r"consumable\w*", r"दवा", r"इंजेक्शन"]),
    ("diagnostics", [r"diagnos\w*", r"test\w*", r"scan\w*", r"\bmri\b", r"\bct\b", r"x[\s-]?ray", r"\blab\b", r"blood", r"pathology", r"ultrasound", r"\becg\b", r"जांच", r"स्कैन", r"टेस्ट", r"एक्स-रे"]),
    ("procedure", [r"surg\w*", r"procedure", r"operation", r"surgeon", r"\bot\b", r"theatre", r"implant", r"stent", r"lens", r"ऑपरेशन", r"सर्जरी", r"प्रक्रिया", r"इम्प्लांट", r"स्टेंट"]),
]


def _to_amount(value) -> float:
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value or "").replace("₹", "").replace(",", "").strip()
    try:
        return float(text)
    except ValueError:
        return 0.0


def _parse_lines(lines) -> list[dict]:
    parsed: list[dict] = []
    for raw in lines or []:
        if isinstance(raw, dict):
            label = str(raw.get("label") or raw.get("description") or raw.get("name") or "Line item").strip()
            amount = _to_amount(raw.get("amount", raw.get("price", 0)))
            category = raw.get("category")
        else:
            text = str(raw).strip()
            cleaned = re.sub(r"(?:/-|\s*\([^)]*\))\s*$", "", text).strip()
            match = re.search(r"(\d[\d,]*(?:\.\d+)?)\s*$", cleaned)
            amount = _to_amount(match.group(1)) if match else 0.0
            label = cleaned[: match.start()].strip(" :-₹") if match else cleaned
            label = re.sub(r"(?:\bRs\.?|\bINR)\s*$", "", label, flags=re.IGNORECASE).strip(" :-")
            category = None
        if not label or amount <= 0:
            continue
        parsed.append({"label": label[:120], "amount": amount, "category": category})
    return parsed


def _detect_category(label: str) -> str | None:
    low = label.lower()
    for category, patterns in CATEGORY_PATTERNS:
        for pattern in patterns:
            if re.search(pattern, low):
                return category
    return None


def _fuzzy_treatment(label: str) -> str | None:
    low = label.strip().lower()
    if len(low) < 3:
        return None
    treatments = load_treatments()
    names = {t["name"].lower(): t["name"] for t in treatments}
    if low in names:
        return names[low]
    matches = difflib.get_close_matches(low, list(names.keys()), n=1, cutoff=0.55)
    return names[matches[0]] if matches else None


def _rupees(value: float) -> str:
    return f"₹{int(round(value)):,}"


def bill_check(treatment_id: str, city: str, hospital_type: str, quoted_total: float, lines=None) -> dict:
    quoted = _to_amount(quoted_total)
    if quoted <= 0:
        raise ValueError("Enter a quoted total above zero.")
    bench = estimate_cost(treatment_id, city, hospital_type, "semi_private")
    mid, low, high = bench["mid"], bench["low"], bench["high"]
    items = {item["key"]: item for item in bench["items"]}
    treatment_name = bench["treatment_name"]
    city_name = bench["city"]
    ht_label = bench["hospital_type"]

    pct_above_mid = (quoted - mid) / mid * 100.0 if mid else 0.0
    pct_over_high = (quoted - high) / high * 100.0 if high else 0.0

    flags: list[dict] = []
    if quoted < low * 0.70:
        verdict = "low"
    elif quoted > high * FLAG_THRESHOLD:
        verdict = "very_high"
    elif quoted > high:
        verdict = "high"
    else:
        verdict = "fair"

    if verdict == "very_high":
        flags.append(
            {
                "label": "Quoted total",
                "amount": int(round(quoted)),
                "benchmark_low": low,
                "benchmark_high": high,
                "percent_above": round(pct_over_high, 1),
                "message": f"The quoted total is {round(pct_over_high)}% above the top of the benchmark range ({_rupees(low)} to {_rupees(high)}) for {treatment_name} at a {ht_label} hospital in {city_name}. Ask for a written itemized bill and a second opinion.",
                "message_hi": f"कोटेशन की कुल राशि {city_name} के {bench['hospital_type_hi']} अस्पताल में {bench['treatment_name_hi']} के अनुमानित दायरे ({_rupees(low)} से {_rupees(high)}) से {round(pct_over_high)}% ऊपर है। लिखित और मदवार बिल मांगें और दूसरी राय लें।",
            }
        )

    lines_checked: list[dict] = []
    parsed = _parse_lines(lines)
    for line in parsed:
        category = line.get("category") if line.get("category") in items else _detect_category(line["label"])
        entry = {
            "label": line["label"],
            "matched_treatment": _fuzzy_treatment(line["label"]),
            "amount": int(round(line["amount"])),
            "category": category,
            "status": "unmatched",
            "benchmark_low": None,
            "benchmark_high": None,
            "benchmark_mid": None,
            "potential_savings": 0,
            "percent_above": None,
            "message": None,
            "message_hi": None,
        }
        if category and category in items:
            bench_item = items[category]
            entry["benchmark_low"] = bench_item["low"]
            entry["benchmark_high"] = bench_item["high"]
            entry["benchmark_mid"] = bench_item["mid"]
            entry["benchmark_label"] = bench_item["label"]
            entry["benchmark_label_hi"] = bench_item["label_hi"]
            entry["potential_savings"] = max(0, int(round(line["amount"] - bench_item["high"])))
            pct_over = (line["amount"] - bench_item["high"]) / bench_item["high"] * 100.0 if bench_item["high"] else 0.0
            if line["amount"] > bench_item["high"] * FLAG_THRESHOLD:
                entry["status"] = "flagged"
                entry["percent_above"] = round(pct_over, 1)
                entry["message"] = f"{line['label']} is {round(pct_over)}% above the top of the {bench_item['label'].lower()} benchmark ({_rupees(bench_item['low'])} to {_rupees(bench_item['high'])}). Ask the hospital to explain this line."
                entry["message_hi"] = f"{line['label']} {bench_item['label_hi']} के अनुमानित दायरे ({_rupees(bench_item['low'])} से {_rupees(bench_item['high'])}) से {round(pct_over)}% ऊपर है। अस्पताल से इस लाइन की जानकारी मांगें।"
                flags.append(
                    {
                        "label": line["label"],
                        "amount": int(round(line["amount"])),
                        "benchmark_low": bench_item["low"],
                        "benchmark_high": bench_item["high"],
                        "percent_above": round(pct_over, 1),
                        "message": entry["message"],
                        "message_hi": entry["message_hi"],
                    }
                )
            elif line["amount"] > bench_item["high"]:
                entry["status"] = "above_range"
                entry["percent_above"] = round(pct_over, 1)
                entry["message"] = f"This line is above the top of the benchmark range but within 20% of it. Ask for a breakdown."
                entry["message_hi"] = "यह लाइन अनुमानित दायरे से ऊपर है, पर 20% के अंदर है। ब्योरा मांगें।"
            elif line["amount"] < bench_item["low"] * 0.7:
                entry["status"] = "below_range"
                entry["percent_above"] = round(pct_over, 1)
                entry["message"] = "This line is well below the usual sample range. Check what is included."
                entry["message_hi"] = "यह लाइन सामान्य नमूना दायरे से काफी नीचे है। जांचें कि क्या शामिल है।"
            else:
                entry["status"] = "ok"
                entry["percent_above"] = round(pct_over, 1)
                entry["message"] = "Inside the benchmark range."
                entry["message_hi"] = "अनुमानित दायरे के अंदर।"
        else:
            entry["message"] = "No matching benchmark line. Check this item against your doctor's advice."
            entry["message_hi"] = "इस लाइन का कोई अनुमानित मानक नहीं मिला। डॉक्टर की सलाह से इस मद को जांचें।"
        lines_checked.append(entry)

    if parsed:
        # Check aggregated spend per category when multiple lines share a category.
        cat_totals: dict[str, float] = {}
        cat_counts: dict[str, int] = {}
        for entry in lines_checked:
            cat = entry.get("category")
            if cat and cat in items:
                cat_totals[cat] = cat_totals.get(cat, 0.0) + entry["amount"]
                cat_counts[cat] = cat_counts.get(cat, 0) + 1
        for cat, cat_sum in cat_totals.items():
            if cat_counts[cat] <= 1:
                continue
            bench_item = items[cat]
            if cat_sum > bench_item["high"] * FLAG_THRESHOLD:
                pct_over = (cat_sum - bench_item["high"]) / bench_item["high"] * 100.0 if bench_item["high"] else 0.0
                flags.append(
                    {
                        "label": f"{bench_item['label']} (combined {cat_counts[cat]} lines)",
                        "amount": int(round(cat_sum)),
                        "benchmark_low": bench_item["low"],
                        "benchmark_high": bench_item["high"],
                        "percent_above": round(pct_over, 1),
                        "message": f"Combined {bench_item['label'].lower()} lines total {_rupees(cat_sum)}, which is {round(pct_over)}% above the top of the benchmark ({_rupees(bench_item['low'])} to {_rupees(bench_item['high'])}).",
                        "message_hi": f"{bench_item['label_hi']} की सभी मदों का कुल जोड़ {_rupees(cat_sum)} है, जो अनुमानित दायरे ({_rupees(bench_item['low'])} से {_rupees(bench_item['high'])}) से {round(pct_over)}% ऊपर है।",
                    }
                )

        line_sum = sum(l["amount"] for l in parsed)
        if quoted > 0 and abs(line_sum - quoted) / quoted > 0.10:
            diff_pct = (line_sum - quoted) / quoted * 100.0
            direction = "more" if line_sum > quoted else "less"
            direction_hi = "ज़्यादा" if line_sum > quoted else "कम"
            label = "Line items vs quoted total"
            message = f"The line items add up to {_rupees(line_sum)}, which is {abs(round(diff_pct))}% {direction} than the quoted total of {_rupees(quoted)}. Ask for a corrected bill."
            message_hi = f"मदों का जोड़ {_rupees(line_sum)} है, जो कोटेशन की कुल राशि {_rupees(quoted)} से {abs(round(diff_pct))}% {direction_hi} है। सुधरा हुआ बिल मांगें।"
            flags.append(
                {
                    "label": label,
                    "amount": int(round(line_sum)),
                    "benchmark_low": int(round(quoted)),
                    "benchmark_high": int(round(quoted)),
                    "percent_above": round(diff_pct, 1),
                    "message": message,
                    "message_hi": message_hi,
                }
            )

    base_kind = f"{ht_label} hospital in {city_name}"
    base_kind_hi = f"{city_name} के {bench['hospital_type_hi']} अस्पताल"
    tname = treatment_name
    tname_hi = bench["treatment_name_hi"]
    if verdict == "very_high":
        summary = f"This quote is {round(pct_over_high)}% above the top of the TRACE benchmark range for {tname} at a {base_kind}. Ask for a written itemized bill and a second opinion."
        summary_hi = f"यह कोटेशन {base_kind_hi} में {tname_hi} के TRACE अनुमानित दायरे से {round(pct_over_high)}% ऊपर है। लिखित मदवार बिल मांगें और दूसरी राय लें।"
    elif verdict == "high":
        summary = f"This quote is {round(pct_over_high)}% above the top of the benchmark range for {tname} at a {base_kind}. It is on the high side. Ask the hospital to explain the extra items."
        summary_hi = f"यह कोटेशन {base_kind_hi} में {tname_hi} के अनुमानित दायरे से {round(pct_over_high)}% ऊपर है। यह थोड़ा ज़्यादा है। अस्पताल से अतिरिक्त मदों की जानकारी मांगें।"
    elif verdict == "low":
        below = round((low - quoted) / low * 100.0)
        summary = f"This quote is {below}% below the bottom of the benchmark range for {tname} at a {base_kind}. Check that tests, medicines and follow-up visits are included."
        summary_hi = f"यह कोटेशन {base_kind_hi} में {tname_hi} के अनुमानित दायरे से {below}% नीचे है। जांचें कि जांच, दवाइयाँ और फॉलो-अप शामिल हैं या नहीं।"
    else:
        summary = f"This quote sits inside the TRACE benchmark range of {_rupees(low)} to {_rupees(high)} for {tname} at a {base_kind}. That does not confirm the bill is correct, so still ask for an itemized copy."
        summary_hi = f"यह कोटेशन {base_kind_hi} में {tname_hi} के TRACE अनुमानित दायरे {_rupees(low)} से {_rupees(high)} के अंदर है। इससे बिल सही साबित नहीं होता, इसलिए मदवार प्रति ज़रूर मांगें।"

    total_savings = sum(e.get("potential_savings", 0) for e in lines_checked)
    if not lines_checked and quoted > high:
        total_savings = int(round(quoted - high))

    return {
        "verdict": verdict,
        "percent_above_mid": round(pct_above_mid, 1),
        "percent_above_high": round(pct_over_high, 1),
        "quoted_total": int(round(quoted)),
        "benchmark_low": low,
        "benchmark_mid": mid,
        "benchmark_high": high,
        "potential_savings": total_savings,
        "benchmark_confidence": bench["confidence"],
        "treatment_id": treatment_id,
        "treatment_name": treatment_name,
        "treatment_name_hi": bench["treatment_name_hi"],
        "city": city_name,
        "hospital_type": bench["hospital_type"],
        "flags": flags,
        "flags_count": len(flags),
        "lines_checked": lines_checked,
        "line_items_sum": int(round(sum(l["amount"] for l in parsed))) if parsed else None,
        "summary": summary,
        "summary_hi": summary_hi,
        "disclaimer": DISCLAIMER_EN,
        "disclaimer_hi": DISCLAIMER_HI,
        "source_note": bench["source_note"],
    }
