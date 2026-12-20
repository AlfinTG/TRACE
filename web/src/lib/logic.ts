/** Pure helpers for TRACE UI logic. Covered by vitest. */

export function formatINR(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '₹0';
  const rounded = Math.round(Number(value));
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded));
  if (digits.length <= 3) return `${sign}₹${digits}`;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${sign}₹${grouped},${last3}`;
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '0';
  return Number(value).toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '0%';
  return `${Number(value).toFixed(digits).replace(/\.0+$/, '')}%`;
}

export function confidencePercent(confidence: number | null | undefined): number {
  const n = Number(confidence || 0);
  return Math.max(0, Math.min(100, Math.round(n * 100)));
}

export function rangeWidthPercent(low: number, high: number, mid: number): number {
  if (!mid || mid <= 0) return 0;
  return Math.round(((high - low) / mid) * 100);
}

export function isRangeOrdered(low: number, mid: number, high: number): boolean {
  return low > 0 && low <= mid && mid <= high;
}

export function allowedRoomClasses(icuAllowed: boolean): string[] {
  return icuAllowed ? ['general', 'semi_private', 'private', 'icu'] : ['general', 'semi_private', 'private'];
}

export function resolveRoomClass(current: string, icuAllowed: boolean): string {
  if (!icuAllowed && current === 'icu') return 'general';
  return current;
}

export function billVerdictKey(verdict: string): string {
  switch (verdict) {
    case 'very_high':
      return 'verdictVeryHigh';
    case 'high':
      return 'verdictHigh';
    case 'low':
      return 'verdictLow';
    default:
      return 'verdictFair';
  }
}

export function isFlagged(percentAbove: number | null | undefined): boolean {
  return Number(percentAbove) > 20;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function relativeLuminance(hex: string): string {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

export function planTotals(budget: number, planned: number, spent: number) {
  const safeBudget = Math.max(0, Number(budget) || 0);
  const remaining = safeBudget - spent;
  const spentPercent = safeBudget > 0 ? Math.round((spent / safeBudget) * 1000) / 10 : 0;
  const plannedPercent = safeBudget > 0 ? Math.round((planned / safeBudget) * 1000) / 10 : 0;
  return {
    budget: safeBudget,
    remaining,
    spentPercent,
    plannedPercent,
    overBudget: spent > safeBudget,
    plannedOverBudget: planned > safeBudget,
  };
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

export function reminderLabel(daysAway: number): 'overdue' | 'today' | 'upcoming' {
  if (daysAway < 0) return 'overdue';
  if (daysAway === 0) return 'today';
  return 'upcoming';
}

export function parseAmount(text: string): number {
  const cleaned = String(text || '').replace(/[₹,\s]/g, '');
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : 0;
}

export function inflateQuoteItem(key: string, mid: number): number {
  const factors: Record<string, number> = {
    consultation: 2.6,
    diagnostics: 2.0,
    procedure: 1.35,
    room: 1.9,
    medicines: 1.3,
    follow_up: 1.7,
  };
  const factor = factors[key] ?? 1.2;
  return Math.round((mid * factor) / 10) * 10;
}
