export type IntentType = 'health' | 'hospitals' | 'cost' | 'report';

export type StepId =
  | 'welcome'
  | 'health_symptoms'
  | 'health_duration'
  | 'health_severity'
  | 'health_age'
  | 'health_result'
  | 'hospitals_city'
  | 'hospitals_specialty'
  | 'hospitals_result'
  | 'cost_treatment'
  | 'cost_city'
  | 'cost_type'
  | 'cost_result'
  | 'report_input'
  | 'report_result';

export type Alternate = { specialty: string; specialty_hi: string; name: string; confidence: number };

export type ChatReply = {
  log_id?: number;
  query: string;
  language: string;
  emergency: boolean;
  emergency_message: string | null;
  emergency_message_hi: string | null;
  red_flag: { id: string; title: string; title_hi?: string; matched: string } | null;
  specialty: string | null;
  specialty_hi: string | null;
  confidence: number;
  alternates: Alternate[];
  reason: string;
  reason_hi: string;
  low_confidence: boolean;
  disclaimer: string;
  disclaimer_hi: string;
  nearby_emergency_facilities?: { id: number; name: string; area: string; city: string; type: string }[];
  source_citation?: {
    treatment_id: string;
    treatment_name: string;
    hospital_name: string;
    sample_price: number | null;
    basis: string;
    is_verified_quote: boolean;
  };
};

export type HospitalPreview = {
  id: number;
  name: string;
  city: string;
  area: string;
  type: string;
  price_band: string;
  emergency: boolean;
};

export type EstimateResult = {
  treatment_id: string;
  treatment_name: string;
  treatment_name_hi: string;
  city: string;
  hospital_type: string;
  hospital_type_hi: string;
  room_class: string;
  room_class_hi: string;
  low: number;
  mid: number;
  high: number;
  confidence: string;
  disclaimer: string;
  disclaimer_hi: string;
};

export type ReportResult = {
  total_count: number;
  abnormal_count: number;
  critical_count?: number;
  summary: string;
  summary_hi: string;
  disclaimer: string;
  disclaimer_hi: string;
};

export type QuickOption = {
  id: string;
  label: string;
  labelHi: string;
  value: string;
  skippable?: boolean;
};

export type ChatTurn = {
  id: number;
  role: 'assistant' | 'patient';
  text?: string;
  textHi?: string;
  kind?: 'welcome' | 'question' | 'triage' | 'hospitals' | 'cost' | 'report';
  triage?: ChatReply;
  hospitals?: { items: HospitalPreview[]; city: string; specialty: string };
  estimate?: EstimateResult;
  report?: ReportResult;
};

export type HealthContext = {
  symptoms: string;
  duration: string;
  severity: string;
  ageGroup: string;
};

export type AssistantSnapshot = {
  step: StepId;
  intent: IntentType | null;
  city: string;
  hospitalSpecialty: string;
  treatmentId: string;
  hospitalType: string;
  health: HealthContext;
  turns: ChatTurn[];
};

export const STORAGE_KEY = 'trace_assistant_state_v1';

export const INTENT_OPTIONS: { id: IntentType; label: string; labelHi: string; desc: string; descHi: string }[] = [
  {
    id: 'health',
    label: 'I have a health concern.',
    labelHi: 'मुझे स्वास्थ्य से जुड़ी कोई समस्या है।',
    desc: 'Guided symptom check & specialty match',
    descHi: 'लक्षणों की जांच और सही विभाग का सुझाव',
  },
  {
    id: 'hospitals',
    label: 'I want to find a doctor or hospital.',
    labelHi: 'मैं डॉक्टर या अस्पताल खोजना चाहता/चाहती हूँ।',
    desc: 'Search & compare verified listings',
    descHi: 'अस्पतालों को खोजें और तुलना करें',
  },
  {
    id: 'cost',
    label: 'I want to estimate treatment costs.',
    labelHi: 'मैं इलाज का अनुमानित खर्च जानना चाहता/चाहती हूँ।',
    desc: 'Indicative ML cost range & breakdown',
    descHi: 'अनुमानित खर्च और पूरा विवरण',
  },
  {
    id: 'report',
    label: 'I need help understanding a medical report.',
    labelHi: 'मुझे मेडिकल रिपोर्ट समझने में मदद चाहिए।',
    desc: 'Plain-language lab value summary',
    descHi: 'लैब रिपोर्ट को आसान शब्दों में समझें',
  },
];

export const SYMPTOM_CHIPS: QuickOption[] = [
  { id: 'knee', label: 'Knee pain while walking', labelHi: 'चलने पर घुटने में दर्द', value: 'Knee pain while walking' },
  { id: 'fever', label: 'Fever and chills', labelHi: 'बुखार और ठंड लगना', value: 'Fever and chills' },
  { id: 'rash', label: 'Itching rash on my arm', labelHi: 'हाथ पर खुजली वाले दाने', value: 'Itching rash on my arm' },
  { id: 'headache', label: 'Frequent headache & dizziness', labelHi: 'सिरदर्द और चक्कर आना', value: 'Frequent headache and dizziness' },
  { id: 'chest', label: 'Chest pain', labelHi: 'सीने में दर्द', value: 'Chest pain' },
];

export const DURATION_OPTIONS: QuickOption[] = [
  { id: 'today', label: 'Started today', labelHi: 'आज ही शुरू हुआ', value: 'started today' },
  { id: 'days', label: '2–3 days', labelHi: '2–3 दिन से', value: 'for 2 to 3 days' },
  { id: 'weeks', label: '1–2 weeks', labelHi: '1–2 हफ्ते से', value: 'for 1 to 2 weeks' },
  { id: 'month', label: 'Over a month', labelHi: 'एक महीने से ज़्यादा', value: 'for over a month' },
  { id: 'skip', label: 'Skip', labelHi: 'छोड़ें', value: '', skippable: true },
];

export const SEVERITY_OPTIONS: QuickOption[] = [
  { id: 'mild', label: 'Mild & manageable', labelHi: 'हल्का / सामान्य', value: 'mild and manageable' },
  { id: 'moderate', label: 'Moderate or getting worse', labelHi: 'मध्यम या बढ़ रहा है', value: 'moderate and worsening' },
  { id: 'severe', label: 'Severe or sudden', labelHi: 'तेज़ या अचानक शुरू हुआ', value: 'severe and sudden' },
  { id: 'skip', label: 'Skip', labelHi: 'छोड़ें', value: '', skippable: true },
];

export const AGE_OPTIONS: QuickOption[] = [
  { id: 'child', label: 'Child / Teen (under 18)', labelHi: 'बच्चा / किशोर (18 से कम)', value: 'for a child' },
  { id: 'adult', label: 'Adult (18–59)', labelHi: 'वयस्क (18–59)', value: 'adult' },
  { id: 'senior', label: 'Senior (60+)', labelHi: 'वरिष्ठ (60+)', value: 'senior citizen age 65' },
  { id: 'skip', label: 'Skip', labelHi: 'छोड़ें', value: '', skippable: true },
];

export const CITY_OPTIONS: QuickOption[] = [
  { id: 'Indore', label: 'Indore', labelHi: 'इंदौर', value: 'Indore' },
  { id: 'Bhopal', label: 'Bhopal', labelHi: 'भोपाल', value: 'Bhopal' },
];

export const HOSPITAL_TYPE_OPTIONS: QuickOption[] = [
  { id: 'private', label: 'Private hospital', labelHi: 'प्राइवेट अस्पताल', value: 'private' },
  { id: 'trust', label: 'Trust / charitable', labelHi: 'ट्रस्ट अस्पताल', value: 'trust' },
  { id: 'government', label: 'Government hospital', labelHi: 'सरकारी अस्पताल', value: 'government' },
];

/** Detect user intent when they type free text on the welcome screen. */
export function detectIntentFromText(text: string): IntentType {
  const low = text.toLowerCase();
  if (/\b(report|lab|cbc|hba1c|haemoglobin|hemoglobin|thyroid|tsh|cholesterol|sugar test|रिपोर्ट|जांच)\b/.test(low)) {
    return 'report';
  }
  if (/\b(cost|price|estimate|charge|bill|fees|expense|kitna|kharch|खर्च|अनुमान|फीस|दाम)\b/.test(low)) {
    return 'cost';
  }
  if (/\b(hospital|doctor|clinic|near me|compare|specialist near|अस्पताल|डॉक्टर|नज़दीकी)\b/.test(low)) {
    return 'hospitals';
  }
  return 'health';
}

/** Combine collected health answers into a single clean symptom query for /api/assistant/chat. */
export function buildTriageQuery(health: HealthContext): string {
  const parts = [health.symptoms.trim()];
  if (health.duration) parts.push(health.duration);
  if (health.severity) parts.push(health.severity);
  if (health.ageGroup) parts.push(health.ageGroup);
  return parts.filter(Boolean).join(', ');
}

export function getHealthProgress(step: StepId): { current: number; total: number } | null {
  switch (step) {
    case 'health_symptoms':
      return { current: 1, total: 4 };
    case 'health_duration':
      return { current: 2, total: 4 };
    case 'health_severity':
      return { current: 3, total: 4 };
    case 'health_age':
      return { current: 4, total: 4 };
    default:
      return null;
  }
}

export function createInitialSnapshot(): AssistantSnapshot {
  return {
    step: 'welcome',
    intent: null,
    city: 'Indore',
    hospitalSpecialty: '',
    treatmentId: 'knee_replacement',
    hospitalType: 'private',
    health: { symptoms: '', duration: '', severity: '', ageGroup: '' },
    turns: [{ id: 1, role: 'assistant', kind: 'welcome' }],
  };
}
