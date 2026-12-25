export type SaveStateKind = 'saving' | 'saved' | 'draft' | 'pending_sync' | 'failed';

export interface SaveStatusEventDetail {
  id: string;
  kind: SaveStateKind;
  message: string;
  errorDetail?: string;
  retryKey?: string;
  timestamp: number;
}

const SOUND_PREF_KEY = 'myshoperp_sound_alerts_enabled';
let soundEnabledCache: boolean | null = null;
let sharedAudioCtx: AudioContext | null = null;
const retryHandlers = new Map<string, () => Promise<void> | void>();

export function isSoundAlertsEnabled(): boolean {
  if (soundEnabledCache !== null) return soundEnabledCache;
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(SOUND_PREF_KEY);
    if (raw === 'false') {
      soundEnabledCache = false;
      return false;
    }
  } catch {
    // Ignore storage errors
  }
  soundEnabledCache = true;
  return true;
}

export function setSoundAlertsEnabled(enabled: boolean): void {
  soundEnabledCache = Boolean(enabled);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/** Must be invoked on user gestures on iOS/Android to unlock Web Audio reliably. */
export function unlockMobileAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore
  }
}

export function playTone(kind: 'success' | 'error' | 'notification' | 'cancel'): void {
  if (!isSoundAlertsEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const scheduleNotes = (audioCtx: AudioContext) => {
    try {
      const now = audioCtx.currentTime;
      const notes =
        kind === 'success'
          ? [
              { freq: 523.25, start: 0, dur: 0.09, type: 'triangle' as OscillatorType, gain: 0.16 },
              { freq: 659.25, start: 0.08, dur: 0.1, type: 'triangle' as OscillatorType, gain: 0.16 },
              { freq: 783.99, start: 0.16, dur: 0.18, type: 'sine' as OscillatorType, gain: 0.18 },
            ]
          : kind === 'cancel'
          ? [
              { freq: 587.33, start: 0, dur: 0.09, type: 'sine' as OscillatorType, gain: 0.14 },
              { freq: 440.0, start: 0.09, dur: 0.15, type: 'sine' as OscillatorType, gain: 0.14 },
            ]
          : kind === 'notification'
          ? [
              { freq: 587.33, start: 0, dur: 0.09, type: 'triangle' as OscillatorType, gain: 0.14 },
              { freq: 880.0, start: 0.1, dur: 0.15, type: 'sine' as OscillatorType, gain: 0.15 },
            ]
          : [
              { freq: 311.13, start: 0, dur: 0.14, type: 'sawtooth' as OscillatorType, gain: 0.11 },
              { freq: 233.08, start: 0.14, dur: 0.2, type: 'sawtooth' as OscillatorType, gain: 0.11 },
            ];

      notes.forEach((n) => {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        osc.type = n.type;
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gainNode.gain.setValueAtTime(0.001, now + n.start);
        gainNode.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.015);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
        osc.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.02);
      });
    } catch {
      // Browser blocked autoplay before interaction
    }
  };

  if (ctx.state === 'suspended') {
    ctx.resume().then(() => scheduleNotes(ctx)).catch(() => {});
  } else {
    scheduleNotes(ctx);
  }
}

export function registerSaveRetryHandler(retryKey: string, fn: () => Promise<void> | void): void {
  retryHandlers.set(retryKey, fn);
}

export async function invokeSaveRetry(retryKey: string): Promise<boolean> {
  const fn = retryHandlers.get(retryKey);
  if (!fn) return false;
  await fn();
  return true;
}

export function emitSaveStatus(
  kind: SaveStateKind,
  message: string,
  options?: { errorDetail?: string; retryKey?: string; silent?: boolean }
): string {
  const id = `save-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (typeof window === 'undefined') return id;
  // Silent real-time saving: only surface actual save errors/failures in the status bar.
  if (kind !== 'failed') {
    return id;
  }
  const detail: SaveStatusEventDetail = {
    id,
    kind,
    message,
    errorDetail: options?.errorDetail,
    retryKey: options?.retryKey,
    timestamp: Date.now(),
  };
  window.dispatchEvent(new CustomEvent('erp:save-status', { detail }));
  return id;
}

export function clearSaveStatus(id?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('erp:save-status-clear', { detail: { id } }));
}

export function subscribeSaveStatus(callback: (detail: SaveStatusEventDetail) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (evt: Event) => {
    const custom = evt as CustomEvent<SaveStatusEventDetail>;
    if (custom.detail) callback(custom.detail);
  };
  window.addEventListener('erp:save-status', handler);
  return () => window.removeEventListener('erp:save-status', handler);
}

export function subscribeSaveStatusClear(callback: (id?: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (evt: Event) => {
    const custom = evt as CustomEvent<{ id?: string }>;
    callback(custom.detail?.id);
  };
  window.addEventListener('erp:save-status-clear', handler);
  return () => window.removeEventListener('erp:save-status-clear', handler);
}

/** No-op for routine saves to keep real-time saving completely silent across all branches. */
export function triggerSavedToast(_message = 'Saved Successfully') {
  // Real-time saves persist silently; notifications only appear on actual save errors.
}

export function subscribeSavedToast(callback: (message: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (evt: Event) => {
    const custom = evt as CustomEvent<{ message?: string }>;
    callback(custom.detail?.message || 'Saved Successfully');
  };
  window.addEventListener('erp:saved', handler);
  return () => window.removeEventListener('erp:saved', handler);
}
