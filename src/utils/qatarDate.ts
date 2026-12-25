/**
 * Qatar Local Date & Time Utilities (Asia/Qatar, UTC+03:00).
 * Uses pure calendar-day arithmetic and Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Qatar' })
 * so repeated Prev / Next navigation never suffers from UTC offset or DST drift.
 */

export const QATAR_TIMEZONE = 'Asia/Qatar';

/** Returns today's date in Qatar (YYYY-MM-DD). */
export function getQatarTodayYmd(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: QATAR_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    // Fallback UTC+3 calculation
    const qatarMs = date.getTime() + 3 * 60 * 60 * 1000;
    return new Date(qatarMs).toISOString().slice(0, 10);
  }
}

/** Returns current Qatar local time string HH:mm:ss. */
export function getQatarTimeString(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: QATAR_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    const qatarMs = date.getTime() + 3 * 60 * 60 * 1000;
    return new Date(qatarMs).toISOString().slice(11, 19);
  }
}

/** Returns YYYY-MM in Qatar timezone. */
export function getQatarMonthKey(date: Date = new Date()): string {
  return getQatarTodayYmd(date).slice(0, 7);
}

/** Returns YYYY in Qatar timezone. */
export function getQatarYear(date: Date = new Date()): number {
  return Number(getQatarTodayYmd(date).slice(0, 4)) || new Date().getFullYear();
}

/** Returns an ISO-8601 timestamp with explicit +03:00 Qatar offset alongside epoch compatibility. */
export function getQatarNowIso(date: Date = new Date()): string {
  return `${getQatarTodayYmd(date)}T${getQatarTimeString(date)}+03:00`;
}

/**
 * Pure calendar-day shift on a YYYY-MM-DD string.
 * Never depends on local browser timezone offset, so +/- days works indefinitely.
 */
export function shiftYmdDate(ymd: string, deltaDays: number): string {
  const clean = (ymd || '').trim().slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const base = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : (() => {
        const t = getQatarTodayYmd().split('-').map(Number);
        return new Date(Date.UTC(t[0], t[1] - 1, t[2]));
      })();
  base.setUTCDate(base.getUTCDate() + Math.trunc(deltaDays));
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, '0');
  const d = String(base.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Adds/subtracts calendar months on YYYY-MM or YYYY-MM-DD safely. */
export function shiftMonthKey(ymOrYmd: string, deltaMonths: number): string {
  const match = (ymOrYmd || '').trim().match(/^(\d{4})-(\d{2})/);
  const [qy, qm] = match
    ? [Number(match[1]), Number(match[2])]
    : getQatarMonthKey().split('-').map(Number);
  const d = new Date(Date.UTC(qy, qm - 1 + Math.trunc(deltaMonths), 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Formats an ISO or YYYY-MM-DD date string cleanly in Qatar local time. */
export function formatQatarDateTime(isoOrDate?: string): string {
  if (!isoOrDate) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate.trim())) {
    return isoOrDate.trim();
  }
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: QATAR_TIMEZONE,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

/** Returns ISO week key e.g. 2026-W47 based on Qatar calendar date. */
export function getQatarWeekKey(date: Date = new Date()): string {
  const [y, m, d] = getQatarTodayYmd(date).split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Returns yesterday's date in Qatar (YYYY-MM-DD). */
export function getQatarYesterdayYmd(date: Date = new Date()): string {
  return shiftYmdDate(getQatarTodayYmd(date), -1);
}

/**
 * Normalizes any stored date/timestamp (YYYY-MM-DD, ISO string, Date, epoch ms,
 * Firestore Timestamp, or DD/MM/YYYY) into a canonical Asia/Qatar YYYY-MM-DD string.
 * Returns '' if unparseable.
 */
export function normalizeToQatarYmd(raw?: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    // Pure calendar date YYYY-MM-DD
    const pureMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (pureMatch) return trimmed;
    // Slash date YYYY/MM/DD
    const slashYmd = trimmed.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
    if (slashYmd) {
      return `${slashYmd[1]}-${slashYmd[2].padStart(2, '0')}-${slashYmd[3].padStart(2, '0')}`;
    }
    // Legacy DD/MM/YYYY or DD-MM-YYYY
    const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
    // Full ISO / datetime string: parse into Date and project into Asia/Qatar calendar date
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return getQatarTodayYmd(parsed);
    }
    // Prefix fallback if malformed trailing text
    const prefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    return prefix ? prefix[1] : '';
  }
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? '' : getQatarTodayYmd(raw);
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return getQatarTodayYmd(new Date(raw));
  }
  if (typeof raw === 'object') {
    const obj = raw as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const dt = obj.toDate();
      return dt instanceof Date && !Number.isNaN(dt.getTime()) ? getQatarTodayYmd(dt) : '';
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : typeof obj._seconds === 'number' ? obj._seconds : null;
    if (secs !== null) {
      return getQatarTodayYmd(new Date(secs * 1000));
    }
  }
  return '';
}

/** Exact Qatar start-of-day epoch ms (YYYY-MM-DDT00:00:00.000+03:00). */
export function getQatarDayStartMs(ymd: string): number {
  const clean = normalizeToQatarYmd(ymd);
  if (!clean) return NaN;
  return Date.parse(`${clean}T00:00:00.000+03:00`);
}

/** Exact Qatar end-of-day epoch ms (YYYY-MM-DDT23:59:59.999+03:00). */
export function getQatarDayEndMs(ymd: string): number {
  const clean = normalizeToQatarYmd(ymd);
  if (!clean) return NaN;
  return Date.parse(`${clean}T23:59:59.999+03:00`);
}

/**
 * Checks whether a record date (and optional fallback timestamp like createdAt) falls
 * inclusively within [fromYmd 00:00:00.000+03:00, toYmd 23:59:59.999+03:00].
 * Handles single-date, open-ended, reversed ranges, pure YYYY-MM-DD, and UTC ISO timestamps cleanly.
 */
export function isDateInQatarRange(
  rawDate: unknown,
  fromYmd?: string,
  toYmd?: string,
  fallbackTimestamp?: unknown
): boolean {
  const normFrom = normalizeToQatarYmd(fromYmd);
  const normTo = normalizeToQatarYmd(toYmd);
  if (!normFrom && !normTo) return true;

  // Auto-normalize reversed ranges so date filtering never gets stuck returning 0 rows
  let startYmd = normFrom;
  let endYmd = normTo;
  if (startYmd && endYmd && startYmd > endYmd) {
    [startYmd, endYmd] = [endYmd, startYmd];
  }

  const startMs = startYmd ? getQatarDayStartMs(startYmd) : -Infinity;
  const endMs = endYmd ? getQatarDayEndMs(endYmd) : Infinity;

  // 1. If rawDate is a full timestamp (contains 'T' or Date/Firestore Timestamp), evaluate exact epoch bounds
  const extractExactMs = (val: unknown): number | null => {
    if (val instanceof Date && !Number.isNaN(val.getTime())) return val.getTime();
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string') {
      const s = val.trim();
      if (s.includes('T') || /\d{2}:\d{2}/.test(s)) {
        const ms = Date.parse(s);
        if (!Number.isNaN(ms)) return ms;
      }
    }
    if (val && typeof val === 'object') {
      const obj = val as { toDate?: () => Date; seconds?: number; _seconds?: number };
      if (typeof obj.toDate === 'function') {
        const dt = obj.toDate();
        if (dt instanceof Date && !Number.isNaN(dt.getTime())) return dt.getTime();
      }
      const secs = typeof obj.seconds === 'number' ? obj.seconds : typeof obj._seconds === 'number' ? obj._seconds : null;
      if (secs !== null) return secs * 1000;
    }
    return null;
  };

  // Pure calendar YYYY-MM-DD takes precedence as the business date (e.g. saleDate = '2026-11-22')
  const pureYmd = normalizeToQatarYmd(rawDate);
  if (pureYmd) {
    const exactMs = extractExactMs(rawDate);
    if (exactMs !== null) {
      return exactMs >= startMs && exactMs <= endMs;
    }
    if (startYmd && pureYmd < startYmd) return false;
    if (endYmd && pureYmd > endYmd) return false;
    return true;
  }

  // Fallback to createdAt/timestamp when business date field is missing
  if (fallbackTimestamp !== undefined) {
    const fbMs = extractExactMs(fallbackTimestamp);
    if (fbMs !== null) {
      return fbMs >= startMs && fbMs <= endMs;
    }
    const fbYmd = normalizeToQatarYmd(fallbackTimestamp);
    if (fbYmd) {
      if (startYmd && fbYmd < startYmd) return false;
      if (endYmd && fbYmd > endYmd) return false;
      return true;
    }
  }

  return false;
}

/**
 * Strictly checks whether a record's date (or fallback createdAt timestamp) belongs
 * to a single shop/local calendar date (YYYY-MM-DD in Asia/Qatar).
 * Returns false if targetYmd is empty or record date cannot be resolved.
 */
export function isSameQatarDate(
  rawDate: unknown,
  targetYmd: string,
  fallbackTimestamp?: unknown
): boolean {
  const cleanTarget = normalizeToQatarYmd(targetYmd);
  if (!cleanTarget) return false;
  return isDateInQatarRange(rawDate, cleanTarget, cleanTarget, fallbackTimestamp);
}

/**
 * Resolves a record's canonical YYYY-MM-DD calendar date key in Asia/Qatar timezone
 * from its business date field, falling back to createdAt/timestamp when missing.
 */
export function getRecordQatarDateKey(
  rawDate: unknown,
  fallbackTimestamp?: unknown
): string {
  return normalizeToQatarYmd(rawDate) || normalizeToQatarYmd(fallbackTimestamp) || '';
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDatePartLocal(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const mon = SHORT_MONTHS[d.getMonth()] || 'Jan';
  const year = d.getFullYear();
  return `${day} ${mon} ${year}`;
}

function formatTimePartLocal12h(d: Date): string {
  let hours = d.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const hh = String(hours).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} ${ampm}`;
}

function formatDateOnlyClean(rawYmd: string): string {
  const m = rawYmd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return rawYmd.trim();
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = m[3];
  const mon = SHORT_MONTHS[monthIdx];
  if (!mon || !Number.isFinite(year)) return rawYmd.trim();
  return `${day} ${mon} ${year}`;
}

function parseExactTimestampDate(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === 'object') {
    const obj = raw as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const dt = obj.toDate();
      if (dt instanceof Date && !Number.isNaN(dt.getTime())) return dt;
    }
    const secs =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
        ? obj._seconds
        : null;
    if (secs !== null) {
      const dt = new Date(secs * 1000);
      if (!Number.isNaN(dt.getTime())) return dt;
    }
    return null;
  }
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return null;
    // Only parse strings that genuinely include a time component
    if (s.includes('T') || /\d{1,2}:\d{2}/.test(s)) {
      const d = new Date(s);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return null;
}

function formatFallbackTime12h(rawTime?: string): string {
  const t = (rawTime || '').trim();
  if (!t) return '';
  // Already 12-hour format with AM/PM
  if (/\b(am|pm)\b/i.test(t)) {
    return t.replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
  }
  const m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return t;
  const h24 = Number(m[1]);
  const mm = m[2].padStart(2, '0');
  const ss = (m[3] || '00').padStart(2, '0');
  if (!Number.isFinite(h24) || h24 < 0 || h24 > 23) return t;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mm}:${ss} ${ampm}`;
}

/**
 * Formats a Date into local system/branch live digital clock format with running seconds:
 * e.g. "28 Nov 2026 | 03:15:42 PM"
 */
export function formatLiveClockDateTime(date: Date = new Date()): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    const now = new Date();
    return `${formatDatePartLocal(now)} | ${formatTimePartLocal12h(now)}`;
  }
  return `${formatDatePartLocal(date)} | ${formatTimePartLocal12h(date)}`;
}

/**
 * Formats an invoice creation timestamp (Sales or Purchase) safely with seconds:
 * e.g. "28 Nov 2026, 03:14:25 PM"
 * Gracefully falls back to clean date-only ("28 Nov 2026") for legacy invoices without time.
 * Never returns "Invalid Date".
 */
export function formatInvoiceTimestamp(
  createdAt?: unknown,
  fallbackDate?: string,
  fallbackTime?: string
): string {
  const exactDate = parseExactTimestampDate(createdAt);
  if (exactDate) {
    return `${formatDatePartLocal(exactDate)}, ${formatTimePartLocal12h(exactDate)}`;
  }

  const cleanDateStr =
    (fallbackDate || '').trim() ||
    (typeof createdAt === 'string' ? createdAt.trim() : '');
  const cleanTimeStr = formatFallbackTime12h(fallbackTime);

  if (cleanDateStr && cleanTimeStr) {
    return `${formatDateOnlyClean(cleanDateStr)}, ${cleanTimeStr}`;
  }
  if (cleanDateStr) {
    return formatDateOnlyClean(cleanDateStr);
  }
  if (cleanTimeStr) {
    return cleanTimeStr;
  }
  return '—';
}

/**
 * Formats only the time portion (e.g. "03:14:25 PM") of an invoice timestamp for compact rows.
 * Returns empty string for legacy date-only records so no bogus time is shown.
 */
export function formatInvoiceTimeOnly(
  createdAt?: unknown,
  fallbackTime?: string
): string {
  const exactDate = parseExactTimestampDate(createdAt);
  if (exactDate) {
    return formatTimePartLocal12h(exactDate);
  }
  return formatFallbackTime12h(fallbackTime);
}

export const SALES_REPRINT_THRESHOLD_DAYS = 3;
export const SALES_REPRINT_THRESHOLD_MS = SALES_REPRINT_THRESHOLD_DAYS * 24 * 60 * 60 * 1000; // 3 full days (72 hours)

export interface SalesReprintFooterInfo {
  isReprint: boolean;
  reprintTimestampText: string;
}

function parseYmdToUtcDayNumber(ymd: string): number | null {
  const m = (ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || !Number.isFinite(day)) return null;
  return Math.floor(Date.UTC(year, monthIdx, day) / (24 * 60 * 60 * 1000));
}

function buildDateFromYmdAndTime(ymd: string, saleTime?: string): Date | null {
  const m = (ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx) || !Number.isFinite(day)) return null;

  const rawTime = (saleTime || '').trim();
  if (rawTime) {
    const m12 = rawTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)$/i);
    if (m12) {
      let h = Number(m12[1]) % 12;
      if (m12[4].toLowerCase() === 'pm') h += 12;
      const d = new Date(year, monthIdx, day, h, Number(m12[2]), Number(m12[3] || 0));
      if (!Number.isNaN(d.getTime())) return d;
    }
    const m24 = rawTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m24) {
      const d = new Date(year, monthIdx, day, Number(m24[1]), Number(m24[2]), Number(m24[3] || 0));
      if (!Number.isNaN(d.getTime())) return d;
    }
  }

  const dateOnly = new Date(year, monthIdx, day, 0, 0, 0);
  return Number.isNaN(dateOnly.getTime()) ? null : dateOnly;
}

function parseEpochFromSaleId(saleId?: string): Date | null {
  const m = (saleId || '').match(/^sale-(\d{12,15})/);
  if (!m) return null;
  const ms = Number(m[1]);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Evaluates whether a sales receipt print is a >= 3-day (>= 72 hours) reprint.
 * Works automatically for BOTH newly created and all older already-saved/legacy invoices:
 * - Handles ISO createdAt, Firestore Timestamps, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, and migrated/restored bills.
 * - Less than 3 days (same day, 1 day later, 2 days later) -> isReprint: false (prints normally with no reprint label).
 * - 3 or more days later (>= 3 calendar days or >= 72 hours) -> isReprint: true with exact current reprint date & time.
 */
export function getSalesReprintFooterInfo(
  createdAt?: unknown,
  saleDate?: string,
  saleTime?: string,
  reprintAt: Date = new Date(),
  saleId?: string
): SalesReprintFooterInfo {
  const nowDate =
    reprintAt instanceof Date && !Number.isNaN(reprintAt.getTime()) ? reprintAt : new Date();

  const exactCreated = parseExactTimestampDate(createdAt);
  const saleYmd = normalizeToQatarYmd(saleDate);
  const createdYmd = exactCreated ? normalizeToQatarYmd(exactCreated) : normalizeToQatarYmd(createdAt);
  const saleDateObj = saleYmd ? buildDateFromYmdAndTime(saleYmd, saleTime) : null;
  const idDateObj = parseEpochFromSaleId(saleId);

  // Pick true original date: if an older/migrated/restored bill has saleDate strictly earlier than createdAt,
  // respect the older saleDate instead of the later sync/restore createdAt timestamp.
  let originDate: Date | null = null;
  let originYmd = '';

  if (saleYmd && createdYmd && saleYmd < createdYmd && saleDateObj) {
    originDate = saleDateObj;
    originYmd = saleYmd;
  } else if (exactCreated) {
    originDate = exactCreated;
    originYmd = createdYmd || saleYmd || getQatarTodayYmd(exactCreated);
  } else if (saleDateObj) {
    originDate = saleDateObj;
    originYmd = saleYmd;
  } else if (idDateObj) {
    originDate = idDateObj;
    originYmd = getQatarTodayYmd(idDateObj);
  }

  if (!originDate && !originYmd) {
    return { isReprint: false, reprintTimestampText: '' };
  }

  const elapsedMs = originDate ? nowDate.getTime() - originDate.getTime() : 0;
  const todayYmd = getQatarTodayYmd(nowDate);
  const originDayNum = parseYmdToUtcDayNumber(originYmd);
  const todayDayNum = parseYmdToUtcDayNumber(todayYmd);
  const calendarDaysDiff =
    originDayNum !== null && todayDayNum !== null ? todayDayNum - originDayNum : 0;

  const isReprint =
    (Number.isFinite(elapsedMs) && elapsedMs >= SALES_REPRINT_THRESHOLD_MS) ||
    calendarDaysDiff >= SALES_REPRINT_THRESHOLD_DAYS;

  if (!isReprint) {
    return { isReprint: false, reprintTimestampText: '' };
  }

  return {
    isReprint: true,
    reprintTimestampText: `${formatDatePartLocal(nowDate)}, ${formatTimePartLocal12h(nowDate)}`,
  };
}





