import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Barcode,
  CheckCircle2,
  CreditCard,
  List,
  Minus,
  Plus,
  Printer,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { normalizeCurrencyCode } from '../../utils/countryRules';
import {
  getMobileUnitsForBranch,
  groupMobileUnitsByVariant,
} from '../../services/mobileWebStockService';
import {
  CardTipRecipientType,
  EmployeeUser,
  LineItem,
  NoStockTargetCategory,
  PaymentMethod,
  RecordCategory,
  SalesInvoice,
  TransactionType,
} from '../../types/erp';
import {
  formatNoStockTargetLabel,
  isNoStockServiceCategory,
  resolveNoStockTargetCategory,
} from '../../utils/categoryIsolation';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../../contexts/CostVisibilityContext';
import { useShopTodayYmd } from '../../hooks/useShopToday';
import { canViewInvoiceProfitPolicy, isReadOnlySupervisor } from '../../services/security';
import { addMoney, roundMoney, subMoney } from '../../utils/moneyMath';
import { triggerMobileTapFeedback } from '../../utils/mobileHaptics';
import { BarcodeScannerModal } from '../BarcodeScannerModal';
import { InvoiceModal } from '../InvoiceModal';
import { NumericInput } from '../NumericInput';

export interface MobileSalesPosViewProps {
  currentUser: EmployeeUser;
}

interface CatalogProduct {
  id: string;
  type: TransactionType;
  name: string;
  brand: string;
  code: string;
  extraCodes?: string[];
  imei?: string;
  price: number;
  purchaseCost: number;
  stock: number;
  categoryLabel: string;
  isNoStockService?: boolean;
  noStockTargetCategory?: NoStockTargetCategory;
  recordCategory?: RecordCategory;
}

interface BillLine {
  product: CatalogProduct;
  qty: number;
  unitPrice: number;
}

/**
 * MY ERP SHOP — Fast All-in-One Single-Screen Mobile POS Billing
 *
 * Designed specifically for fast counter billing on mobile:
 * - Customer + Date + Barcode Scan / Instant Search Dropdown on top
 * - Live Editable Bill Items (Qty + Editable Rate + Line Total) right in the middle
 * - Discount + Payment Method (Cash / ATM Card + Tips / Bank / Credit) + Final Total + Save & Print
 *   all on ONE single screen with zero extra checkout popups.
 */
export const MobileSalesPosView: React.FC<MobileSalesPosViewProps> = ({ currentUser }) => {
  const { t } = useLanguage();
  const { isCostRevealed } = useCostVisibility();
  const todayStr = useShopTodayYmd();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const canSeeItemWiseProfit = canViewInvoiceProfitPolicy(
    currentUser,
    erpStore.settings.hideProfitFromStaff,
    erpStore.customRoles
  );
  const currency = normalizeCurrencyCode(erpStore.settings?.currency);
  const activeBranchId =
    erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : erpStore.activeBranchId;

  const [storeTick, setStoreTick] = useState(0);
  useEffect(() => {
    const unsub = erpStore.subscribe(() => setStoreTick((n) => n + 1));
    return unsub;
  }, []);

  const [query, setQuery] = useState('');
  const [showCatalogSheet, setShowCatalogSheet] = useState(false);
  const [catalogCategory, setCatalogCategory] = useState<'all' | 'mobile' | 'watch' | 'accessory' | 'service'>('all');
  const [billLines, setBillLines] = useState<BillLine[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('walk-in');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [receivedInput, setReceivedInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cardTipsAmountInput, setCardTipsAmountInput] = useState<string>('');
  const [cardTipsRecipientType, setCardTipsRecipientType] = useState<CardTipRecipientType>('driver');
  const [cardTipsRecipientName, setCardTipsRecipientName] = useState<string>('');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanToast, setScanToast] = useState<string | null>(null);
  const [lastAddedItemId, setLastAddedItemId] = useState<string | null>(null);
  const [badgePopKey, setBadgePopKey] = useState<number>(0);
  const [completedInvoice, setCompletedInvoice] = useState<SalesInvoice | null>(null);
  const [subTab, setSubTab] = useState<'pos' | 'history'>('pos');

  const recentSales = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.sales, activeBranchId)
        .filter((s) => !s.isDeleted && s.status === 'posted')
        .slice()
        .sort((a, b) => String(b.createdAt || b.saleDate || '').localeCompare(String(a.createdAt || a.saleDate || '')))
        .slice(0, 50),
    [activeBranchId, completedInvoice, storeTick]
  );

  const catalog = useMemo<CatalogProduct[]>(() => {
    const items: CatalogProduct[] = [];
    const mobileVariants = groupMobileUnitsByVariant(getMobileUnitsForBranch(activeBranchId));
    mobileVariants
      .filter((v) => v.availableStock > 0)
      .forEach((v) => {
        const availableUnits = v.units.filter((u) => u.availableStock > 0);
        const primary = availableUnits[0] || v.units[0];
        const allExtraCodes = Array.from(
          new Set(
            availableUnits.flatMap((u) => [
              u.sku,
              u.barcode,
              u.imei1,
              u.imei2,
              u.serialNumber,
              ...(u.raw.historicalBarcodes || []),
            ])
          )
        ).filter(Boolean) as string[];
        items.push({
          id: primary.id,
          type: 'mobile',
          name: v.productName,
          brand: v.brand || '',
          code: v.primaryBarcode || primary.imei1 || primary.id,
          extraCodes: allExtraCodes,
          imei: availableUnits.length === 1 ? primary.imei1 : undefined,
          price: v.sellingPrice,
          purchaseCost: v.purchasePrice,
          stock: v.availableStock,
          categoryLabel: t('Mobiles'),
        });
      });

    erpStore
      .filterByBranch(erpStore.watches, activeBranchId)
      .filter((w) => !w.isDeleted && Number(w.stock || 0) > 0)
      .forEach((w) => {
        items.push({
          id: w.id,
          type: 'watch',
          name: `${w.brand || ''} ${w.model || ''}`.trim() || w.nameEn || 'Watch',
          brand: w.brand || '',
          code: w.barcode || w.serialNumber || w.id,
          extraCodes: [w.itemCode, w.serialNumber, ...(w.historicalBarcodes || [])].filter(Boolean) as string[],
          imei: w.serialNumber,
          price: Number(w.sellingPrice || 0),
          purchaseCost: Number(w.purchasePrice || 0),
          stock: Math.max(0, Number(w.stock || 0)),
          categoryLabel: t('Watches'),
        });
      });

    erpStore
      .filterByBranch(erpStore.accessories, activeBranchId)
      .filter(
        (a) =>
          !a.isDeleted &&
          (Number(a.stock || 0) > 0 || isNoStockServiceCategory(a.category, a.noStockServiceWork))
      )
      .forEach((a) => {
        const isNoStock = isNoStockServiceCategory(a.category, a.noStockServiceWork);
        const nsTarget = isNoStock ? resolveNoStockTargetCategory(a) : undefined;
        const resolvedRecCat: RecordCategory | undefined = isNoStock
          ? nsTarget === 'normal'
            ? 'general_accessories'
            : nsTarget
          : a.recordCategory;
        items.push({
          id: a.id,
          type: isNoStock && nsTarget === 'repairing' ? 'service' : 'accessory',
          name: a.nameEn || 'Accessory',
          brand: a.brand || '',
          code: a.barcode || a.sku || a.id,
          extraCodes: [a.sku, a.itemCode, ...(a.historicalBarcodes || [])].filter(Boolean) as string[],
          price: Number(a.sellingPrice || 0),
          purchaseCost: Number(a.purchasePrice || 0),
          stock: isNoStock ? 999999 : Math.max(0, Number(a.stock || 0)),
          categoryLabel: isNoStock ? formatNoStockTargetLabel(nsTarget, a.noStockWorkKind) : a.category || t('Accessories'),
          isNoStockService: isNoStock,
          noStockTargetCategory: nsTarget,
          recordCategory: resolvedRecCat,
        });
      });

    erpStore
      .filterByBranch(erpStore.noStockServices, activeBranchId)
      .filter((s) => s.isActive !== false && !s.isDeleted)
      .forEach((s) => {
        const nsTarget = resolveNoStockTargetCategory({
          noStockTargetCategory: s.noStockTargetCategory,
          noStockWorkKind: s.noStockWorkKind,
          recordCategory: s.category,
        });
        items.push({
          id: s.id,
          type: nsTarget === 'repairing' ? 'service' : 'accessory',
          name: s.serviceName || 'Service',
          brand: nsTarget === 'repairing' ? 'Service' : 'Normal',
          code: s.serviceCode || s.id,
          price: Number(s.sellingPrice || 0),
          purchaseCost: 0,
          stock: 999999,
          categoryLabel: formatNoStockTargetLabel(nsTarget, s.noStockWorkKind),
          isNoStockService: true,
          noStockTargetCategory: nsTarget,
          recordCategory: nsTarget === 'normal' ? 'general_accessories' : nsTarget,
        });
      });

    return items;
  }, [activeBranchId, t, storeTick]);

  const customers = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.parties, activeBranchId)
        .filter((p) => !p.isDeleted && (p.type === 'customer' || p.type === 'both')),
    [activeBranchId, storeTick]
  );

  // Instant search suggestions shown right under search bar ONLY when typing
  const instantSuggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return catalog
      .filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.brand.toLowerCase().includes(q) ||
          item.code.toLowerCase().includes(q) ||
          (item.imei || '').toLowerCase().includes(q) ||
          Boolean(item.extraCodes?.some((ec) => ec.toLowerCase().includes(q)))
      )
      .slice(0, 8);
  }, [catalog, query]);

  const sheetCatalogList = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog
      .filter((item) => {
        if (catalogCategory !== 'all' && item.type !== catalogCategory) return false;
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.code.toLowerCase().includes(q) ||
          (item.imei || '').toLowerCase().includes(q) ||
          Boolean(item.extraCodes?.some((ec) => ec.toLowerCase().includes(q)))
        );
      })
      .slice(0, 50);
  }, [catalog, catalogCategory, query]);

  const addProductToBill = (product: CatalogProduct) => {
    setErrorMsg(null);
    const liveStockInfo = erpStore.getLiveAvailableStockForLine(
      {
        itemId: product.id,
        itemType: product.type,
        nameEn: product.name,
        barcode: product.code,
        imei1: product.imei,
        isNoStockService: Boolean(product.isNoStockService || product.type === 'service'),
      },
      activeBranchId
    );
    const maxStock = liveStockInfo.isNoStockService ? 999999 : liveStockInfo.availableStock;
    if (!liveStockInfo.isNoStockService && maxStock <= 0) {
      setErrorMsg(
        `Out of Stock – Billing Not Allowed: "${product.name}" has 0 PCS available.`
      );
      return;
    }
    const existingLine = billLines.find((l) => l.product.id === product.id);
    if (existingLine && !liveStockInfo.isNoStockService && existingLine.qty + 1 > maxStock) {
      setErrorMsg(
        `Insufficient Stock – Billing Not Allowed: "${product.name}" only ${maxStock} PCS available.`
      );
      return;
    }
    triggerMobileTapFeedback('add');
    setBillLines((prev) => {
      const idx = prev.findIndex((l) => l.product.id === product.id);
      if (idx >= 0) {
        const nextQty = Math.min(maxStock, prev[idx].qty + 1);
        const copy = [...prev];
        copy[idx] = { ...copy[idx], product: { ...copy[idx].product, stock: maxStock }, qty: nextQty };
        return copy;
      }
      return [...prev, { product: { ...product, stock: maxStock }, qty: 1, unitPrice: product.price }];
    });
    setQuery('');
    setLastAddedItemId(product.id);
    setBadgePopKey((k) => k + 1);
    const toastLabel = `${t('Added')}: ${product.name} · ${currency} ${Number(product.price || 0).toFixed(2)}`;
    setScanToast(toastLabel);
    window.setTimeout(() => {
      setLastAddedItemId((cur) => (cur === product.id ? null : cur));
    }, 950);
    window.setTimeout(() => {
      setScanToast((cur) => (cur === toastLabel ? null : cur));
    }, 2400);
  };

  const submitBarcodeOrSearch = (rawOverride?: string): boolean => {
    const trimmed = (rawOverride ?? query).trim();
    if (!trimmed) return false;
    setErrorMsg(null);
    const normalized = trimmed.toLowerCase();
    const compact = normalized.replace(/[\s-]+/g, '');

    // 1. Exact catalog match (barcode, IMEI, extraCodes, historicalBarcodes)
    const exactCatalogMatch = catalog.find(
      (item) =>
        item.code.trim().toLowerCase() === normalized ||
        (item.imei || '').trim().toLowerCase() === normalized ||
        Boolean(
          item.extraCodes?.some((ec) => {
            const low = ec.trim().toLowerCase();
            return low === normalized || (compact.length >= 6 && low.replace(/[\s-]+/g, '') === compact);
          })
        )
    );
    if (exactCatalogMatch) {
      addProductToBill(exactCatalogMatch);
      return true;
    }

    // 2. PC-parity exact barcode/batch/IMEI resolution via erpStore
    const resolved = erpStore.resolveBarcodeScan(trimmed, activeBranchId, 'all', { includeZeroStock: true });
    if (resolved?.product) {
      const p = resolved.product;
      const match = catalog.find((item) => item.id === p.id);
      if (match) {
        addProductToBill(match);
        return true;
      }
      const isScannedNoStock = Boolean(p.isNoStockService || p.itemType === 'no_stock_service');
      const scannedNoStockTarget = isScannedNoStock ? p.noStockTargetCategory : undefined;
      const mappedType: TransactionType =
        p.itemType === 'mobile'
          ? 'mobile'
          : p.itemType === 'watch'
          ? 'watch'
          : isScannedNoStock
          ? scannedNoStockTarget === 'repairing'
            ? 'service'
            : 'accessory'
          : 'accessory';
      addProductToBill({
        id: p.id,
        type: mappedType,
        name: p.nameEn || `${p.brand || ''} ${p.model || ''}`.trim() || trimmed,
        brand: p.brand || '',
        code: resolved.matchedBatch?.batchBarcode || p.barcode || p.productCode || trimmed,
        imei: resolved.exactImeiUnit?.imei1 || p.imei1,
        price: Number(p.sellingPrice || p.barcodePrintPrice || p.mrp || 0),
        purchaseCost: Number(p.purchasePrice || 0),
        stock: isScannedNoStock || mappedType === 'service' ? 999999 : Math.max(0, Number(p.availableStock || 0)),
        categoryLabel: isScannedNoStock ? formatNoStockTargetLabel(scannedNoStockTarget, p.noStockWorkKind) : mappedType,
        isNoStockService: isScannedNoStock,
        noStockTargetCategory: scannedNoStockTarget,
        recordCategory: isScannedNoStock
          ? scannedNoStockTarget === 'normal'
            ? 'general_accessories'
            : scannedNoStockTarget || 'repairing'
          : p.recordCategory,
      });
      return true;
    }

    // 3. Fallback to first matching suggestion
    if (instantSuggestions.length > 0) {
      addProductToBill(instantSuggestions[0]);
      return true;
    }

    // 4. Clear feedback so input never feels stuck
    setErrorMsg(`${t('Barcode / Product not found')}: "${trimmed}"`);
    return false;
  };

  const handleSearchInputChange = (val: string) => {
    setQuery(val);
    if (errorMsg) setErrorMsg(null);
    const trimmed = val.trim();
    // Auto-add immediately when a full barcode or 15-digit IMEI is pasted/scanned without Enter suffix
    if (trimmed.length >= 8) {
      const low = trimmed.toLowerCase();
      const exactMatches = catalog.filter(
        (item) =>
          item.code.trim().toLowerCase() === low ||
          (item.imei || '').trim().toLowerCase() === low ||
          Boolean(item.extraCodes?.some((ec) => ec.trim().toLowerCase() === low))
      );
      if (exactMatches.length === 1) {
        addProductToBill(exactMatches[0]);
        return;
      }
      const resolved = erpStore.resolveBarcodeScan(trimmed, activeBranchId, 'all', { includeZeroStock: true });
      if (resolved?.product && (resolved.matchedBatch?.batchBarcode || resolved.exactImeiUnit || resolved.product.barcode)) {
        submitBarcodeOrSearch(trimmed);
      }
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.keyCode === 13) {
      if (!query.trim()) return;
      e.preventDefault();
      submitBarcodeOrSearch();
    }
  };

  const updateLineQty = (productId: string, delta: number) => {
    triggerMobileTapFeedback('tap');
    setErrorMsg(null);
    const targetLine = billLines.find((l) => l.product.id === productId);
    if (!targetLine) return;
    const liveStockInfo = erpStore.getLiveAvailableStockForLine(
      {
        itemId: targetLine.product.id,
        itemType: targetLine.product.type,
        nameEn: targetLine.product.name,
        barcode: targetLine.product.code,
        imei1: targetLine.product.imei,
        isNoStockService: targetLine.product.type === 'service',
      },
      activeBranchId
    );
    const maxStock = liveStockInfo.isNoStockService ? 999999 : liveStockInfo.availableStock;
    if (delta > 0 && !liveStockInfo.isNoStockService && targetLine.qty + delta > maxStock) {
      setErrorMsg(
        `Insufficient Stock – Billing Not Allowed: "${targetLine.product.name}" only ${maxStock} PCS available.`
      );
      return;
    }
    setBillLines((prev) =>
      prev
        .map((l) =>
          l.product.id === productId
            ? { ...l, product: { ...l.product, stock: maxStock }, qty: Math.min(maxStock, l.qty + delta) }
            : l
        )
        .filter((l) => l.qty > 0)
    );
    if (delta > 0) {
      setBadgePopKey((k) => k + 1);
    }
  };

  const updateLinePrice = (productId: string, newPrice: number) => {
    setBillLines((prev) =>
      prev.map((l) =>
        l.product.id === productId ? { ...l, unitPrice: Math.max(0, newPrice) } : l
      )
    );
  };

  const subtotal = useMemo(
    () => roundMoney(billLines.reduce((sum, l) => addMoney(sum, roundMoney(l.qty * l.unitPrice)), 0)),
    [billLines]
  );
  const discountVal = Math.max(0, Math.min(subtotal, roundMoney(Number(discountInput || 0))));
  const taxableSubtotal = Math.max(0, subMoney(subtotal, discountVal));
  const vatEnabled = erpStore.settings.vatEnabled !== false;
  const vatRate = vatEnabled ? Math.max(0, Number(erpStore.settings.taxRatePercent ?? 0)) : 0;
  const taxAmount = vatRate > 0 ? roundMoney((taxableSubtotal * vatRate) / 100) : 0;
  const grandTotal = addMoney(taxableSubtotal, taxAmount);
  const totalQty = billLines.reduce((sum, l) => sum + l.qty, 0);

  const receivedVal = Math.max(0, roundMoney(Number(receivedInput || 0)));
  const returnChange = receivedVal > grandTotal ? subMoney(receivedVal, grandTotal) : 0;

  // Canonical ATM/Card preview (preserves exact 2.5% + 1 QAR Service + Optional Tips; Customer Copy stays Gross)
  const cardTipsVal = Math.max(0, roundMoney(Number(cardTipsAmountInput || 0)));
  const cardPreview = useMemo(() => {
    if (paymentMethod !== 'card' || grandTotal <= 0) return null;
    return erpStore.calculateCardSettlement(grandTotal, undefined, cardTipsVal);
  }, [paymentMethod, grandTotal, cardTipsVal]);

  const billCardDeduction = cardPreview ? roundMoney(Math.max(0, cardPreview.cardTotalDeduction || 0)) : 0;
  const totalBillCost = useMemo(
    () => roundMoney(billLines.reduce((sum, l) => addMoney(sum, roundMoney(Number(l.product.purchaseCost || 0) * l.qty)), 0)),
    [billLines]
  );
  const totalBillNetSale = Math.max(0, subMoney(taxableSubtotal, billCardDeduction));
  const totalBillProfit = subMoney(totalBillNetSale, totalBillCost);

  const handleCompleteSale = async () => {
    if (isReadOnly || billLines.length === 0 || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const chosenCustomer = customers.find((c) => c.id === selectedCustomerId);
      const primaryType: TransactionType = billLines[0].product.type;
      const lineItems: LineItem[] = billLines.map((l) => {
        const isNs = Boolean(l.product.isNoStockService || l.product.type === 'service');
        const nsTarget = isNs ? l.product.noStockTargetCategory : undefined;
        return {
          itemId: l.product.id,
          itemType: isNs ? (nsTarget === 'repairing' ? 'service' : 'no_stock_service') : l.product.type,
          isNoStockService: isNs,
          noStockTargetCategory: nsTarget,
          recordCategory: l.product.recordCategory,
          category: isNs ? (nsTarget === 'repairing' ? 'No Stock Service' : 'No Stock Item') : l.product.categoryLabel,
          nameEn: l.product.name,
          barcode: l.product.code,
          imei1: l.product.imei,
          quantity: l.qty,
          unitPrice: l.unitPrice,
          purchaseCost: l.product.purchaseCost,
          discount: 0,
          total: roundMoney(l.qty * l.unitPrice),
        };
      });

      // Same shared stock validator as PC SalesBillingView & erpStore.postSalesInvoice
      const stockErr = erpStore.validateSaleLinesStock(lineItems, primaryType, activeBranchId);
      if (stockErr) {
        setErrorMsg(stockErr);
        setSubmitting(false);
        return;
      }

      const paidAmount = paymentMethod === 'credit' ? 0 : grandTotal;
      const balance = paymentMethod === 'credit' ? grandTotal : 0;

      const invPrefix = (erpStore.settings.invoicePrefix || 'INV').replace(/-+$/, '');
      const invoiceNumber = `${invPrefix}-${Date.now().toString().slice(-6)}`;
      const saved = await erpStore.postSalesInvoice(
        {
          invoiceNumber,
          branchId: activeBranchId,
          saleDate: todayStr,
          type: primaryType,
          customerId: chosenCustomer?.id || 'walk-in',
          customerName: chosenCustomer?.name || 'Walk-in Customer',
          customerPhone: chosenCustomer?.phone,
          items: lineItems,
          subtotal,
          discount: discountVal,
          tax: taxAmount,
          grandTotal,
          paidAmount,
          receivedAmount: paymentMethod === 'cash' && receivedVal > 0 ? receivedVal : paidAmount,
          returnChange: paymentMethod === 'cash' ? returnChange : 0,
          balance,
          paymentMethod,
          ...(paymentMethod === 'card' && cardTipsVal > 0
            ? {
                cardTipsAmount: cardTipsVal,
                cardTipsRecipientType,
                cardTipsRecipientName: cardTipsRecipientName.trim() || undefined,
                cardTipsPaymentDate: todayStr,
              }
            : {}),
          status: 'posted',
          employeeName: currentUser.name,
          createdBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );

      setBillLines([]);
      setDiscountInput('');
      setReceivedInput('');
      setCardTipsAmountInput('');
      setCardTipsRecipientName('');
      setCompletedInvoice(saved);
    } catch (err: any) {
      setErrorMsg(err?.message || t('Unable to complete sale.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="erp-m-page-enter px-2.5 pt-2.5 pb-6 space-y-2.5" data-erp-mobile-pos="true">
      {/* Segmented Switch: POST SALE vs Bill History */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => setSubTab('pos')}
          className={`py-2 rounded-xl text-xs font-black transition ${
            subTab === 'pos'
              ? 'bg-[#1D4ED8] text-white shadow-sm'
              : 'text-slate-700 dark:text-slate-300'
          }`}
        >
          {t('POST SALE')}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('history')}
          className={`py-2 rounded-xl text-xs font-black transition ${
            subTab === 'history'
              ? 'bg-[#1D4ED8] text-white shadow-sm'
              : 'text-slate-700 dark:text-slate-300'
          }`}
        >
          {t('Bill History')} ({recentSales.length})
        </button>
      </div>

      {subTab === 'history' && (
        <div className="space-y-2" data-erp-mobile-bill-history="true">
          {recentSales.length === 0 ? (
            <div className="erp-m-card p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('No bills recorded yet for this branch.')}
            </div>
          ) : (
            recentSales.map((sale) => (
              <button
                key={sale.id}
                type="button"
                onClick={() => setCompletedInvoice(sale)}
                className="w-full text-left erp-m-card p-3 flex items-center justify-between gap-2 active:scale-[0.99] transition"
              >
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                    {sale.invoiceNumber} · {sale.customerName || t('Walk-in Customer')}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {sale.saleDate} · {String(sale.paymentMethod || 'cash').toUpperCase()} · {(sale.items || []).length} {t('items')}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-mono font-black text-[#1D4ED8] dark:text-[#C6DBF5]">
                    {currency} {erpStore.getSaleNetRevenue(sale).toFixed(2)}
                  </div>
                  <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                    {t('View / Print')}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {/* 1. Compact Customer + Date Row */}
      <div className="erp-m-card p-2.5 flex items-center gap-2">
        <User className="w-4 h-4 text-[#1D4ED8] shrink-0" />
        <select
          value={selectedCustomerId}
          onChange={(e) => setSelectedCustomerId(e.target.value)}
          aria-label={t('Customer')}
          className="flex-1 bg-transparent text-xs font-bold text-slate-900 dark:text-white outline-none min-h-[34px]"
        >
          <option value="walk-in">{t('Walk-in Customer')}</option>
          {customers.map((cust) => (
            <option key={cust.id} value={cust.id}>
              {cust.name} {cust.phone ? `(${cust.phone})` : ''}
            </option>
          ))}
        </select>
        <span className="shrink-0 text-[10.5px] font-mono font-bold px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 ltr-keep">
          {todayStr}
        </span>
      </div>

      {/* 2. Fast Barcode Scan + Instant Item Search Input */}
      <div className="relative">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitBarcodeOrSearch();
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              enterKeyHint="go"
              value={query}
              onChange={(e) => handleSearchInputChange(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={t('Scan barcode / IMEI or type item...')}
              className="erp-m-input pl-9 pr-3 min-h-[44px]"
            />
          </div>
          {query.trim().length > 0 && (
            <button
              type="submit"
              aria-label={t('Add Barcode')}
              className="shrink-0 h-11 px-3 rounded-2xl bg-emerald-600 text-white flex items-center justify-center gap-1 shadow-sm font-extrabold text-xs erp-m-tap"
            >
              <Plus className="w-4 h-4" />
              <span>{t('Add')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              triggerMobileTapFeedback('tap');
              setIsScannerOpen(true);
            }}
            aria-label={t('Scan Barcode')}
            className="shrink-0 h-11 px-3 rounded-2xl bg-[#1D4ED8] text-white flex items-center justify-center gap-1.5 shadow-sm font-extrabold text-xs erp-m-tap"
          >
            <Barcode className="w-4 h-4" />
            <span>{t('Scan')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerMobileTapFeedback('tap');
              setShowCatalogSheet(true);
            }}
            aria-label={t('Browse Catalog')}
            className="shrink-0 w-11 h-11 rounded-2xl bg-slate-800 dark:bg-slate-700 text-white flex items-center justify-center shadow-sm erp-m-tap"
          >
            <List className="w-5 h-5" />
          </button>
        </form>

        {/* Instant Dropdown Suggestions (1-tap add to bill) */}
        {instantSuggestions.length > 0 && (
          <div className="mt-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden z-30 relative">
            {instantSuggestions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => addProductToBill(item)}
                className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#1D4ED8]/5 erp-m-tap"
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    {item.name}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 ltr-keep truncate">
                    {item.code} · {item.isNoStockService || item.type === 'service' || item.stock >= 999999 ? (
                      <span className="text-purple-700 dark:text-purple-300 font-bold">{t('No Stock Item')}</span>
                    ) : (
                      `${t('Stock')}: ${item.stock}`
                    )}
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-2">
                  <div className="text-right font-mono ltr-keep">
                    <div className="text-xs font-black text-[#1D4ED8] dark:text-[#C6DBF5]">
                      {t('Sell')}: {currency} {item.price.toFixed(2)}
                    </div>
                    {isCostRevealed && (
                      <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        {t('Cost')}: {currency} {item.purchaseCost.toFixed(2)}
                      </div>
                    )}
                  </div>
                  <span className="w-7 h-7 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="p-1 erp-m-tap"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* 3. Live Bill Items Section (All items editable right on this screen) */}
      <div className="erp-m-card overflow-hidden">
        <div className="px-3 py-2 bg-slate-100/80 dark:bg-slate-800/80 border-b border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-black uppercase tracking-wide text-slate-700 dark:text-slate-200">
              {t('Bill Items')}
            </span>
            <span
              key={badgePopKey}
              className="erp-m-badge-pop px-2 py-0.5 rounded-full bg-[#1D4ED8] text-white text-[10.5px] font-black font-mono ltr-keep"
            >
              {totalQty}
            </span>
          </div>
          {billLines.length > 0 && (
            <button
              type="button"
              onClick={() => {
                triggerMobileTapFeedback('tap');
                setBillLines([]);
              }}
              className="text-[10.5px] font-bold text-rose-600 px-2 py-0.5 rounded-lg erp-m-tap"
            >
              {t('Clear All')}
            </button>
          )}
        </div>

        {billLines.length === 0 ? (
          <div className="p-5 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('Scan a barcode, search an item above, or tap Browse to add items to this bill.')}
            </p>
            <button
              type="button"
              onClick={() => {
                triggerMobileTapFeedback('tap');
                setShowCatalogSheet(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-[#1D4ED8]/10 dark:bg-[#1D4ED8]/30 text-[#1D4ED8] dark:text-[#F4B6D0] text-xs font-extrabold erp-m-tap"
            >
              + {t('Pick from Items List')}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
            {billLines.map((line, idx) => {
              const isJustAdded = lastAddedItemId === line.product.id;
              return (
              <div
                key={line.product.id}
                className={`p-2.5 space-y-1.5 transition-colors ${isJustAdded ? 'erp-m-item-added ring-1 ring-inset ring-emerald-400/70' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug flex items-center gap-1.5 flex-wrap">
                      <span>
                        <span className="text-slate-400 font-mono mr-1">{idx + 1}.</span>
                        {line.product.name}
                      </span>
                      {isJustAdded && (
                        <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[9.5px] font-black uppercase tracking-wide">
                          ✓ {t('Added')}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 ltr-keep">
                      {line.product.code}
                      {isCostRevealed && line.product.purchaseCost > 0
                        ? ` · ${t('Cost')}: ${currency} ${line.product.purchaseCost.toFixed(2)}`
                        : ''}
                      {canSeeItemWiseProfit && (() => {
                        const rawLineSale = roundMoney(line.qty * line.unitPrice);
                        const share = subtotal > 0 ? rawLineSale / subtotal : 0;
                        const netLine = Math.max(0, rawLineSale - (discountVal + billCardDeduction) * share);
                        const lineCost = roundMoney(Number(line.product.purchaseCost || 0) * line.qty);
                        const lineProfit = roundMoney(netLine - lineCost);
                        return (
                          <span className={`ml-1.5 font-bold ${lineProfit < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                            · {lineProfit < 0 ? `${t('Loss')}: -${currency} ${Math.abs(lineProfit).toFixed(2)}` : `${t('Profit')}: ${currency} ${lineProfit.toFixed(2)}`}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateLineQty(line.product.id, -line.qty)}
                    aria-label={t('Remove item')}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 shrink-0 erp-m-tap"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  {/* Qty Stepper */}
                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-0.5">
                    <button
                      type="button"
                      onClick={() => updateLineQty(line.product.id, -1)}
                      className="w-8 h-8 rounded-lg bg-white dark:bg-slate-700 flex items-center justify-center shadow-2xs erp-m-tap"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center text-xs font-black font-mono ltr-keep">
                      {line.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateLineQty(line.product.id, 1)}
                      className="w-8 h-8 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shadow-2xs erp-m-tap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Editable Unit Price */}
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] font-bold text-slate-400">{currency}</span>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero
                      placeholder="0"
                      value={line.unitPrice}
                      onChangeValue={(val) => updateLinePrice(line.product.id, val)}
                      className="w-20 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-xs font-mono font-bold text-right ltr-keep"
                    />
                  </div>

                  {/* Line Total */}
                  <div className="text-xs font-black font-mono text-slate-900 dark:text-white ltr-keep min-w-[68px] text-right">
                    {roundMoney(line.qty * line.unitPrice).toFixed(2)}
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Payment Method, Discount, ATM/Card Tips & Complete Bill (ALL ON SAME SCREEN) */}
      <div className="erp-m-card p-3 space-y-2.5">
        {/* Payment Method 4-Button Bar */}
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'cash', label: t('Cash') },
              { id: 'card', label: t('ATM/Card') },
              { id: 'bank_transfer', label: t('Bank') },
              { id: 'credit', label: t('Credit') },
            ] as const
          ).map((pm) => (
            <button
              key={pm.id}
              type="button"
              onClick={() => setPaymentMethod(pm.id)}
              className={`min-h-[38px] rounded-xl text-xs font-extrabold border erp-m-tap ${
                paymentMethod === pm.id
                  ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {pm.label}
            </button>
          ))}
        </div>

        {/* Discount & Cash Received side-by-side */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
              {t('Discount')} ({currency})
            </label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              className="erp-m-input min-h-[38px] py-1.5 text-sm font-mono ltr-keep"
            />
          </div>
          {paymentMethod === 'cash' ? (
            <div>
              <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                {t('Cash Received')} ({currency})
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder={grandTotal.toFixed(2)}
                value={receivedInput}
                onChange={(e) => setReceivedInput(e.target.value)}
                className="erp-m-input min-h-[38px] py-1.5 text-sm font-mono ltr-keep"
              />
            </div>
          ) : (
            <div className="flex flex-col justify-end pb-1 text-right font-mono ltr-keep">
              <span className="text-[10px] font-sans text-slate-500">{t('Subtotal')}</span>
              <span className="text-sm font-black text-slate-800 dark:text-slate-100">
                {currency} {subtotal.toFixed(2)}
              </span>
            </div>
          )}
        </div>

        {/* Inline ATM / Card Tips (Preserves exact 2.5% + 1 QAR Service + Tips; Customer Copy unchanged) */}
        {paymentMethod === 'card' && (
          <div className="p-2.5 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-800 dark:text-indigo-200">
              <CreditCard className="w-3.5 h-3.5" />
              {t('ATM / Card Tips (Optional)')}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={cardTipsRecipientType}
                onChange={(e) => setCardTipsRecipientType(e.target.value as CardTipRecipientType)}
                className="erp-m-input min-h-[38px] py-1 text-xs"
              >
                <option value="driver">{t('Driver')}</option>
                <option value="staff">{t('Staff')}</option>
                <option value="other">{t('Other Person')}</option>
                <option value="custom">{t('Custom Name')}</option>
              </select>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder={`${t('Tips')} (${currency})`}
                value={cardTipsAmountInput}
                onChange={(e) => setCardTipsAmountInput(e.target.value)}
                className="erp-m-input min-h-[38px] py-1 text-xs font-mono ltr-keep"
              />
            </div>
            <input
              type="text"
              placeholder={t('Recipient Name (Optional)')}
              value={cardTipsRecipientName}
              onChange={(e) => setCardTipsRecipientName(e.target.value)}
              className="erp-m-input min-h-[38px] py-1 text-xs"
            />
            {cardPreview && (
              <div className="text-[10.5px] font-mono space-y-0.5 pt-1 border-t border-indigo-200/70 dark:border-indigo-800/70 ltr-keep">
                <div className="flex justify-between">
                  <span>Customer Copy (Gross):</span>
                  <strong>{currency} {cardPreview.cardGrossAmount.toFixed(2)}</strong>
                </div>
                <div className="flex justify-between text-rose-600 dark:text-rose-400">
                  <span>ATM {cardPreview.cardFeePercent}% + Service + Tips:</span>
                  <span>
                    -{currency}{' '}
                    {addMoney(
                      addMoney(cardPreview.cardFeeAmount, cardPreview.cardServiceChargeAmount),
                      cardPreview.cardTipsAmount
                    ).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between font-black text-emerald-700 dark:text-emerald-300">
                  <span>Final Shop Net:</span>
                  <span>
                    {currency}{' '}
                    {Number.isInteger(cardPreview.cardNetAmount)
                      ? cardPreview.cardNetAmount.toFixed(0)
                      : cardPreview.cardNetAmount.toFixed(2)}
                  </span>
                </div>
                {cardPreview.roundingValidationError && (
                  <div className="mt-1 p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-[10px] font-sans font-bold">
                    {cardPreview.roundingValidationError}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Grand Total + Return Change + Direct Save & Print Bill */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
          <div className="flex items-baseline justify-between font-mono ltr-keep">
            <span className="text-xs font-sans font-extrabold text-slate-600 dark:text-slate-300">
              {t('GRAND TOTAL')}
            </span>
            <span className="text-xl font-black text-[#1D4ED8] dark:text-[#F4B6D0]">
              {currency} {grandTotal.toFixed(2)}
            </span>
          </div>
          {canSeeItemWiseProfit && billLines.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 font-mono text-[10.5px] ltr-keep">
              <span className="text-slate-600 dark:text-slate-300">
                {t('Cost')}: {isCostRevealed ? `${currency} ${totalBillCost.toFixed(2)}` : MASKED_COST_TEXT}
              </span>
              <span className="text-slate-700 dark:text-slate-200 font-bold">
                {t('Sale')}: {currency} {totalBillNetSale.toFixed(2)}
              </span>
              <span className={`font-black ${totalBillProfit < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                {totalBillProfit < 0
                  ? `${t('Loss')}: -${currency} ${Math.abs(totalBillProfit).toFixed(2)}`
                  : `${t('Profit')}: ${currency} ${totalBillProfit.toFixed(2)}`}
              </span>
            </div>
          )}
          {paymentMethod === 'cash' && returnChange > 0 && (
            <div className="flex items-center justify-between text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 ltr-keep">
              <span>{t('Return Change')}:</span>
              <span>{currency} {returnChange.toFixed(2)}</span>
            </div>
          )}

          {!isReadOnly && (
            <button
              type="button"
              disabled={submitting || billLines.length === 0}
              onClick={() => void handleCompleteSale()}
              className="w-full min-h-[50px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg erp-m-tap"
            >
              {submitting ? <CheckCircle2 className="w-4 h-4 animate-pulse" /> : <Printer className="w-4 h-4" />}
              <span>
                {submitting
                  ? t('Saving Bill...')
                  : `${t('Save & Print Bill')} (${currency} ${grandTotal.toFixed(2)})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Optional Quick Catalog Picker Sheet (Portaled to body so iOS header/nav never clips) */}
      {showCatalogSheet &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="erp-m-sheet-backdrop" onClick={() => setShowCatalogSheet(false)}>
            <div className="erp-m-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {t('Select Item to Add')} ({sheetCatalogList.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    triggerMobileTapFeedback('tap');
                    setShowCatalogSheet(false);
                  }}
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center erp-m-tap"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="px-3 py-2 flex items-center gap-1.5 overflow-x-auto erp-m-no-scrollbar border-b border-slate-100 dark:border-slate-800">
                {(
                  [
                    { id: 'all', label: t('All') },
                    { id: 'mobile', label: t('Mobiles') },
                    { id: 'watch', label: t('Watches') },
                    { id: 'accessory', label: t('Accessories') },
                    { id: 'service', label: t('Services') },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      triggerMobileTapFeedback('tap');
                      setCatalogCategory(tab.id);
                    }}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold erp-m-tap ${
                      catalogCategory === tab.id
                        ? 'bg-[#1D4ED8] text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {sheetCatalogList.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      addProductToBill(item);
                      setShowCatalogSheet(false);
                    }}
                    className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left erp-m-tap"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {item.name}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-500 ltr-keep">
                        {item.code} · {item.isNoStockService || item.type === 'service' || item.stock >= 999999 ? (
                          <span className="text-purple-700 dark:text-purple-300 font-bold">{t('No Stock Item')}</span>
                        ) : (
                          `${t('Stock')}: ${item.stock}`
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono ltr-keep">
                      <div className="text-xs font-black text-[#1D4ED8] dark:text-[#C6DBF5]">
                        {t('Sell')}: {currency} {item.price.toFixed(2)}
                      </div>
                      {isCostRevealed && (
                        <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          {t('Cost')}: {currency} {item.purchaseCost.toFixed(2)}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Instant Animated Scan/Item Added Toast */}
      {scanToast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed left-3 right-3 bottom-[86px] z-[9995] pointer-events-none flex justify-center">
            <div className="erp-m-toast-in px-4 py-2.5 rounded-2xl bg-emerald-600 text-white text-xs font-extrabold shadow-xl flex items-center gap-2 border border-emerald-400/40 max-w-full">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">{scanToast}</span>
            </div>
          </div>,
          document.body
        )}

      {/* Existing Camera Barcode Scanner */}
      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        keepStreamAlive
        onItemDetected={(detected) => {
          const detectedCodeLower = (detected.code || '').trim().toLowerCase();
          const match = catalog.find(
            (p) =>
              p.id === detected.id ||
              (detectedCodeLower &&
                (p.code.trim().toLowerCase() === detectedCodeLower ||
                  Boolean(p.extraCodes?.some((ec) => ec.trim().toLowerCase() === detectedCodeLower))))
          );
          if (match) {
            addProductToBill(match);
          } else {
            // Instant direct add even if item matched via batchBarcode, zero-stock fallback, or fresh cloud sync
            addProductToBill({
              id: detected.id,
              type: detected.type,
              name: detected.nameEn || `${detected.brand} ${detected.model}`.trim() || detected.code,
              brand: detected.brand || '',
              code: detected.code || detected.id,
              imei: detected.imei1,
              price: Number(detected.price || 0),
              purchaseCost: Number(detected.purchaseCost || 0),
              stock: Math.max(1, Number(detected.stock || 1)),
              categoryLabel:
                detected.type === 'mobile'
                  ? t('Mobiles')
                  : detected.type === 'watch'
                  ? t('Watches')
                  : t('Accessories'),
            });
          }
          setIsScannerOpen(false);
        }}
      />

      {/* Existing Customer Copy Invoice Modal (100% Unchanged) */}
      {completedInvoice && (
        <InvoiceModal
          isOpen
          onClose={() => setCompletedInvoice(null)}
          invoice={completedInvoice}
          type="sale"
          currentUser={currentUser}
        />
      )}
    </div>
  );
};
