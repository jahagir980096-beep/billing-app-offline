import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  mockGetDocs: vi.fn(),
  mockGetDoc: vi.fn(),
  mockGetDocFromServer: vi.fn(),
  mockOnSnapshot: vi.fn(),
  mockQuery: vi.fn((...args: any[]) => ({ __query: true, args })),
  mockCollection: vi.fn((...args: any[]) => ({ __col: args[1] })),
  mockDoc: vi.fn((...args: any[]) => ({ __doc: `${args[1]}/${args[2]}` })),
  mockWhere: vi.fn((...args: any[]) => ({ __where: args })),
  mockOrderBy: vi.fn((...args: any[]) => ({ __orderBy: args })),
  mockLimit: vi.fn((...args: any[]) => ({ __limit: args[0] })),
  mockSetDoc: vi.fn().mockResolvedValue(undefined),
  mockDeleteDoc: vi.fn().mockResolvedValue(undefined),
  mockAuthObj: { currentUser: null as any },
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  initializeFirestore: vi.fn(() => ({})),
  persistentLocalCache: vi.fn(() => ({})),
  persistentMultipleTabManager: vi.fn(() => ({})),
  collection: (...args: any[]) => hoisted.mockCollection(...args),
  doc: (...args: any[]) => hoisted.mockDoc(...args),
  getDoc: (...args: any[]) => hoisted.mockGetDoc(...args),
  getDocFromServer: (...args: any[]) => hoisted.mockGetDocFromServer(...args),
  getDocs: (...args: any[]) => hoisted.mockGetDocs(...args),
  onSnapshot: (...args: any[]) => hoisted.mockOnSnapshot(...args),
  query: (...args: any[]) => hoisted.mockQuery(...args),
  where: (...args: any[]) => hoisted.mockWhere(...args),
  orderBy: (...args: any[]) => hoisted.mockOrderBy(...args),
  limit: (...args: any[]) => hoisted.mockLimit(...args),
  setDoc: (...args: any[]) => hoisted.mockSetDoc(...args),
  deleteDoc: (...args: any[]) => hoisted.mockDeleteDoc(...args),
  writeBatch: vi.fn(() => ({
    set: vi.fn(),
    delete: vi.fn(),
    commit: vi.fn().mockResolvedValue(undefined),
  })),
  runTransaction: vi.fn(),
}));

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({})),
}));

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(() => hoisted.mockAuthObj),
  GoogleAuthProvider: class {
    addScope = vi.fn();
    setCustomParameters = vi.fn();
  },
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn().mockResolvedValue(null),
  signInAnonymously: vi.fn().mockResolvedValue({ user: null }),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
  onAuthStateChanged: vi.fn(() => () => {}),
  setPersistence: vi.fn().mockResolvedValue(undefined),
  browserLocalPersistence: {},
}));

vi.mock('../notifySave', () => ({
  triggerSavedToast: vi.fn(),
  emitSaveStatus: vi.fn(),
  clearSaveStatus: vi.fn(),
  registerSaveRetryHandler: vi.fn(),
  setSoundAlertsEnabled: vi.fn(),
  playTone: vi.fn(),
}));

import {
  auth,
  classifyFirestoreFailure,
  clearFirestoreQuotaCircuit,
  getFirestoreQuotaCooldownUntil,
  getFirestoreQuotaPacificDayKey,
  isAutomatedTestRuntime,
  isFirestoreQuotaCircuitOpen,
  onQuotaCircuitChange,
  testConnection,
  tripFirestoreQuotaCircuit,
  verifyCloudConnection,
} from '../../firebase';
import { erpStore } from '../erpStore';

describe('Phase A — Firestore Read Quota Reduction & Persistent Circuit Breaker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearFirestoreQuotaCircuit();
    erpStore.clearCloudLoadDiagnostic();
    (erpStore as any).detachFirestoreListeners(true);
    (erpStore as any).initialized = false;
    (erpStore as any).sessionScope = {};
    (erpStore as any).legacyCleaned = true;
    erpStore.isOnline = true;
    (auth as any).currentUser = null;

    // Provide a lightweight in-memory localStorage shim for Node test runtime
    const bag = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (bag.has(k) ? bag.get(k)! : null),
      setItem: (k: string, v: string) => {
        bag.set(k, String(v));
      },
      removeItem: (k: string) => {
        bag.delete(k);
      },
      clear: () => bag.clear(),
    });

    hoisted.mockOnSnapshot.mockImplementation(() => vi.fn());
  });

  it('trips and persists the shared quota circuit breaker on resource-exhausted and notifies subscribers', () => {
    const events: boolean[] = [];
    const unsub = onQuotaCircuitChange((open) => events.push(open));

    expect(isFirestoreQuotaCircuitOpen()).toBe(false);
    const diag = classifyFirestoreFailure(
      { code: 'resource-exhausted', message: 'Quota exceeded.' },
      { collection: 'sales' }
    );

    expect(diag.category).toBe('quota_exceeded');
    expect(isFirestoreQuotaCircuitOpen()).toBe(true);
    expect(getFirestoreQuotaCooldownUntil()).toBeGreaterThan(Date.now());
    expect(events).toEqual([true]);
    expect(localStorage.getItem('my_shop_erp_firestore_quota_cooldown_v1')).toContain('Quota exceeded');

    clearFirestoreQuotaCircuit();
    expect(isFirestoreQuotaCircuitOpen()).toBe(false);
    expect(events).toEqual([true, false]);
    expect(localStorage.getItem('my_shop_erp_firestore_quota_cooldown_v1')).toBeNull();
    unsub();
  });

  it('short-circuits verifyCloudConnection() without calling getDocFromServer while quota circuit is open', async () => {
    (auth as any).currentUser = { uid: 'u-quota-test', email: 'admin@example.com' };
    tripFirestoreQuotaCircuit('resource-exhausted: Daily quota exceeded', 60_000);

    const res = await verifyCloudConnection();
    expect(res.connected).toBe(false);
    expect(res.diagnostic?.category).toBe('quota_exceeded');
    expect(hoisted.mockGetDocFromServer).not.toHaveBeenCalled();
  });

  it('runAllBranchBarcodeAutoFix({ force: false }) performs 0 Firestore getDocs() reads', async () => {
    (auth as any).currentUser = { uid: 'u-admin', email: 'admin@example.com' };
    const result = await erpStore.runAllBranchBarcodeAutoFix({ force: false });

    expect(result.ran).toBe(false);
    expect(hoisted.mockGetDocs).not.toHaveBeenCalled();
    expect(hoisted.mockGetDoc).not.toHaveBeenCalled();
  });

  it('reuses master listeners across pre_auth -> authenticated scope upgrade for the same UID without detaching them', async () => {
    (auth as any).currentUser = { uid: 'u-same-uid', email: 'admin@example.com' };
    const unsubSpies: ReturnType<typeof vi.fn>[] = [];
    hoisted.mockOnSnapshot.mockImplementation(() => {
      const u = vi.fn();
      unsubSpies.push(u);
      return u;
    });

    // Step 1: Login screen (pre_auth) binds 4 master listeners: settings/general, branches, users, custom_roles
    await erpStore.initFirestoreSync(false);
    expect(unsubSpies.length).toBe(4);
    const masterSpies = [...unsubSpies];

    // Step 2: Upgrade to Admin ('all') scope for the SAME Firebase UID
    (erpStore as any).sessionScope = {
      userId: 'emp-1',
      role: 'super_admin',
      branchId: 'ALL',
      viewAllBranches: true,
    };
    await erpStore.initFirestoreSync(true);

    // Master listeners MUST NOT have been detached & re-subscribed!
    masterSpies.forEach((spy) => {
      expect(spy).not.toHaveBeenCalled();
    });
    // And barcode_registry / held_invoices must NOT be eagerly bound on startup
    const boundColNames = hoisted.mockCollection.mock.calls.map((c) => c[1]);
    expect(boundColNames).not.toContain('barcode_registry');
    expect(boundColNames).not.toContain('held_invoices');

    // Opening barcode_mgmt / sales_billing lazy-binds them on demand
    erpStore.ensureModuleCollectionsBound('sales_billing');
    const afterLazyColNames = hoisted.mockCollection.mock.calls.map((c) => c[1]);
    expect(afterLazyColNames).toContain('barcode_registry');
    expect(afterLazyColNames).toContain('held_invoices');
  });

  it('applies limit(maxDocs) to branch-scoped bounded collections in single-branch scope while keeping core collections unbounded', async () => {
    (auth as any).currentUser = { uid: 'u-salesman', email: null };
    (erpStore as any).sessionScope = {
      userId: 'emp-sales-1',
      role: 'salesman',
      branchId: 'br-main',
      authorizedBranchIds: ['br-main'],
      viewAllBranches: false,
    };

    await erpStore.initFirestoreSync(true);
    erpStore.ensureModuleCollectionsBound('stock_checking');

    // Inspect queries passed to query(...)
    const queryCalls = hoisted.mockQuery.mock.calls;
    const findQueryFor = (colName: string) =>
      queryCalls.find((args) => args[0]?.__col === colName);

    // Bounded branch-scoped collections MUST include limit(N)
    const stockCheckQuery = findQueryFor('stock_check_sessions');
    expect(stockCheckQuery).toBeDefined();
    expect(stockCheckQuery?.some((arg: any) => typeof arg?.__limit === 'number')).toBe(true);

    const stockAdjQuery = findQueryFor('stock_adjustments');
    expect(stockAdjQuery).toBeDefined();
    expect(stockAdjQuery?.some((arg: any) => arg?.__limit === 300)).toBe(true);

    // Core business collections MUST remain unbounded (only branchId filter, NO limit truncation)
    for (const coreCol of ['sales', 'purchases', 'cashbook', 'daily_cash', 'mobile_inventory']) {
      const q = findQueryFor(coreCol);
      expect(q).toBeDefined();
      expect(q?.some((arg: any) => typeof arg?.__limit === 'number')).toBe(false);
    }
  });

  it('Phase B: blocks live Firestore reads from testConnection() inside Vitest / CI test runtimes', async () => {
    expect(isAutomatedTestRuntime()).toBe(true);
    (auth as any).currentUser = { uid: 'u-ci-test', email: 'ci@example.com' };

    await testConnection();
    expect(hoisted.mockGetDoc).not.toHaveBeenCalled();
    expect(hoisted.mockGetDocFromServer).not.toHaveBeenCalled();
  });

  it('Phase B: skips cleanupLegacyDemoDocsFromFirestore() reads/writes on pre_auth login screen', async () => {
    (auth as any).currentUser = { uid: 'u-login-screen', email: null };
    (erpStore as any).legacyCleaned = false;

    await erpStore.initFirestoreSync(false);

    expect(hoisted.mockGetDoc).not.toHaveBeenCalled();
    expect(hoisted.mockDeleteDoc).not.toHaveBeenCalled();
  });

  it('Phase B: auto-clears persisted quota cooldown once a new US Pacific calendar day begins (11:00 AM Qatar reset)', () => {
    clearFirestoreQuotaCircuit();
    localStorage.setItem(
      'my_shop_erp_firestore_quota_cooldown_v1',
      JSON.stringify({
        until: Date.now() + 10 * 60 * 1000,
        reason: 'resource-exhausted: yesterday quota',
        pacificDay: '2020-01-01',
      })
    );

    expect(getFirestoreQuotaPacificDayKey(Date.now())).not.toBe('2020-01-01');
    expect(getFirestoreQuotaCooldownUntil()).toBe(0);
    expect(isFirestoreQuotaCircuitOpen()).toBe(false);
    expect(localStorage.getItem('my_shop_erp_firestore_quota_cooldown_v1')).toBeNull();
  });

  it('Phase C: handles custom_roles daily free-tier quota limit cleanly without console.error spam and queues writes offline', async () => {
    (auth as any).currentUser = { uid: 'u-anon-quota', email: null, isAnonymous: true };
    const errCallbacks = new Map<string, (err: any) => void>();
    const unsubSpies: ReturnType<typeof vi.fn>[] = [];
    hoisted.mockOnSnapshot.mockImplementation((refOrQuery: any, _onNext: any, onError: any) => {
      const key = refOrQuery?.__col || refOrQuery?.__doc || 'unknown';
      if (typeof onError === 'function') errCallbacks.set(key, onError);
      const u = vi.fn();
      unsubSpies.push(u);
      return u;
    });

    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await erpStore.initFirestoreSync(false);
      const customRolesErr = errCallbacks.get('custom_roles');
      expect(customRolesErr).toBeDefined();

      customRolesErr!({
        code: 'resource-exhausted',
        message:
          "Quota limit exceeded. Cause - Quota exceeded for quota metric 'Free daily read units per project (free tier database)' and limit 'Free daily read units per project (free tier database) per day'.",
      });

      expect(isFirestoreQuotaCircuitOpen()).toBe(true);
      expect(erpStore.cloudLoadDiagnostic?.category).toBe('quota_exceeded');
      expect(erpStore.cloudLoadDiagnostic?.upgradeUrl).toContain('openUpgradeDialog=true');
      unsubSpies.forEach((u) => expect(u).toHaveBeenCalled());
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
      consoleWarnSpy.mockRestore();
    }
  });
});
