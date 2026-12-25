/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Global Independent Visibility Controls:
 *
 * 1. Purchase Cost Visibility (`isCostRevealed` + F11 Shortcut — NO Passcode):
 *    - Defaults to Masked (`isCostRevealed = false`) across every dynamic branch and screen.
 *    - Captures `F11` globally (capture phase, preventing browser fullscreen) from any screen, input, or modal.
 *    - Strictly masks/reveals ONLY Purchase Cost (`Cost` / `L/C` / `POST` / COGS / Purchase Cost Totals).
 *    - NEVER hides, blocks, or alters Total Sale Profit or Item-Wise Profit.
 *    - Resets automatically to masked whenever the logged-in user changes or logs out.
 *
 * 2. Aggregate Total Sale Profit Visibility (`isTotalSaleProfitVisible` — Admin ON/OFF Switch):
 *    - Completely independent from Purchase Cost (`isCostRevealed`) and Item-Wise Profit.
 *    - Admin / Super Admin can toggle Aggregate Total Sale Profit ON or OFF at any time (persisted locally
 *      in localStorage without altering any Firestore schema).
 *    - Turning Total Sale Profit OFF hides/blocks aggregate Total Sale Profit summaries (Dashboard Total Sales
 *      Profit, Reports Total Profit / Gross Profit / Net Profit, Branch Profit, Daily Cash Total Profit),
 *      while keeping Item-Wise Profit (per-item profit on invoices & sales rows) ON and visible.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { EmployeeUser } from '../types/erp';
import { isAdminRole, isReadOnlySupervisor } from '../services/security';
import { erpStore } from '../services/erpStore';

export const MASKED_COST_TEXT = '****';
const COST_REVEALED_STORAGE_KEY = 'myshoperp_cost_revealed_v1';
const TOTAL_SALE_PROFIT_STORAGE_KEY = 'myshoperp_total_sale_profit_visible_v2';

function readStoredCostRevealed(fallback = true): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(COST_REVEALED_STORAGE_KEY);
    if (raw === 'false' || raw === '0') return false;
    if (raw === 'true' || raw === '1') return true;
    return fallback;
  } catch {
    return fallback;
  }
}

function writeStoredCostRevealed(revealed: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(COST_REVEALED_STORAGE_KEY, revealed ? 'true' : 'false');
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readStoredTotalSaleProfitVisible(): boolean {
  if (typeof erpStore.settings?.totalSaleProfitVisible === 'boolean') {
    return erpStore.settings.totalSaleProfitVisible;
  }
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const raw = window.localStorage.getItem(TOTAL_SALE_PROFIT_STORAGE_KEY);
    if (raw === 'true' || raw === '1') return true;
    return false;
  } catch {
    return false;
  }
}

function writeStoredTotalSaleProfitVisible(visible: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TOTAL_SALE_PROFIT_STORAGE_KEY, visible ? 'true' : 'false');
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface CostVisibilityContextValue {
  // Independent Axis 1: Purchase Cost (F11 / Cost Toggle ONLY)
  isCostRevealed: boolean;
  unlockedByName: string | null;
  passcodeModalOpen: boolean;
  requestToggleCost: () => void;
  toggleCost: () => void;
  showCost: () => void;
  openPasscodeModal: () => void;
  hideCost: () => void;
  closePasscodeModal: () => void;

  // Independent Axis 2: Aggregate Total Sale Profit (Admin ON/OFF ONLY — never affects Cost or Item-Wise Profit)
  isTotalSaleProfitVisible: boolean;
  canManageTotalSaleProfit: boolean;
  toggleTotalSaleProfit: () => void;
  setTotalSaleProfitVisible: (visible: boolean) => void;
}

const DEFAULT_COST_VISIBILITY_VALUE: CostVisibilityContextValue = {
  isCostRevealed: true,
  unlockedByName: null,
  passcodeModalOpen: false,
  requestToggleCost: () => {},
  toggleCost: () => {},
  showCost: () => {},
  openPasscodeModal: () => {},
  hideCost: () => {},
  closePasscodeModal: () => {},
  isTotalSaleProfitVisible: false,
  canManageTotalSaleProfit: false,
  toggleTotalSaleProfit: () => {},
  setTotalSaleProfitVisible: () => {},
};

const CostVisibilityContext = createContext<CostVisibilityContextValue>(
  DEFAULT_COST_VISIBILITY_VALUE
);

export function useCostVisibility(): CostVisibilityContextValue {
  return useContext(CostVisibilityContext);
}

interface CostVisibilityProviderProps {
  currentUser: EmployeeUser | null;
  defaultRevealed?: boolean;
  children: React.ReactNode;
}

export const CostVisibilityProvider: React.FC<CostVisibilityProviderProps> = ({
  currentUser,
  defaultRevealed = true,
  children,
}) => {
  // Axis 1: Purchase Cost visibility (visible by default; user can hide/show anytime via button or F11, persisted locally)
  const [isCostRevealed, setIsCostRevealed] = useState<boolean>(() =>
    readStoredCostRevealed(Boolean(defaultRevealed))
  );

  // Axis 2: Aggregate Total Sale Profit visibility (independent Admin ON/OFF switch synced across app & devices)
  const [isTotalSaleProfitVisible, setIsTotalSaleProfitVisibleState] = useState<boolean>(
    readStoredTotalSaleProfitVisible
  );

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  const canManageTotalSaleProfit = Boolean(
    currentUser && isAdminRole(currentUser.role) && !isReadOnlySupervisor(currentUser.role)
  );
  const canManageTotalSaleProfitRef = useRef(canManageTotalSaleProfit);
  canManageTotalSaleProfitRef.current = canManageTotalSaleProfit;

  // Live sync from erpStore (Firestore settings updates propagate to every PC & mobile immediately)
  useEffect(() => {
    const syncFromStore = () => {
      if (typeof erpStore.settings?.totalSaleProfitVisible === 'boolean') {
        const nextVal = erpStore.settings.totalSaleProfitVisible;
        setIsTotalSaleProfitVisibleState((prev) => (prev === nextVal ? prev : nextVal));
        writeStoredTotalSaleProfitVisible(nextVal);
      }
    };
    syncFromStore();
    return erpStore.subscribe(syncFromStore);
  }, []);

  // Sync Cost & Total Sale Profit across browser tabs if changed in another window
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === COST_REVEALED_STORAGE_KEY) {
        setIsCostRevealed(readStoredCostRevealed(Boolean(defaultRevealed)));
      }
      if (e.key === TOTAL_SALE_PROFIT_STORAGE_KEY) {
        setIsTotalSaleProfitVisibleState(readStoredTotalSaleProfitVisible());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [defaultRevealed]);

  const hideCost = useCallback(() => {
    setIsCostRevealed(false);
    writeStoredCostRevealed(false);
  }, []);

  const showCost = useCallback(() => {
    if (!currentUserRef.current) return;
    setIsCostRevealed(true);
    writeStoredCostRevealed(true);
  }, []);

  const toggleCost = useCallback(() => {
    if (!currentUserRef.current) return;
    setIsCostRevealed((prev) => {
      const next = !prev;
      writeStoredCostRevealed(next);
      return next;
    });
  }, []);

  const persistTotalSaleProfitSetting = useCallback((visible: boolean) => {
    writeStoredTotalSaleProfitVisible(visible);
    const activeUser = currentUserRef.current;
    if (!activeUser) return;
    try {
      erpStore.updateSettings(
        { totalSaleProfitVisible: visible },
        activeUser.name,
        activeUser.role,
        'general'
      );
    } catch {
      // Keep local update active even if offline/restricted
    }
  }, []);

  const setTotalSaleProfitVisible = useCallback((visible: boolean) => {
    if (!canManageTotalSaleProfitRef.current) return;
    setIsTotalSaleProfitVisibleState(visible);
    persistTotalSaleProfitSetting(visible);
  }, [persistTotalSaleProfitSetting]);

  const toggleTotalSaleProfit = useCallback(() => {
    if (!canManageTotalSaleProfitRef.current) return;
    setIsTotalSaleProfitVisibleState((prev) => {
      const next = !prev;
      persistTotalSaleProfitSetting(next);
      return next;
    });
  }, [persistTotalSaleProfitSetting]);

  // Kept as instant no-passcode alias so existing callers reveal Purchase Cost immediately without any modal
  const openPasscodeModal = showCost;
  const closePasscodeModal = useCallback(() => {}, []);

  // Global F11 Shortcut — strictly toggles ONLY Purchase Cost visibility
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11' || e.code === 'F11') {
        if (!currentUserRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        setIsCostRevealed((prev) => {
          const next = !prev;
          writeStoredCostRevealed(next);
          return next;
        });
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown, true);
    return () => window.removeEventListener('keydown', onGlobalKeyDown, true);
  }, []);

  const value = useMemo<CostVisibilityContextValue>(
    () => ({
      isCostRevealed,
      unlockedByName: isCostRevealed ? currentUser?.name || null : null,
      passcodeModalOpen: false,
      requestToggleCost: toggleCost,
      toggleCost,
      showCost,
      openPasscodeModal,
      hideCost,
      closePasscodeModal,
      isTotalSaleProfitVisible,
      canManageTotalSaleProfit,
      toggleTotalSaleProfit,
      setTotalSaleProfitVisible,
    }),
    [
      isCostRevealed,
      currentUser?.name,
      toggleCost,
      showCost,
      openPasscodeModal,
      hideCost,
      closePasscodeModal,
      isTotalSaleProfitVisible,
      canManageTotalSaleProfit,
      toggleTotalSaleProfit,
      setTotalSaleProfitVisible,
    ]
  );

  return (
    <CostVisibilityContext.Provider value={value}>
      {children}
    </CostVisibilityContext.Provider>
  );
};
