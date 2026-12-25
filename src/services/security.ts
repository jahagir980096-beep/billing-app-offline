/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  AuthenticatedSession,
  EmployeeUser,
  SettingsSectionId,
  UserAppearancePreferences,
  UserRole,
} from '../types/erp';

// Firebase is the sole cloud authentication provider.
export const AUTH_PROVIDER = 'firebase' as const;
export type SupportedAuthProvider = typeof AUTH_PROVIDER;

/**
 * Safely reads a Vite client environment variable using optional chaining and a default fallback,
 * ensuring the app never crashes when optional environment variables are omitted.
 */
export function getSafeEnvVar(key: string, fallback = ''): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    const raw = metaEnv?.[key];
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
  } catch {
    // Ignore runtime environments where import.meta.env is unavailable
  }
  return typeof fallback === 'string' ? fallback.trim() : '';
}

// Synchronous deterministic hash fallback + Web Crypto SHA-256 helper
export function hashSecretSync(plain: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const salted = `MYSHOPERP_QA_2026_${plain}`;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const digest = (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  return `sha256_v1_${digest.padStart(16, '0')}`;
}

export async function hashSecretAsync(plain: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(`MYSHOPERP_QA_2026_${plain}`);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return 'sha256_' + hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return hashSecretSync(plain);
}

export function verifySecret(plain: string, storedHash?: string, fallbackPin?: string): boolean {
  if (!plain) return false;
  if (storedHash && storedHash.startsWith('sha256_v1_')) {
    return hashSecretSync(plain) === storedHash;
  }
  if (fallbackPin) {
    return plain === fallbackPin;
  }
  return false;
}

/**
 * 10-Digit Price Code Cipher Generator
 * Default Mapping:
 * 0 -> A, 1 -> B, 2 -> C, 3 -> D, 4 -> E, 5 -> F, 6 -> G, 7 -> H, 8 -> I, 9 -> J
 * Example: 1234567890 -> BCDEFGHIJA
 * Only Super Admin can customize mapping; historical product price codes remain immutable.
 */
export const DEFAULT_PRICE_CODE_MAPPING: Record<string, string> = {
  '0': 'A',
  '1': 'B',
  '2': 'C',
  '3': 'D',
  '4': 'E',
  '5': 'F',
  '6': 'G',
  '7': 'H',
  '8': 'I',
  '9': 'J',
};

export const DEFAULT_COST_CIPHER = 'BCDEFGHIJA'; // 1-9,0 legacy order equivalent to 0=A..9=J

export function validatePriceCodeMapping(mapping: Record<string, string>): { valid: boolean; error?: string } {
  const seen = new Set<string>();
  for (let d = 0; d <= 9; d++) {
    const key = String(d);
    const val = (mapping[key] || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{1,8}$/.test(val)) {
      return {
        valid: false,
        error: `Digit "${key}" code must be 1–8 letters/numbers (e.g. A, X, K1, GOLD).`,
      };
    }
    if (seen.has(val)) {
      return { valid: false, error: `Duplicate code "${val}" is not allowed across digits 0–9.` };
    }
    seen.add(val);
  }
  return { valid: true };
}

export function generate10DigitNumericCode(cost: number): string {
  const normalized = Number((Math.max(0, Number(cost) || 0)).toFixed(4));
  const roundedUp = Math.max(0, Math.ceil(normalized));
  if (roundedUp === 0) return '0';
  return String(roundedUp).slice(0, 10);
}

export function encodeNumericCodeWithMap(
  numericInput: string,
  mapping: Record<string, string> = DEFAULT_PRICE_CODE_MAPPING
): string {
  const rawDigits = (numericInput || '').replace(/\D/g, '').slice(0, 10);
  if (!rawDigits) return '';
  // Strip artificial leading zeros (e.g. from legacy 10-digit zero-padded strings) unless entire value is '0'
  const clean = rawDigits.replace(/^0+(?=\d)/, '');
  const parts: string[] = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    parts.push((mapping[ch] || DEFAULT_PRICE_CODE_MAPPING[ch] || 'A').toUpperCase());
  }
  // Use dash separator when any token is multi-character word so words stay unambiguous
  const hasWords = Object.values(mapping).some((v) => String(v || '').trim().length > 1);
  return hasWords ? parts.join('-') : parts.join('');
}

export function encodeCostCode(
  cost: number,
  cipherOrMap: string | Record<string, string> = DEFAULT_PRICE_CODE_MAPPING
): string {
  const numeric = generate10DigitNumericCode(cost);
  if (typeof cipherOrMap === 'object' && cipherOrMap !== null) {
    return encodeNumericCodeWithMap(numeric, cipherOrMap);
  }
  const cleanCipher = (cipherOrMap || DEFAULT_COST_CIPHER).toUpperCase().padEnd(10, 'Z').slice(0, 10);
  let encoded = '';
  for (let i = 0; i < numeric.length; i++) {
    const digit = parseInt(numeric[i], 10);
    const mapIdx = digit === 0 ? 9 : digit - 1;
    encoded += cleanCipher[mapIdx] || 'A';
  }
  return encoded;
}

export function decodeCostCode(
  code: string,
  cipherOrMap: string | Record<string, string> = DEFAULT_PRICE_CODE_MAPPING
): number {
  const cleanCode = (code || '').trim().toUpperCase();
  if (!cleanCode) return 0;

  if (typeof cipherOrMap === 'object' && cipherOrMap !== null) {
    const reverseMap: Record<string, string> = {};
    let hasMultiChar = false;
    Object.entries(cipherOrMap).forEach(([digit, letter]) => {
      const cleanToken = String(letter || '').trim().toUpperCase();
      if (cleanToken) {
        reverseMap[cleanToken] = digit;
        if (cleanToken.length > 1) hasMultiChar = true;
      }
    });
    if (hasMultiChar || cleanCode.includes('-')) {
      const tokens = cleanCode.split('-').filter(Boolean);
      if (tokens.length > 0 && tokens.every((tk) => reverseMap[tk] !== undefined)) {
        return parseInt(tokens.map((tk) => reverseMap[tk]).join('') || '0', 10);
      }
    }
    let digits = '';
    for (let i = 0; i < cleanCode.length; i++) {
      const ch = cleanCode[i];
      if (reverseMap[ch] !== undefined) digits += reverseMap[ch];
      else return 0;
    }
    return parseInt(digits || '0', 10);
  }

  const cleanCipher = (cipherOrMap || DEFAULT_COST_CIPHER).toUpperCase().padEnd(10, 'Z').slice(0, 10);
  let digits = '';
  for (let i = 0; i < cleanCode.length; i++) {
    const ch = cleanCode[i];
    const idx = cleanCipher.indexOf(ch);
    if (idx === -1) return 0;
    digits += idx === 9 ? '0' : String(idx + 1);
  }
  return parseInt(digits || '0', 10);
}

/**
 * Strips any legacy "RRR" prefix or leading zero-cipher padding characters,
 * dynamically upgrades stale codes from default/previous cipher mappings to
 * the active mapping, and preserves genuine manual/custom price codes.
 */
export function normalizeDisplayedPriceCode(
  rawCode: string | undefined,
  costPrice: number,
  mapping: Record<string, string> = DEFAULT_PRICE_CODE_MAPPING,
  previousMappings?: Record<string, string>[]
): string {
  const trimmed = (rawCode || '').trim().toUpperCase();
  const computed = encodeCostCode(costPrice, mapping);
  if (!trimmed) return computed;
  const withoutRrr = trimmed.replace(/^RRR+/i, '');
  const zeroChar = (mapping['0'] || DEFAULT_PRICE_CODE_MAPPING['0'] || 'A').trim().toUpperCase();
  const escapedZero = zeroChar.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const strippedLeadingZero =
    zeroChar.length === 1
      ? withoutRrr.replace(new RegExp(`^${escapedZero}+(?=.+)`), '')
      : withoutRrr;
  const ceiledCost = Math.max(0, Math.ceil(Number((Math.max(0, Number(costPrice) || 0)).toFixed(4))));

  if (ceiledCost > 0) {
    // 1. Matches current active mapping -> return cleanly formatted code under active mapping
    if (decodeCostCode(strippedLeadingZero, mapping) === ceiledCost) {
      return computed || strippedLeadingZero;
    }
    // 2. Matches DEFAULT_PRICE_CODE_MAPPING (e.g. old 'FIA' for 580) or any previous cipher mapping ->
    //    auto-upgrade dynamically to the currently active mapping!
    const historicalMaps: Record<string, string>[] = [DEFAULT_PRICE_CODE_MAPPING, ...(previousMappings || [])];
    for (const histMap of historicalMaps) {
      if (!histMap) continue;
      const histZero = (histMap['0'] || DEFAULT_PRICE_CODE_MAPPING['0'] || 'A').trim().toUpperCase();
      const escapedHistZero = histZero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const strippedHist =
        histZero.length === 1
          ? withoutRrr.replace(new RegExp(`^${escapedHistZero}+(?=.+)`), '')
          : withoutRrr;
      if (decodeCostCode(strippedHist, histMap) === ceiledCost && computed) {
        return computed;
      }
    }
  }

  // Preserve explicit manual/custom price codes rather than overwriting them
  if (withoutRrr) {
    return zeroChar.length === 1 && withoutRrr.length === 10 && withoutRrr.startsWith(zeroChar.repeat(4))
      ? strippedLeadingZero || withoutRrr
      : withoutRrr;
  }
  return computed;
}

/**
 * Formats Cost Price into exact 10-character encrypted cipher format
 * (10 digits zero-padded on left, mapped cleanly 0-9 -> configured letters).
 */
export function format10DigitPriceCode(
  costPrice: number,
  mapping: Record<string, string> = DEFAULT_PRICE_CODE_MAPPING
): string {
  const normalized = Number((Math.max(0, Number(costPrice) || 0)).toFixed(4));
  const roundedUp = Math.max(0, Math.ceil(normalized));
  const padded = String(roundedUp).slice(0, 10).padStart(10, '0');
  let out = '';
  for (let i = 0; i < padded.length; i++) {
    const ch = padded[i];
    out += (mapping[ch] || DEFAULT_PRICE_CODE_MAPPING[ch] || 'A').toUpperCase();
  }
  return out;
}

// Role Capabilities & Authority Matrix
export const DEFAULT_ASSIGNABLE_ROLES: UserRole[] = [
  'super_admin',
  'salesman',
  'driver',
  'supervisor',
];

export function isDefaultAssignableRole(role: UserRole): boolean {
  return DEFAULT_ASSIGNABLE_ROLES.includes(role);
}

export function isSuperAdmin(role: UserRole): boolean {
  return role === 'super_admin' || role === 'owner';
}

export function isAdminRole(role: UserRole | string): boolean {
  return role === 'super_admin' || role === 'owner' || role === 'branch_admin' || role === 'admin';
}

export function isReadOnlySupervisor(role: UserRole): boolean {
  return role === 'supervisor';
}

export function getCustomRoleForUser(
  user: EmployeeUser | null | undefined,
  customRoles?: import('../types/erp').CustomRole[]
): import('../types/erp').CustomRole | undefined {
  if (!user?.customRoleId || !customRoles?.length) return undefined;
  return customRoles.find((r) => r.id === user.customRoleId && r.isActive);
}

export function hasCustomModuleAccess(
  user: EmployeeUser | null | undefined,
  moduleId: import('../types/erp').ModuleId,
  action: keyof import('../types/erp').CustomRoleModulePermission = 'view',
  customRoles?: import('../types/erp').CustomRole[]
): boolean | null {
  if (!user) return false;
  if (isSuperAdmin(user.role)) return true;
  const customRole = getCustomRoleForUser(user, customRoles);
  if (!customRole) return null; // No custom role assigned — use standard role rules
  const perm = customRole.modules?.[moduleId];
  if (!perm) return false;
  return Boolean(perm[action]);
}

export function canViewProfitPolicy(
  user: EmployeeUser,
  hideProfitFromStaff: boolean,
  customRoles?: import('../types/erp').CustomRole[]
): boolean {
  if (isSuperAdmin(user.role)) return true;
  if (user.canViewProfit === true) return true;
  const customRole = getCustomRoleForUser(user, customRoles);
  if (customRole) {
    if (customRole.canViewProfit) return true;
    return false;
  }
  if (hideProfitFromStaff) return false;
  return user.role === 'branch_admin' || user.role === 'accountant';
}

export function canViewInvoiceProfitPolicy(
  user: EmployeeUser | null | undefined,
  hideProfitFromStaff: boolean,
  customRoles?: import('../types/erp').CustomRole[]
): boolean {
  if (!user) return false;
  if (isSuperAdmin(user.role) || user.role === 'branch_admin') return true;
  if (user.canViewProfit === true) return true;
  const customRole = getCustomRoleForUser(user, customRoles);
  if (customRole && customRole.canViewProfit) return true;
  if (hideProfitFromStaff) return false;
  return user.role === 'accountant';
}

export function canViewProfitAndCost(
  user: EmployeeUser,
  hideProfitFromStaff: boolean,
  customRoles?: import('../types/erp').CustomRole[]
): boolean {
  return canViewProfitPolicy(user, hideProfitFromStaff, customRoles);
}

export function canViewCostPolicy(
  user: EmployeeUser,
  hideCostGlobally = false,
  hideProfitFromStaff = false,
  customRoles?: import('../types/erp').CustomRole[]
): boolean {
  if (hideCostGlobally && !isSuperAdmin(user.role)) return false;
  if (isSuperAdmin(user.role)) return true;
  const customRole = getCustomRoleForUser(user, customRoles);
  if (customRole) return customRole.canViewCost;
  if (user.canViewCostPrice === false) return false;
  if (hideProfitFromStaff && user.canViewCostPrice !== true) return false;
  return Boolean(user.canViewCostPrice);
}

export function canViewSellingPricePolicy(
  user: EmployeeUser,
  hideSellingPriceGlobally = false,
  hideSellingPriceFromStaff = false,
  customRoles?: import('../types/erp').CustomRole[]
): boolean {
  if (hideSellingPriceGlobally) return false;
  if (isSuperAdmin(user.role)) return true;
  const customRole = getCustomRoleForUser(user, customRoles);
  if (customRole) {
    return !hideSellingPriceFromStaff && customRole.canViewSellingPrice;
  }
  if (user.canViewSellingPrice === false) return false;
  if (hideSellingPriceFromStaff) return false;
  return true;
}

export function canViewPricePointsPolicy(
  user: EmployeeUser,
  salesmanPricePointEnabled = true,
  pricePointAccessRoles?: import('../types/erp').UserRole[],
  customRoles?: import('../types/erp').CustomRole[]
): boolean {
  if (isSuperAdmin(user.role)) return true;
  if (isAdminRole(user.role)) return true;
  const customRole = getCustomRoleForUser(user, customRoles);
  if (customRole && customRole.canViewPricePoints !== undefined) {
    return customRole.canViewPricePoints;
  }
  if (user.canViewPricePoints !== undefined) {
    return user.canViewPricePoints;
  }
  if (pricePointAccessRoles && pricePointAccessRoles.length > 0) {
    return pricePointAccessRoles.includes(user.role);
  }
  if (user.role === 'salesman') {
    return salesmanPricePointEnabled !== false;
  }
  return user.role === 'accountant' || user.role === 'storekeeper';
}

export function canEditSellingPrice(
  user: EmployeeUser,
  allowManualSellingPrice = true,
  fixedSellingPriceEnabled = false,
  context: 'pos' | 'catalog' | 'purchase' = 'pos'
): boolean {
  if (isReadOnlySupervisor(user.role) || user.role === 'driver') return false;
  if (isAdminRole(user.role)) return true;
  if (user.canEditSellingPrice === false) return false;
  // Never force-lock selling prices during product creation or purchase entry
  if (context === 'catalog' || context === 'purchase') return true;
  // On POS billing, only restrict if Admin explicitly enabled fixed lock AND disallowed manual line edits
  if (fixedSellingPriceEnabled && !allowManualSellingPrice) return false;
  return true;
}

export function canEditBarcodePrintPrice(user: EmployeeUser): boolean {
  if (isReadOnlySupervisor(user.role) || user.role === 'driver') return false;
  if (isAdminRole(user.role)) return true;
  return user.canEditSellingPrice !== false;
}

export function canSupervisorConfirmDriver(role: UserRole, supervisorCanConfirm = true): boolean {
  if (isAdminRole(role)) return true;
  if (role === 'supervisor') return supervisorCanConfirm !== false;
  if (role === 'salesman' || role === 'accountant' || role === 'cashier') return true;
  return false;
}

export function canAuthorizeLossOrCorrection(role: UserRole | string): boolean {
  return isAdminRole(role);
}

export function canMutateData(role: UserRole): boolean {
  return role !== 'supervisor';
}

export function canAccessDocumentCategory(role: UserRole, allowedRoles: UserRole[]): boolean {
  if (isSuperAdmin(role)) return true;
  return allowedRoles.includes(role);
}

const SUPER_ADMIN_ONLY_SETTINGS: ReadonlySet<SettingsSectionId> = new Set([
  'price_code',
  'profit_loss',
  'security',
  'data_migration',
]);

export function canModifySettingSection(role: UserRole, sectionId: SettingsSectionId): boolean {
  if (isReadOnlySupervisor(role)) return false;
  if (isSuperAdmin(role)) return true;
  // All Admin roles (branch_admin, admin, owner, super_admin) can modify Barcode, Thermal Printer,
  // Invoice Printing, Branch Settings, Staff/User Management, General, Backup & all standard Admin settings,
  // while Super-Admin-only sensitive sections (Price Code, Profit/Loss, Security, Data Migration) stay locked.
  if (isAdminRole(role)) {
    return !SUPER_ADMIN_ONLY_SETTINGS.has(sectionId);
  }
  // Branch staff can only customize their personal appearance preferences
  if (sectionId === 'appearance') return true;
  return false;
}

/**
 * Roles allowed to open the local Software Update Center on their own computer
 * to download/install Offline ZIP packages, view update history, and perform
 * password-verified Rollback — WITHOUT granting any Admin / Super Admin ERP privileges.
 */
export const AUTHORIZED_LOCAL_UPDATE_ROLES: ReadonlySet<string> = new Set([
  'super_admin',
  'owner',
  'branch_admin',
  'admin',
  'branch_manager',
  'supervisor',
  'salesman',
  'cashier',
  'technician',
  'accountant',
  'storekeeper',
  'staff',
  'driver',
]);

export function canUseLocalUpdateCenter(user: EmployeeUser | null | undefined): boolean {
  if (!user || user.isDeleted || user.status === 'inactive') return false;
  const normalizedRole = String(user.role || '').trim().toLowerCase();
  return AUTHORIZED_LOCAL_UPDATE_ROLES.has(normalizedRole);
}

export const DEFAULT_USER_PREFERENCES: UserAppearancePreferences = {
  themeMode: 'system',
  sidebarAppearance: 'default',
  dashboardLayout: 'standard',
  fontSize: 'md',
  tableDensity: 'comfortable',
  uiLanguage: 'en',
  uiAnimations: 'smooth',
  liquidGlassEffect: 'on',
  keyboardShortcuts: {
    enabled: true,
    bindings: {},
  },
};

// Session Persistence (Login-First Gate + Timeout + Optional Remember Device)
const AUTH_SESSION_KEY = 'myshoperp_auth_session_v1';
const AUTH_REMEMBER_KEY = 'myshoperp_remember_session_v1';
const AUTH_REMEMBER_HINT_KEY = 'myshoperp_remember_login_hint_v1';

export interface RememberedLoginHint {
  rememberMe: boolean;
  flow?: 'select' | 'admin' | 'staff' | 'supervisor' | 'driver';
  branchId?: string;
  adminUser?: string;
  staffIdentifier?: string;
  supUser?: string;
  driverIdentifier?: string;
  updatedAt?: string;
}

export function saveRememberedLoginHint(hint: RememberedLoginHint): void {
  try {
    if (!hint.rememberMe) {
      localStorage.removeItem(AUTH_REMEMBER_HINT_KEY);
      return;
    }
    const existing = loadRememberedLoginHint();
    const merged: RememberedLoginHint = {
      ...(existing || {}),
      ...hint,
      rememberMe: true,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(AUTH_REMEMBER_HINT_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadRememberedLoginHint(): RememberedLoginHint | null {
  try {
    const raw = localStorage.getItem(AUTH_REMEMBER_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RememberedLoginHint;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearRememberedLoginHint(): void {
  try {
    localStorage.removeItem(AUTH_REMEMBER_HINT_KEY);
  } catch {
    // Ignore
  }
}

export function saveAuthSession(session: AuthenticatedSession, rememberMe = session.rememberMe): void {
  const payload: AuthenticatedSession = { ...session, rememberMe: !!rememberMe };
  try {
    sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
  try {
    if (rememberMe) {
      localStorage.setItem(AUTH_REMEMBER_KEY, JSON.stringify(payload));
    } else {
      localStorage.removeItem(AUTH_REMEMBER_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAuthSession(): AuthenticatedSession | null {
  try {
    const rawSession = sessionStorage.getItem(AUTH_SESSION_KEY);
    if (rawSession) {
      const parsed = JSON.parse(rawSession) as AuthenticatedSession;
      if (parsed?.userId && parsed?.expiresAt && Date.now() <= parsed.expiresAt) {
        return parsed;
      }
      sessionStorage.removeItem(AUTH_SESSION_KEY);
    }
  } catch {
    // Fall through to remembered session check
  }

  try {
    const rawRemembered = localStorage.getItem(AUTH_REMEMBER_KEY);
    if (!rawRemembered) return null;
    const parsed = JSON.parse(rawRemembered) as AuthenticatedSession;
    if (!parsed?.userId || !parsed?.expiresAt || Date.now() > parsed.expiresAt) {
      localStorage.removeItem(AUTH_REMEMBER_KEY);
      return null;
    }
    sessionStorage.setItem(AUTH_SESSION_KEY, rawRemembered);
    return parsed;
  } catch {
    return null;
  }
}

export function refreshAuthSession(ttlMinutes = 60 * 24 * 30): AuthenticatedSession | null {
  const current = loadAuthSession();
  if (!current) return null;
  if (!current.rememberMe) return current;
  const next: AuthenticatedSession = {
    ...current,
    expiresAt: Date.now() + ttlMinutes * 60 * 1000,
  };
  saveAuthSession(next, true);
  return next;
}

export function updateAuthSessionBranch(branchId: string): AuthenticatedSession | null {
  const current = loadAuthSession();
  if (!current || !branchId) return current;
  if (current.branchId === branchId) return current;
  const next: AuthenticatedSession = {
    ...current,
    branchId,
  };
  saveAuthSession(next, current.rememberMe);
  return next;
}

export function clearAuthSession(): void {
  try {
    sessionStorage.removeItem(AUTH_SESSION_KEY);
  } catch {
    // Ignore
  }
  try {
    localStorage.removeItem(AUTH_REMEMBER_KEY);
  } catch {
    // Ignore
  }
}

// Failed Login Protection (Max 5 attempts -> configurable lockout)
const FAILED_ATTEMPTS_KEY = 'myshoperp_failed_auth';

interface FailedAuthRecord {
  count: number;
  lockedUntil?: number;
}

export function checkLoginLockout(): { locked: boolean; remainingSeconds: number } {
  try {
    const raw = localStorage.getItem(FAILED_ATTEMPTS_KEY);
    if (!raw) return { locked: false, remainingSeconds: 0 };
    const data: FailedAuthRecord = JSON.parse(raw);
    if (data.lockedUntil && Date.now() < data.lockedUntil) {
      return {
        locked: true,
        remainingSeconds: Math.ceil((data.lockedUntil - Date.now()) / 1000),
      };
    }
    return { locked: false, remainingSeconds: 0 };
  } catch {
    return { locked: false, remainingSeconds: 0 };
  }
}

export function recordAuthAttempt(
  success: boolean,
  maxAttempts = 5,
  lockoutSeconds = 30
): { locked: boolean; remainingAttempts: number } {
  try {
    if (success) {
      localStorage.removeItem(FAILED_ATTEMPTS_KEY);
      return { locked: false, remainingAttempts: maxAttempts };
    }
    const raw = localStorage.getItem(FAILED_ATTEMPTS_KEY);
    const parsed: FailedAuthRecord = raw ? JSON.parse(raw) : { count: 0 };
    // Reset counter once a previous lockout window has expired
    const baseCount = parsed.lockedUntil && Date.now() >= parsed.lockedUntil ? 0 : (parsed.count || 0);
    const nextCount = baseCount + 1;
    if (nextCount >= maxAttempts) {
      localStorage.setItem(
        FAILED_ATTEMPTS_KEY,
        JSON.stringify({ count: nextCount, lockedUntil: Date.now() + lockoutSeconds * 1000 })
      );
      return { locked: true, remainingAttempts: 0 };
    }
    localStorage.setItem(FAILED_ATTEMPTS_KEY, JSON.stringify({ count: nextCount }));
    return { locked: false, remainingAttempts: Math.max(0, maxAttempts - nextCount) };
  } catch {
    return { locked: false, remainingAttempts: maxAttempts };
  }
}

// Separate rate-limiter & lockout for sensitive Admin Password Confirmations (Delete Branch / Delete Staff)
const ADMIN_CONFIRM_LOCK_KEY = 'myshoperp_admin_confirm_lock_v1';

export function checkAdminConfirmLockout(): { locked: boolean; remainingSeconds: number; attempts: number } {
  try {
    const raw = localStorage.getItem(ADMIN_CONFIRM_LOCK_KEY);
    if (!raw) return { locked: false, remainingSeconds: 0, attempts: 0 };
    const data: FailedAuthRecord = JSON.parse(raw);
    if (data.lockedUntil && Date.now() < data.lockedUntil) {
      return {
        locked: true,
        remainingSeconds: Math.ceil((data.lockedUntil - Date.now()) / 1000),
        attempts: data.count || 0,
      };
    }
    if (data.lockedUntil && Date.now() >= data.lockedUntil) {
      localStorage.removeItem(ADMIN_CONFIRM_LOCK_KEY);
      return { locked: false, remainingSeconds: 0, attempts: 0 };
    }
    return { locked: false, remainingSeconds: 0, attempts: data.count || 0 };
  } catch {
    return { locked: false, remainingSeconds: 0, attempts: 0 };
  }
}

export function recordAdminConfirmAttempt(
  success: boolean,
  maxAttempts = 5,
  lockoutSeconds = 60
): { locked: boolean; remainingAttempts: number; remainingSeconds: number } {
  try {
    if (success) {
      localStorage.removeItem(ADMIN_CONFIRM_LOCK_KEY);
      return { locked: false, remainingAttempts: maxAttempts, remainingSeconds: 0 };
    }
    const raw = localStorage.getItem(ADMIN_CONFIRM_LOCK_KEY);
    const parsed: FailedAuthRecord = raw ? JSON.parse(raw) : { count: 0 };
    const baseCount = parsed.lockedUntil && Date.now() >= parsed.lockedUntil ? 0 : (parsed.count || 0);
    const nextCount = baseCount + 1;
    if (nextCount >= maxAttempts) {
      localStorage.setItem(
        ADMIN_CONFIRM_LOCK_KEY,
        JSON.stringify({ count: nextCount, lockedUntil: Date.now() + lockoutSeconds * 1000 })
      );
      return { locked: true, remainingAttempts: 0, remainingSeconds: lockoutSeconds };
    }
    localStorage.setItem(ADMIN_CONFIRM_LOCK_KEY, JSON.stringify({ count: nextCount }));
    return { locked: false, remainingAttempts: Math.max(0, maxAttempts - nextCount), remainingSeconds: 0 };
  } catch {
    return { locked: false, remainingAttempts: maxAttempts, remainingSeconds: 0 };
  }
}

