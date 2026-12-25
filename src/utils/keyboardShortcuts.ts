import { useEffect } from 'react';
import type { ErpShortcutActionId, KeyboardShortcutsConfig, ModuleId } from '../types/erp';

export const ERP_SHORTCUT_EVENT = 'myerp:shortcut-action';
export const KEYBOARD_SHORTCUTS_STORAGE_KEY = 'my_erp_shop_keyboard_shortcuts_v1';

export interface ErpShortcutDefinition {
  id: ErpShortcutActionId;
  defaultCombo: string;
  label: string;
  description: string;
  category: 'entry' | 'navigation' | 'reports' | 'general';
  posOnly?: boolean;
  /** True for mutating actions that must enforce repeat-guard + debounce against duplicate saves/sales */
  mutating?: boolean;
  /** True if allowed while typing inside a form input (e.g. Ctrl+S, Ctrl+Shift+S, Esc, Alt+S in POS) */
  allowInInputs?: boolean;
  /** Optional browser/OS note shown transparently in Help & Settings */
  note?: string;
}

export interface PreservedFunctionKeyInfo {
  combo: string;
  label: string;
  description: string;
  scope: string;
}

export const PRESERVED_FUNCTION_KEYS: PreservedFunctionKeyInfo[] = [
  {
    combo: 'F2',
    label: 'Edit Record',
    description: 'Existing Edit / Unlock function across Sales, Purchase, Inventory, Barcode, Repairing, Shop Money & Warranty Diary',
    scope: 'Module Edit',
  },
  {
    combo: 'F3',
    label: 'Cancel / Undo',
    description: 'Existing Cancel / Undo entry function in Sales, Purchase & Warranty Diary',
    scope: 'Sales / Purchase / Diary',
  },
  {
    combo: 'F5',
    label: 'New Entry',
    description: 'Existing New Invoice / New Purchase function in Sales POS & Purchase',
    scope: 'Sales / Purchase',
  },
  {
    combo: 'F7',
    label: 'Print Barcode Labels',
    description: 'Existing Zebra GC420t Barcode Sticker Print shortcut',
    scope: 'Sales / Purchase / Inventory / Repairing',
  },
  {
    combo: 'F8',
    label: 'Print / Re-Print / Archive',
    description: 'Existing Re-Print Invoice, Print Report, or Admin Delete shortcut',
    scope: 'Sales / Purchase / Inventory / Reports',
  },
  {
    combo: 'F9',
    label: 'Hold Bill / Cash Calculator',
    description: 'Existing Hold Bill in POS and Calculator toggle in Daily Cash Closing',
    scope: 'Sales POS / Daily Cash',
  },
  {
    combo: 'F10',
    label: 'System Function Key (Preserved)',
    description: 'Reserved and preserved without overwrite',
    scope: 'Global',
  },
  {
    combo: 'F11',
    label: 'Toggle Purchase Cost Visibility',
    description: 'Existing Global Purchase Cost show/hide switch',
    scope: 'Global',
  },
];

export const PROTECTED_FUNCTION_KEYS = new Set([
  'F2',
  'F3',
  'F5',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
]);

/** OS / browser reserved combos that must never be bound to custom ERP actions */
export const OS_RESERVED_COMBOS = new Set([
  'Ctrl+C',
  'Ctrl+V',
  'Ctrl+X',
  'Ctrl+A',
  'Ctrl+Z',
  'Ctrl+Y',
  'Ctrl+W',
  'Ctrl+T',
  'Ctrl+R',
  'Ctrl+L',
  'Ctrl+Tab',
  'Ctrl+Shift+Tab',
  'Ctrl+Shift+I',
  'Ctrl+Shift+J',
  'Ctrl+Shift+R',
  'Alt+F4',
  'Alt+Tab',
  'F12',
]);

export const ERP_SHORTCUT_DEFINITIONS: ErpShortcutDefinition[] = [
  {
    id: 'save',
    defaultCombo: 'Ctrl+S',
    label: 'Save Current Entry',
    description: 'Saves the active form, draft, or settings section (protected against duplicate saves)',
    category: 'entry',
    mutating: true,
    allowInInputs: true,
  },
  {
    id: 'completeSale',
    defaultCombo: 'Alt+S',
    label: 'Complete Sale (POS Only)',
    description: 'Validates and triggers sale completion strictly inside Sales / POS Billing',
    category: 'entry',
    posOnly: true,
    mutating: true,
    allowInInputs: true,
    note: 'Active only inside POS; requires normal validation and confirmation.',
  },
  {
    id: 'newEntry',
    defaultCombo: 'Ctrl+N',
    label: 'Create New Entry',
    description: 'Starts a new record in the active module (Invoice, Purchase, Voucher, Product, Party, Diary)',
    category: 'entry',
    allowInInputs: false,
    note: 'In desktop app works everywhere; in some web browsers Ctrl+N may open a new browser window (customizable in Settings).',
  },
  {
    id: 'saveAndNew',
    defaultCombo: 'Ctrl+Shift+S',
    label: 'Save and New',
    description: 'Saves the current entry and immediately opens a fresh blank form',
    category: 'entry',
    mutating: true,
    allowInInputs: true,
  },
  {
    id: 'duplicateDraft',
    defaultCombo: 'Ctrl+Alt+D',
    label: 'Duplicate as Unsaved Draft',
    description: 'Copies the loaded entry into a new unsaved draft (never auto-posts)',
    category: 'entry',
    mutating: true,
    allowInInputs: false,
  },
  {
    id: 'globalSearch',
    defaultCombo: 'Ctrl+Shift+F',
    label: 'Global ERP Search',
    description: 'Opens branch-isolated quick search across Modules, Stock, Invoices, Customers & Suppliers',
    category: 'navigation',
    allowInInputs: true,
  },
  {
    id: 'goBack',
    defaultCombo: 'Alt+B',
    label: 'Go Back',
    description: 'Returns one step back in ERP navigation without losing entered data',
    category: 'navigation',
    allowInInputs: true,
  },
  {
    id: 'closeOrCancel',
    defaultCombo: 'Esc',
    label: 'Close Modal / Cancel',
    description: 'Closes the active dialog, search palette, or cancels the current operation safely',
    category: 'navigation',
    allowInInputs: true,
  },
  {
    id: 'exportReport',
    defaultCombo: 'Ctrl+Shift+E',
    label: 'Export Current Report',
    description: 'Exports or opens export dialog for the active report or ledger',
    category: 'reports',
    allowInInputs: true,
  },
  {
    id: 'printCurrent',
    defaultCombo: 'Ctrl+Alt+P',
    label: 'Print Current Invoice / Report',
    description: 'Prints the active invoice, voucher, closing summary, or report',
    category: 'reports',
    allowInInputs: true,
  },
  {
    id: 'shortcutsHelp',
    defaultCombo: 'Ctrl+/',
    label: 'Keyboard Shortcuts Help',
    description: 'Opens the Keyboard Shortcuts reference and customization panel',
    category: 'general',
    allowInInputs: false,
  },
];

export const POS_ONLY_MODULES = new Set<ModuleId>([
  'sales_billing',
  'invoice',
  'mobile_sales',
  'watch_sales',
  'mobile_accessories',
  'watch_module',
  'mobile_repairing',
]);

export function getDefaultShortcutBindings(): Record<ErpShortcutActionId, string> {
  const map = {} as Record<ErpShortcutActionId, string>;
  for (const def of ERP_SHORTCUT_DEFINITIONS) {
    map[def.id] = def.defaultCombo;
  }
  return map;
}

export function resolveEffectiveShortcutConfig(
  userConfig?: KeyboardShortcutsConfig | null
): { enabled: boolean; bindings: Record<ErpShortcutActionId, string> } {
  const defaults = getDefaultShortcutBindings();
  let localFallback: KeyboardShortcutsConfig | null = null;
  if (!userConfig && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(KEYBOARD_SHORTCUTS_STORAGE_KEY);
      if (raw) localFallback = JSON.parse(raw) as KeyboardShortcutsConfig;
    } catch {
      // ignore storage errors
    }
  }
  const source = userConfig || localFallback;
  const enabled = source?.enabled !== false;
  const merged: Record<ErpShortcutActionId, string> = { ...defaults };
  if (source?.bindings) {
    for (const def of ERP_SHORTCUT_DEFINITIONS) {
      const custom = source.bindings[def.id];
      if (typeof custom === 'string' && custom.trim()) {
        const normalized = normalizeShortcutCombo(custom);
        if (normalized && !PROTECTED_FUNCTION_KEYS.has(normalized) && !OS_RESERVED_COMBOS.has(normalized)) {
          merged[def.id] = normalized;
        }
      }
    }
  }
  return { enabled, bindings: merged };
}

export function persistShortcutConfigLocally(config: KeyboardShortcutsConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(KEYBOARD_SHORTCUTS_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

/**
 * Extracts a layout-independent key token (works on English, Arabic, Hindi, Nepali keyboard layouts)
 */
export function normalizeKeyToken(rawKey: string, rawCode?: string): string {
  const key = (rawKey || '').trim();
  if (!key && !rawCode) return '';

  if (key === 'Escape' || key === 'Esc') return 'Esc';
  if (key === ' ' || key === 'Spacebar' || rawCode === 'Space') return 'Space';
  if (key === 'Enter') return 'Enter';
  if (key === 'Tab') return 'Tab';
  if (key === 'Backspace') return 'Backspace';
  if (key === 'Delete') return 'Delete';
  if (/^F([1-9]|1[0-2])$/i.test(key)) return key.toUpperCase();
  if (key === '/' || rawCode === 'Slash') return '/';
  if (key === '?' && rawCode === 'Slash') return '/';

  // Prefer physical Latin letter/digit from event.code when OS keyboard is Arabic/Hindi/Nepali
  if (rawCode && /^Key([A-Z])$/.test(rawCode)) {
    return rawCode.slice(3);
  }
  if (rawCode && /^Digit([0-9])$/.test(rawCode)) {
    return rawCode.slice(5);
  }

  if (key.length === 1) {
    return key.toUpperCase();
  }
  return key;
}

export function normalizeShortcutCombo(combo: string): string {
  if (!combo || typeof combo !== 'string') return '';
  const parts = combo
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey = '';

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'meta' || lower === 'cmdorctrl') {
      hasCtrl = true;
    } else if (lower === 'alt' || lower === 'option') {
      hasAlt = true;
    } else if (lower === 'shift') {
      hasShift = true;
    } else {
      mainKey = normalizeKeyToken(part);
    }
  }

  if (!mainKey) return '';
  const ordered: string[] = [];
  if (hasCtrl) ordered.push('Ctrl');
  if (hasAlt) ordered.push('Alt');
  if (hasShift) ordered.push('Shift');
  ordered.push(mainKey);
  return ordered.join('+');
}

export function eventToShortcutCombo(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'getModifierState'>): string {
  // Ignore pure modifier key presses
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) {
    return '';
  }

  const isAltGr =
    (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) || false;
  if (isAltGr) {
    // Never hijack AltGr dead-key / international symbol typing
    return '';
  }

  const mainKey = normalizeKeyToken(e.key, e.code);
  if (!mainKey) return '';

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(mainKey);
  return parts.join('+');
}

export function validateShortcutBinding(
  actionId: ErpShortcutActionId,
  candidateCombo: string,
  currentBindings: Record<ErpShortcutActionId, string>
): { valid: boolean; normalized?: string; error?: string } {
  const normalized = normalizeShortcutCombo(candidateCombo);
  if (!normalized) {
    return { valid: false, error: 'Press a valid key combination (e.g. Ctrl+S, Alt+B, Ctrl+Shift+F).' };
  }

  if (PROTECTED_FUNCTION_KEYS.has(normalized)) {
    return {
      valid: false,
      error: `${normalized} is a preserved ERP function key and cannot be overwritten.`,
    };
  }

  if (OS_RESERVED_COMBOS.has(normalized)) {
    return {
      valid: false,
      error: `${normalized} is reserved by the browser / operating system and cannot be used.`,
    };
  }

  // Require a modifier for all non-Esc actions so typing in inputs is never hijacked
  if (actionId !== 'closeOrCancel' && normalized !== 'Esc') {
    const hasModifier =
      normalized.startsWith('Ctrl+') ||
      normalized.startsWith('Alt+') ||
      normalized.startsWith('Shift+F');
    if (!hasModifier) {
      return {
        valid: false,
        error: 'Include Ctrl or Alt in custom shortcuts so normal text typing is never interrupted.',
      };
    }
  }

  for (const [otherId, otherCombo] of Object.entries(currentBindings) as [ErpShortcutActionId, string][]) {
    if (otherId !== actionId && normalizeShortcutCombo(otherCombo) === normalized) {
      const otherDef = ERP_SHORTCUT_DEFINITIONS.find((d) => d.id === otherId);
      return {
        valid: false,
        error: `${normalized} is already assigned to "${otherDef?.label || otherId}".`,
      };
    }
  }

  return { valid: true, normalized };
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  const el = target as HTMLElement;
  const tag = (el.tagName || '').toLowerCase();
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    // Buttons/checkboxes/radios are not free-text typing inputs
    if (['button', 'submit', 'reset', 'checkbox', 'radio'].includes(type)) return false;
    return true;
  }
  if (tag === 'textarea' || tag === 'select') return true;
  if (el.isContentEditable) return true;
  return false;
}

export interface ShortcutMatchContext {
  activeModule: ModuleId;
  target: EventTarget | null;
  hasBlockingModal?: boolean;
  config?: KeyboardShortcutsConfig | null;
}

export function matchErpShortcutEvent(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'getModifierState'>,
  ctx: ShortcutMatchContext
): { action: ErpShortcutActionId; combo: string; definition: ErpShortcutDefinition } | null {
  if (e.defaultPrevented) return null;

  const { enabled, bindings } = resolveEffectiveShortcutConfig(ctx.config);
  if (!enabled) return null;

  const combo = eventToShortcutCombo(e);
  if (!combo) return null;

  // Never intercept preserved function keys F2, F3, F5, F7, F8, F9, F10, F11
  if (PROTECTED_FUNCTION_KEYS.has(combo)) return null;

  for (const def of ERP_SHORTCUT_DEFINITIONS) {
    const bound = normalizeShortcutCombo(bindings[def.id] || def.defaultCombo);
    if (bound !== combo) continue;

    // Ignore held-down key repeat on all actions to prevent duplicate saves/sales/back loops
    if (e.repeat) return null;

    // Strict POS-only check for Alt+S (Complete Sale)
    if (def.posOnly && !POS_ONLY_MODULES.has(ctx.activeModule)) {
      return null;
    }

    // Do not fire non-Escape shortcuts while a blocking confirmation/password dialog is open
    if (ctx.hasBlockingModal && def.id !== 'closeOrCancel') {
      return null;
    }

    // Respect editable input focus for shortcuts that should not interrupt typing
    if (!def.allowInInputs && isEditableElement(ctx.target)) {
      return null;
    }

    return { action: def.id, combo, definition: def };
  }

  return null;
}

// Per-action cooldown map to guarantee zero accidental duplicate saves or duplicate sales
const lastDispatchedAt = new Map<ErpShortcutActionId, number>();
export const MUTATING_SHORTCUT_COOLDOWN_MS = 450;

export function resetShortcutCooldowns(): void {
  lastDispatchedAt.clear();
}

export interface ErpShortcutEventDetail {
  action: ErpShortcutActionId;
  combo: string;
  activeModule: ModuleId;
  handled: boolean;
}

export function dispatchErpShortcutAction(
  action: ErpShortcutActionId,
  combo: string,
  activeModule: ModuleId,
  nowMs: number = Date.now()
): { dispatched: boolean; handled: boolean; throttled?: boolean } {
  const def = ERP_SHORTCUT_DEFINITIONS.find((d) => d.id === action);
  if (def?.mutating) {
    const prev = lastDispatchedAt.get(action) || 0;
    if (nowMs - prev < MUTATING_SHORTCUT_COOLDOWN_MS) {
      return { dispatched: false, handled: false, throttled: true };
    }
    lastDispatchedAt.set(action, nowMs);
  }

  if (typeof window === 'undefined') {
    return { dispatched: true, handled: false };
  }

  const detail: ErpShortcutEventDetail = {
    action,
    combo,
    activeModule,
    handled: false,
  };
  const evt = new CustomEvent<ErpShortcutEventDetail>(ERP_SHORTCUT_EVENT, {
    detail,
    cancelable: true,
  });
  window.dispatchEvent(evt);
  return { dispatched: true, handled: Boolean(detail.handled || evt.defaultPrevented) };
}

/**
 * React hook for ERP modules to handle global shortcut actions cleanly
 * without attaching duplicate raw keydown listeners or conflicting with F-keys.
 */
export function useErpShortcutListener(
  handlers: Partial<Record<ErpShortcutActionId, (detail: ErpShortcutEventDetail) => boolean | void>>,
  enabled = true
): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const onShortcut = (event: Event) => {
      const custom = event as CustomEvent<ErpShortcutEventDetail>;
      const detail = custom.detail;
      if (!detail || detail.handled) return;
      const fn = handlers[detail.action];
      if (!fn) return;
      const result = fn(detail);
      if (result !== false) {
        detail.handled = true;
        custom.preventDefault();
      }
    };
    window.addEventListener(ERP_SHORTCUT_EVENT, onShortcut);
    return () => window.removeEventListener(ERP_SHORTCUT_EVENT, onShortcut);
  });
}

export function formatComboForDisplay(combo: string): string[] {
  return normalizeShortcutCombo(combo)
    .split('+')
    .filter(Boolean);
}
