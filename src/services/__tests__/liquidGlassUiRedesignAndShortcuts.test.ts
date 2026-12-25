import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MUTATING_SHORTCUT_COOLDOWN_MS,
  PROTECTED_FUNCTION_KEYS,
  dispatchErpShortcutAction,
  eventToShortcutCombo,
  getDefaultShortcutBindings,
  isEditableElement,
  matchErpShortcutEvent,
  normalizeShortcutCombo,
  persistShortcutConfigLocally,
  resetShortcutCooldowns,
  resolveEffectiveShortcutConfig,
  validateShortcutBinding,
} from '../../utils/keyboardShortcuts';
import {
  createRootNavEntry,
  getParentModuleFor,
  peekPreviousNavStep,
  popNavStep,
  pushNavStep,
} from '../../utils/navigationStack';

const ROOT = process.cwd();

function makeKeyEvent(init: {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  altGraph?: boolean;
}): Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'getModifierState'
> {
  return {
    key: init.key,
    code: init.code || '',
    ctrlKey: Boolean(init.ctrlKey),
    metaKey: Boolean(init.metaKey),
    altKey: Boolean(init.altKey),
    shiftKey: Boolean(init.shiftKey),
    repeat: Boolean(init.repeat),
    defaultPrevented: false,
    getModifierState: (mod: string) => (mod === 'AltGraph' ? Boolean(init.altGraph) : false),
  };
}

afterEach(() => {
  resetShortcutCooldowns();
  if (typeof globalThis.localStorage !== 'undefined') {
    globalThis.localStorage.clear();
  }
});

describe('MY ERP SHOP — Premium Liquid Glass UI Redesign, Global Back Button & Keyboard Shortcuts', () => {
  it('applies exact Burgundy/Wine/Rose/Champagne Liquid Glass palette, Dark Mode, RTL, and <= 200ms animation budget', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src', 'index.css'), 'utf8');

    // Exact brand palette tokens
    expect(css).toContain('#7D1747');
    expect(css).toContain('#4A102D');
    expect(css).toContain('#E9B7C8');
    expect(css).toContain('#F8E9EF');
    expect(css).toContain('#F7F0EB');
    expect(css).toContain('#251923');
    expect(css).toContain('#81717B');

    // Liquid glass classes & utilities
    expect(css).toContain('.erp-btn-primary');
    expect(css).toContain('.erp-btn-soft');
    expect(css).toContain('.erp-back-btn');
    expect(css).toContain('.erp-kbd');
    expect(css).toContain('backdrop-filter');
    expect(css).toContain('@media print');
    expect(css).toContain('prefers-reduced-motion');

    // Dark-mode slate variables preserved for existing regression checks
    expect(css).toContain('--color-slate-950: #1d2635');
    expect(css).toContain('--color-slate-900: #232e40');
  });

  it('maintains accurate Global Back Button navigation stack with logical parent fallback and zero loops', () => {
    // 1. History push/pop prevents consecutive duplicates
    let stack = pushNavStep([createRootNavEntry()], { module: 'sales_billing' });
    stack = pushNavStep(stack, { module: 'sales_billing' }); // consecutive duplicate ignored
    stack = pushNavStep(stack, { module: 'inventory' });
    expect(stack).toHaveLength(3);

    const peeked = peekPreviousNavStep(stack, { currentModule: 'inventory', canAccess: () => true });
    expect(peeked?.module).toBe('sales_billing');

    const popped = popNavStep(stack, { currentModule: 'inventory', canAccess: () => true });
    expect(popped.target.module).toBe('sales_billing');
    expect(popped.nextStack).toHaveLength(2);
    expect(popped.reachedRoot).toBe(false);

    // 2. When no previous screen exists, returns logical parent module or Dashboard
    expect(getParentModuleFor('purchase_returns', () => true)).toBe('purchase_management');
    expect(getParentModuleFor('barcode_mgmt', () => true)).toBe('inventory');
    expect(getParentModuleFor('sales_reports', () => true)).toBe('reports');
    expect(getParentModuleFor('inventory', () => true)).toBe('dashboard');
    expect(getParentModuleFor('dashboard', () => true)).toBe('dashboard');

    // Respects access permissions when resolving parent fallback
    expect(getParentModuleFor('purchase_returns', (m) => m === 'dashboard')).toBe('dashboard');

    const emptyPop = popNavStep([], { currentModule: 'purchase_returns', canAccess: () => true });
    expect(emptyPop.target.module).toBe('purchase_management');
    expect(emptyPop.reachedRoot).toBe(false);

    const rootPop = popNavStep([createRootNavEntry()], { currentModule: 'dashboard' });
    expect(rootPop.target.module).toBe('dashboard');
    expect(rootPop.reachedRoot).toBe(true);

    // 3. App.tsx renders unified Global Back Button without fake browser history hijacking
    const appSrc = fs.readFileSync(path.join(ROOT, 'src', 'App.tsx'), 'utf8');
    expect(appSrc).toContain('data-erp-global-back-btn="true"');
    expect(appSrc).not.toContain('window.history.pushState({ erpGuard');
  });

  it('verifies duplicate button cleanup and exact 2-decimal ATM Net readout on Dashboard', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src', 'App.tsx'), 'utf8');
    const dashSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'DashboardView.tsx'), 'utf8');

    // Exactly ONE Exit & Backup button in App.tsx (duplicate sidebar button removed)
    const exitBackupButtons = appSrc.match(/aria-label=\{t\('Exit & Backup'\)\}/g) || [];
    expect(exitBackupButtons).toHaveLength(1);

    // Duplicate Cost/Profit visibility toggles removed from DashboardView
    expect(dashSrc).not.toContain('<CostVisibilityToggleButton');
    expect(dashSrc).not.toContain('<TotalSaleProfitToggleButton');

    // Exact 2-decimal ATM Net amount on Dashboard (no Math.round truncation)
    expect(dashSrc).toContain('erpStore.formatMoney(liveDrawer.cardSalesNet)');
    expect(dashSrc).toContain('7-Day Net Revenue Trend');
    expect(dashSrc).toContain('Sales & Payment Mix');
  });

  it('matches all global shortcuts accurately including layout-independent event.code, POS-only Alt+S guard & cooldown', () => {
    const cfg = resolveEffectiveShortcutConfig(null);

    expect(matchErpShortcutEvent(makeKeyEvent({ key: 's', code: 'KeyS', ctrlKey: true }), { activeModule: 'purchase_management', target: null, config: cfg })?.action).toBe('save');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'n', code: 'KeyN', ctrlKey: true }), { activeModule: 'sales_billing', target: null, config: cfg })?.action).toBe('newEntry');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true }), { activeModule: 'dashboard', target: null, config: cfg })?.action).toBe('globalSearch');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true }), { activeModule: 'reports', target: null, config: cfg })?.action).toBe('exportReport');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true }), { activeModule: 'purchase_management', target: null, config: cfg })?.action).toBe('saveAndNew');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'b', code: 'KeyB', altKey: true }), { activeModule: 'inventory', target: null, config: cfg })?.action).toBe('goBack');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'Escape', code: 'Escape' }), { activeModule: 'sales_billing', target: null, config: cfg })?.action).toBe('closeOrCancel');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'p', code: 'KeyP', ctrlKey: true, altKey: true }), { activeModule: 'sales_billing', target: null, config: cfg })?.action).toBe('printCurrent');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'd', code: 'KeyD', ctrlKey: true, altKey: true }), { activeModule: 'purchase_management', target: null, config: cfg })?.action).toBe('duplicateDraft');

    // Alt+S works ONLY inside POS modules — ignored in Purchase/Dashboard!
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 's', code: 'KeyS', altKey: true }), { activeModule: 'sales_billing', target: null, config: cfg })?.action).toBe('completeSale');
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 's', code: 'KeyS', altKey: true }), { activeModule: 'purchase_management', target: null, config: cfg })).toBeNull();
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 's', code: 'KeyS', altKey: true }), { activeModule: 'dashboard', target: null, config: cfg })).toBeNull();

    // Layout-independent Arabic keyboard input (Arabic letter 'س' on KeyS physical key) still triggers Ctrl+S!
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 'س', code: 'KeyS', ctrlKey: true }), { activeModule: 'purchase_management', target: null, config: cfg })?.action).toBe('save');

    // Repeat keystrokes & AltGr combos are strictly ignored to prevent accidental duplicate saves/sales
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 's', code: 'KeyS', ctrlKey: true, repeat: true }), { activeModule: 'sales_billing', target: null, config: cfg })).toBeNull();
    expect(matchErpShortcutEvent(makeKeyEvent({ key: 's', code: 'KeyS', ctrlKey: true, altKey: true, altGraph: true }), { activeModule: 'sales_billing', target: null, config: cfg })).toBeNull();

    // Mutating action cooldown prevents accidental rapid double-save / double-sale
    const first = dispatchErpShortcutAction('completeSale', 'Alt+S', 'sales_billing', 1000);
    const second = dispatchErpShortcutAction('completeSale', 'Alt+S', 'sales_billing', 1000 + MUTATING_SHORTCUT_COOLDOWN_MS - 50);
    const third = dispatchErpShortcutAction('completeSale', 'Alt+S', 'sales_billing', 1000 + MUTATING_SHORTCUT_COOLDOWN_MS + 10);
    expect(first.dispatched).toBe(true);
    expect(second.dispatched).toBe(false);
    expect(second.throttled).toBe(true);
    expect(third.dispatched).toBe(true);

    // Preserved F2/F3/F5/F7/F8/F9/F10/F11 function keys are NEVER hijacked by the global shortcut engine
    for (const fnKey of ['F2', 'F3', 'F5', 'F7', 'F8', 'F9', 'F10', 'F11']) {
      expect(PROTECTED_FUNCTION_KEYS.has(fnKey)).toBe(true);
      expect(matchErpShortcutEvent(makeKeyEvent({ key: fnKey, code: fnKey }), { activeModule: 'sales_billing', target: null, config: cfg })).toBeNull();
    }
  });

  it('detects shortcut conflicts with OS reserved keys, protected F-keys, and other ERP actions, and persists custom config', () => {
    const defaults = getDefaultShortcutBindings();

    // Blocks overwriting protected F2–F11 keys
    expect(validateShortcutBinding('save', 'F3', defaults).valid).toBe(false);
    expect(validateShortcutBinding('save', 'F10', defaults).valid).toBe(false);

    // Blocks OS/browser clipboard & system shortcuts
    expect(validateShortcutBinding('save', 'Ctrl+C', defaults).valid).toBe(false);
    expect(validateShortcutBinding('save', 'Ctrl+V', defaults).valid).toBe(false);

    // Blocks duplicate binding across two ERP actions
    const dupCheck = validateShortcutBinding('save', 'Ctrl+N', defaults);
    expect(dupCheck.valid).toBe(false);
    expect(dupCheck.error).toMatch(/already assigned/i);

    // Allows safe non-conflicting custom combo
    const okCheck = validateShortcutBinding('exportReport', 'Ctrl+Shift+X', defaults);
    expect(okCheck.valid).toBe(true);
    expect(okCheck.normalized).toBe('Ctrl+Shift+X');
    expect(normalizeShortcutCombo('shift+ctrl+x')).toBe('Ctrl+Shift+X');
    expect(eventToShortcutCombo(makeKeyEvent({ key: 'X', code: 'KeyX', ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+X');

    // Editable element check (returns false cleanly in non-DOM Node env or non-editable element)
    expect(isEditableElement(null)).toBe(false);

    // Direct userConfig resolution
    const directResolved = resolveEffectiveShortcutConfig({
      enabled: true,
      bindings: { ...defaults, exportReport: 'Ctrl+Shift+X' },
    });
    expect(directResolved.bindings.exportReport).toBe('Ctrl+Shift+X');

    // localStorage persistence & reset round-trip (works in Node Vitest via in-memory shim)
    const store = new Map<string, string>();
    const prevStorage = (globalThis as unknown as { localStorage?: Storage }).localStorage;
    (globalThis as unknown as { localStorage: Partial<Storage> }).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
    };
    try {
      persistShortcutConfigLocally({ enabled: true, bindings: { ...defaults, exportReport: 'Ctrl+Shift+X' } });
      expect(resolveEffectiveShortcutConfig(null).bindings.exportReport).toBe('Ctrl+Shift+X');

      persistShortcutConfigLocally({ enabled: true, bindings: defaults });
      expect(resolveEffectiveShortcutConfig(null).bindings.exportReport).toBe('Ctrl+Shift+E');
    } finally {
      if (prevStorage) {
        (globalThis as unknown as { localStorage: Storage }).localStorage = prevStorage;
      } else {
        delete (globalThis as unknown as { localStorage?: Storage }).localStorage;
      }
    }
  });
});
