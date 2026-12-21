import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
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
import { api, ApiError, queryString } from '../lib/api';
import {
  AGE_OPTIONS,
  CITY_OPTIONS,
  DURATION_OPTIONS,
  HOSPITAL_TYPE_OPTIONS,
  SEVERITY_OPTIONS,
  STORAGE_KEY,
  SYMPTOM_CHIPS,
  buildTriageQuery,
  createInitialSnapshot,
  detectIntentFromText,
  getHealthProgress,
  type AssistantSnapshot,
  type ChatReply,
  type ChatTurn,
  type EstimateResult,
  type HospitalPreview,
  type IntentType,
  type QuickOption,
  type ReportResult,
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
  const [snap, setSnap] = useState<AssistantSnapshot>(loadSavedSnapshot);
  const [undoStack, setUndoStack] = useState<AssistantSnapshot[]>([]);
  const [closingChat, setClosingChat] = useState(false);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [levels, setLevels] = useState<number[]>([0.25, 0.45, 0.7, 0.5, 0.85, 0.6, 0.35, 0.55, 0.3]);
  const [error, setError] = useState<string | null>(null);

  const logRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const baseInputRef = useRef('');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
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

  useEffect(() => {
    return () => {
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

  async function handleFreeTextSubmit(event: FormEvent) {
    event.preventDefault();
    const message = input.trim();
    if (!message || busy) return;

    if (snap.step === 'welcome') {
      const detected = detectIntentFromText(message);
      setInput('');
      await selectIntent(detected, message);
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

    // Fallback: run safety + triage for any new symptom typed mid-conversation
    await handleHealthSymptoms(message);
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
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setError(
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
    baseInputRef.current = input.trim();
    recognitionRef.current = rec;
    setListening(true);
    setError(null);
    void startAudioMeter();

    rec.onresult = (event: any) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0]?.transcript || '';
      }
      const clean = transcript.trim();
      if (clean) setInput(baseInputRef.current ? `${baseInputRef.current} ${clean}` : clean);
    };
    rec.onerror = (event: any) => {
      const code = event?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setError(
          lang === 'hi'
            ? 'माइक्रोफ़ोन की अनुमति नहीं मिली। कृपया ब्राउज़र सेटिंग में माइक चालू करें।'
            : 'Microphone access was denied. Please allow microphone permission in your browser.'
        );
      } else if (code === 'no-speech') {
        setError(
          lang === 'hi'
            ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।'
            : 'No speech detected. Please try speaking again.'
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

  return (
    <div className="page assistant-page">
      <div className="assistant-bg-photo" aria-hidden="true" />
      <div className={`ga-shell ${isWelcome ? 'ga-shell--welcome' : 'ga-shell--chat'}`}>
        {isWelcome ? (
          <>
            <div className="ga-log ga-log--welcome" ref={logRef} aria-live="polite">
              <WelcomeCard
                lang={lang}
                disabled={busy}
                onSelectIntent={(intent) => void selectIntent(intent)}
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
                <HealthcareBot state={botState} size="sm" />
                <div className="ga-topbar-title">
                  <strong>{lang === 'hi' ? 'TRACE स्वास्थ्य सहायक' : 'TRACE Healthcare Assistant'}</strong>
                  <span className="ga-bot-sub">
                    {botState === 'thinking'
                      ? lang === 'hi'
                        ? 'सोच रहा हूँ...'
                        : 'Thinking...'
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
                        />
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
