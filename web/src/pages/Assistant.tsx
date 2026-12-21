import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AgentChatCards, type AgentChatMessage } from '../components/AgentConversationCards';
import {
  CostResultCard,
  HealthcareBot,
  HospitalListCard,
  ReportResultCard,
  TriageResultCard,
  WelcomeCard,
  type BotState,
} from '../components/AssistantCards';
import { ErrorNote } from '../components/ui';
import { useI18n } from '../i18n';
import { api, ApiError, queryString, uploadDocumentFile } from '../lib/api';
import { useAuth, useHealthcareContext } from '../state';
import {
  AGE_OPTIONS,
  BILL_AMOUNT_OPTIONS,
  BLOOD_GROUP_OPTIONS,
  CITY_OPTIONS,
  CLARIFY_INTENT_OPTIONS,
  DURATION_OPTIONS,
  HOSPITAL_TYPE_OPTIONS,
  SCHEME_ELIGIBILITY_OPTIONS,
  SCHEME_STATE_OPTIONS,
  SCHEME_SUPPORT_OPTIONS,
  SCHEME_TREATMENT_OPTIONS,
  SEVERITY_OPTIONS,
  STORAGE_KEY,
  SYMPTOM_CHIPS,
  buildTriageQuery,
  createInitialSnapshot,
  detectIntentFromText,
  extractAmountFromText,
  getHealthProgress,
  type AssistantSnapshot,
  type BillCheckPreview,
  type ChatReply,
  type ChatTurn,
  type EstimateResult,
  type HospitalPreview,
  type IntentType,
  type QuickOption,
  type ReportResult,
  type SchemePreview,
  type StepId,
} from '../lib/assistantFlow';

type Treatment = { id: string; name: string; name_hi: string; specialty: string };

const SPECIALTY_CHIPS = [
  'general_medicine',
  'cardiology',
  'orthopedics',
  'dermatology',
  'pediatrics',
  'gynecology',
  'neurology',
];

function loadSavedSnapshot(): AssistantSnapshot {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AssistantSnapshot;
      if (parsed && Array.isArray(parsed.turns) && parsed.turns.length > 0) return parsed;
    }
  } catch {
    // ignore corrupted storage
  }
  return createInitialSnapshot();
}

export default function Assistant() {
  const { t, lang, pick } = useI18n();
  const { user, welcomePending, markWelcomeDone } = useAuth();
  const { updateHealthcareContext, resetHealthcareContext } = useHealthcareContext();
  const [agentMode, setAgentMode] = useState(false);
  const [welcomeText, setWelcomeText] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [agentMessages, setAgentMessages] = useState<AgentChatMessage[]>([]);
  const [agentActivity, setAgentActivity] = useState<{ id: number; task_id: number | null; event_type: string; created_at: string | null }[]>([]);
  const [showActivity, setShowActivity] = useState(false);
  const [agentSessionId, setAgentSessionId] = useState<number | null>(null);
  const [agentInput, setAgentInput] = useState('');
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const agentLogRef = useRef<HTMLDivElement | null>(null);
  const agentDocFileRef = useRef<HTMLInputElement | null>(null);

  const [snap, setSnap] = useState<AssistantSnapshot>(loadSavedSnapshot);
  const [undoStack, setUndoStack] = useState<AssistantSnapshot[]>([]);
  const [closingChat, setClosingChat] = useState(false);
  const [schemeSupport, setSchemeSupport] = useState('');
  const [schemeState, setSchemeState] = useState('Madhya Pradesh');
  const [schemeNeedsSurgery, setSchemeNeedsSurgery] = useState(false);
  const [billQuotedAmount, setBillQuotedAmount] = useState<number | null>(null);
  const [bloodQueryCtx, setBloodQueryCtx] = useState<{ message: string; bloodGroup: string; city: string }>({ message: '', bloodGroup: '', city: '' });
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceOutEnabled, setVoiceOutEnabled] = useState(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window
  );
  const [speaking, setSpeaking] = useState(false);
  const [mouthOpen, setMouthOpen] = useState(0);
  const [responding, setResponding] = useState(false);
  const [levels, setLevels] = useState<number[]>([0.25, 0.45, 0.7, 0.5, 0.85, 0.6, 0.35, 0.55, 0.3]);
  const [error, setError] = useState<string | null>(null);

  const logRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const baseInputRef = useRef('');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mouthDecayRef = useRef<number | null>(null);
  const boundarySeenRef = useRef(false);
  const fallbackCadenceRef = useRef<number | null>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const speechRunIdRef = useRef<number>(0);
  const lastSpokenTurnIdRef = useRef<number>(
    loadSavedSnapshot().turns[loadSavedSnapshot().turns.length - 1]?.id || 1
  );
  const rafRef = useRef<number | null>(null);
  const turnSeq = useRef<number>(
    Math.max(1, ...loadSavedSnapshot().turns.map((item) => item.id || 1)) + 1
  );

  useEffect(() => {
    api<{ treatments: Treatment[] }>('/treatments')
      .then((data) => {
        if (data.treatments?.length) setTreatments(data.treatments);
      })
      .catch(() => undefined);
    api<{ consent: boolean; profile: { city?: string } | null }>('/profile')
      .then((p) => {
        if (p.consent && p.profile?.city) {
          setSnap((prev) => ({ ...prev, city: p.profile?.city || prev.city }));
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    } catch {
      // ignore quota errors
    }
  }, [snap]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [snap.turns, busy]);

  function stopAudioMeter() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  }

  async function startAudioMeter() {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 32;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const next = Array.from({ length: 9 }, (_, i) =>
          Math.max(0.18, Math.min(1, (data[i % data.length] || 0) / 170))
        );
        setLevels(next);
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // CSS keyframe fallback
    }
  }

  function stopSpeaking() {
    speechRunIdRef.current += 1;
    if (mouthDecayRef.current !== null) {
      window.clearTimeout(mouthDecayRef.current);
      mouthDecayRef.current = null;
    }
    if (fallbackCadenceRef.current !== null) {
      window.clearInterval(fallbackCadenceRef.current);
      fallbackCadenceRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
    }
    setSpeaking(false);
    setMouthOpen(0);
  }

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      voicesRef.current = window.speechSynthesis.getVoices() || [];
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  useEffect(() => {
    if (agentMode || !voiceOutEnabled) return;
    const last = snap.turns[snap.turns.length - 1];
    if (!last || last.id === lastSpokenTurnIdRef.current) return;
    lastSpokenTurnIdRef.current = last.id;
    if (last.role === 'assistant' && last.text && last.kind !== 'welcome') {
      speakText(last.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.turns, agentMode, voiceOutEnabled]);

  function speakText(
    text: string,
    opts?: { onComplete?: () => void; onAutoplayBlocked?: () => void }
  ) {
    if (!text.trim() || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      opts?.onComplete?.();
      return;
    }
    const wasActive = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    stopSpeaking();
    const runId = ++speechRunIdRef.current;
    const clean = text.replace(/[*_`#]/g, '').slice(0, 600);
    const utt = new SpeechSynthesisUtterance(clean);
    const voices = voicesRef.current.length ? voicesRef.current : window.speechSynthesis.getVoices();
    const hasHi = voices.some((v) => v.lang.toLowerCase().startsWith('hi'));
    const hasEnIn = voices.some((v) => v.lang.toLowerCase() === 'en-in');
    const targetLang = lang === 'hi' ? (hasHi ? 'hi-IN' : 'en-US') : (hasEnIn ? 'en-IN' : 'en-US');
    utt.lang = targetLang;
    utt.rate = 1.0;
    utt.volume = 1.0;
    boundarySeenRef.current = false;

    let started = false;
    const startCheckTimer = opts?.onAutoplayBlocked
      ? window.setTimeout(() => {
          if (runId === speechRunIdRef.current && !started && !window.speechSynthesis.speaking) {
            opts.onAutoplayBlocked?.();
          }
        }, 650)
      : null;

    utt.onstart = () => {
      if (runId !== speechRunIdRef.current) return;
      started = true;
      if (startCheckTimer !== null) window.clearTimeout(startCheckTimer);
      setAutoplayBlocked(false);
      setSpeaking(true);
      setMouthOpen(0.35);
      // Graceful fallback cadence only if OS/browser voice does not emit onboundary events
      fallbackCadenceRef.current = window.setInterval(() => {
        if (runId === speechRunIdRef.current && !boundarySeenRef.current && window.speechSynthesis.speaking) {
          setMouthOpen((prev) => (prev > 0.45 ? 0.2 : 0.72));
        }
      }, 170);
    };

    utt.onboundary = () => {
      if (runId !== speechRunIdRef.current) return;
      boundarySeenRef.current = true;
      setMouthOpen(0.88);
      if (mouthDecayRef.current !== null) window.clearTimeout(mouthDecayRef.current);
      mouthDecayRef.current = window.setTimeout(() => {
        if (runId === speechRunIdRef.current) setMouthOpen(0.18);
      }, 95);
    };

    utt.onend = () => {
      if (startCheckTimer !== null) window.clearTimeout(startCheckTimer);
      if (runId !== speechRunIdRef.current) return;
      stopSpeaking();
      opts?.onComplete?.();
    };
    utt.onerror = (ev: any) => {
      if (startCheckTimer !== null) window.clearTimeout(startCheckTimer);
      if (runId !== speechRunIdRef.current) return;
      stopSpeaking();
      if (ev?.error === 'not-allowed' && opts?.onAutoplayBlocked) {
        opts.onAutoplayBlocked();
      } else {
        opts?.onComplete?.();
      }
    };

    const doSpeak = () => {
      if (runId !== speechRunIdRef.current) return;
      try {
        window.speechSynthesis.resume?.();
        window.speechSynthesis.speak(utt);
      } catch {
        if (startCheckTimer !== null) window.clearTimeout(startCheckTimer);
        stopSpeaking();
        opts?.onAutoplayBlocked?.();
      }
    };
    if (wasActive) {
      window.setTimeout(doSpeak, 60);
    } else {
      doSpeak();
    }
  }

  useEffect(() => {
    return () => {
      stopSpeaking();
      stopAudioMeter();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  function nextId() {
    turnSeq.current += 1;
    return turnSeq.current;
  }

  function pushSnapshot(updater: (prev: AssistantSnapshot) => AssistantSnapshot) {
    setSnap((prev) => {
      setUndoStack((stack) => [...stack.slice(-12), prev]);
      return updater(prev);
    });
  }

  function goBack() {
    if (busy || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setSnap(prev);
    setError(null);
  }

  function resetConversation() {
    if (busy || closingChat) return;
    const clear = () => {
      const fresh = createInitialSnapshot();
      setUndoStack([]);
      setSnap(fresh);
      setInput('');
      setError(null);
      setClosingChat(false);
      resetHealthcareContext();
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    };
    if (!isWelcome) {
      setClosingChat(true);
      window.setTimeout(clear, 220);
    } else {
      clear();
    }
  }

  async function runSafetyAndTriage(query: string): Promise<ChatReply> {
    const history = snap.turns
      .filter((item) => item.role === 'patient' && item.text)
      .slice(-3)
      .map((item) => ({ role: 'patient', text: item.text }));
    return api<ChatReply>('/assistant/chat', {
      method: 'POST',
      body: { message: query, lang, city: snap.city, history },
    });
  }

  async function fetchHospitalPreview(city: string, specialty: string): Promise<HospitalPreview[]> {
    const qs = queryString({ city, specialty });
    const data = await api<{ items: HospitalPreview[] }>(`/hospitals${qs}`);
    return data.items || [];
  }

  async function selectIntent(intent: IntentType, initialFreeText?: string) {
    if (busy) return;
    setError(null);

    if (intent === 'health') {
      if (initialFreeText) {
        await handleHealthSymptoms(initialFreeText);
        return;
      }
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'health',
        step: 'health_symptoms',
        turns: [
          ...prev.turns,
          {
            id: nextId(),
            role: 'patient',
            text: 'I have a health concern.',
            textHi: 'मुझे स्वास्थ्य से जुड़ी कोई समस्या है।',
          },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'What symptoms are you experiencing right now? You can tap a common option below or type in your own words.',
            textHi: 'अभी आपको क्या लक्षण महसूस हो रहे हैं? आप नीचे से चुन सकते हैं या अपने शब्दों में लिख सकते हैं।',
          },
        ],
      }));
      return;
    }

    if (intent === 'hospitals') {
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'hospitals',
        step: 'hospitals_city',
        turns: [
          ...prev.turns,
          {
            id: nextId(),
            role: 'patient',
            text: initialFreeText || 'I want to find a doctor or hospital.',
            textHi: initialFreeText || 'मैं डॉक्टर या अस्पताल खोजना चाहता/चाहती हूँ।',
          },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'Which city are you looking for care in?',
            textHi: 'आप किस शहर में डॉक्टर या अस्पताल खोजना चाहते हैं?',
          },
        ],
      }));
      return;
    }

    if (intent === 'cost') {
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'cost',
        step: 'cost_treatment',
        turns: [
          ...prev.turns,
          {
            id: nextId(),
            role: 'patient',
            text: initialFreeText || 'I want to estimate treatment costs.',
            textHi: initialFreeText || 'मैं इलाज का अनुमानित खर्च जानना चाहता/चाहती हूँ।',
          },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'Which treatment or procedure would you like an indicative cost estimate for?',
            textHi: 'आप किस इलाज या जांच का अनुमानित खर्च जानना चाहते हैं?',
          },
        ],
      }));
      return;
    }

    if (intent === 'scheme') {
      const low = (initialFreeText || '').toLowerCase();
      const hasMP = low.includes('madhya pradesh') || low.includes('indore') || low.includes('bhopal');
      const inferredSupport = low.includes('insurance')
        ? 'insurance'
        : low.includes('financial') || low.includes('help for')
          ? 'financial'
          : low.includes('free') || low.includes('subsid')
            ? 'subsidised'
            : low.includes('eligib')
              ? 'eligibility'
              : '';
      if (inferredSupport && hasMP) {
        setSchemeSupport(inferredSupport);
        setSchemeNeedsSurgery(/surgery|operation|procedure/i.test(low));
        pushSnapshot((prev) => ({
          ...prev,
          intent: 'scheme',
          turns: [
            ...prev.turns,
            { id: nextId(), role: 'patient', text: initialFreeText || 'Find healthcare schemes', textHi: initialFreeText || 'स्वास्थ्य योजना खोजें' },
          ],
        }));
        await handleSchemeState({ id: 'mp', label: 'Madhya Pradesh', labelHi: 'मध्य प्रदेश', value: 'Madhya Pradesh' }, inferredSupport, true);
        return;
      }
      if (inferredSupport) {
        setSchemeSupport(inferredSupport);
        setSchemeNeedsSurgery(/surgery|operation|procedure/i.test(low));
        pushSnapshot((prev) => ({
          ...prev,
          intent: 'scheme',
          step: 'scheme_state',
          turns: [
            ...prev.turns,
            { id: nextId(), role: 'patient', text: initialFreeText || 'Find healthcare schemes', textHi: initialFreeText || 'स्वास्थ्य योजना खोजें' },
            {
              id: nextId(),
              role: 'assistant',
              kind: 'question',
              text: 'Which state are you applying from?',
              textHi: 'आप किस राज्य से आवेदन कर रहे हैं?',
            },
          ],
        }));
        return;
      }
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'scheme',
        step: 'scheme_support',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: initialFreeText || 'Will you help me find a scheme?', textHi: initialFreeText || 'क्या आप मुझे सरकारी योजना खोजने में मदद करेंगे?' },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: "Of course! I'd be happy to help you find healthcare schemes and benefits. What kind of support are you looking for?",
            textHi: 'बिल्कुल! मैं सरकारी स्वास्थ्य योजनाएँ और सहायता खोजने में आपकी मदद करूँगा। आप किस प्रकार की सहायता ढूंढ रहे हैं?',
          },
        ],
      }));
      return;
    }

    if (intent === 'bill') {
      const amt = initialFreeText ? extractAmountFromText(initialFreeText) : null;
      setBillQuotedAmount(amt);
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'bill',
        step: 'bill_treatment',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: initialFreeText || 'Check my hospital bill', textHi: initialFreeText || 'मेरा अस्पताल बिल जांचें' },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'I can compare your hospital bill against TRACE city benchmarks. Which treatment or procedure was this bill for?',
            textHi: 'मैं आपके अस्पताल के बिल की तुलना TRACE के शहर मानकों से कर सकता हूँ। यह बिल किस इलाज या प्रक्रिया के लिए है?',
          },
        ],
      }));
      return;
    }

    if (intent === 'care_plan') {
      const low = (initialFreeText || '').toLowerCase();
      const matchedTr = treatments.find((tr) => low.includes(tr.name.toLowerCase().split(' ')[0]));
      const hasBhopal = low.includes('bhopal');
      const hasIndore = low.includes('indore');
      if (matchedTr && (hasBhopal || hasIndore)) {
        const chosenCity = hasBhopal ? 'Bhopal' : 'Indore';
        pushSnapshot((prev) => ({
          ...prev,
          intent: 'care_plan',
          treatmentId: matchedTr.id,
          city: chosenCity,
          turns: [
            ...prev.turns,
            { id: nextId(), role: 'patient', text: initialFreeText || 'Create a care plan', textHi: initialFreeText || 'केयर प्लान बनाएँ' },
          ],
        }));
        await finishCarePlan(matchedTr.id, chosenCity, pick(matchedTr.name, matchedTr.name_hi), matchedTr.name_hi, true);
        return;
      }
      if (matchedTr) {
        pushSnapshot((prev) => ({
          ...prev,
          intent: 'care_plan',
          treatmentId: matchedTr.id,
          step: 'care_plan_city',
          turns: [
            ...prev.turns,
            { id: nextId(), role: 'patient', text: initialFreeText || 'Create a care plan', textHi: initialFreeText || 'केयर प्लान बनाएँ' },
            {
              id: nextId(),
              role: 'assistant',
              kind: 'question',
              text: `Which city is this Care Plan for (${pick(matchedTr.name, matchedTr.name_hi)})?`,
              textHi: `यह केयर प्लान किस शहर के लिए है (${matchedTr.name_hi})?`,
            },
          ],
        }));
        return;
      }
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'care_plan',
        step: 'care_plan_treatment',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: initialFreeText || 'Create a care plan', textHi: initialFreeText || 'केयर प्लान बनाएँ' },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'Which treatment or health goal should I create this Care Plan for?',
            textHi: 'आप किस इलाज या स्वास्थ्य लक्ष्य के लिए केयर प्लान बनाना चाहते हैं?',
          },
        ],
      }));
      return;
    }

    if (intent === 'blood_assistance') {
      const msg = initialFreeText || 'Find nearby blood banks';
      const low = msg.toLowerCase();
      const isTracking = /what happened to my blood|track blood|my blood request|status of my blood/.test(low);
      const hasCityOrLoc = /\b(indore|bhopal|delhi|mumbai|aiims|my hospital|choithram|hamidia|bansal|vijay nagar|mp nagar|\d{6})\b/i.test(low);
      const parsedBgMatch = low.match(/\b(ab|a|b|o)\s*([+-]|negative|neg|minus|-ve|nakaratmak|positive|pos|plus|\+ve|sakaratmak)\b/i);
      const inferredCity = low.includes('bhopal') || low.includes('aiims bhopal') || low.includes('hamidia')
        ? 'Bhopal'
        : low.includes('delhi')
          ? 'Delhi'
          : low.includes('mumbai')
            ? 'Mumbai'
            : hasCityOrLoc
              ? 'Indore'
              : '';
      if (isTracking || hasCityOrLoc) {
        await finishBloodHelp(msg, inferredCity || snap.city, '', msg, msg);
        return;
      }
      setBloodQueryCtx({ message: msg, bloodGroup: parsedBgMatch ? parsedBgMatch[0] : '', city: '' });
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'blood_assistance',
        step: 'blood_city',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: msg, textHi: msg },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: parsedBgMatch
              ? `Which city or hospital do you need ${parsedBgMatch[0].toUpperCase()} blood in — Indore, Bhopal, or another city?`
              : 'Which city or hospital are you looking for a blood bank in — Indore or Bhopal?',
            textHi: 'आपको किस शहर या अस्पताल में ब्लड बैंक की आवश्यकता है — इंदौर या भोपाल?',
          },
        ],
      }));
      return;
    }

    if (intent === 'clarify') {
      pushSnapshot((prev) => ({
        ...prev,
        intent: null,
        step: 'clarify_intent',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: initialFreeText || 'Help me', textHi: initialFreeText || 'मदद करें' },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: "I'd be happy to help! What would you like help with today?",
            textHi: 'मैं मदद करने के लिए तैयार हूँ! आज आप किस बारे में मदद चाहते हैं?',
          },
        ],
      }));
      return;
    }

    // intent === 'report'
    pushSnapshot((prev) => ({
      ...prev,
      intent: 'report',
      step: 'report_input',
      turns: [
        ...prev.turns,
        {
          id: nextId(),
          role: 'patient',
          text: initialFreeText || 'I need help understanding a medical report.',
          textHi: initialFreeText || 'मुझे मेडिकल रिपोर्ट समझने में मदद चाहिए।',
        },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: 'Paste your lab report text below or upload a .txt / .csv file, and I will explain the values in plain language.',
          textHi: 'नीचे अपनी लैब रिपोर्ट का टेक्स्ट पेस्ट करें या .txt / .csv फ़ाइल अपलोड करें, मैं आसान भाषा में समझाऊँगा।',
        },
      ],
    }));
  }

  function handleSchemeSupport(opt: QuickOption) {
    if (busy) return;
    setSchemeSupport(opt.value);
    setSchemeNeedsSurgery(/surgery|operation|procedure/i.test(opt.value));
    pushSnapshot((prev) => ({
      ...prev,
      intent: 'scheme',
      step: 'scheme_state',
      turns: [
        ...prev.turns,
        { id: nextId(), role: 'patient', text: opt.label, textHi: opt.labelHi },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: 'Which state are you applying from?',
          textHi: 'आप किस राज्य से आवेदन कर रहे हैं?',
        },
      ],
    }));
  }

  async function finishSchemeLookup(
    stateVal: string,
    support: string,
    patientLabel: string,
    patientLabelHi: string,
    skipUserTurn = false,
    extraAnswers?: { age?: number; ration_card_category?: string },
  ) {
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ schemes: SchemePreview[] }>('/schemes');
      const all = data.schemes || [];
      const filtered = all.filter((s) => {
        const stateMatch =
          stateVal === 'All India' ||
          s.applicable_states.some((st) => st.toLowerCase() === 'all india' || st.toLowerCase() === stateVal.toLowerCase());
        return stateMatch;
      });
      let shown = (filtered.length ? filtered : all).slice(0, 6);
      if (user) {
        try {
          const evalRes = await api<{ results: { scheme: SchemePreview; status: string; explanation: string }[] }>(
            '/schemes/assessments/evaluate',
            {
              method: 'POST',
              body: {
                answers: {
                  state: stateVal,
                  ...(extraAnswers?.age ? { age: extraAnswers.age } : {}),
                  ...(extraAnswers?.ration_card_category ? { ration_card_category: extraAnswers.ration_card_category } : {}),
                },
              },
            },
          );
          if (evalRes?.results?.length) {
            shown = evalRes.results
              .slice()
              .sort((a, b) => (a.status === 'POTENTIAL_MATCH' ? -1 : b.status === 'POTENTIAL_MATCH' ? 1 : 0))
              .slice(0, 6)
              .map((r) => ({ ...r.scheme, summary: `${r.status.replace(/_/g, ' ')} — ${r.explanation}` }));
          }
        } catch {
          // Fallback to /schemes catalogue if assessment endpoint fails
        }
      }
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'scheme',
        step: 'scheme_result',
        turns: [
          ...prev.turns,
          ...(skipUserTurn ? [] : [{ id: nextId(), role: 'patient' as const, text: patientLabel, textHi: patientLabelHi }]),
          {
            id: nextId(),
            role: 'assistant',
            kind: 'schemes',
            schemes: { items: shown, state: stateVal, supportType: support },
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load schemes right now.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSchemeState(opt: QuickOption, overrideSupport?: string, skipUserTurn = false) {
    if (busy) return;
    const support = overrideSupport || schemeSupport || 'all';
    setSchemeState(opt.value);
    if (schemeNeedsSurgery) {
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'scheme',
        step: 'scheme_treatment',
        turns: [
          ...prev.turns,
          ...(skipUserTurn ? [] : [{ id: nextId(), role: 'patient' as const, text: opt.label, textHi: opt.labelHi }]),
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'What surgery or treatment are you looking for?',
            textHi: 'आप किस सर्जरी या इलाज के लिए सहायता खोज रहे हैं?',
          },
        ],
      }));
      return;
    }
    if (support === 'eligibility') {
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'scheme',
        step: 'scheme_eligibility',
        turns: [
          ...prev.turns,
          ...(skipUserTurn ? [] : [{ id: nextId(), role: 'patient' as const, text: opt.label, textHi: opt.labelHi }]),
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'Do you have a BPL / ration card or is the patient 70+ years old? (Optional)',
            textHi: 'क्या आपके पास बीपीएल / राशन कार्ड है या मरीज़ की उम्र 70+ वर्ष है? (वैकल्पिक)',
          },
        ],
      }));
      return;
    }
    await finishSchemeLookup(opt.value, support, opt.label, opt.labelHi, skipUserTurn);
  }

  async function handleSchemeTreatment(opt: QuickOption) {
    if (busy) return;
    setSchemeNeedsSurgery(false);
    await finishSchemeLookup(schemeState, schemeSupport || 'financial', opt.label, opt.labelHi);
  }

  async function handleSchemeEligibility(opt: QuickOption) {
    if (busy) return;
    const low = opt.value.toLowerCase();
    const extra: { age?: number; ration_card_category?: string } = {};
    if (low.includes('bpl')) extra.ration_card_category = 'BPL';
    if (low.includes('senior') || low.includes('70')) extra.age = 70;
    await finishSchemeLookup(schemeState, schemeSupport || 'eligibility', opt.label, opt.labelHi, false, extra);
  }

  async function handleBillTreatment(tr: Treatment) {
    if (busy) return;
    if (billQuotedAmount && billQuotedAmount > 0) {
      await finishBillCheck(tr.id, billQuotedAmount, pick(tr.name, tr.name_hi));
      return;
    }
    pushSnapshot((prev) => ({
      ...prev,
      intent: 'bill',
      treatmentId: tr.id,
      step: 'bill_amount',
      turns: [
        ...prev.turns,
        { id: nextId(), role: 'patient', text: tr.name, textHi: tr.name_hi },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: 'What was the total amount charged on the bill (in ₹)?',
          textHi: 'बिल में कुल कितनी राशि (₹ में) मांगी गई है?',
        },
      ],
    }));
  }

  async function handleCarePlanTreatment(tr: Treatment) {
    if (busy) return;
    pushSnapshot((prev) => ({
      ...prev,
      intent: 'care_plan',
      treatmentId: tr.id,
      step: 'care_plan_city',
      turns: [
        ...prev.turns,
        { id: nextId(), role: 'patient', text: tr.name, textHi: tr.name_hi },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: 'Which city should I use for the Care Plan budget — Indore or Bhopal?',
          textHi: 'केयर प्लान के बजट के लिए कौन सा शहर चुनें — इंदौर या भोपाल?',
        },
      ],
    }));
  }

  async function finishCarePlan(treatmentId: string, cityName: string, label: string, labelHi: string, skipUserTurn = false) {
    if (busy) return;
    if (!user) {
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'care_plan',
        step: 'care_plan_result',
        turns: [
          ...prev.turns,
          ...(skipUserTurn ? [] : [{ id: nextId(), role: 'patient' as const, text: label, textHi: labelHi }]),
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'Please sign in to save a Care Plan to your TRACE account.',
            textHi: 'केयर प्लान सहेजने के लिए कृपया साइन इन करें।',
          },
        ],
      }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const est = await api<EstimateResult>('/estimate', {
        method: 'POST',
        body: { treatment_id: treatmentId, city: cityName.toLowerCase(), hospital_type: 'private', room_class: 'semi_private' },
      });
      const trObj = treatments.find((tr) => tr.id === treatmentId);
      const title = `${trObj?.name || treatmentId.replace(/_/g, ' ')} Care Plan`;
      const created = await api<{ plan: { id: number; title: string; city: string; treatment_slug: string; budget: number } }>('/plans', {
        method: 'POST',
        body: {
          title,
          patient_relation: 'Self',
          treatment_id: treatmentId,
          city: cityName,
          budget: Math.round(est.mid || 0),
          notes: 'Created from TRACE Assistant',
        },
      });
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'care_plan',
        city: cityName,
        step: 'care_plan_result',
        turns: [
          ...prev.turns,
          ...(skipUserTurn ? [] : [{ id: nextId(), role: 'patient' as const, text: label, textHi: labelHi }]),
          {
            id: nextId(),
            role: 'assistant',
            kind: 'care_plan',
            care_plan: {
              id: created.plan.id,
              title: created.plan.title,
              city: created.plan.city,
              treatment: trObj?.name || treatmentId,
              budget: created.plan.budget,
            },
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create Care Plan.');
    } finally {
      setBusy(false);
    }
  }

  async function finishBloodHelp(
    message: string,
    cityName: string,
    bloodGroupOverride: string,
    patientLabel: string,
    patientLabelHi: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api<any>('/assistant/blood-help', {
        method: 'POST',
        body: {
          message,
          city: cityName || undefined,
          blood_group: bloodGroupOverride || undefined,
        },
      });
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'blood_assistance',
        city: data.city || cityName || prev.city,
        step: 'blood_result',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: patientLabel, textHi: patientLabelHi },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'blood_assistance',
            blood: {
              blood_group: data.blood_group,
              component: data.component,
              city: data.city || cityName || 'Indore',
              urgent: Boolean(data.urgent),
              sub_intent: data.sub_intent,
              reply: data.reply,
              safety_note: data.safety_note,
              blood_banks: data.blood_banks || [],
              donor_info: data.donor_info || null,
              requests: data.requests || [],
            },
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not fetch blood bank information.');
    } finally {
      setBusy(false);
    }
  }

  async function createBloodRequestFromCard(bloodGroup: string, component: string, city: string) {
    if (!user) {
      setError('Please sign in to submit a Blood Assistance Request.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ request: { id: number; status: string; blood_group: string; city: string } }>('/blood/requests', {
        method: 'POST',
        body: {
          blood_group: bloodGroup || 'O+',
          component: component || 'whole_blood',
          city: city || 'Indore',
          urgency: 'urgent',
          notes: 'Requested via TRACE Assistant',
          idempotency_key: `ast_blood_${Date.now()}`,
        },
      });
      pushSnapshot((prev) => ({
        ...prev,
        turns: [
          ...prev.turns,
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: `Blood request #${res.request.id} submitted for ${res.request.blood_group} in ${res.request.city} (status: ${res.request.status}). You can ask "What happened to my blood request?" anytime to track updates.`,
            textHi: `ब्लड रिक्वेस्ट #${res.request.id} (${res.request.blood_group}, ${res.request.city}) दर्ज हो गई है।`,
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit blood request.');
    } finally {
      setBusy(false);
    }
  }

  async function finishBillCheck(treatmentId: string, amount: number, displayText?: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<BillCheckPreview>('/bill-check', {
        method: 'POST',
        body: {
          treatment_id: treatmentId,
          city: snap.city.toLowerCase(),
          hospital_type: 'private',
          quoted_total: amount,
        },
      });
      pushSnapshot((prev) => ({
        ...prev,
        intent: 'bill',
        treatmentId,
        step: 'bill_result',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: displayText || `₹${amount.toLocaleString('en-IN')}`, textHi: displayText || `₹${amount.toLocaleString('en-IN')}` },
          { id: nextId(), role: 'assistant', kind: 'bill', bill: res },
        ],
      }));
      setBillQuotedAmount(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not benchmark this bill.');
    } finally {
      setBusy(false);
    }
  }

  async function handleHealthSymptoms(symptomText: string, displayHi?: string) {
    const clean = symptomText.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    setInput('');
    try {
      // Immediate clinical safety screening before asking follow-up questions
      const safety = await runSafetyAndTriage(clean);
      if (safety.emergency) {
        pushSnapshot((prev) => ({
          ...prev,
          intent: 'health',
          step: 'health_result',
          health: { ...prev.health, symptoms: clean },
          turns: [
            ...prev.turns,
            { id: nextId(), role: 'patient', text: clean, textHi: displayHi || clean },
            { id: nextId(), role: 'assistant', kind: 'triage', triage: safety },
          ],
        }));
        return;
      }

      pushSnapshot((prev) => ({
        ...prev,
        intent: 'health',
        step: 'health_duration',
        health: { ...prev.health, symptoms: clean },
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: clean, textHi: displayHi || clean },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'question',
            text: 'When did these symptoms start?',
            textHi: 'ये लक्षण कब से शुरू हुए हैं?',
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function handleDuration(opt: QuickOption) {
    if (busy) return;
    pushSnapshot((prev) => ({
      ...prev,
      step: 'health_severity',
      health: { ...prev.health, duration: opt.value },
      turns: [
        ...prev.turns,
        { id: nextId(), role: 'patient', text: opt.label, textHi: opt.labelHi },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: 'How severe are the symptoms right now?',
          textHi: 'अभी ये लक्षण कितने गंभीर महसूस हो रहे हैं?',
        },
      ],
    }));
  }

  async function handleSeverity(opt: QuickOption) {
    if (busy) return;
    if (opt.id === 'severe') {
      const combined = buildTriageQuery({ ...snap.health, severity: opt.value });
      setBusy(true);
      setError(null);
      try {
        const check = await runSafetyAndTriage(combined);
        if (check.emergency) {
          pushSnapshot((prev) => ({
            ...prev,
            step: 'health_result',
            health: { ...prev.health, severity: opt.value },
            turns: [
              ...prev.turns,
              { id: nextId(), role: 'patient', text: opt.label, textHi: opt.labelHi },
              { id: nextId(), role: 'assistant', kind: 'triage', triage: check },
            ],
          }));
          return;
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
        setBusy(false);
        return;
      } finally {
        setBusy(false);
      }
    }

    pushSnapshot((prev) => ({
      ...prev,
      step: 'health_age',
      health: { ...prev.health, severity: opt.value },
      turns: [
        ...prev.turns,
        { id: nextId(), role: 'patient', text: opt.label, textHi: opt.labelHi },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: 'Who is this consultation for? (Optional, you can skip)',
          textHi: 'यह सलाह किसके लिए है? (वैकल्पिक, आप छोड़ सकते हैं)',
        },
      ],
    }));
  }

  async function handleAgeAndFinish(opt: QuickOption) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const updatedHealth = { ...snap.health, ageGroup: opt.value };
    const finalQuery = buildTriageQuery(updatedHealth);
    try {
      const triage = await runSafetyAndTriage(finalQuery);
      let hospitals: HospitalPreview[] = [];
      if (!triage.emergency && triage.specialty) {
        try {
          hospitals = await fetchHospitalPreview(snap.city, triage.specialty);
        } catch {
          hospitals = [];
        }
      }
      updateHealthcareContext({
        intent: 'health',
        city: snap.city,
        specialty: triage.specialty || '',
        condition: updatedHealth.symptoms,
        treatment: '',
        user_objective: updatedHealth.symptoms,
        workflow_stage: 'triage_completed',
        provenance: { condition: 'user_provided', specialty: 'inferred', city: 'user_provided' },
      });
      pushSnapshot((prev) => ({
        ...prev,
        step: 'health_result',
        health: updatedHealth,
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: opt.label, textHi: opt.labelHi },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'triage',
            triage,
            hospitals: { items: hospitals, city: snap.city, specialty: triage.specialty || '' },
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function handleHospitalCity(opt: QuickOption) {
    pushSnapshot((prev) => ({
      ...prev,
      city: opt.value,
      step: 'hospitals_specialty',
      turns: [
        ...prev.turns,
        { id: nextId(), role: 'patient', text: opt.label, textHi: opt.labelHi },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: `Which specialty do you need in ${opt.label}?`,
          textHi: `${opt.labelHi} में आपको किस विभाग की ज़रूरत है?`,
        },
      ],
    }));
  }

  async function handleHospitalSpecialty(specialty: string, label: string, labelHi: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const items = await fetchHospitalPreview(snap.city, specialty);
      updateHealthcareContext({
        intent: 'hospitals',
        city: snap.city,
        specialty,
        treatment: '',
        user_objective: `Find ${specialty || 'hospitals'} in ${snap.city}`,
        workflow_stage: 'hospitals_shown',
        provenance: { city: 'user_provided', ...(specialty ? { specialty: 'user_provided' } : {}) },
      });
      pushSnapshot((prev) => ({
        ...prev,
        hospitalSpecialty: specialty,
        step: 'hospitals_result',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: label, textHi: labelHi },
          {
            id: nextId(),
            role: 'assistant',
            kind: 'hospitals',
            hospitals: { items, city: snap.city, specialty },
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function handleCostTreatment(tr: Treatment) {
    pushSnapshot((prev) => ({
      ...prev,
      treatmentId: tr.id,
      step: 'cost_city',
      turns: [
        ...prev.turns,
        { id: nextId(), role: 'patient', text: tr.name, textHi: tr.name_hi },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: 'Which city would you like the estimate for?',
          textHi: 'आप किस शहर के लिए खर्च का अनुमान देखना चाहते हैं?',
        },
      ],
    }));
  }

  function handleCostCity(opt: QuickOption) {
    pushSnapshot((prev) => ({
      ...prev,
      city: opt.value,
      step: 'cost_type',
      turns: [
        ...prev.turns,
        { id: nextId(), role: 'patient', text: opt.label, textHi: opt.labelHi },
        {
          id: nextId(),
          role: 'assistant',
          kind: 'question',
          text: 'What type of hospital are you considering?',
          textHi: 'आप किस प्रकार के अस्पताल का विकल्प देख रहे हैं?',
        },
      ],
    }));
  }

  async function handleCostType(opt: QuickOption) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const est = await api<EstimateResult>('/estimate', {
        method: 'POST',
        body: {
          treatment_id: snap.treatmentId,
          city: snap.city.toLowerCase(),
          hospital_type: opt.value,
          room_class: 'semi_private',
        },
      });
      updateHealthcareContext({
        intent: 'cost',
        city: snap.city,
        treatment: snap.treatmentId,
        user_objective: `Estimate cost for ${est.treatment_name} in ${snap.city}`,
        workflow_stage: 'cost_estimated',
        provenance: { city: 'user_provided', treatment: 'user_provided' },
      });
      pushSnapshot((prev) => ({
        ...prev,
        hospitalType: opt.value,
        step: 'cost_result',
        turns: [
          ...prev.turns,
          { id: nextId(), role: 'patient', text: opt.label, textHi: opt.labelHi },
          { id: nextId(), role: 'assistant', kind: 'cost', estimate: est },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReportText(reportText: string) {
    const clean = reportText.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    setInput('');
    try {
      const report = await api<ReportResult>('/reports/summarize', {
        method: 'POST',
        body: { text: clean },
      });
      pushSnapshot((prev) => ({
        ...prev,
        step: 'report_result',
        turns: [
          ...prev.turns,
          {
            id: nextId(),
            role: 'patient',
            text: clean.length > 140 ? `${clean.slice(0, 140)}...` : clean,
            textHi: clean.length > 140 ? `${clean.slice(0, 140)}...` : clean,
          },
          { id: nextId(), role: 'assistant', kind: 'report', report },
        ],
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').trim();
      if (!content) {
        setError(lang === 'hi' ? 'चयनित फ़ाइल खाली है।' : 'The selected file is empty.');
        return;
      }
      void handleReportText(content);
    };
    reader.readAsText(file);
    event.target.value = '';
  }

  async function interpretWithLibrary(message: string): Promise<{
    recognized: boolean;
    intent: string;
    expected_outcome: string;
    honest_gap_note?: string | null;
    safety_note?: string;
  } | null> {
    try {
      return await api('/assistant/interpret', { method: 'POST', body: { message } });
    } catch {
      return null;
    }
  }

  async function handleFreeTextSubmit(event: FormEvent) {
    event.preventDefault();
    const message = input.trim();
    if (!message || busy) return;

    if (snap.step === 'welcome' || snap.step === 'clarify_intent') {
      setInput('');
      const localIntent = detectIntentFromText(message);
      const qi = await interpretWithLibrary(message);
      if (localIntent === 'clarify' && qi?.recognized) {
        const qiMap: Record<string, IntentType> = {
          blood_assistance: 'blood_assistance',
          scheme: 'scheme',
          hospitals: 'hospitals',
          doctors: 'health',
          family_health: 'health',
          emergency: 'health',
          cost: 'cost',
          diagnostics: 'cost',
          report: 'report',
          bill: 'bill',
        };
        if (qiMap[qi.intent]) {
          await selectIntent(qiMap[qi.intent], message);
          return;
        }
        if (['insurance', 'prescription', 'preventive', 'care_plan'].includes(qi.intent)) {
          const replyText = [qi.expected_outcome, qi.honest_gap_note || qi.safety_note].filter(Boolean).join('\n\n');
          pushSnapshot((prev) => ({
            ...prev,
            intent: null,
            step: 'clarify_intent',
            turns: [
              ...prev.turns,
              { id: nextId(), role: 'patient', text: message, textHi: message },
              { id: nextId(), role: 'assistant', kind: 'question', text: replyText, textHi: replyText },
            ],
          }));
          return;
        }
      }
      await selectIntent(localIntent, message);
      return;
    }

    // Detect explicit mid-conversation intent change (e.g., "Actually, I want to find a hospital instead")
    const switched = detectIntentFromText(message);
    const wantsSwitch =
      /\b(instead|actually|change|switch|rather|now find|help me find)\b/i.test(message) ||
      (switched !== 'clarify' && switched !== snap.intent && switched !== 'health');
    if (wantsSwitch && switched !== 'clarify') {
      setInput('');
      updateHealthcareContext({ intent: switched, user_objective: message }, { switchTask: true });
      await selectIntent(switched, message);
      return;
    }

    if (snap.step === 'scheme_support') {
      setInput('');
      handleSchemeSupport({ id: 'custom', label: message, labelHi: message, value: message });
      return;
    }

    if (snap.step === 'scheme_state') {
      setInput('');
      await handleSchemeState({ id: 'custom', label: message, labelHi: message, value: message });
      return;
    }

    if (snap.step === 'scheme_treatment') {
      setInput('');
      await handleSchemeTreatment({ id: 'custom', label: message, labelHi: message, value: message });
      return;
    }

    if (snap.step === 'scheme_eligibility') {
      setInput('');
      await handleSchemeEligibility({ id: 'custom', label: message, labelHi: message, value: message });
      return;
    }

    if (snap.step === 'blood_city') {
      setInput('');
      const chosenCity = message.toLowerCase().includes('bhopal') ? 'Bhopal' : message.toLowerCase().includes('delhi') ? 'Delhi' : message.toLowerCase().includes('mumbai') ? 'Mumbai' : 'Indore';
      await finishBloodHelp(`${bloodQueryCtx.message} ${message}`, chosenCity, bloodQueryCtx.bloodGroup, message, message);
      return;
    }

    if (snap.step === 'blood_group') {
      setInput('');
      await finishBloodHelp(`${bloodQueryCtx.message} ${message}`, bloodQueryCtx.city || snap.city, message, message, message);
      return;
    }

    if (snap.step === 'care_plan_treatment') {
      const matched = treatments.find((tr) => message.toLowerCase().includes(tr.name.toLowerCase().split(' ')[0])) || treatments[0];
      setInput('');
      if (matched) await handleCarePlanTreatment(matched);
      return;
    }

    if (snap.step === 'care_plan_city') {
      setInput('');
      const cityChoice = message.toLowerCase().includes('bhopal') ? CITY_OPTIONS[1] : CITY_OPTIONS[0];
      await finishCarePlan(snap.treatmentId, cityChoice.value, cityChoice.label, cityChoice.labelHi);
      return;
    }

    if (snap.step === 'bill_treatment') {
      const matched = treatments.find((tr) => message.toLowerCase().includes(tr.name.toLowerCase().split(' ')[0])) || treatments[0];
      setInput('');
      if (matched) await handleBillTreatment(matched);
      return;
    }

    if (snap.step === 'bill_amount') {
      const amt = extractAmountFromText(message);
      if (amt && amt > 0) {
        setInput('');
        await finishBillCheck(snap.treatmentId, amt, message);
        return;
      }
    }

    if (snap.step === 'hospitals_city') {
      setInput('');
      const cityChoice = message.toLowerCase().includes('bhopal') ? CITY_OPTIONS[1] : CITY_OPTIONS[0];
      handleHospitalCity(cityChoice);
      return;
    }

    if (snap.step === 'health_symptoms' || snap.step === 'health_result') {
      await handleHealthSymptoms(message);
      return;
    }

    if (snap.step === 'health_duration') {
      setInput('');
      handleDuration({ id: 'custom', label: message, labelHi: message, value: message });
      return;
    }

    if (snap.step === 'health_severity') {
      setInput('');
      await handleSeverity({ id: 'custom', label: message, labelHi: message, value: message });
      return;
    }

    if (snap.step === 'health_age') {
      setInput('');
      await handleAgeAndFinish({ id: 'custom', label: message, labelHi: message, value: message });
      return;
    }

    if (snap.step === 'report_input') {
      await handleReportText(message);
      return;
    }

    // Fallback: route by detected intent rather than forcing symptom assessment
    const fallbackIntent = detectIntentFromText(message);
    setInput('');
    if (fallbackIntent === 'health') {
      await handleHealthSymptoms(message);
    } else {
      await selectIntent(fallbackIntent, message);
    }
  }

  function toggleVoice() {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        setListening(false);
      }
      return;
    }
    const setVoiceError = (msg: string | null) => {
      if (agentMode) setAgentError(msg);
      else setError(msg);
    };
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setVoiceError(
        lang === 'hi'
          ? 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है। कृपया Chrome या Edge का उपयोग करें।'
          : 'Voice input is not supported in this browser. Please try Chrome or Edge.'
      );
      return;
    }
    const rec = new SR();
    rec.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    const currentText = agentMode ? agentInput : input;
    baseInputRef.current = currentText.trim();
    recognitionRef.current = rec;
    stopSpeaking();
    setListening(true);
    setVoiceError(null);

    rec.onstart = () => {
      void startAudioMeter();
    };

    rec.onresult = (event: any) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0]?.transcript || '';
      }
      const clean = transcript.trim();
      if (clean) {
        const nextVal = baseInputRef.current ? `${baseInputRef.current} ${clean}` : clean;
        if (agentMode) setAgentInput(nextVal);
        else setInput(nextVal);
      }
    };
    rec.onerror = (event: any) => {
      const code = event?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setVoiceError(
          lang === 'hi'
            ? 'माइक्रोफ़ोन की अनुमति नहीं मिली। कृपया ब्राउज़र सेटिंग में माइक चालू करें।'
            : 'Microphone access was denied. Please allow microphone permission in your browser.'
        );
      } else if (code === 'no-speech') {
        setVoiceError(
          lang === 'hi'
            ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।'
            : 'No speech detected. Please try speaking again.'
        );
      } else if (code === 'audio-capture') {
        setVoiceError(
          lang === 'hi'
            ? 'माइक्रोफ़ोन उपलब्ध नहीं है। कृपया डिवाइस जाँचें।'
            : 'No microphone was found. Please check your audio input device.'
        );
      }
      setListening(false);
      recognitionRef.current = null;
      stopAudioMeter();
    };
    rec.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      stopAudioMeter();
    };
    try {
      rec.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
      stopAudioMeter();
    }
  }

  const progress = getHealthProgress(snap.step);
  const isWelcome = snap.step === 'welcome' && snap.turns.length === 1;
  const isResultStep =
    snap.step === 'health_result' ||
    snap.step === 'hospitals_result' ||
    snap.step === 'cost_result' ||
    snap.step === 'report_result';
  const botState: BotState = listening
    ? 'listening'
    : speaking
      ? 'speaking'
      : busy
        ? 'thinking'
        : isWelcome
          ? 'greeting'
          : isResultStep
            ? 'completed'
            : 'idle';

  function renderQuickReplies(step: StepId) {
    if (busy) return null;

    if (step === 'health_symptoms') {
      return (
        <div className="chips">
          {SYMPTOM_CHIPS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="chip"
              onClick={() => void handleHealthSymptoms(lang === 'hi' ? opt.labelHi : opt.value, opt.labelHi)}
            >
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'health_duration') {
      return (
        <div className="chips">
          {DURATION_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => handleDuration(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'health_severity') {
      return (
        <div className="chips">
          {SEVERITY_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => void handleSeverity(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'health_age') {
      return (
        <div className="chips">
          {AGE_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => void handleAgeAndFinish(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'hospitals_city') {
      return (
        <div className="chips">
          {CITY_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => handleHospitalCity(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'hospitals_specialty') {
      return (
        <div className="chips">
          <button
            type="button"
            className="chip"
            onClick={() => void handleHospitalSpecialty('', t('allSpecialties'), t('allSpecialties'))}
          >
            {t('allSpecialties')}
          </button>
          {SPECIALTY_CHIPS.map((sp) => (
            <button
              key={sp}
              type="button"
              className="chip"
              onClick={() => void handleHospitalSpecialty(sp, t(`sp_${sp}`), t(`sp_${sp}`))}
            >
              {t(`sp_${sp}`)}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'cost_treatment') {
      return (
        <div className="chips">
          {treatments.slice(0, 8).map((tr) => (
            <button key={tr.id} type="button" className="chip" onClick={() => handleCostTreatment(tr)}>
              {pick(tr.name, tr.name_hi)}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'cost_city') {
      return (
        <div className="chips">
          {CITY_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => handleCostCity(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'cost_type') {
      return (
        <div className="chips">
          {HOSPITAL_TYPE_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => void handleCostType(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'scheme_support') {
      return (
        <div className="chips">
          {SCHEME_SUPPORT_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => handleSchemeSupport(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'scheme_state') {
      return (
        <div className="chips">
          {SCHEME_STATE_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => void handleSchemeState(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'scheme_treatment') {
      return (
        <div className="chips">
          {SCHEME_TREATMENT_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => void handleSchemeTreatment(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'blood_city') {
      return (
        <div className="chips">
          {CITY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="chip"
              onClick={() => void finishBloodHelp(`${bloodQueryCtx.message} ${opt.value}`, opt.value, bloodQueryCtx.bloodGroup, opt.label, opt.labelHi)}
            >
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'blood_group') {
      return (
        <div className="chips">
          {BLOOD_GROUP_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="chip"
              onClick={() => void finishBloodHelp(`${bloodQueryCtx.message} ${opt.value}`, bloodQueryCtx.city || snap.city, opt.value, opt.label, opt.labelHi)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'care_plan_treatment') {
      return (
        <div className="chips">
          {treatments.slice(0, 6).map((tr) => (
            <button key={tr.id} type="button" className="chip" onClick={() => void handleCarePlanTreatment(tr)}>
              {pick(tr.name, tr.name_hi)}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'care_plan_city') {
      return (
        <div className="chips">
          {CITY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="chip"
              onClick={() => void finishCarePlan(snap.treatmentId, opt.value, opt.label, opt.labelHi)}
            >
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'scheme_eligibility') {
      return (
        <div className="chips">
          {SCHEME_ELIGIBILITY_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => void handleSchemeEligibility(opt)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'bill_treatment') {
      return (
        <div className="chips">
          {treatments.slice(0, 6).map((tr) => (
            <button key={tr.id} type="button" className="chip" onClick={() => void handleBillTreatment(tr)}>
              {pick(tr.name, tr.name_hi)}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'bill_amount') {
      return (
        <div className="chips">
          {BILL_AMOUNT_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => void finishBillCheck(snap.treatmentId, Number(opt.value), opt.label)}>
              {opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'clarify_intent') {
      return (
        <div className="chips">
          {CLARIFY_INTENT_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" className="chip" onClick={() => void selectIntent(opt.id)}>
              {lang === 'hi' ? opt.labelHi : opt.label}
            </button>
          ))}
        </div>
      );
    }

    if (step === 'report_input') {
      return (
        <div className="chips">
          <input ref={fileRef} type="file" accept=".txt,.csv,text/plain" hidden onChange={handleFileUpload} />
          <button type="button" className="chip" onClick={() => fileRef.current?.click()}>
            {lang === 'hi' ? 'फ़ाइल अपलोड (.txt/.csv)' : 'Upload .txt / .csv report'}
          </button>
        </div>
      );
    }

    return null;
  }

  async function loadLatestAgentConversation() {
    if (!user) return;
    try {
      const res = await api<{ session_id: number | null; messages: AgentChatMessage[] }>(
        '/agent/sessions/latest?surface=patient'
      );
      setAgentSessionId(res.session_id ?? null);
      setAgentMessages(res.messages || []);
      setAgentError(null);
    } catch (err) {
      if (err instanceof ApiError) {
        setAgentError(err.message);
      }
    }
  }

  async function openAgentActivity() {
    if (!user) return;
    setShowActivity(true);
    try {
      const actRes = await api<{
        activity: { id: number; task_id: number | null; event_type: string; created_at: string | null }[];
      }>('/agent/activity');
      setAgentActivity(actRes.activity || []);
    } catch (err) {
      if (err instanceof ApiError) setAgentError(err.message);
    }
  }

  useEffect(() => {
    if (!user) {
      stopSpeaking();
      setWelcomeText(null);
      setAutoplayBlocked(false);
      setAgentMode(false);
      setAgentSessionId(null);
      setAgentMessages([]);
      setAgentActivity([]);
      setAgentInput('');
      setAgentError(null);
      setShowActivity(false);
      setUndoStack([]);
      setSnap(createInitialSnapshot());
      try {
        sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!user || !welcomePending) return;
    setSnap(createInitialSnapshot());
    setUndoStack([]);
    const isFirst = Boolean(user.is_first_login);
    const greeting =
      lang === 'hi'
        ? isFirst
          ? 'नमस्ते! TRACE में आपका स्वागत है! मैं आपका व्यक्तिगत स्वास्थ्य साथी हूँ। मैं अस्पताल खोजने, मेडिकल रिपोर्ट समझने और इलाज का खर्च जानने में मदद कर सकता हूँ। आज मैं आपकी क्या मदद कर सकता हूँ?'
          : 'नमस्ते! वापस स्वागत है! आपकी स्वास्थ्य यात्रा में मदद के लिए मैं हमेशा तैयार हूँ। आज मैं आपकी क्या मदद कर सकता हूँ?'
        : isFirst
          ? "Hello! Welcome to TRACE! I'm your personal healthcare companion. I can help you find hospitals, understand medical reports, explore treatment costs and much more. You can simply talk to me or type what you need. Let's get started! What would you like help with today?"
          : "Hey! Welcome back! I'm here whenever you need help with your healthcare journey. What can I help you with today?";

    setWelcomeText(greeting);
    setAutoplayBlocked(false);

    if (voiceOutEnabled) {
      let unlockedOnce = false;
      const retryOnGesture = () => {
        if (unlockedOnce) return;
        unlockedOnce = true;
        window.removeEventListener('pointerdown', retryOnGesture);
        window.removeEventListener('keydown', retryOnGesture);
        speakText(greeting, {
          onComplete: () => {
            markWelcomeDone();
            setWelcomeText(null);
          },
        });
      };
      speakText(greeting, {
        onComplete: () => {
          window.removeEventListener('pointerdown', retryOnGesture);
          window.removeEventListener('keydown', retryOnGesture);
          markWelcomeDone();
          setWelcomeText(null);
        },
        onAutoplayBlocked: () => {
          window.addEventListener('pointerdown', retryOnGesture, { once: true });
          window.addEventListener('keydown', retryOnGesture, { once: true });
        },
      });
      return () => {
        window.removeEventListener('pointerdown', retryOnGesture);
        window.removeEventListener('keydown', retryOnGesture);
      };
    } else {
      markWelcomeDone();
      const tmr = window.setTimeout(() => setWelcomeText(null), 7000);
      return () => window.clearTimeout(tmr);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.auth_session_id, welcomePending]);

  useEffect(() => {
    if (agentMode && agentLogRef.current) {
      agentLogRef.current.scrollTop = agentLogRef.current.scrollHeight;
    }
  }, [agentMode, agentMessages.length, agentBusy]);

  function startNewAgentConversation() {
    if (agentBusy) return;
    stopSpeaking();
    if (agentSessionId) {
      void api(`/agent/sessions/${agentSessionId}/close`, { method: 'POST' }).catch(() => undefined);
    }
    setAgentSessionId(null);
    setAgentMessages([]);
    setAgentInput('');
    setAgentError(null);
  }

  useEffect(() => {
    if (agentMode && user) {
      void loadLatestAgentConversation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentMode, user?.id]);

  function skipWelcome() {
    markWelcomeDone();
    stopSpeaking();
    setWelcomeText(null);
    setAutoplayBlocked(false);
  }

  function enableWelcomeSound() {
    if (!welcomeText) return;
    setVoiceOutEnabled(true);
    setAutoplayBlocked(false);
    speakText(welcomeText, {
      onComplete: () => {
        markWelcomeDone();
        setWelcomeText(null);
      },
      onAutoplayBlocked: () => setAutoplayBlocked(true),
    });
  }

  async function runAgentObjective(objective: string) {
    const clean = objective.trim();
    if (!clean || agentBusy || !user) return;
    skipWelcome();
    const optimisticId = -Date.now();
    setAgentMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        role: 'user',
        content: clean,
        cards: [],
        quick_replies: [],
        created_at: new Date().toISOString(),
      },
    ]);
    setAgentInput('');
    setAgentBusy(true);
    setAgentError(null);
    try {
      const res = await api<{
        session_id: number;
        clarification?: boolean;
        messages: AgentChatMessage[];
      }>('/agent/message', {
        method: 'POST',
        body: { session_id: agentSessionId, surface: 'patient', message: clean },
      });
      setAgentSessionId(res.session_id);
      if (Array.isArray(res.messages)) {
        setAgentMessages(res.messages);
        const last = res.messages[res.messages.length - 1];
        if (last && last.role === 'assistant') {
          setResponding(true);
          window.setTimeout(() => setResponding(false), 1600);
          if (voiceOutEnabled && last.content) speakText(last.content);
        }
      }
    } catch (err) {
      setAgentMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setAgentError(err instanceof ApiError ? err.message : 'Agent request failed.');
    } finally {
      setAgentBusy(false);
    }
  }

  async function handleAgentDocumentUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || agentBusy || !user) return;
    e.target.value = '';
    const optimisticId = -Date.now();
    setAgentMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        role: 'user',
        content: `Uploaded document: ${file.name}`,
        cards: [],
        quick_replies: [],
        created_at: new Date().toISOString(),
      },
    ]);
    setAgentBusy(true);
    setAgentError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('source_channel', 'assistant');
      fd.append('consent_granted', 'true');
      const res = await uploadDocumentFile<{ duplicate: boolean; document: any }>(fd);
      const doc = res.document;
      const citations = (doc.fields || []).slice(0, 4).map((f: any) => ({
        document_id: doc.id,
        title: doc.title,
        page: f.page_number || 1,
        snippet: `${f.field_label}: ${f.original_text}`,
      }));
      setAgentMessages((prev) => [
        ...prev,
        {
          id: -Date.now() - 1,
          role: 'assistant',
          content:
            (res.duplicate ? `Found "${doc.title}" already in your Document Library. ` : `Saved "${doc.title}" (${doc.category_label}) to your encrypted Document Library. `) +
            (doc.summary || ''),
          cards: [
            {
              type: 'document_qa',
              document_id: doc.id,
              document_title: doc.title,
              answer: doc.summary || '',
              citations,
              disclaimer: 'Informational summary grounded in your uploaded document only. TRACE does not provide a medical diagnosis.',
            },
          ],
          quick_replies: [
            `Explain ${doc.title} in simple language`,
            'What questions should I ask my doctor?',
          ],
          created_at: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setAgentMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setAgentError(err instanceof ApiError ? err.message : 'Document upload failed.');
    } finally {
      setAgentBusy(false);
    }
  }

  async function handleAgentApproval(approvalId: number, action: 'approve' | 'reject') {
    if (agentBusy || !user) return;
    setAgentBusy(true);
    setAgentError(null);
    try {
      const res = await api<{ messages?: AgentChatMessage[] }>(
        `/agent/approvals/${approvalId}/${action}`,
        { method: 'POST' }
      );
      if (Array.isArray(res.messages)) {
        setAgentMessages(res.messages);
      } else {
        await loadLatestAgentConversation();
      }
    } catch (err) {
      setAgentError(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setAgentBusy(false);
    }
  }

  const agentBotState: BotState = listening
    ? 'listening'
    : speaking
      ? 'speaking'
      : agentBusy
        ? 'thinking'
        : agentError
          ? 'error'
          : responding
            ? 'responding'
            : agentMessages.length === 0
              ? 'greeting'
              : 'idle';

  return (
    <div className="page assistant-page">
      <div className="assistant-bg-photo" aria-hidden="true" />
      <div className={`ga-shell ${isWelcome && !agentMode ? 'ga-shell--welcome' : 'ga-shell--chat'}`}>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
          <button
            type="button"
            className={`btn btn-small ${!agentMode ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setAgentMode(false)}
          >
            {lang === 'hi' ? 'मार्गदर्शित सहायक' : 'Guided Assistant'}
          </button>
          <button
            type="button"
            className={`btn btn-small ${agentMode ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setAgentMode(true)}
          >
            {lang === 'hi' ? 'AI स्वास्थ्य समन्वयक' : 'AI Coordinator'}
          </button>
        </div>

        {agentMode ? (
          <div className="ga-chat-box is-opening">
            <div className="ga-topbar">
              <div className="ga-topbar-left">
                <HealthcareBot
                  state={agentBotState}
                  size="sm"
                  mouthOpen={mouthOpen}
                />
                <div className="ga-topbar-title">
                  <strong>
                    {lang === 'hi' ? 'TRACE AI समन्वयक' : 'TRACE AI Coordinator'}
                  </strong>
                  <span className="ga-bot-sub">
                    {speaking
                      ? lang === 'hi'
                        ? 'बोल रहा हूँ...'
                        : 'Speaking...'
                      : agentBusy
                        ? lang === 'hi'
                          ? 'समन्वय कर रहा हूँ...'
                          : 'Coordinating...'
                        : listening
                          ? lang === 'hi'
                            ? 'सुन रहा हूँ...'
                            : 'Listening...'
                          : agentError
                            ? lang === 'hi'
                              ? 'कुछ गलत हुआ — फिर से कोशिश करें'
                              : 'Something went wrong — let’s retry'
                            : lang === 'hi'
                              ? 'व्यक्तिगत स्वास्थ्य देखभाल समन्वय'
                              : 'Personal healthcare companion'}
                  </span>
                </div>
              </div>
              <div className="ga-topbar-actions">
                {'speechSynthesis' in window && (
                  <>
                    {speaking ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        onClick={stopSpeaking}
                      >
                        {lang === 'hi' ? 'बोलना रोकें' : 'Stop speaking'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={`btn btn-small ${voiceOutEnabled ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => {
                        if (voiceOutEnabled) stopSpeaking();
                        setVoiceOutEnabled((v) => !v);
                      }}
                      title="Toggle voice replies"
                    >
                      {voiceOutEnabled ? (lang === 'hi' ? 'आवाज़ चालू' : 'Voice On') : (lang === 'hi' ? 'आवाज़ बंद' : 'Voice Off')}
                    </button>
                  </>
                )}
                {user && (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={startNewAgentConversation}
                      disabled={agentBusy || agentMessages.length === 0}
                    >
                      {lang === 'hi' ? 'नई बातचीत' : 'New chat'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      onClick={() => void openAgentActivity()}
                    >
                      {lang === 'hi' ? 'गतिविधि' : 'Activity'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {!user ? (
              <div className="ga-welcome-hero" style={{ padding: '28px 20px' }}>
                <HealthcareBot state="greeting" size="lg" mouthOpen={mouthOpen} />
                <h2 className="ga-welcome-heading" style={{ fontSize: '1.5rem' }}>
                  {lang === 'hi' ? 'नमस्ते! मैं TRACE हूँ।' : "Hello! I'm TRACE."}
                </h2>
                <p className="ga-welcome-intro" style={{ marginBottom: '12px' }}>
                  Sign in with your TRACE Premium account to use the AI Coordinator, or switch to the free Guided Assistant above.
                </p>
                <Link to="/login?next=/assistant" className="btn btn-primary btn-small">
                  {t('signIn')}
                </Link>
              </div>
            ) : (
              <>
                <div
                  className={`ga-log ${agentMessages.length === 0 ? 'ga-log--welcome' : ''}`}
                  ref={agentLogRef}
                  aria-live="polite"
                >
                  {agentMessages.length === 0 ? (
                    <div className="ga-welcome-hero">
                      <div className="ga-mascot-stage ga-stagger ga-stagger-1">
                        <HealthcareBot state={agentBotState} size="lg" mouthOpen={mouthOpen} />
                        {welcomeText ? (
                          <div className="ga-head-bubble" role="status" aria-live="polite">
                            <p>{welcomeText}</p>
                          </div>
                        ) : null}
                      </div>
                      <h1 className="ga-welcome-heading ga-stagger ga-stagger-2">
                        {lang === 'hi' ? 'नमस्ते! मैं TRACE हूँ।' : "Hello! I'm TRACE."}
                      </h1>
                      <p className="ga-welcome-intro ga-stagger ga-stagger-3">
                        {lang === 'hi'
                          ? 'आपका स्वास्थ्य साथी। मुझे बताएं क्या हो रहा है, और मैं अगला सही कदम तय करने में मदद करूँगा।'
                          : "Your healthcare companion. Tell me what's happening, and I'll help you figure out the next step."}
                      </p>
                      <div className="ga-clouds-wrap">
                        {[
                          {
                            en: 'Need help finding a hospital?',
                            hi: 'अस्पताल खोजने में मदद चाहिए?',
                            prompt: lang === 'hi' ? 'मुझे एक अच्छे हृदय रोग विशेषज्ञ (cardiologist) की ज़रूरत है' : 'I need a good cardiologist',
                          },
                          {
                            en: 'Want to understand your medical report?',
                            hi: 'अपनी मेडिकल रिपोर्ट समझनी है?',
                            prompt: lang === 'hi' ? 'मुझे मेरी ब्लड टेस्ट रिपोर्ट मिली है' : 'I received my blood test report',
                          },
                          {
                            en: 'Should we check your hospital bill?',
                            hi: 'क्या हम आपका अस्पताल बिल जांचें?',
                            prompt: lang === 'hi' ? 'अस्पताल ने मुझसे ₹85,000 का बिल लिया है' : 'My hospital charged me ₹85,000',
                          },
                          {
                            en: 'Looking for treatment costs?',
                            hi: 'इलाज का खर्च जानना चाहते हैं?',
                            prompt: lang === 'hi' ? 'घुटने बदलने (knee replacement) का खर्च कितना आता है?' : 'How much does knee replacement cost?',
                          },
                          {
                            en: 'Not sure where to start? I can help.',
                            hi: 'कहाँ से शुरू करें समझ नहीं आ रहा? मैं मदद करूँगा।',
                            prompt: lang === 'hi' ? 'मुझे मेरे पिताजी के इलाज की योजना बनानी है' : "Help me organize my father's treatment",
                          },
                        ].map((cloud, idx) => (
                          <button
                            key={cloud.en}
                            type="button"
                            className="ga-cloud"
                            style={{ animationDelay: `${260 + idx * 75}ms, ${idx * 350}ms` }}
                            disabled={agentBusy}
                            onClick={() => void runAgentObjective(cloud.prompt)}
                          >
                            {lang === 'hi' ? cloud.hi : cloud.en}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      {agentMessages.map((msg, idx) => {
                        const isLast = idx === agentMessages.length - 1;
                        if (msg.role === 'user') {
                          return (
                            <div key={msg.id} className="bubble bubble-user ga-msg-in">
                              <span className="bubble-tag">{lang === 'hi' ? 'आपने कहा' : 'You'}</span>
                              <p style={{ margin: 0 }}>{msg.content}</p>
                            </div>
                          );
                        }
                        return (
                          <div key={msg.id} className="bubble bubble-bot ga-msg-in" style={{ maxWidth: '100%' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                              <p style={{ margin: 0, whiteSpace: 'pre-line', flex: 1 }}>{msg.content}</p>
                              {msg.content && 'speechSynthesis' in window && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-small"
                                  onClick={() => speakText(msg.content)}
                                  title="Listen to response"
                                  aria-label="Listen to response"
                                  style={{ padding: '4px 8px', fontSize: '0.78rem', flexShrink: 0 }}
                                >
                                  🔊
                                </button>
                              )}
                            </div>
                            <AgentChatCards
                              cards={msg.cards || []}
                              busy={agentBusy}
                              onApprove={(aid) => void handleAgentApproval(aid, 'approve')}
                              onReject={(aid) => void handleAgentApproval(aid, 'reject')}
                            />
                            {isLast && !agentBusy && msg.quick_replies && msg.quick_replies.length > 0 && (
                              <div className="ga-quick-wrap" style={{ marginTop: '10px', padding: 0 }}>
                                <div className="chips">
                                  {msg.quick_replies.map((qr) => (
                                    <button
                                      key={qr}
                                      type="button"
                                      className="chip"
                                      onClick={() => void runAgentObjective(qr)}
                                    >
                                      {qr}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {agentBusy && (
                        <div className="bubble bubble-bot ga-typing-bubble ga-msg-in">
                          <span className="ga-dots" aria-hidden="true">
                            <i />
                            <i />
                            <i />
                          </span>
                          <span className="muted" style={{ fontSize: '0.84rem' }}>
                            {lang === 'hi' ? 'TRACE समन्वय कर रहा है…' : 'Coordinating with TRACE…'}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <ErrorNote message={agentError} />

                <form
                  className="chat-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAgentObjective(agentInput);
                  }}
                >
                  <label className="sr-only" htmlFor="agent-chat-input">
                    Tell TRACE what you need help with
                  </label>
                  {listening ? (
                    <div className="chat-voice-bar" role="status" aria-live="polite">
                      <div className="chat-wave" aria-hidden="true">
                        {levels.map((lv, idx) => (
                          <span
                            key={idx}
                            className="chat-wave-bar"
                            style={{ height: `${Math.round(8 + lv * 22)}px`, animationDelay: `${idx * 70}ms` }}
                          />
                        ))}
                      </div>
                      <span className="chat-voice-text">
                        {agentInput.trim() ? agentInput : lang === 'hi' ? 'सुन रहा हूँ… बोलें' : 'Listening… speak now'}
                      </span>
                    </div>
                  ) : (
                    <input
                      id="agent-chat-input"
                      className="input chat-input"
                      value={agentInput}
                      onChange={(e) => setAgentInput(e.target.value)}
                      placeholder="Ask TRACE to coordinate care, check costs, or find hospitals..."
                      minLength={2}
                      autoComplete="off"
                    />
                  )}
                  <input
                    ref={agentDocFileRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    hidden
                    onChange={(e) => void handleAgentDocumentUpload(e)}
                  />
                  <button
                    type="button"
                    className="chat-mic-btn"
                    onClick={() => agentDocFileRef.current?.click()}
                    disabled={agentBusy}
                    title="Attach medical document (PDF, JPG, PNG)"
                    aria-label="Attach medical document"
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className={`chat-mic-btn ${listening ? 'is-listening' : ''}`}
                    onClick={toggleVoice}
                    aria-pressed={listening}
                    title={listening ? t('voiceStop') : t('voiceStart')}
                    aria-label={listening ? t('voiceStop') : t('voiceStart')}
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="9" y="2" width="6" height="11" rx="3" />
                      <path d="M5 10v1a7 7 0 0 0 14 0v-1" />
                      <line x1="12" y1="18" x2="12" y2="22" />
                      <line x1="8" y1="22" x2="16" y2="22" />
                    </svg>
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary chat-send-btn"
                    disabled={agentBusy || agentInput.trim().length < 2}
                  >
                    {agentBusy ? t('loading') : t('send')}
                  </button>
                </form>
              </>
            )}

            {showActivity && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Recent coordinator activity"
                style={{
                  position: 'fixed',
                  inset: 0,
                  background: 'rgba(16, 43, 38, 0.48)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '16px',
                  zIndex: 80,
                }}
                onClick={() => setShowActivity(false)}
              >
                <div
                  className="ga-msg-in"
                  style={{
                    background: 'var(--surface)',
                    border: '1px solid var(--line)',
                    borderRadius: '18px',
                    width: 'min(520px, 100%)',
                    maxHeight: '75vh',
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '18px',
                    gap: '12px',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '1rem', color: 'var(--ink)' }}>Recent Activity</strong>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setShowActivity(false)}>
                      Close
                    </button>
                  </div>
                  <div style={{ overflowY: 'auto', display: 'grid', gap: '8px' }}>
                    {agentActivity.length === 0 ? (
                      <p className="empty-note" style={{ margin: 0 }}>
                        No coordinator activity recorded yet.
                      </p>
                    ) : (
                      agentActivity.map((ev) => (
                        <div
                          key={ev.id}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: 'var(--bg)',
                            border: '1px solid var(--line)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: '8px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontSize: '0.86rem', fontWeight: 600, textTransform: 'capitalize' }}>
                            {ev.event_type.replace(/_/g, ' ')}
                          </span>
                          <span className="muted" style={{ fontSize: '0.78rem' }}>
                            {ev.created_at?.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : isWelcome ? (
          <>
            <div className="ga-log ga-log--welcome" ref={logRef} aria-live="polite">
              <WelcomeCard
                lang={lang}
                disabled={busy}
                onSelectIntent={(intent) => {
                  skipWelcome();
                  void selectIntent(intent);
                }}
                botState={botState}
                mouthOpen={mouthOpen}
                welcomeText={welcomeText}
                autoplayBlocked={autoplayBlocked}
                onEnableSound={enableWelcomeSound}
                onSkipWelcome={skipWelcome}
              />
            </div>

            <ErrorNote message={error} />

            <form className="chat-form ga-stagger ga-stagger-5" onSubmit={handleFreeTextSubmit}>
              <label className="sr-only" htmlFor="chat-input">
                {t('assistantPlaceholder')}
              </label>
              {listening ? (
                <div className="chat-voice-bar" role="status" aria-live="polite">
                  <div className="chat-wave" aria-hidden="true">
                    {levels.map((lv, idx) => (
                      <span
                        key={idx}
                        className="chat-wave-bar"
                        style={{ height: `${Math.round(8 + lv * 22)}px`, animationDelay: `${idx * 70}ms` }}
                      />
                    ))}
                  </div>
                  <span className="chat-voice-text">
                    {input.trim() ? input : lang === 'hi' ? 'सुन रहा हूँ... बोलिए' : 'Listening... speak your symptom'}
                  </span>
                </div>
              ) : (
                <input
                  id="chat-input"
                  className="input chat-input"
                  placeholder={t('assistantPlaceholder')}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  maxLength={1200}
                  autoComplete="off"
                />
              )}
              <button
                type="button"
                className={`chat-mic-btn ${listening ? 'is-listening' : ''}`}
                onClick={toggleVoice}
                aria-pressed={listening}
                aria-label={listening ? 'Stop listening' : 'Voice input'}
                title={listening ? 'Stop listening' : 'Voice input'}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" x2="12" y1="19" y2="22" />
                </svg>
              </button>
              <button type="submit" className="btn btn-primary chat-send-btn" disabled={busy || input.trim().length < 2}>
                {t('send')}
              </button>
            </form>
          </>
        ) : (
          <div className={`ga-chat-box ${closingChat ? 'is-closing' : 'is-opening'}`}>
            <div className="ga-topbar">
              <div className="ga-topbar-left">
                <HealthcareBot state={botState} size="sm" mouthOpen={mouthOpen} />
                <div className="ga-topbar-title">
                  <strong>{lang === 'hi' ? 'TRACE स्वास्थ्य सहायक' : 'TRACE Healthcare Assistant'}</strong>
                  <span className="ga-bot-sub">
                    {botState === 'thinking'
                      ? lang === 'hi'
                        ? 'सोच रहा हूँ...'
                        : 'Thinking...'
                      : botState === 'speaking'
                        ? lang === 'hi'
                          ? 'बोल रहा हूँ...'
                          : 'Speaking...'
                        : botState === 'listening'
                        ? lang === 'hi'
                          ? 'सुन रहा हूँ...'
                          : 'Listening...'
                        : lang === 'hi'
                          ? 'ऑनलाइन • मार्गदर्शन के लिए तैयार'
                          : 'Online • Ready to guide'}
                  </span>
                </div>
                {progress ? (
                  <span className="ga-progress-pill">
                    {lang === 'hi' ? `चरण ${progress.current}/${progress.total}` : `Step ${progress.current} of ${progress.total}`}
                  </span>
                ) : null}
              </div>
              <div className="ga-topbar-actions">
                {'speechSynthesis' in window && (
                  <>
                    {speaking ? (
                      <button type="button" className="btn btn-primary btn-small" onClick={stopSpeaking}>
                        {lang === 'hi' ? 'बोलना रोकें' : 'Stop speaking'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={`btn btn-small ${voiceOutEnabled ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => {
                        if (voiceOutEnabled) stopSpeaking();
                        setVoiceOutEnabled((v) => !v);
                      }}
                    >
                      {voiceOutEnabled ? (lang === 'hi' ? 'आवाज़ चालू' : 'Voice On') : (lang === 'hi' ? 'आवाज़ बंद' : 'Voice Off')}
                    </button>
                  </>
                )}
                {undoStack.length > 0 ? (
                  <button type="button" className="btn btn-ghost btn-small" onClick={goBack} disabled={busy || closingChat}>
                    {lang === 'hi' ? 'पिछला' : 'Back'}
                  </button>
                ) : null}
                <button type="button" className="btn btn-ghost btn-small" onClick={resetConversation} disabled={busy || closingChat}>
                  {isResultStep
                    ? lang === 'hi'
                      ? 'पूर्ण / बंद करें'
                      : 'Done / Close'
                    : lang === 'hi'
                      ? 'नई बातचीत'
                      : 'New chat'}
                </button>
              </div>
            </div>

            <div className="ga-log" ref={logRef} aria-live="polite">
              {snap.turns
                .filter((turn: ChatTurn) => turn.kind !== 'welcome')
                .map((turn: ChatTurn) => {
                  if (turn.role === 'patient') {
                    return (
                      <div className="bubble bubble-user ga-msg-in" key={turn.id}>
                        <span className="bubble-label">{t('youSaid')}</span>
                        <p>{lang === 'hi' ? turn.textHi || turn.text : turn.text}</p>
                      </div>
                    );
                  }

                  if (turn.kind === 'triage' && turn.triage) {
                    return (
                      <div className="ga-msg-in" key={turn.id}>
                        <TriageResultCard
                          reply={turn.triage}
                          hospitals={turn.hospitals?.items}
                          city={turn.hospitals?.city || snap.city}
                          lang={lang}
                          t={t}
                          pick={pick}
                          onEstimateForSpecialty={() => void selectIntent('cost')}
                          onNegativeFeedback={() => {
                            pushSnapshot((prev) => ({
                              ...prev,
                              step: 'clarify_intent',
                              turns: [
                                ...prev.turns,
                                {
                                  id: nextId(),
                                  role: 'assistant',
                                  kind: 'question',
                                  text: "I'm sorry that wasn't quite what you needed. What would you like me to clarify or help with instead?",
                                  textHi: 'क्षमा करें, यह आपकी अपेक्षा के अनुसार नहीं था। बताइए मैं आपकी किस तरह बेहतर मदद कर सकता हूँ?',
                                },
                              ],
                            }));
                          }}
                        />
                      </div>
                    );
                  }

                  if (turn.kind === 'blood_assistance' && turn.blood) {
                    const b = turn.blood;
                    return (
                      <div className="bubble bubble-bot ga-msg-in" key={turn.id} style={{ maxWidth: '100%' }}>
                        {b.urgent && (
                          <div style={{ fontWeight: 700, color: '#c9302c', fontSize: '0.86rem', marginBottom: 6 }}>
                            Urgent Blood Support — Coordinate directly with your hospital transfusion service
                          </div>
                        )}
                        {b.reply ? (
                          <p style={{ margin: '0 0 8px' }}>{b.reply}</p>
                        ) : (
                          <p style={{ margin: '0 0 8px', fontWeight: 600 }}>
                            Blood Banks in {b.city}
                            {b.blood_group ? ` • Group ${b.blood_group}` : ''}
                            {b.component ? ` (${b.component.replace(/_/g, ' ')})` : ''}
                          </p>
                        )}
                        {b.donor_info && (
                          <div style={{ padding: '8px 10px', borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--line)', marginBottom: 8, fontSize: '0.84rem' }}>
                            <strong>Consented Donor Network:</strong> {b.donor_info.matching_consented_donors} matching registered donor(s) in {b.donor_info.city}.
                            <div className="muted" style={{ fontSize: '0.78rem', marginTop: 2 }}>{b.donor_info.privacy_notice}</div>
                          </div>
                        )}
                        {b.blood_banks.length > 0 && (
                          <div style={{ display: 'grid', gap: 8, marginBottom: 10 }}>
                            {b.blood_banks.map((bank) => (
                              <div key={bank.id} style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--line)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                                  <strong>{bank.name}</strong>
                                  <span className="chip">{bank.verification_status.replace(/_/g, ' ')}</span>
                                </div>
                                <div className="muted" style={{ fontSize: '0.82rem', marginTop: 2 }}>
                                  {bank.address} • {bank.operating_hours}
                                  {bank.distance_km != null ? ` • ${bank.distance_km} km` : ''}
                                </div>
                                <div style={{ fontSize: '0.82rem', marginTop: 4 }}>{bank.units_note}</div>
                                <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                                  {bank.phone && (
                                    <a href={`tel:${bank.phone}`} className="btn btn-primary btn-small">
                                      Call {bank.phone}
                                    </a>
                                  )}
                                  <a href={bank.directions_url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-small">
                                    Directions
                                  </a>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                        {b.blood_group && (
                          <button
                            type="button"
                            className="btn btn-primary btn-small"
                            onClick={() => void createBloodRequestFromCard(b.blood_group || 'O+', b.component || 'whole_blood', b.city)}
                          >
                            Submit Blood Assistance Request
                          </button>
                        )}
                        {b.safety_note && (
                          <p className="disclaimer-line" style={{ marginTop: 8 }}>{b.safety_note}</p>
                        )}
                      </div>
                    );
                  }

                  if (turn.kind === 'care_plan' && turn.care_plan) {
                    return (
                      <div className="bubble bubble-bot ga-msg-in" key={turn.id}>
                        <p style={{ margin: '0 0 6px', fontWeight: 700 }}>{turn.care_plan.title}</p>
                        <p className="muted" style={{ margin: '0 0 10px', fontSize: '0.88rem' }}>
                          {turn.care_plan.city} • Budget: ₹{Number(turn.care_plan.budget || 0).toLocaleString('en-IN')}
                        </p>
                        <Link to={`/plans/${turn.care_plan.id}`} className="btn btn-primary btn-small">
                          {lang === 'hi' ? 'केयर प्लान खोलें' : 'Open Care Plan'}
                        </Link>
                      </div>
                    );
                  }

                  if (turn.kind === 'hospitals' && turn.hospitals) {
                    return (
                      <div className="ga-msg-in" key={turn.id}>
                        <HospitalListCard
                          items={turn.hospitals.items}
                          city={turn.hospitals.city}
                          specialty={turn.hospitals.specialty}
                          lang={lang}
                          t={t}
                        />
                      </div>
                    );
                  }

                  if (turn.kind === 'schemes' && turn.schemes) {
                    return (
                      <div className="bubble bubble-bot ga-msg-in" key={turn.id} style={{ maxWidth: '100%' }}>
                        <p style={{ margin: '0 0 8px', fontWeight: 600 }}>
                          {lang === 'hi'
                            ? `${turn.schemes.state} के लिए उपलब्ध स्वास्थ्य योजनाएँ:`
                            : `Available healthcare schemes (${turn.schemes.state}):`}
                        </p>
                        <div style={{ display: 'grid', gap: '8px', marginBottom: '10px' }}>
                          {turn.schemes.items.map((s) => (
                            <Link
                              key={s.slug}
                              to={`/schemes/${s.slug}`}
                              style={{
                                display: 'block',
                                padding: '9px 12px',
                                borderRadius: '10px',
                                background: 'var(--bg)',
                                border: '1px solid var(--line)',
                                textDecoration: 'none',
                                color: 'var(--ink)',
                              }}
                            >
                              <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{s.name}</div>
                              <div className="muted" style={{ fontSize: '0.78rem', marginTop: '2px' }}>
                                {s.authority} • {s.summary}
                              </div>
                            </Link>
                          ))}
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <Link to="/schemes" className="btn btn-primary btn-small">
                            {lang === 'hi' ? 'पात्रता जांचें (SchemeMatch)' : 'Check Eligibility in SchemeMatch'}
                          </Link>
                          <span className="muted" style={{ fontSize: '0.75rem' }}>
                            Official eligibility must be confirmed on the government portal.
                          </span>
                        </div>
                      </div>
                    );
                  }

                  if (turn.kind === 'bill' && turn.bill) {
                    return (
                      <div className="bubble bubble-bot ga-msg-in" key={turn.id} style={{ maxWidth: '100%' }}>
                        <p style={{ margin: '0 0 6px', fontWeight: 600 }}>
                          Bill Benchmark — {turn.bill.treatment_name} ({turn.bill.city})
                        </p>
                        <p style={{ margin: '0 0 6px', fontSize: '0.86rem' }}>
                          Quoted: <strong>₹{turn.bill.quoted_total.toLocaleString('en-IN')}</strong> • City range:{' '}
                          <strong>
                            ₹{turn.bill.benchmark_low.toLocaleString('en-IN')} – ₹{turn.bill.benchmark_high.toLocaleString('en-IN')}
                          </strong>{' '}
                          ({turn.bill.verdict.replace(/_/g, ' ')})
                        </p>
                        <p className="muted" style={{ margin: '0 0 8px', fontSize: '0.82rem' }}>{turn.bill.summary}</p>
                        <Link to="/bill-check" className="btn btn-ghost btn-small">
                          Open full Bill Check
                        </Link>
                      </div>
                    );
                  }

                  if (turn.kind === 'cost' && turn.estimate) {
                    return (
                      <div className="ga-msg-in" key={turn.id}>
                        <CostResultCard estimate={turn.estimate} lang={lang} t={t} pick={pick} />
                      </div>
                    );
                  }

                  if (turn.kind === 'report' && turn.report) {
                    return (
                      <div className="ga-msg-in" key={turn.id}>
                        <ReportResultCard report={turn.report} lang={lang} t={t} pick={pick} />
                      </div>
                    );
                  }

                  return (
                    <div className="bubble bubble-bot ga-question-bubble ga-msg-in" key={turn.id}>
                      <p>{lang === 'hi' ? turn.textHi || turn.text : turn.text}</p>
                    </div>
                  );
                })}

              {busy ? (
                <div className="bubble bubble-bot ga-typing-bubble ga-msg-in" role="status" aria-label={t('loading')}>
                  <span className="ga-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>{lang === 'hi' ? 'सोच रहा हूँ...' : 'Reviewing...'}</span>
                </div>
              ) : null}
            </div>

            <div className="ga-quick-wrap" key={snap.step}>
              {renderQuickReplies(snap.step)}
            </div>

            <ErrorNote message={error} />

            <form className="chat-form" onSubmit={handleFreeTextSubmit}>
              <label className="sr-only" htmlFor="chat-input">
                {t('assistantPlaceholder')}
              </label>
              {listening ? (
                <div className="chat-voice-bar" role="status" aria-live="polite">
                  <div className="chat-wave" aria-hidden="true">
                    {levels.map((lv, idx) => (
                      <span
                        key={idx}
                        className="chat-wave-bar"
                        style={{ height: `${Math.round(8 + lv * 22)}px`, animationDelay: `${idx * 70}ms` }}
                      />
                    ))}
                  </div>
                  <span className="chat-voice-text">
                    {input.trim() ? input : lang === 'hi' ? 'सुन रहा हूँ... बोलिए' : 'Listening... speak your symptom'}
                  </span>
                </div>
              ) : (
                <input
                  id="chat-input"
                  className="input chat-input"
                  placeholder={
                    snap.step === 'report_input'
                      ? lang === 'hi'
                        ? 'यहाँ लैब रिपोर्ट पेस्ट करें...'
                        : 'Paste lab report text here...'
                      : t('assistantPlaceholder')
                  }
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  maxLength={1200}
                  autoComplete="off"
                />
              )}
              <button
                type="button"
                className={`chat-mic-btn ${listening ? 'is-listening' : ''}`}
                onClick={toggleVoice}
                aria-pressed={listening}
                aria-label={listening ? 'Stop listening' : 'Voice input'}
                title={listening ? 'Stop listening' : 'Voice input'}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" x2="12" y1="19" y2="22" />
                </svg>
              </button>
              <button type="submit" className="btn btn-primary chat-send-btn" disabled={busy || input.trim().length < 2}>
                {t('send')}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
