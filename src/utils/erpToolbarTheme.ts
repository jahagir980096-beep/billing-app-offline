/**
 * Unified ERP Action Key & Toolbar Button Color System
 *
 * Single source of truth so EVERY module (Sales/POS, Purchase Entry, Payment Vouchers,
 * Shop Money Excess, Recharge Management, Warranty Diary, Driver Portal, Supervisor Portal)
 * uses the EXACT same color for each function key and clearly dims/disables buttons
 * that are OFF / unavailable in the current mode.
 *
 * Standard Global Key Palette:
 *  - F5 New            -> Royal Blue   (#1D4ED8) when ON  | Muted Gray when OFF
 *  - F2 Edit           -> Deep Violet  (#6D28D9) when ON  | Muted Gray when OFF
 *  - F3 Cancel / Undo  -> Bright Amber (#D97706) when ON  | Muted Gray when OFF
 *  - Save / F9 Post    -> Emerald Green(#15803D) when ON  | Muted Gray when OFF
 *  - Save Draft / Hold -> Deep Teal    (#0F766E) when ON  | Muted Gray when OFF
 *  - Delete / Row Del  -> Crimson Red  (#DC2626) when ON  | Muted Gray when OFF
 *  - F7 Barcode        -> Sky Cyan     (#0284C7) when ON  | Muted Gray when OFF
 *  - F8 Print / Reprint-> Dark Slate   (#334155) when ON  | Muted Gray when OFF
 *  - Utility Action    -> Indigo Slate (#4338CA) when ON  | Muted Gray when OFF
 */

export type ErpKeyButtonKind =
  | 'f5New'
  | 'f2Edit'
  | 'f3Undo'
  | 'savePost'
  | 'saveDraft'
  | 'delete'
  | 'f7Barcode'
  | 'f8Print'
  | 'utility';

export const ERP_KEY_BTN_OFF_CLASS =
  'bg-slate-200/90 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 border-slate-300 dark:border-slate-700 opacity-55 cursor-not-allowed shadow-none';

export const ERP_KEY_BTN_ON_CLASSES: Record<ErpKeyButtonKind, string> = {
  f5New:
    'bg-[#1D4ED8] hover:bg-[#1E40AF] active:bg-[#1E3A8A] text-white border-[#1E40AF] shadow-2xs cursor-pointer',
  f2Edit:
    'bg-[#6D28D9] hover:bg-[#5B21B6] active:bg-[#4C1D95] text-white border-[#5B21B6] shadow-2xs cursor-pointer',
  f3Undo:
    'bg-[#D97706] hover:bg-[#B45309] active:bg-[#92400E] text-white border-[#B45309] shadow-2xs ring-1 ring-amber-400/80 cursor-pointer',
  savePost:
    'bg-[#15803D] hover:bg-[#166534] active:bg-[#14532D] text-white border-[#166534] shadow-2xs cursor-pointer',
  saveDraft:
    'bg-[#0F766E] hover:bg-[#115E59] active:bg-[#134E4A] text-white border-[#115E59] shadow-2xs cursor-pointer',
  delete:
    'bg-[#DC2626] hover:bg-[#B91C1C] active:bg-[#991B1B] text-white border-[#B91C1C] shadow-2xs cursor-pointer',
  f7Barcode:
    'bg-[#0284C7] hover:bg-[#0369A1] active:bg-[#075985] text-white border-[#0369A1] shadow-2xs cursor-pointer',
  f8Print:
    'bg-[#334155] hover:bg-[#1E293B] active:bg-[#0F172A] text-white border-[#1E293B] shadow-2xs cursor-pointer',
  utility:
    'bg-[#4338CA] hover:bg-[#3730A3] active:bg-[#312E81] text-white border-[#3730A3] shadow-2xs cursor-pointer',
};

/**
 * Returns unified ON or OFF Tailwind classes for any ERP toolbar key button.
 */
export function getErpKeyBtnClass(kind: ErpKeyButtonKind, isEnabled: boolean): string {
  return isEnabled ? ERP_KEY_BTN_ON_CLASSES[kind] : ERP_KEY_BTN_OFF_CLASS;
}

/**
 * Shared locked/unlocked styling for Back buttons when F5 New or F2 Edit is active.
 */
export const ERP_BACK_LOCKED_DARK_CLASS =
  'bg-slate-700/40 border-slate-500/40 text-slate-300/60 opacity-50 cursor-not-allowed';

export const ERP_BACK_LOCKED_LIGHT_CLASS =
  'bg-slate-200/90 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 text-slate-400 dark:text-slate-500 opacity-55 cursor-not-allowed';

export const ERP_ENTRY_LOCK_NOTICE =
  'Entry mode (F5/F2) is active. Press F3 Cancel / Undo first before going Back.';
