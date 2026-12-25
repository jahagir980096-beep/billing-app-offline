import { Branch, EmployeeUser } from '../types/erp';

const TOMBSTONED_BRANCHES_STORAGE_KEY = 'my_erp_shop_tombstoned_branches_v1';
const TOMBSTONED_EMPLOYEES_STORAGE_KEY = 'my_erp_shop_tombstoned_employees_v1';

/**
 * Legacy dummy branches created during initial app scaffolding.
 * Never re-seeded or shown as active selectable branches.
 */
export const LEGACY_DUMMY_BRANCH_IDS = new Set<string>(['br-main', 'br-pearl']);

export const LEGACY_DUMMY_BRANCH_LABELS: Record<string, string> = {
  'br-main': 'Al Sadd Main Branch',
  'br-pearl': 'The Pearl Showroom',
};

const LEGACY_DUMMY_BRANCH_NAMES = new Set<string>([
  'al sadd main branch',
  'the pearl showroom',
]);

const LEGACY_DUMMY_BRANCH_USERNAMES = new Set<string>([
  'alsadd_main',
  'pearl_branch',
]);

const LEGACY_DUMMY_BRANCH_EMAILS = new Set<string>([
  'alsadd@myshoperp-qatar.com',
  'pearl@myshoperp-qatar.com',
]);

/**
 * Legacy dummy workers/staff created during initial app scaffolding.
 * Note: The real owner / Super Admin account (`emp-1`, `jahagir8525@gmail.com`) is strictly protected.
 */
export const LEGACY_DUMMY_EMPLOYEE_IDS = new Set<string>([
  'emp-2',
  'emp-3',
  'emp-4',
  'emp-5',
  'emp-6',
  'emp-7',
]);

export const LEGACY_DUMMY_EMPLOYEE_EMAILS = new Set<string>([
  'ahmed@shop.qa',
  'tariq.tech@shop.qa',
  'supervisor@shop.qa',
  'rashid@shop.qa',
  'bilal.driver@shop.qa',
  'nadia.acc@shop.qa',
]);

export const LEGACY_DUMMY_EMPLOYEE_NAMES = new Set<string>([
  'ahmed al-kuwari (salesman)',
  'ahmed al-kuwari',
  'tariq mansoor (salesman & service)',
  'tariq mansoor',
  'suleiman al-marri (supervisor)',
  'suleiman al-marri',
  'rashid al-naimi (salesman)',
  'rashid al-naimi',
  'bilal hassan (driver)',
  'bilal hassan',
  'nadia karim (supervisor)',
  'nadia karim',
]);

export const LEGACY_DUMMY_EMPLOYEE_LABELS: Record<string, string> = {
  'emp-2': 'Ahmed Al-Kuwari (Salesman)',
  'emp-3': 'Tariq Mansoor (Salesman & Service)',
  'emp-4': 'Suleiman Al-Marri (Supervisor)',
  'emp-5': 'Rashid Al-Naimi (Salesman)',
  'emp-6': 'Bilal Hassan (Driver)',
  'emp-7': 'Nadia Karim (Supervisor)',
};

const PROTECTED_SUPER_ADMIN_EMAILS = new Set(['jahagir8525@gmail.com', 'jahagir980096@gmail.com']);

const memoryTombstonedBranchIds = new Set<string>();
const memoryTombstonedEmployeeIds = new Set<string>();

function readStoredIdSet(storageKey: string, memSet: Set<string>): Set<string> {
  const combined = new Set<string>(memSet);
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((id) => {
            if (typeof id === 'string' && id.trim()) {
              combined.add(id.trim());
              memSet.add(id.trim());
            }
          });
        }
      }
    }
  } catch {
    // Non-fatal storage error
  }
  return combined;
}

function persistIdToStorage(storageKey: string, memSet: Set<string>, id: string): void {
  const clean = (id || '').trim();
  if (!clean) return;
  memSet.add(clean);
  try {
    if (typeof localStorage !== 'undefined') {
      const current = readStoredIdSet(storageKey, memSet);
      current.add(clean);
      localStorage.setItem(storageKey, JSON.stringify(Array.from(current)));
    }
  } catch {
    // Non-fatal storage error
  }
}

export function getTombstonedBranchIds(): Set<string> {
  return readStoredIdSet(TOMBSTONED_BRANCHES_STORAGE_KEY, memoryTombstonedBranchIds);
}

export function getTombstonedEmployeeIds(): Set<string> {
  return readStoredIdSet(TOMBSTONED_EMPLOYEES_STORAGE_KEY, memoryTombstonedEmployeeIds);
}

export function recordBranchTombstone(branchId: string): void {
  persistIdToStorage(TOMBSTONED_BRANCHES_STORAGE_KEY, memoryTombstonedBranchIds, branchId);
}

export function recordEmployeeTombstone(employeeId: string): void {
  persistIdToStorage(TOMBSTONED_EMPLOYEES_STORAGE_KEY, memoryTombstonedEmployeeIds, employeeId);
}

export function isBranchTombstoned(branchId?: string | null): boolean {
  const clean = (branchId || '').trim();
  if (!clean) return false;
  return getTombstonedBranchIds().has(clean);
}

export function isEmployeeTombstoned(employeeId?: string | null): boolean {
  const clean = (employeeId || '').trim();
  if (!clean) return false;
  return getTombstonedEmployeeIds().has(clean);
}

export function clearDummyGuardTombstonesForTests(): void {
  memoryTombstonedBranchIds.clear();
  memoryTombstonedEmployeeIds.clear();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TOMBSTONED_BRANCHES_STORAGE_KEY);
      localStorage.removeItem(TOMBSTONED_EMPLOYEES_STORAGE_KEY);
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Identifies initial dummy branches scaffolded during app creation.
 * Protects any real custom branch even if someone repurposed `br-main` with a custom name/username/email,
 * while always blocking untouched dummy `br-main` ("Al Sadd Main Branch") and `br-pearl` ("The Pearl Showroom").
 */
export function isLegacyDummyBranch(branch?: Partial<Branch> | null): boolean {
  if (!branch || typeof branch !== 'object') return false;
  const id = (branch.id || '').trim().toLowerCase();
  const name = (branch.name || '').trim().toLowerCase();
  const code = (branch.branchCode || '').trim().toUpperCase();
  const username = (branch.username || '').trim().toLowerCase();
  const email = (branch.email || '').trim().toLowerCase();
  const address = (branch.address || '').trim().toLowerCase();

  if (
    id === 'br-pearl' ||
    name === 'the pearl showroom' ||
    username === 'pearl_branch' ||
    email === 'pearl@myshoperp-qatar.com'
  ) {
    return true;
  }

  if (id === 'br-main') {
    if (
      branch.isDeleted === true ||
      !name ||
      LEGACY_DUMMY_BRANCH_NAMES.has(name) ||
      LEGACY_DUMMY_BRANCH_USERNAMES.has(username) ||
      LEGACY_DUMMY_BRANCH_EMAILS.has(email) ||
      address === 'al sadd street, doha, qatar' ||
      address.includes('mirqab mall')
    ) {
      return true;
    }
  }

  if (
    name === 'al sadd main branch' &&
    (code === 'BR-001' || username === 'alsadd_main' || email === 'alsadd@myshoperp-qatar.com')
  ) {
    return true;
  }

  return false;
}

/**
 * Identifies initial dummy workers/staff (`emp-2` through `emp-7`) scaffolded during app creation.
 * Strictly protects the real owner / Super Admin account (`emp-1` / `jahagir8525@gmail.com` / `super_admin`).
 */
export function isLegacyDummyEmployee(emp?: Partial<EmployeeUser> | null): boolean {
  if (!emp || typeof emp !== 'object') return false;
  const id = (emp.id || '').trim().toLowerCase();
  const role = (emp.role || '').trim().toLowerCase();
  const email = (emp.email || '').trim().toLowerCase();
  const archivedEmail = (emp.archivedEmail || '').trim().toLowerCase();
  const name = (emp.name || '').trim().toLowerCase();

  // Hard owner protection
  if (
    id === 'emp-1' ||
    role === 'super_admin' ||
    PROTECTED_SUPER_ADMIN_EMAILS.has(email) ||
    PROTECTED_SUPER_ADMIN_EMAILS.has(archivedEmail)
  ) {
    return false;
  }

  if (LEGACY_DUMMY_EMPLOYEE_IDS.has(id)) return true;
  if (email && LEGACY_DUMMY_EMPLOYEE_EMAILS.has(email)) return true;
  if (archivedEmail && LEGACY_DUMMY_EMPLOYEE_EMAILS.has(archivedEmail)) return true;
  if (name && LEGACY_DUMMY_EMPLOYEE_NAMES.has(name)) return true;

  return false;
}

export function getHistoricalDummyBranchLabel(branchId?: string | null): string | null {
  const clean = (branchId || '').trim();
  if (!clean) return null;
  return LEGACY_DUMMY_BRANCH_LABELS[clean] || null;
}

export function getHistoricalDummyEmployeeLabel(employeeId?: string | null): string | null {
  const clean = (employeeId || '').trim();
  if (!clean) return null;
  return LEGACY_DUMMY_EMPLOYEE_LABELS[clean] || null;
}

/**
 * Strips blocked legacy dummy branches from active state and enforces monotonic soft-deletion
 * for any branch previously deleted on this device so stale caches/relays cannot resurrect them.
 */
export function sanitizeBranchList(branches: Branch[]): {
  clean: Branch[];
  strippedDummyBranches: Branch[];
} {
  if (!Array.isArray(branches) || branches.length === 0) {
    return { clean: [], strippedDummyBranches: [] };
  }
  const tombstones = getTombstonedBranchIds();
  const clean: Branch[] = [];
  const strippedDummyBranches: Branch[] = [];

  for (const raw of branches) {
    if (!raw || !raw.id) continue;
    if (isLegacyDummyBranch(raw)) {
      recordBranchTombstone(raw.id);
      strippedDummyBranches.push(raw);
      continue;
    }
    if (raw.isDeleted) {
      recordBranchTombstone(raw.id);
      clean.push({
        ...raw,
        isDeleted: true,
        isActive: false,
        status: 'inactive',
      });
      continue;
    }
    if (tombstones.has(raw.id)) {
      clean.push({
        ...raw,
        isDeleted: true,
        isActive: false,
        status: 'inactive',
        deletedAt: raw.deletedAt || new Date().toISOString(),
        deleteReason: raw.deleteReason || 'Archived (deleted branch tombstone enforced)',
      });
      continue;
    }
    clean.push(raw);
  }

  return { clean, strippedDummyBranches };
}

/**
 * Strips blocked legacy dummy employees from active state, removes dummy branch IDs from
 * remaining users' authorizedBranchIds, and enforces monotonic soft-deletion for deleted staff.
 */
export function sanitizeEmployeeList(
  employees: EmployeeUser[],
  activeRealBranches?: Branch[]
): {
  clean: EmployeeUser[];
  strippedDummyEmployees: EmployeeUser[];
} {
  if (!Array.isArray(employees) || employees.length === 0) {
    return { clean: [], strippedDummyEmployees: [] };
  }
  const empTombstones = getTombstonedEmployeeIds();
  const branchTombstones = getTombstonedBranchIds();
  const realBranchIdSet = new Set<string>(
    (activeRealBranches || []).filter((b) => b && !b.isDeleted).map((b) => b.id)
  );
  const firstRealBranchId =
    (activeRealBranches || []).find((b) => b && !b.isDeleted && b.isActive !== false)?.id || '';

  const clean: EmployeeUser[] = [];
  const strippedDummyEmployees: EmployeeUser[] = [];

  const isBlockedBranchRef = (bId?: string): boolean => {
    const c = (bId || '').trim();
    if (!c) return false;
    if (realBranchIdSet.has(c)) return false;
    return c === 'br-pearl' || branchTombstones.has(c) || LEGACY_DUMMY_BRANCH_IDS.has(c);
  };

  for (const raw of employees) {
    if (!raw || !raw.id) continue;
    if (isLegacyDummyEmployee(raw)) {
      recordEmployeeTombstone(raw.id);
      strippedDummyEmployees.push(raw);
      continue;
    }

    const filteredAuthBranches = Array.isArray(raw.authorizedBranchIds)
      ? raw.authorizedBranchIds.filter((bId) => bId && !isBlockedBranchRef(bId))
      : undefined;

    let normalizedBranchId = raw.branchId;
    if (raw.role === 'super_admin' && isBlockedBranchRef(normalizedBranchId)) {
      normalizedBranchId = firstRealBranchId;
    }

    const normalizedEmp: EmployeeUser = {
      ...raw,
      branchId: normalizedBranchId,
      ...(filteredAuthBranches !== undefined ? { authorizedBranchIds: filteredAuthBranches } : {}),
    };

    if (normalizedEmp.isDeleted) {
      recordEmployeeTombstone(normalizedEmp.id);
      clean.push({
        ...normalizedEmp,
        isDeleted: true,
        status: 'inactive',
      });
      continue;
    }

    if (empTombstones.has(normalizedEmp.id)) {
      clean.push({
        ...normalizedEmp,
        isDeleted: true,
        status: 'inactive',
        deletedAt: normalizedEmp.deletedAt || new Date().toISOString(),
        deleteReason: normalizedEmp.deleteReason || 'Archived (deleted staff tombstone enforced)',
      });
      continue;
    }

    clean.push(normalizedEmp);
  }

  return { clean, strippedDummyEmployees };
}

export function buildDummyBranchSoftDeletePayload(branch: Branch, nowIso = new Date().toISOString()): Branch {
  return {
    ...branch,
    branchCode: branch.branchCode || (branch.id === 'br-pearl' ? 'BR-002' : 'BR-001'),
    name: (branch.name || LEGACY_DUMMY_BRANCH_LABELS[branch.id] || branch.id).slice(0, 140),
    isActive: false,
    status: 'inactive',
    isDeleted: true,
    deletedAt: branch.deletedAt || nowIso,
    deletedBy: branch.deletedBy || 'system_dummy_purge',
    deleteReason: branch.deleteReason || 'Permanently removed legacy dummy seed branch',
    updatedAt: nowIso,
  };
}

export function buildDummyEmployeeSoftDeletePayload(
  emp: EmployeeUser,
  nowIso = new Date().toISOString()
): EmployeeUser {
  const archivedTag = `archived_${emp.id}_seed`;
  return {
    ...emp,
    name: (emp.name || LEGACY_DUMMY_EMPLOYEE_LABELS[emp.id] || emp.id).slice(0, 120),
    role: emp.role || 'salesman',
    status: 'inactive',
    isDeleted: true,
    deletedAt: emp.deletedAt || nowIso,
    deletedBy: emp.deletedBy || 'system_dummy_purge',
    deleteReason: emp.deleteReason || 'Permanently removed legacy dummy seed worker',
    archivedUsername: emp.archivedUsername || emp.username || emp.id,
    archivedEmail: emp.archivedEmail || emp.email,
    username: archivedTag,
    email: `${archivedTag}@archived.local`,
    sessionVersion: (typeof emp.sessionVersion === 'number' && emp.sessionVersion > 0 ? emp.sessionVersion : 1) + 1,
    updatedAt: nowIso,
  };
}
