import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Building2,
  Printer,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  EmployeeUser,
  NoStockTargetCategory,
  NoStockWorkKind,
  RecordCategory,
  TransactionType,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import { normalizeCurrencyCode } from '../utils/countryRules';
import {
  DEFAULT_PRICE_CODE_MAPPING,
  canEditBarcodePrintPrice,
  canEditSellingPrice,
  isAdminRole,
  isReadOnlySupervisor,
} from '../services/security';
import {
  buildAutoLocalProductName,
  combineProductAndModelName,
  extractNetworkTag,
  getEffectiveLocalLang,
  resolveTranslatedName,
  syncNetworkTagInLocalName,
} from '../services/autoTranslate';
import { useLanguage } from '../i18n/LanguageContext';
import { NumericInput } from './NumericInput';
import { WarrantyField } from './WarrantyField';
import {
  QuickUnifiedBarcodeModal,
  UnifiedStickerItem,
  buildUnifiedStickerItem,
  formatRamStorageSpec,
} from './UnifiedBarcodeSticker';
import { isNoStockServiceCategory } from '../utils/categoryIsolation';
import {
  CatalogCategoryKey,
  analyzeCatalogDuplicatesAndMatches,
  normalizeCatalogText,
} from '../utils/catalogDuplicatePreview';
import { CatalogLiveSidePreview } from './CatalogLiveSidePreview';
import { hasFormSnapshotChanged, useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { normalizePiecesPerBox } from '../utils/boxPieceMath';

type InventoryItemType = 'mobile' | 'watch' | 'normal_stock' | 'service' | 'no_stock_service';

const WATCH_BRAND_PRESETS = [
  'Casio',
  'Seiko',
  'Citizen',
  'Rolex',
  'Tissot',
  'Fossil',
  'Apple',
  'Samsung',
  'Huawei',
  'Garmin',
];

const REPAIR_PART_CATEGORIES = [
  'LCD / Display',
  'Mic',
  'Charging Port / Flex',
  'Battery',
  'Speaker / Ringer',
  'Camera',
  'Back Glass / Housing',
  'IC / Motherboard',
  'Ear Speaker',
  'Touch / Glass',
  'No Stock Service',
  'Service / Repair Work',
  'Other Spare Part',
];

export interface UnifiedCreatedProduct {
  id: string;
  branchId: string;
  categoryKey: string;
  categoryType: 'mobile' | 'watch' | 'general_accessories' | 'service' | 'no_stock_service';
  purchaseDept: TransactionType;
  recordCategory: RecordCategory;
  subCategory?: string;
  deviceType?: 'Android' | 'Keypad' | 'iPhone' | '';
  brand: string;
  model: string;
  nameEn: string;
  localName: string;
  productCode: string;
  barcode: string;
  imei1?: string;
  ram?: string;
  storage?: string;
  storageRam?: string;
  color: string;
  warrantyPeriod: string;
  purchasePrice: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  priceCode: string;
  minStockAlert: number;
  unit: string;
  stock: 0;
  supplierName?: string;
}

export interface UnifiedAddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: EmployeeUser;
  /** Active branch ID; if 'ALL' or empty, resolves dynamically from active branches */
  branchId?: string;
  /** 'dashboard' closes cleanly after save; 'purchase' auto-fills the active Purchase row */
  mode: 'dashboard' | 'purchase';
  /** Optional initial category hint (e.g. from Purchase Entry active department) */
  initialCategoryHint?: TransactionType | 'perfume' | 'accessories' | 'repairing' | InventoryItemType;
  /** Called immediately after the product master (stock = 0) is saved */
  onProductCreated?: (product: UnifiedCreatedProduct) => void;
}

const mapHintToInventoryType = (
  hint?: UnifiedAddProductModalProps['initialCategoryHint']
): InventoryItemType => {
  if (!hint) return 'mobile';
  if (hint === 'watch') return 'watch';
  if (hint === 'normal_stock' || hint === 'accessory' || hint === 'accessories' || hint === 'perfume') {
    return 'normal_stock';
  }
  if (hint === 'service' || hint === 'repairing') return 'service';
  if (hint === 'no_stock_service') return 'no_stock_service';
  return 'mobile';
};

export const UnifiedAddProductModal: React.FC<UnifiedAddProductModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  branchId,
  mode,
  initialCategoryHint,
  onProductCreated,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const isAdmin = isAdminRole(currentUser.role);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const canViewPricePoints = erpStore.canViewPricePoints(currentUser);
  const allowEditSelling = canEditSellingPrice(
    currentUser,
    erpStore.settings.allowManualSellingPrice !== false,
    erpStore.settings.fixedSellingPriceEnabled,
    'catalog'
  );
  const allowEditBarcodePrice = canEditBarcodePrintPrice(currentUser);
  const priceMap = erpStore.settings.priceCodeMapping || DEFAULT_PRICE_CODE_MAPPING;
  const secondaryLang = erpStore.settings.secondaryPrintLang || 'none';
  const effectiveLocalLang = getEffectiveLocalLang(secondaryLang);
  const mobileColorEnabled = erpStore.settings.mobileColorEnabled !== false;

  const activeBranches = useMemo(
    () => erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false),
    [erpStore.storeVersion, erpStore.branches]
  );

  const resolveInitialBranchId = useCallback((): string => {
    const candidate =
      (branchId && branchId !== 'ALL' && branchId !== 'ACTIVE' ? branchId : undefined) ||
      (erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL' ? erpStore.openedBranchId : undefined) ||
      (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL' ? erpStore.activeBranchId : undefined) ||
      (currentUser.branchId && currentUser.branchId !== 'ALL' ? currentUser.branchId : undefined) ||
      activeBranches[0]?.id ||
      'br-main';
    return erpStore.resolveCanonicalBranchId(candidate);
  }, [branchId, currentUser.branchId, activeBranches]);

  const isMultiBranchSelectable =
    mode === 'dashboard' &&
    isAdmin &&
    (!branchId || branchId === 'ALL' || branchId === 'ACTIVE') &&
    activeBranches.length > 1;

  const [targetBranchId, setTargetBranchId] = useState<string>(() => resolveInitialBranchId());
  const [catType, setCatType] = useState<InventoryItemType>('mobile');
  const [deviceType, setDeviceType] = useState<'Android' | 'Keypad' | 'iPhone' | ''>('');
  const [prodNameEn, setProdNameEn] = useState('');
  const [prodLocalName, setProdLocalName] = useState('');
  const [localManuallyEdited, setLocalManuallyEdited] = useState(false);
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [brand, setBrand] = useState('Samsung');
  const [customBrand, setCustomBrand] = useState('');
  const [model, setModel] = useState('');
  const [productCode, setProductCode] = useState('');
  const [barcode, setBarcode] = useState('');
  const [imei1, setImei1] = useState('');
  const [ram, setRam] = useState('');
  const [customRam, setCustomRam] = useState('');
  const [storage, setStorage] = useState('');
  const [customStorage, setCustomStorage] = useState('');
  const [color, setColor] = useState('');
  const [customColor, setCustomColor] = useState('');
  const [subCategory, setSubCategory] = useState('LCD / Display');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [priceCodeInput, setPriceCodeInput] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [noStockServiceWork, setNoStockServiceWork] = useState(false);
  const [noStockWorkKind, setNoStockWorkKind] = useState<NoStockWorkKind>('no_stock_item');
  const [noStockTargetCategory, setNoStockTargetCategory] = useState<NoStockTargetCategory>('normal');
  const [minStockAlert, setMinStockAlert] = useState('2');
  const [piecesPerBox, setPiecesPerBox] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [warrantyPeriod, setWarrantyPeriod] = useState(erpStore.settings.defaultWarrantyPeriod || '1 Year');
  const [description, setDescription] = useState('');
  const [histBarcodes, setHistBarcodes] = useState('');
  const [histNames, setHistNames] = useState('');
  const [showAdvancedMeta, setShowAdvancedMeta] = useState(false);
  const [showAddSubCat, setShowAddSubCat] = useState(false);
  const [newAccessorySubCat, setNewAccessorySubCat] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printLabelItem, setPrintLabelItem] = useState<UnifiedStickerItem | null>(null);
  const [pendingCloseAfterPrint, setPendingCloseAfterPrint] = useState(false);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const formBodyRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef<boolean>(false);
  const lastAutoFilledBrandRef = useRef<string>('');
  const initialSnapshotRef = useRef<Record<string, unknown> | null>(null);

  const managedColors = erpStore.getMobileColors();
  const managedBrands = erpStore.getMobileBrands();
  const managedAccessorySubCategories = erpStore.getAccessorySubCategories();
  const supplierOptions = useMemo(
    () =>
      Array.from(
        new Set(
          erpStore.parties
            .filter((p) => !p.isDeleted && (p.type === 'supplier' || p.type === 'both') && p.name.trim())
            .map((p) => p.name.trim())
        )
      ),
    [erpStore.storeVersion, erpStore.parties]
  );

  // Reset form strictly ONCE per modal open (false -> true transition).
  // Never re-run on background storeVersion/branch updates while the user is typing.
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const initBranch = resolveInitialBranchId();
    const defaultCat = mapHintToInventoryType(initialCategoryHint);
    const isPerfumeHint = initialCategoryHint === 'perfume';
    const currentManagedBrands = erpStore.getMobileBrands();
    const currentManagedColors = erpStore.getMobileColors();
    const currentManagedSubs = erpStore.getAccessorySubCategories();
    const perfumeSub = currentManagedSubs.find((c) => c.toLowerCase().includes('perfume'));

    setTargetBranchId(initBranch);
    setCatType(defaultCat);
    setDeviceType('');
    setProdNameEn('');
    setProdLocalName('');
    setLocalManuallyEdited(false);
    setCodeManuallyEdited(false);
    lastAutoFilledBrandRef.current = '';
    const initBrand =
      defaultCat === 'watch'
        ? WATCH_BRAND_PRESETS[0]
        : defaultCat === 'normal_stock' || defaultCat === 'no_stock_service'
        ? ''
        : currentManagedBrands[0] || 'Samsung';
    const initBarcode = erpStore.generateUniqueBranchBarcode(initBranch);
    const initColor = '';
    const initSubCat =
      defaultCat === 'service'
        ? 'LCD / Display'
        : defaultCat === 'normal_stock'
        ? (isPerfumeHint && perfumeSub) || currentManagedSubs[0] || 'Mobile Cover'
        : defaultCat === 'no_stock_service'
        ? 'No Stock Item'
        : 'Spare Parts';
    const initMinStock =
      defaultCat === 'no_stock_service'
        ? '0'
        : String(erpStore.settings.lowStockThresholdDefault || (defaultCat === 'service' ? 3 : 2));
    const initWarranty =
      defaultCat === 'service' || defaultCat === 'no_stock_service'
        ? '30 Days'
        : defaultCat === 'normal_stock'
        ? 'No Warranty'
        : erpStore.settings.defaultWarrantyPeriod || '1 Year';

    setBrand(initBrand);
    setCustomBrand('');
    setModel('');
    setProductCode('');
    setBarcode(initBarcode);
    setImei1('');
    setRam('');
    setCustomRam('');
    setStorage('');
    setCustomStorage('');
    setColor(initColor);
    setCustomColor('');
    setShowAddSubCat(false);
    setNewAccessorySubCat('');
    setSubCategory(initSubCat);
    setPurchasePrice('');
    setPriceCodeInput('');
    setSellingPrice('');
    setPiecesPerBox('');
    setMrp('');
    setNoStockServiceWork(defaultCat === 'no_stock_service');
    setNoStockWorkKind(defaultCat === 'service' ? 'service_work' : 'no_stock_item');
    setNoStockTargetCategory(defaultCat === 'service' ? 'repairing' : 'normal');
    setMinStockAlert(initMinStock);
    setSupplierName('');
    setWarrantyPeriod(initWarranty);
    setDescription('');
    setHistBarcodes('');
    setHistNames('');
    setShowAdvancedMeta(false);
    setFeedback(null);
    setPrintLabelItem(null);
    setPendingCloseAfterPrint(false);

    initialSnapshotRef.current = {
      catType: defaultCat,
      deviceType: '',
      prodNameEn: '',
      prodLocalName: '',
      brand: initBrand,
      customBrand: '',
      model: '',
      productCode: '',
      barcode: initBarcode,
      imei1: '',
      ram: '',
      customRam: '',
      storage: '',
      customStorage: '',
      color: initColor,
      customColor: '',
      subCategory: initSubCat,
      purchasePrice: '',
      priceCodeInput: '',
      sellingPrice: '',
      mrp: '',
      supplierName: '',
      description: '',
      histBarcodes: '',
      histNames: '',
    };

    window.setTimeout(() => {
      nameInputRef.current?.focus();
    }, 40);
  }, [isOpen]);

  const activeRamStorageSpec = useMemo(() => {
    const rVal = (ram === '__MANUAL__' ? customRam : ram).trim();
    const sVal = (storage === '__MANUAL__' ? customStorage : storage).trim();
    return formatRamStorageSpec(rVal, sVal);
  }, [ram, customRam, storage, customStorage]);

  const computeAutoItemCode = useCallback(
    (
      nextName: string,
      opts?: {
        nextModel?: string;
        nextRam?: string;
        nextStorage?: string;
        branchOverride?: string;
        categoryOverride?: InventoryItemType;
      }
    ) => {
      const cleanName = nextName.trim();
      const activeCat = opts?.categoryOverride ?? catType;
      const activeBranch = opts?.branchOverride ?? targetBranchId;
      const mVal = (opts?.nextModel ?? model).trim();
      const combined =
        activeCat === 'mobile' || activeCat === 'watch' || activeCat === 'service'
          ? combineProductAndModelName(cleanName, mVal)
          : cleanName;
      if (!combined) return '';
      const rVal =
        activeCat === 'mobile' ? (opts?.nextRam ?? (ram === '__MANUAL__' ? customRam : ram)).trim() : '';
      const sVal =
        activeCat === 'mobile'
          ? (opts?.nextStorage ?? (storage === '__MANUAL__' ? customStorage : storage)).trim()
          : '';
      const variantFallback = [rVal, sVal].filter(Boolean).join(' ') || undefined;
      return erpStore.generateCleanItemCodeFromName(combined, undefined, activeBranch, variantFallback);
    },
    [catType, targetBranchId, ram, customRam, storage, customStorage, model]
  );

  const syncLocalNameFromProductAndModel = useCallback(
    (nextName: string, nextModel?: string) => {
      const mVal = nextModel !== undefined ? nextModel : model;
      const combined = combineProductAndModelName(nextName, mVal);
      if (!localManuallyEdited) {
        setProdLocalName(buildAutoLocalProductName(nextName, mVal, effectiveLocalLang));
      } else if (extractNetworkTag(combined)) {
        setProdLocalName((prev) => syncNetworkTagInLocalName(prev, combined));
      }
    },
    [localManuallyEdited, model, effectiveLocalLang]
  );

  const populateProductNameFromBrand = useCallback(
    (selectedBrand: string, focusNameField = false) => {
      const cleanBrand = selectedBrand.trim();
      if (!cleanBrand || cleanBrand === '__OTHER__') return;
      const currentTrimmed = prodNameEn.trim();
      const canAutoFill =
        !currentTrimmed ||
        (Boolean(lastAutoFilledBrandRef.current) &&
          currentTrimmed.toLowerCase() === lastAutoFilledBrandRef.current.toLowerCase()) ||
        managedBrands.some((mb) => mb.toLowerCase() === currentTrimmed.toLowerCase());

      if (canAutoFill) {
        const upperBrand = cleanBrand.toUpperCase();
        lastAutoFilledBrandRef.current = upperBrand;
        setProdNameEn(upperBrand);
        syncLocalNameFromProductAndModel(upperBrand, model);
        if (!codeManuallyEdited) {
          setProductCode(computeAutoItemCode(upperBrand));
        }
      }
      if (focusNameField) {
        window.setTimeout(() => {
          const el = nameInputRef.current;
          if (el) {
            el.focus();
            const len = el.value.length;
            try {
              el.setSelectionRange(len, len);
            } catch {
              // ignore selection errors on unsupported inputs
            }
          }
        }, 0);
      }
    },
    [prodNameEn, managedBrands, model, codeManuallyEdited, syncLocalNameFromProductAndModel, computeAutoItemCode]
  );

  const handleToggleModelNetwork = useCallback(
    (net: '4G' | '5G') => {
      const opposite = net === '5G' ? '4G' : '5G';
      const sameRegex = new RegExp(`(^|\\s)${net}(?=$|\\s)`, 'i');
      const oppRegex = new RegExp(`(^|\\s)${opposite}(?=$|\\s)`, 'gi');
      let nextModel = model;
      if (sameRegex.test(model)) {
        nextModel = model.replace(new RegExp(`(^|\\s)${net}(?=$|\\s)`, 'gi'), ' ').replace(/\s{2,}/g, ' ').trim();
      } else if (oppRegex.test(model)) {
        nextModel = model.replace(oppRegex, `$1${net}`).replace(/\s{2,}/g, ' ').trim();
      } else {
        nextModel = model.trim() ? `${model.trim()} ${net}` : net;
      }
      setModel(nextModel);
      if (!codeManuallyEdited && (prodNameEn.trim() || nextModel.trim())) {
        setProductCode(computeAutoItemCode(prodNameEn, { nextModel }));
      }
      syncLocalNameFromProductAndModel(prodNameEn, nextModel);
      modelInputRef.current?.focus();
    },
    [model, codeManuallyEdited, prodNameEn, computeAutoItemCode, syncLocalNameFromProductAndModel]
  );

  const focusNextField = useCallback((currentEl: HTMLElement | null) => {
    const container = formBodyRef.current;
    if (!container || !currentEl) return;
    const focusables = Array.from(
      container.querySelectorAll<HTMLElement>(
        'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]), select:not([disabled])'
      )
    ).filter((el) => el.offsetParent !== null && el.tabIndex !== -1);
    const idx = focusables.indexOf(currentEl);
    if (idx !== -1 && idx + 1 < focusables.length) {
      focusables[idx + 1].focus();
    }
  }, []);

  const handleFormEnterNavigation = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag === 'BUTTON' || tag === 'TEXTAREA') return;
      if (target.dataset.enterCustom === 'true') return;
      if (tag !== 'INPUT' && tag !== 'SELECT') return;
      if (tag === 'INPUT' && ((target as HTMLInputElement).type === 'checkbox' || (target as HTMLInputElement).type === 'radio')) {
        return;
      }

      e.preventDefault();
      // Explicit priority: pressing Enter in Product Name jumps straight to Model Name when present
      if (target === nameInputRef.current && modelInputRef.current && !modelInputRef.current.disabled) {
        modelInputRef.current.focus();
        return;
      }
      focusNextField(target);
    },
    [focusNextField]
  );

  const activeCatalogCategory: CatalogCategoryKey =
    catType === 'mobile'
      ? 'mobile'
      : catType === 'watch'
      ? 'watch'
      : catType === 'normal_stock'
      ? 'general_accessories'
      : catType === 'no_stock_service'
      ? 'no_stock_service'
      : 'service';

  const liveResolvedBrand =
    activeCatalogCategory === 'general_accessories' || activeCatalogCategory === 'no_stock_service'
      ? ''
      : (brand === '__OTHER__' ? customBrand : brand).trim();
  const liveResolvedRam =
    activeCatalogCategory === 'watch' ||
    activeCatalogCategory === 'general_accessories' ||
    activeCatalogCategory === 'no_stock_service'
      ? ''
      : (ram === '__MANUAL__' ? customRam : ram).trim();
  const liveResolvedStorage =
    activeCatalogCategory === 'watch' ||
    activeCatalogCategory === 'general_accessories' ||
    activeCatalogCategory === 'no_stock_service'
      ? ''
      : (storage === '__MANUAL__' ? customStorage : storage).trim();

  const duplicateAnalysis = useMemo(
    () =>
      analyzeCatalogDuplicatesAndMatches({
        branchId: targetBranchId,
        categoryType: activeCatalogCategory,
        nameEn: prodNameEn,
        brand: liveResolvedBrand,
        model,
        ram: liveResolvedRam,
        storage: liveResolvedStorage,
      }),
    [
      targetBranchId,
      activeCatalogCategory,
      prodNameEn,
      liveResolvedBrand,
      model,
      liveResolvedRam,
      liveResolvedStorage,
      erpStore.storeVersion,
    ]
  );

  const isDuplicateItemCodeWarning = useMemo(() => {
    const trimmed = productCode.trim();
    if (!trimmed) return false;
    return !erpStore.isItemCodeUnique(trimmed, undefined, targetBranchId);
  }, [productCode, targetBranchId, erpStore.storeVersion]);

  const handleSaveProduct = useCallback(
    async (openBarcodeAfter = false) => {
      if (isReadOnly) {
        setFeedback({ type: 'err', text: t('Read-only role cannot add new products.') });
        return;
      }
      setFeedback(null);
      const mappedCategoryType: 'mobile' | 'watch' | 'general_accessories' | 'service' | 'no_stock_service' =
        catType === 'mobile'
          ? 'mobile'
          : catType === 'watch'
          ? 'watch'
          : catType === 'normal_stock'
          ? 'general_accessories'
          : catType === 'no_stock_service'
          ? 'no_stock_service'
          : 'service';
      const isWatch = mappedCategoryType === 'watch';
      const isGeneralAcc = mappedCategoryType === 'general_accessories';
      const isNoStockCat = mappedCategoryType === 'no_stock_service';
      const isServiceNoStock =
        isNoStockCat || (mappedCategoryType === 'service' && isNoStockServiceCategory(subCategory, noStockServiceWork));
      const resolvedBrand =
        isGeneralAcc || isNoStockCat
          ? ''
          : (brand === '__OTHER__' ? customBrand : brand).trim() || 'Generic';
      const resolvedRam =
        isWatch || isGeneralAcc || isNoStockCat ? '' : (ram === '__MANUAL__' ? customRam : ram).trim();
      const resolvedStorage =
        isWatch || isGeneralAcc || isNoStockCat
          ? ''
          : (storage === '__MANUAL__' ? customStorage : storage).trim();
      const resolvedColor =
        isWatch || isGeneralAcc || isNoStockCat
          ? ''
          : mappedCategoryType === 'mobile' && !mobileColorEnabled
          ? ''
          : (color === '__CUSTOM__' ? customColor : color).trim();
      const purVal = Math.max(0, Number(purchasePrice) || 0);
      const sellVal = Math.max(0, Number(sellingPrice) || 0);
      const mrpVal = !isWatch && mrp.trim() !== '' ? Math.max(0, Number(mrp) || 0) : undefined;
      const resolvedPriceCode = priceCodeInput.trim()
        ? priceCodeInput.trim().toUpperCase()
        : purVal > 0
        ? erpStore.generatePriceCodeForCost(purVal).priceCode
        : '';

      try {
        if (!isWatch && !isGeneralAcc && !isNoStockCat && brand === '__OTHER__' && customBrand.trim()) {
          erpStore.addCustomBrand(customBrand.trim(), currentUser.name, currentUser.role);
        }
        if (
          !isWatch &&
          !isGeneralAcc &&
          !isNoStockCat &&
          color === '__CUSTOM__' &&
          resolvedColor &&
          resolvedColor !== 'No Color'
        ) {
          erpStore.addMobileColor(resolvedColor, currentUser.name, currentUser.role);
        }
        const rawTitle = (prodNameEn.trim() || `${resolvedBrand} ${model.trim()}`.trim()).toUpperCase();
        const upperModel = model.trim().toUpperCase();
        const savedTitle = (
          mappedCategoryType === 'mobile' || mappedCategoryType === 'watch'
            ? combineProductAndModelName(rawTitle, upperModel) || rawTitle
            : rawTitle
        ).toUpperCase();
        if (!savedTitle) {
          setFeedback({
            type: 'err',
            text: isWatch ? t('Watch Name is required.') : t('Product Name is required.'),
          });
          return;
        }
        const saveBranchId = erpStore.resolveCanonicalBranchId(targetBranchId || resolveInitialBranchId());
        const duplicateCheck = analyzeCatalogDuplicatesAndMatches({
          branchId: saveBranchId,
          categoryType: mappedCategoryType,
          nameEn: savedTitle,
          brand: resolvedBrand,
          model: isGeneralAcc || isNoStockCat ? savedTitle : upperModel || savedTitle,
          ram: resolvedRam,
          storage: resolvedStorage,
        });
        if (duplicateCheck.exactMatch) {
          const dup = duplicateCheck.exactMatch;
          const dupSpec = dup.specLabel ? ` (${dup.specLabel})` : '';
          setFeedback({
            type: 'err',
            text: `${t('Already entered')}: "${dup.nameEn}"${dupSpec} — ${t('This Name, Model and GB/RAM already exists in this branch and department.')}`,
          });
          return;
        }
        const variantFallback = [resolvedRam, resolvedStorage].filter(Boolean).join(' ') || undefined;
        const autoCode =
          productCode.trim() ||
          (savedTitle
            ? erpStore.generateCleanItemCodeFromName(savedTitle, undefined, saveBranchId, variantFallback)
            : '');
        if (autoCode && !erpStore.isItemCodeUnique(autoCode, undefined, saveBranchId)) {
          setFeedback({
            type: 'err',
            text: `Duplicate Item Code "${autoCode}" is already assigned to another product.`,
          });
          return;
        }
        const cleanBarcodeInput = barcode.trim();
        if (cleanBarcodeInput) {
          const bcConflict = erpStore.findBranchBarcodeConflict(cleanBarcodeInput, undefined, saveBranchId, {
            allowSameMobileIdentity: mappedCategoryType === 'mobile' ? savedTitle : undefined,
          });
          if (bcConflict) {
            setFeedback({
              type: 'err',
              text: `Duplicate Barcode "${cleanBarcodeInput}" is already assigned to "${bcConflict.name}" in this branch.`,
            });
            return;
          }
        }
        const resolvedLocal =
          (prodLocalName.trim()
            ? syncNetworkTagInLocalName(prodLocalName.trim(), savedTitle)
            : buildAutoLocalProductName(savedTitle, model.trim(), effectiveLocalLang)) || undefined;
        const resolvedNoStockTarget: NoStockTargetCategory | undefined = isGeneralAcc
          ? undefined
          : isNoStockCat
          ? noStockTargetCategory
          : isServiceNoStock
          ? 'repairing'
          : undefined;
        const resolvedNoStockKind: NoStockWorkKind | undefined = isGeneralAcc
          ? undefined
          : isNoStockCat
          ? noStockTargetCategory === 'repairing'
            ? 'service_work'
            : noStockWorkKind
          : isServiceNoStock
          ? 'service_work'
          : undefined;
        const resolvedSubCat = isGeneralAcc
          ? subCategory || managedAccessorySubCategories[0] || 'Other Accessories'
          : isNoStockCat
          ? resolvedNoStockTarget === 'repairing'
            ? 'No Stock Service'
            : 'No Stock Item'
          : mappedCategoryType === 'service'
          ? subCategory || (isServiceNoStock ? 'No Stock Service' : 'LCD / Display')
          : undefined;
        const resolvedMinAlert = isWatch ? 2 : isServiceNoStock ? 0 : Math.max(0, Number(minStockAlert) || 0);
        const resolvedWarranty = isWatch ? '' : warrantyPeriod.trim() || '';
        const resolvedStorageRam =
          isWatch || isGeneralAcc || isNoStockCat
            ? undefined
            : [resolvedStorage, resolvedRam].filter(Boolean).join(' / ') || undefined;

        // STRICT RULE: New products ALWAYS start with stock = 0. Stock enters ONLY via Purchase Entry.
        const res = erpStore.saveCatalogProduct(
          {
            branchId: saveBranchId,
            categoryType: mappedCategoryType,
            deviceType: isWatch || isGeneralAcc || isNoStockCat ? '' : deviceType || '',
            nameEn: savedTitle,
            localName: resolvedLocal,
            brand: resolvedBrand,
            model: isGeneralAcc || isNoStockCat ? savedTitle : model.trim().toUpperCase() || savedTitle,
            productCode: autoCode ? autoCode.toUpperCase() : undefined,
            barcode: cleanBarcodeInput || undefined,
            imei1: mappedCategoryType === 'mobile' ? imei1.trim() : undefined,
            ram: resolvedRam,
            storage: resolvedStorage,
            storageRam: resolvedStorageRam,
            color: resolvedColor || undefined,
            subCategory: resolvedSubCat,
            purchasePrice: purVal,
            priceCode: resolvedPriceCode,
            sellingPrice: sellVal,
            barcodePrintPrice: mrpVal,
            mrp: mrpVal,
            noStockServiceWork: isGeneralAcc ? false : isServiceNoStock ? true : undefined,
            noStockWorkKind: resolvedNoStockKind,
            noStockTargetCategory: resolvedNoStockTarget,
            stock: 0,
            piecesPerBox: normalizePiecesPerBox(Number(piecesPerBox)) > 1 ? normalizePiecesPerBox(Number(piecesPerBox)) : undefined,
            minStockAlert: resolvedMinAlert,
            supplierName: supplierName.trim() || undefined,
            warrantyPeriod: resolvedWarranty || undefined,
            description: isWatch ? undefined : description.trim() || undefined,
            historicalBarcodes: isWatch
              ? []
              : histBarcodes
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
            historicalNames: isWatch
              ? []
              : histNames
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
          },
          currentUser.name,
          currentUser.role
        );

        const purchaseDept: TransactionType =
          mappedCategoryType === 'mobile'
            ? 'mobile'
            : mappedCategoryType === 'watch'
            ? 'watch'
            : 'accessory';
        const recordCategory: RecordCategory =
          mappedCategoryType === 'mobile'
            ? 'mobile'
            : mappedCategoryType === 'watch'
            ? 'watch'
            : mappedCategoryType === 'general_accessories'
            ? 'general_accessories'
            : isNoStockCat
            ? resolvedNoStockTarget === 'normal'
              ? 'general_accessories'
              : resolvedNoStockTarget || 'repairing'
            : 'repairing';

        const createdPayload: UnifiedCreatedProduct = {
          id: res.id,
          branchId: saveBranchId,
          categoryKey: mappedCategoryType,
          categoryType: mappedCategoryType,
          purchaseDept,
          recordCategory,
          subCategory: resolvedSubCat,
          deviceType: isWatch || isGeneralAcc || isNoStockCat ? '' : deviceType || '',
          brand: resolvedBrand,
          model: isGeneralAcc || isNoStockCat ? savedTitle : model.trim().toUpperCase() || savedTitle,
          nameEn: savedTitle,
          localName: resolvedLocal || '',
          productCode: autoCode.toUpperCase(),
          barcode: res.barcode,
          imei1: mappedCategoryType === 'mobile' ? imei1.trim() : '',
          ram: resolvedRam,
          storage: resolvedStorage,
          storageRam: resolvedStorageRam,
          color: resolvedColor || '',
          warrantyPeriod: resolvedWarranty || erpStore.settings.defaultWarrantyPeriod || '1 Year',
          purchasePrice: purVal,
          sellingPrice: sellVal,
          barcodePrintPrice: mrpVal,
          priceCode: res.priceCode,
          minStockAlert: resolvedMinAlert,
          unit: isNoStockCat && resolvedNoStockTarget === 'repairing' ? 'SRV' : 'PCS',
          stock: 0,
          supplierName: supplierName.trim() || undefined,
        };

        onProductCreated?.(createdPayload);

        if (openBarcodeAfter) {
          setPendingCloseAfterPrint(true);
          setPrintLabelItem(
            buildUnifiedStickerItem(
              {
                branchId: saveBranchId,
                nameEn: savedTitle,
                localName: resolvedLocal || '',
                itemCode: autoCode,
                ram: resolvedRam || undefined,
                storage: resolvedStorage || undefined,
                barcode: res.barcode,
                sellingPrice: sellVal,
                barcodePrintPrice: mrpVal,
                priceCode: res.priceCode,
              },
              priceMap
            )
          );
        } else {
          onClose();
        }
      } catch (err: any) {
        setFeedback({ type: 'err', text: err?.message || t('Failed to save product.') });
      }
    },
    [
      isReadOnly,
      catType,
      subCategory,
      noStockServiceWork,
      noStockWorkKind,
      noStockTargetCategory,
      brand,
      customBrand,
      ram,
      customRam,
      storage,
      customStorage,
      mobileColorEnabled,
      color,
      customColor,
      purchasePrice,
      sellingPrice,
      mrp,
      priceCodeInput,
      currentUser.name,
      currentUser.role,
      prodNameEn,
      model,
      targetBranchId,
      resolveInitialBranchId,
      productCode,
      barcode,
      prodLocalName,
      effectiveLocalLang,
      managedAccessorySubCategories,
      minStockAlert,
      warrantyPeriod,
      deviceType,
      imei1,
      supplierName,
      description,
      histBarcodes,
      histNames,
      onProductCreated,
      priceMap,
      onClose,
      t,
    ]
  );

  const isModalDirty = useMemo(() => {
    if (!isOpen || !initialSnapshotRef.current) return false;
    return hasFormSnapshotChanged(
      {
        catType,
        deviceType,
        prodNameEn,
        prodLocalName,
        brand,
        customBrand,
        model,
        productCode,
        barcode,
        imei1,
        ram,
        customRam,
        storage,
        customStorage,
        color,
        customColor,
        subCategory,
        purchasePrice,
        priceCodeInput,
        sellingPrice,
        mrp,
        supplierName,
        description,
        histBarcodes,
        histNames,
      },
      initialSnapshotRef.current
    );
  }, [
    isOpen,
    catType,
    deviceType,
    prodNameEn,
    prodLocalName,
    brand,
    customBrand,
    model,
    productCode,
    barcode,
    imei1,
    ram,
    customRam,
    storage,
    customStorage,
    color,
    customColor,
    subCategory,
    purchasePrice,
    priceCodeInput,
    sellingPrice,
    mrp,
    supplierName,
    description,
    histBarcodes,
    histNames,
  ]);

  const { requestClose: requestCloseAddProductModal } = useDirtyCloseGuard({
    isOpen: isOpen && !printLabelItem,
    isDirty: isModalDirty,
    onClose,
    enableEscape: false,
  });

  // Keyboard shortcuts: Esc to cancel/close (dirty-guarded), Ctrl+S / Cmd+S / F10 to save
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (typeof document !== 'undefined' && document.querySelector('[data-erp-cancel-confirm-dialog="true"]')) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (printLabelItem) {
          setPrintLabelItem(null);
          if (pendingCloseAfterPrint) {
            setPendingCloseAfterPrint(false);
            onClose();
          }
          return;
        }
        requestCloseAddProductModal();
        return;
      }
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') || e.key === 'F10') {
        if (printLabelItem) return;
        e.preventDefault();
        e.stopPropagation();
        handleSaveProduct(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, printLabelItem, pendingCloseAfterPrint, onClose, requestCloseAddProductModal, handleSaveProduct]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      dir={dir}
      data-modal-layer="add-product"
      className="fixed inset-0 z-[110] bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden text-xs"
    >
      {/* Top Sticky Action Bar — Balanced Compact Entry Header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3.5 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 shadow-sm shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={requestCloseAddProductModal}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold flex items-center gap-1.5 text-xs"
          >
            <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Cancel')}
          </button>
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white leading-tight">
              {t('+ Add New Item (Full-Screen Entry)')}
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500 dark:text-slate-400">
              <span>{t('Branch')}:</span>
              {isMultiBranchSelectable ? (
                <span className="inline-flex items-center gap-1">
                  <Building2 className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                  <select
                    value={targetBranchId}
                    onChange={(e) => {
                      const nextBr = e.target.value;
                      setTargetBranchId(nextBr);
                      setBarcode(erpStore.generateUniqueBranchBarcode(nextBr));
                      if (!codeManuallyEdited && prodNameEn.trim()) {
                        setProductCode(computeAutoItemCode(prodNameEn, { branchOverride: nextBr }));
                      }
                    }}
                    className="bg-cyan-50 dark:bg-slate-800 border border-cyan-300 dark:border-cyan-700 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold text-cyan-800 dark:text-cyan-200"
                  >
                    {activeBranches.map((br) => (
                      <option key={br.id} value={br.id}>
                        {br.name}
                      </option>
                    ))}
                  </select>
                </span>
              ) : (
                <strong className="text-cyan-700 dark:text-cyan-300">
                  {erpStore.getBranchName(targetBranchId)}
                </strong>
              )}
              <span>· {t('Separated Mobile, Watch & Stock Categories')}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => handleSaveProduct(false)}
            className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-black shadow-sm disabled:opacity-50 text-xs"
          >
            {mode === 'purchase' ? t('Save & Add to Purchase') : t('Save Item')}
          </button>
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => handleSaveProduct(true)}
            className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-cyan-400 dark:border-cyan-500/40 text-cyan-700 dark:text-cyan-300 font-black flex items-center gap-1.5 disabled:opacity-50 text-xs"
          >
            <Printer className="w-3.5 h-3.5" /> {t('Save & Print Label')}
          </button>
        </div>
      </div>

      {/* Scrollable Balanced Compact Form Body + Live Side Preview */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row gap-3.5 items-start">
        <div
          ref={formBodyRef}
          onKeyDown={handleFormEnterNavigation}
          className="add-category-compact flex-1 min-w-0 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-sm"
        >
          {feedback?.type === 'err' && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-400 dark:border-rose-600 text-rose-800 dark:text-rose-200 font-bold text-xs">
              {feedback.text}
            </div>
          )}
          {!feedback?.text && duplicateAnalysis.exactMatch && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-400 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-bold text-xs">
              {t('Already entered')}: &ldquo;{duplicateAnalysis.exactMatch.nameEn}&rdquo;
              {duplicateAnalysis.exactMatch.specLabel ? ` (${duplicateAnalysis.exactMatch.specLabel})` : ''} —{' '}
              {t('This Name, Model and GB/RAM already exists in this branch and department.')}
            </div>
          )}

          {/* 1. Separate Product Category Selector (5 Balanced Compact Cards) */}
          <div className="space-y-1.5">
            <label className="text-slate-700 dark:text-slate-300 font-black uppercase text-[10.5px] block">
              {t('1. Select Category *')}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              {[
                { id: 'mobile', label: t('Mobile'), sub: t('Phone / Tablet') },
                { id: 'watch', label: t('Watch'), sub: t('Smart / Analog Watch') },
                { id: 'normal_stock', label: t('General Accessories'), sub: t('Covers, Routers, Cables...') },
                { id: 'service', label: t('Mobile Repairing'), sub: t('Repair Parts & Service') },
                { id: 'no_stock_service', label: t('No Stock Service'), sub: t('Billable at 0 Stock') },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    const nextCat = opt.id as InventoryItemType;
                    setCatType(nextCat);
                    setShowAddSubCat(false);
                    setNewAccessorySubCat('');
                    if (nextCat === 'normal_stock') {
                      setSubCategory(managedAccessorySubCategories[0] || 'Mobile Cover');
                      setNoStockServiceWork(false);
                      setDeviceType('');
                      setBrand('');
                      setCustomBrand('');
                      setRam('');
                      setStorage('');
                      setImei1('');
                      setWarrantyPeriod('No Warranty');
                    } else if (nextCat === 'no_stock_service') {
                      setNoStockWorkKind('no_stock_item');
                      setNoStockTargetCategory('normal');
                      setSubCategory('No Stock Item');
                      setNoStockServiceWork(true);
                      setMinStockAlert('0');
                      setDeviceType('');
                      setBrand('');
                      setCustomBrand('');
                      setRam('');
                      setStorage('');
                      setImei1('');
                      setWarrantyPeriod('30 Days');
                    } else if (nextCat === 'service') {
                      setSubCategory('LCD / Display');
                      setNoStockServiceWork(false);
                      setNoStockWorkKind('service_work');
                      setNoStockTargetCategory('repairing');
                      setWarrantyPeriod('30 Days');
                      if (!brand || WATCH_BRAND_PRESETS.includes(brand)) {
                        setBrand(managedBrands[0] || 'Samsung');
                      }
                    } else if (nextCat === 'watch') {
                      setNoStockServiceWork(false);
                      setDeviceType('');
                      setRam('');
                      setStorage('');
                      setImei1('');
                      if (!WATCH_BRAND_PRESETS.includes(brand) && brand !== '__OTHER__') {
                        setBrand(WATCH_BRAND_PRESETS[0]);
                      }
                    } else {
                      setNoStockServiceWork(false);
                      if (!brand || (WATCH_BRAND_PRESETS.includes(brand) && !managedBrands.includes(brand))) {
                        setBrand(managedBrands[0] || 'Samsung');
                      }
                    }
                  }}
                  className={`px-2.5 py-2 rounded-xl border text-start transition ${
                    catType === opt.id
                      ? 'bg-cyan-600 border-cyan-600 text-white shadow'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-cyan-400'
                  }`}
                >
                  <div className="font-black text-[11px] leading-tight">{opt.label}</div>
                  <div
                    className={`text-[9.5px] mt-0.5 leading-tight ${
                      catType === opt.id ? 'text-cyan-100' : 'text-slate-500'
                    }`}
                  >
                    {opt.sub}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {catType === 'watch' ? (
            <div className="space-y-4">
              {/* Watch Company / Brand */}
              <div>
                <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                  {t('Company / Brand *')}
                </label>
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {WATCH_BRAND_PRESETS.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => {
                        setBrand(b);
                        setCustomBrand('');
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                        brand === b
                          ? 'bg-cyan-600 border-cyan-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setBrand('__OTHER__')}
                    className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                      brand === '__OTHER__'
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                    }`}
                  >
                    {t('+ Other Brand')}
                  </button>
                </div>
                {brand === '__OTHER__' && (
                  <input
                    type="text"
                    value={customBrand}
                    onChange={(e) => setCustomBrand(e.target.value.toUpperCase())}
                    placeholder={t('Enter watch company / brand name...')}
                    className="w-full max-w-md bg-slate-50 dark:bg-slate-950 border border-indigo-400 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-semibold"
                  />
                )}
              </div>

              {/* Watch Name, Model Number & Supplier Name */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Watch Name *')}
                  </label>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={prodNameEn}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      lastAutoFilledBrandRef.current = '';
                      setProdNameEn(v);
                      syncLocalNameFromProductAndModel(v, model);
                      if (!codeManuallyEdited) {
                        setProductCode(computeAutoItemCode(v));
                      }
                    }}
                    placeholder={t('e.g. Casio G-Shock Classic...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Model Number')}
                  </label>
                  <input
                    ref={modelInputRef}
                    type="text"
                    value={model}
                    onChange={(e) => {
                      const nextModel = e.target.value.toUpperCase();
                      setModel(nextModel);
                      if (!codeManuallyEdited && (prodNameEn.trim() || nextModel.trim())) {
                        setProductCode(computeAutoItemCode(prodNameEn, { nextModel }));
                      }
                      syncLocalNameFromProductAndModel(prodNameEn, nextModel);
                    }}
                    placeholder={t('e.g. GA-2100-1A1 / EFV-100D')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Supplier Name (Purchased From)')}
                  </label>
                  <input
                    type="text"
                    list="unified-watch-supplier-options"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder={t('Select or type supplier name...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                  <datalist id="unified-watch-supplier-options">
                    {supplierOptions.map((sup) => (
                      <option key={sup} value={sup} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Purchase Price, Selling Price & Auto-Generated Price Code */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                    {`${t('Purchase Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                  </label>
                  <NumericInput
                    mode="decimal"
                    min={0}
                    defaultOnBlur={0}
                    emptyWhenZero={true}
                    disabled={isReadOnly}
                    value={Number(purchasePrice) || 0}
                    onChangeValue={(v) => {
                      const nextRate = v > 0 ? v : 0;
                      setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                      setPriceCodeInput(
                        nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                      );
                    }}
                    className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                    {`${t('Selling Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`} {!allowEditSelling ? `• ${t('Locked')}` : ''}
                  </label>
                  <NumericInput
                    mode="decimal"
                    min={0}
                    defaultOnBlur={0}
                    emptyWhenZero={true}
                    disabled={!allowEditSelling}
                    value={Number(sellingPrice) || 0}
                    onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                    placeholder="0.00"
                    className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-bold">
                    {t('Auto-Generated Price Code')}
                  </label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={priceCodeInput}
                    onChange={(e) => setPriceCodeInput(e.target.value.toUpperCase())}
                    placeholder={t('Auto-fills from Purchase Price')}
                    className="w-full bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-600 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-800 dark:text-cyan-200 font-mono font-bold uppercase tracking-wider disabled:opacity-60 ltr-keep"
                  />
                </div>
              </div>

              {/* Barcode & Local Name (Opening Stock Removed — Stock enters via Purchase Entry) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-cyan-50/40 dark:bg-slate-950/60 border border-cyan-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-slate-700 dark:text-slate-300 font-bold">
                      {t('Barcode *')}
                    </label>
                    <span className="font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300 ltr-keep">
                      {t('Auto · Read-Only')} ({erpStore.getOrAssignBranchBarcodePrefix(targetBranchId, false)}xxxxxx)
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={barcode}
                    title={t('Auto-generated unique branch barcode (read-only)')}
                    className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Local Name')} (
                    {effectiveLocalLang === 'ar'
                      ? t('Arabic')
                      : effectiveLocalLang === 'hi'
                      ? t('Hindi')
                      : t('Nepali')}
                    )
                  </label>
                  <input
                    type="text"
                    dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                    value={prodLocalName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocalManuallyEdited(val.trim().length > 0);
                      setProdLocalName(val);
                    }}
                    placeholder={t('Auto-translates live from English Name...')}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
          ) : catType === 'service' ? (
            <div className="space-y-4">
              {/* Dedicated Add Repairing Stock & No Stock Service Work Section */}
              <div className="p-3.5 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/70 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Wrench className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-black text-purple-900 dark:text-purple-200">
                      {t('Add Repairing Stock / Service Work')}
                    </div>
                    <div className="text-[10.5px] text-purple-700 dark:text-purple-300">
                      {t(
                        'Manage Mobile Repairing spare part stock or non-stock repair service work items from Add Product.'
                      )}
                    </div>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 cursor-pointer select-none shadow-sm">
                  <input
                    type="checkbox"
                    checked={noStockServiceWork}
                    disabled={isReadOnly}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setNoStockServiceWork(checked);
                      if (checked) {
                        setMinStockAlert('0');
                        if (!subCategory || subCategory === 'LCD / Display' || subCategory === 'Spare Parts') {
                          setSubCategory('Service / Repair Work');
                        }
                      } else if (subCategory === 'Service / Repair Work') {
                        setSubCategory('LCD / Display');
                      }
                    }}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <div>
                    <div className="text-[11px] font-black text-indigo-800 dark:text-indigo-200 leading-tight">
                      {t('No Stock Service Work')}
                    </div>
                    <div className="text-[9.5px] text-slate-500 dark:text-slate-400 leading-tight">
                      {t('No physical stock required · Always selectable at 0 qty')}
                    </div>
                  </div>
                </label>
              </div>

              {/* Compatible Brand Quick-Select */}
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Compatible Brand')}
                </label>
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {managedBrands.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => {
                        setBrand(b);
                        setCustomBrand('');
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                        brand === b
                          ? 'bg-purple-600 border-purple-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setBrand('__OTHER__')}
                    className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                      brand === '__OTHER__'
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                    }`}
                  >
                    {t('+ Other Brand')}
                  </button>
                </div>
                {brand === '__OTHER__' && (
                  <div className="flex gap-1.5 max-w-md">
                    <input
                      type="text"
                      data-enter-custom="true"
                      value={customBrand}
                      onChange={(e) => setCustomBrand(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = customBrand.trim().toUpperCase();
                          if (!clean) return;
                          erpStore.addCustomBrand(clean, currentUser.name, currentUser.role);
                          setBrand(clean);
                          setCustomBrand('');
                        }
                      }}
                      placeholder={t('Enter compatible brand...')}
                      className="flex-1 bg-slate-50 dark:bg-slate-950 border border-indigo-400 rounded-xl px-3 py-1.5 text-base md:text-xs uppercase text-slate-900 dark:text-white font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customBrand.trim();
                        if (!clean) return;
                        erpStore.addCustomBrand(clean, currentUser.name, currentUser.role);
                        setBrand(clean);
                        setCustomBrand('');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px]"
                    >
                      {t('Save Brand')}
                    </button>
                  </div>
                )}
              </div>

              {/* Part / Service Name, Part Type & Item Code */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {noStockServiceWork
                      ? t('2. Service Work Name (English) *')
                      : t('2. Repairing Part Name (English) *')}
                  </label>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={prodNameEn}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      setProdNameEn(v);
                      if (!localManuallyEdited) {
                        setProdLocalName(resolveTranslatedName(v, effectiveLocalLang));
                      }
                      if (!codeManuallyEdited) {
                        setProductCode(
                          v.trim() ? erpStore.generateCleanItemCodeFromName(v.trim(), undefined, targetBranchId) : ''
                        );
                      }
                    }}
                    placeholder={
                      noStockServiceWork
                        ? t('e.g. Software Flash / Water Damage Cleaning / IC Reballing')
                        : t('e.g. iPhone 14 Pro OLED LCD Display')
                    }
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Part Type / Sub-Category *')}
                  </label>
                  <select
                    value={REPAIR_PART_CATEGORIES.includes(subCategory) ? subCategory : 'Other Spare Part'}
                    onChange={(e) => {
                      const nextSub = e.target.value;
                      setSubCategory(nextSub);
                      if (nextSub === 'No Stock Service') {
                        setNoStockServiceWork(true);
                        setMinStockAlert('0');
                      }
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  >
                    {REPAIR_PART_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Item Code')} {isAdmin ? t('(Admin Editable)') : t('(Auto from Name)')}
                  </label>
                  <input
                    type="text"
                    readOnly={!isAdmin}
                    value={productCode}
                    onChange={(e) => {
                      if (!isAdmin) return;
                      setCodeManuallyEdited(true);
                      setProductCode(e.target.value.toUpperCase());
                    }}
                    placeholder={t('Auto-generated from Name')}
                    className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-mono ${
                      !isAdmin ? 'opacity-75 cursor-not-allowed' : ''
                    }`}
                  />
                  {isDuplicateItemCodeWarning && (
                    <p className="text-[10px] text-rose-600 font-bold mt-1">
                      {t('Duplicate Item Code — must be unique!')}
                    </p>
                  )}
                </div>
              </div>

              {/* Barcode + Local Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-purple-50/40 dark:bg-slate-950/60 border border-purple-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-slate-700 dark:text-slate-300 font-bold">
                      {t('3. Barcode (Auto Branch-Unique) *')}
                    </label>
                    <span className="font-mono text-[10px] font-semibold text-purple-700 dark:text-purple-300 ltr-keep">
                      {t('Auto · Read-Only')} ({erpStore.getOrAssignBranchBarcodePrefix(targetBranchId, false)}xxxxxx)
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={barcode}
                    title={t('Auto-generated unique branch barcode (read-only)')}
                    className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Local Name')} (
                    {effectiveLocalLang === 'ar'
                      ? t('Arabic')
                      : effectiveLocalLang === 'hi'
                      ? t('Hindi')
                      : t('Nepali')}
                    )
                  </label>
                  <input
                    type="text"
                    dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                    value={prodLocalName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocalManuallyEdited(val.trim().length > 0);
                      setProdLocalName(val);
                    }}
                    placeholder={t('Auto-translates live from English Name...')}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Pricing & Auto Price Code */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                      {`${t('4. Purchase Rate / Cost Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={isReadOnly}
                      value={Number(purchasePrice) || 0}
                      onChangeValue={(v) => {
                        const nextRate = v > 0 ? v : 0;
                        setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                        setPriceCodeInput(
                          nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                        );
                      }}
                      className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-bold">
                      {t('Price Code (Auto-Generated)')}
                    </label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={priceCodeInput}
                      onChange={(e) => setPriceCodeInput(e.target.value.toUpperCase())}
                      placeholder={t('Auto-fills from Purchase Rate')}
                      className="w-full bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-600 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-800 dark:text-cyan-200 font-mono font-bold uppercase tracking-wider disabled:opacity-60 ltr-keep"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                      {`${t('5. Selling Rate')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`} {!allowEditSelling ? `• ${t('Locked')}` : ''}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={!allowEditSelling}
                      value={Number(sellingPrice) || 0}
                      onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                      placeholder={`${t('Selling / Service charge')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                      className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-bold">
                      {`${t('Barcode Print Price (MRP / Shelf Price)')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={!allowEditBarcodePrice}
                      value={Number(mrp) || 0}
                      onChangeValue={(v) => setMrp(v === 0 ? '' : String(v))}
                      placeholder={t('Independent label price (Optional)')}
                      className="w-full bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>

              {/* Alert & Metadata (Stock & Minimum Stock removed for Mobile Repairing Add Product) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <WarrantyField value={warrantyPeriod} onChange={setWarrantyPeriod} disabled={isReadOnly} />
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Pieces / Box (Optional)')}
                  </label>
                  <NumericInput
                    mode="integer"
                    min={0}
                    defaultOnBlur={0}
                    emptyWhenZero={true}
                    disabled={isReadOnly || noStockServiceWork}
                    value={Number(piecesPerBox) || 0}
                    onChangeValue={(v) => setPiecesPerBox(v > 1 ? String(Math.round(v)) : '')}
                    placeholder={t('e.g. 12 PCS / Box')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Supplier Name')}
                  </label>
                  <input
                    type="text"
                    list="unified-repairing-supplier-options"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder={t('Supplier name...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                  <datalist id="unified-repairing-supplier-options">
                    {supplierOptions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Notes / Description')}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('Compatibility notes or service work details...')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
          ) : catType === 'normal_stock' ? (
            <div className="space-y-4">
              {/* Dedicated General Accessories Form */}
              <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/70 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-teal-900 dark:text-teal-200 font-black uppercase text-[11px]">
                    {t('2. Accessory Sub-Category *')}
                  </label>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => setShowAddSubCat((prev) => !prev)}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-teal-400 dark:border-teal-700 text-teal-700 dark:text-teal-300 font-bold text-[11px] hover:bg-teal-50 dark:hover:bg-teal-950/50 transition"
                    >
                      {t('+ Add New Sub-Category')}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {managedAccessorySubCategories.map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setSubCategory(sub)}
                      className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] transition ${
                        subCategory === sub
                          ? 'bg-teal-600 border-teal-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-teal-400'
                      }`}
                    >
                      {t(sub)}
                    </button>
                  ))}
                </div>
                {showAddSubCat && (
                  <div className="flex flex-wrap gap-1.5 pt-1 max-w-md">
                    <input
                      type="text"
                      data-enter-custom="true"
                      value={newAccessorySubCat}
                      onChange={(e) => setNewAccessorySubCat(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = newAccessorySubCat.trim().replace(/\s+/g, ' ');
                          if (!clean) return;
                          const dupSub = managedAccessorySubCategories.find(
                            (s) => normalizeCatalogText(s) === normalizeCatalogText(clean)
                          );
                          if (dupSub) {
                            setFeedback({
                              type: 'err',
                              text: `${t('Already entered')}: "${dupSub}" ${t('sub-category already exists.')}`,
                            });
                            return;
                          }
                          setFeedback(null);
                          erpStore.addAccessorySubCategory(clean, currentUser.name, currentUser.role);
                          setSubCategory(clean);
                          setNewAccessorySubCat('');
                          setShowAddSubCat(false);
                        }
                      }}
                      placeholder={t('Enter new sub-category (e.g. Car Mount, Smart Ring)...')}
                      className="flex-1 bg-white dark:bg-slate-950 border border-teal-400 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newAccessorySubCat.trim().replace(/\s+/g, ' ');
                        if (!clean) return;
                        const dupSub = managedAccessorySubCategories.find(
                          (s) => normalizeCatalogText(s) === normalizeCatalogText(clean)
                        );
                        if (dupSub) {
                          setFeedback({
                            type: 'err',
                            text: `${t('Already entered')}: "${dupSub}" ${t('sub-category already exists.')}`,
                          });
                          return;
                        }
                        setFeedback(null);
                        erpStore.addAccessorySubCategory(clean, currentUser.name, currentUser.role);
                        setSubCategory(clean);
                        setNewAccessorySubCat('');
                        setShowAddSubCat(false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold text-[11px]"
                    >
                      {t('Save Sub-Category')}
                    </button>
                  </div>
                )}
              </div>

              {/* Product Name (English) + Local Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Product Name (English) *')}
                  </label>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={prodNameEn}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      setProdNameEn(v);
                      if (!localManuallyEdited) {
                        setProdLocalName(resolveTranslatedName(v, effectiveLocalLang));
                      }
                      if (!codeManuallyEdited) {
                        setProductCode(
                          v.trim() ? erpStore.generateCleanItemCodeFromName(v.trim(), undefined, targetBranchId) : ''
                        );
                      }
                    }}
                    placeholder={t('e.g. Fast Type-C Charger 65W / Silicone Mobile Cover / TP-Link Router')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Local Name')} (
                    {effectiveLocalLang === 'ar'
                      ? t('Arabic')
                      : effectiveLocalLang === 'hi'
                      ? t('Hindi')
                      : t('Nepali')}
                    )
                  </label>
                  <input
                    type="text"
                    dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                    value={prodLocalName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocalManuallyEdited(val.trim().length > 0);
                      setProdLocalName(val);
                    }}
                    placeholder={t('Auto-translates live from English Name...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Purchase Price, Selling Price, Price Code, Low Stock Alert & Barcode Print Price (Opening Stock Removed) */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                      {`${t('Purchase Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={isReadOnly}
                      value={Number(purchasePrice) || 0}
                      onChangeValue={(v) => {
                        const nextRate = v > 0 ? v : 0;
                        setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                        setPriceCodeInput(
                          nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                        );
                      }}
                      className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                      {`${t('Selling Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`} {!allowEditSelling ? `• ${t('Locked')}` : ''}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={!allowEditSelling}
                      value={Number(sellingPrice) || 0}
                      onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                      placeholder={`${t('Selling price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                      className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-bold">
                      {t('Price Code')}
                    </label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={priceCodeInput}
                      onChange={(e) => setPriceCodeInput(e.target.value.toUpperCase())}
                      placeholder={t('Auto-fills from Purchase Price')}
                      className="w-full bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-600 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-800 dark:text-cyan-200 font-mono font-bold uppercase tracking-wider disabled:opacity-60 ltr-keep"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Low Stock Alert')}
                    </label>
                    <NumericInput
                      mode="integer"
                      min={0}
                      defaultOnBlur={0}
                      disabled={isReadOnly}
                      value={Number(minStockAlert) || 0}
                      onChangeValue={(v) => setMinStockAlert(String(Math.max(0, Math.round(v))))}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-semibold">
                      {t('Barcode Print Price (Optional)')}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={!allowEditBarcodePrice}
                      value={Number(mrp) || 0}
                      onChangeValue={(v) => setMrp(v === 0 ? '' : String(v))}
                      placeholder={t('Label MRP (Optional)')}
                      className="w-full bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>

              {/* Barcode & Item Code */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-teal-50/40 dark:bg-slate-950/60 border border-teal-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-slate-700 dark:text-slate-300 font-bold">
                      {t('Barcode (Auto Branch-Unique) *')}
                    </label>
                    <span className="font-mono text-[10px] font-semibold text-teal-700 dark:text-teal-300 ltr-keep">
                      {t('Auto · Read-Only')} ({erpStore.getOrAssignBranchBarcodePrefix(targetBranchId, false)}xxxxxx)
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={barcode}
                    title={t('Auto-generated unique branch barcode (read-only)')}
                    className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Item Code')} {isAdmin ? t('(Admin Editable)') : t('(Auto from Name)')}
                  </label>
                  <input
                    type="text"
                    readOnly={!isAdmin}
                    value={productCode}
                    onChange={(e) => {
                      if (!isAdmin) return;
                      setCodeManuallyEdited(true);
                      setProductCode(e.target.value.toUpperCase());
                    }}
                    placeholder={t('Auto-generated from Name')}
                    className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-mono ${
                      !isAdmin ? 'opacity-75 cursor-not-allowed' : ''
                    }`}
                  />
                  {isDuplicateItemCodeWarning && (
                    <p className="text-[10px] text-rose-600 font-bold mt-1">
                      {t('Duplicate Item Code — must be unique!')}
                    </p>
                  )}
                </div>
              </div>

              {/* Supplier, Warranty, Pieces/Box & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Pieces / Box (Optional)')}
                  </label>
                  <NumericInput
                    mode="integer"
                    min={0}
                    defaultOnBlur={0}
                    emptyWhenZero={true}
                    disabled={isReadOnly}
                    value={Number(piecesPerBox) || 0}
                    onChangeValue={(v) => setPiecesPerBox(v > 1 ? String(Math.round(v)) : '')}
                    placeholder={t('e.g. 12 PCS')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Supplier Name')}
                  </label>
                  <input
                    type="text"
                    list="unified-general-acc-supplier-options"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder={t('Supplier name...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                  <datalist id="unified-general-acc-supplier-options">
                    {supplierOptions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                <WarrantyField value={warrantyPeriod} onChange={setWarrantyPeriod} disabled={isReadOnly} />
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Notes / Description')}
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t('Optional notes...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
          ) : catType === 'no_stock_service' ? (
            <div className="space-y-4">
              {/* Dedicated No Stock Service Form — Category Selection: Normal vs Service */}
              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-3">
                <div className="flex items-center gap-2.5">
                  <Wrench className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-xs font-black text-indigo-900 dark:text-indigo-200">
                      {t('No Stock Service (Always Billable Without Inventory)')}
                    </div>
                    <div className="text-[10.5px] text-indigo-700 dark:text-indigo-300">
                      {t(
                        'Items saved under "No Stock Service" can be billed freely even when stock is 0. Choose Normal or Service category below.'
                      )}
                    </div>
                  </div>
                </div>

                {/* 2. No Stock Sub-Category Selector: Normal vs Service */}
                <div data-testid="no-stock-category-selector" className="space-y-1.5">
                  <label className="text-[10.5px] font-black uppercase text-slate-700 dark:text-slate-200 block">
                    {t('2. Select No Stock Category *')}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="no-stock-cat-normal"
                      onClick={() => {
                        setNoStockWorkKind('no_stock_item');
                        setNoStockTargetCategory('normal');
                        setSubCategory('No Stock Item');
                      }}
                      className={`p-3 rounded-xl border text-left transition ${
                        noStockTargetCategory !== 'repairing'
                          ? 'bg-cyan-600 border-cyan-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-cyan-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black">{t('Normal')}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                            noStockTargetCategory !== 'repairing'
                              ? 'bg-white/20 text-white'
                              : 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300'
                          }`}
                        >
                          {t('Mobile · Watch · General')}
                        </span>
                      </div>
                      <div
                        className={`text-[10px] mt-1 font-medium ${
                          noStockTargetCategory !== 'repairing' ? 'text-cyan-50' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {t('Shows in Mobile, Watch & General Accessories (all 3) and bills in all 3 + POS Bill.')}
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid="no-stock-cat-service"
                      onClick={() => {
                        setNoStockWorkKind('service_work');
                        setNoStockTargetCategory('repairing');
                        setSubCategory('No Stock Service');
                      }}
                      className={`p-3 rounded-xl border text-left transition ${
                        noStockTargetCategory === 'repairing'
                          ? 'bg-violet-600 border-violet-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-violet-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black">{t('Service')}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                            noStockTargetCategory === 'repairing'
                              ? 'bg-white/20 text-white'
                              : 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300'
                          }`}
                        >
                          {t('Mobile Repairing')}
                        </span>
                      </div>
                      <div
                        className={`text-[10px] mt-1 font-medium ${
                          noStockTargetCategory === 'repairing' ? 'text-violet-50' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {t('Goes strictly to Mobile Repairing (Service) and shows in Service + POS Bill.')}
                      </div>
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {noStockTargetCategory === 'repairing'
                      ? t('Service Name (English) *')
                      : t('No Stock Item Name (English) *')}
                  </label>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={prodNameEn}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      setProdNameEn(v);
                      if (!localManuallyEdited) {
                        setProdLocalName(resolveTranslatedName(v, effectiveLocalLang));
                      }
                      if (!codeManuallyEdited) {
                        setProductCode(
                          v.trim() ? erpStore.generateCleanItemCodeFromName(v.trim(), undefined, targetBranchId) : ''
                        );
                      }
                    }}
                    placeholder={
                      noStockTargetCategory === 'repairing'
                        ? t('e.g. Software Flash / Screen Installation / Water Damage Cleaning')
                        : t('e.g. Glass Apply / Setup Charge / Gift Wrap / Sim Cut')
                    }
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Local Name')} (
                    {effectiveLocalLang === 'ar'
                      ? t('Arabic')
                      : effectiveLocalLang === 'hi'
                      ? t('Hindi')
                      : t('Nepali')}
                    )
                  </label>
                  <input
                    type="text"
                    dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                    value={prodLocalName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocalManuallyEdited(val.trim().length > 0);
                      setProdLocalName(val);
                    }}
                    placeholder={t('Auto-translates live from English Name...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
                <div>
                  <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                    {noStockTargetCategory === 'repairing'
                      ? t('Service Cost (Optional, QAR)')
                      : t('Item Cost (Optional, QAR)')}
                  </label>
                  <NumericInput
                    mode="decimal"
                    min={0}
                    defaultOnBlur={0}
                    emptyWhenZero={true}
                    disabled={isReadOnly}
                    value={Number(purchasePrice) || 0}
                    onChangeValue={(v) => {
                      const nextRate = v > 0 ? v : 0;
                      setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                      setPriceCodeInput(
                        nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                      );
                    }}
                    className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                    {noStockTargetCategory === 'repairing'
                      ? `${t('Service Charge / Selling Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`
                      : `${t('Selling Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                  </label>
                  <NumericInput
                    mode="decimal"
                    min={0}
                    defaultOnBlur={0}
                    emptyWhenZero={true}
                    disabled={!allowEditSelling}
                    value={Number(sellingPrice) || 0}
                    onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                    placeholder={
                      noStockTargetCategory === 'repairing' ? `${t('Service charge')} (${normalizeCurrencyCode(erpStore.settings?.currency)})` : `${t('Selling price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`
                    }
                    className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-bold">
                    {t('Stock Status')}
                  </label>
                  <div className="w-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-xl px-3 py-2 text-[11px] text-indigo-700 dark:text-indigo-300 font-bold">
                    {noStockTargetCategory === 'repairing'
                      ? t('Service · Mobile Repairing + POS')
                      : t('Normal · Mobile, Watch & General + POS')}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-slate-700 dark:text-slate-300 font-bold">
                      {t('Barcode *')}
                    </label>
                    <span className="font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 ltr-keep">
                      {t('Auto · Read-Only')}
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={barcode}
                    title={t('Auto-generated unique branch barcode (read-only)')}
                    className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Item Code')}
                  </label>
                  <input
                    type="text"
                    readOnly={!isAdmin}
                    value={productCode}
                    onChange={(e) => {
                      if (!isAdmin) return;
                      setCodeManuallyEdited(true);
                      setProductCode(e.target.value.toUpperCase());
                    }}
                    placeholder={t('Auto-generated from Name')}
                    className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-mono ${
                      !isAdmin ? 'opacity-75 cursor-not-allowed' : ''
                    }`}
                  />
                </div>
                <WarrantyField value={warrantyPeriod} onChange={setWarrantyPeriod} disabled={isReadOnly} />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Notes / Description')}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('Service details or terms...')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Device Type Selector (Android / Keypad / iPhone) */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <label className="text-slate-700 dark:text-slate-300 block mb-1.5 font-bold">
                  {t('Device Type')}
                </label>
                <div className="flex flex-wrap gap-2">
                  {(['Android', 'Keypad', 'iPhone'] as const).map((dt) => (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => {
                        const nextDt = deviceType === dt ? '' : dt;
                        setDeviceType(nextDt);
                        if (catType === 'mobile' && nextDt === 'Android' && brand && brand !== '__OTHER__') {
                          populateProductNameFromBrand(brand, false);
                        }
                      }}
                      className={`px-3.5 py-1.5 rounded-lg font-bold text-xs border transition ${
                        deviceType === dt
                          ? 'bg-cyan-600 border-cyan-600 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-400'
                      }`}
                    >
                      {dt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Brand Quick-Select */}
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Brand Quick-Select *')}
                </label>
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {managedBrands.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => {
                        setBrand(b);
                        if (catType === 'mobile') {
                          populateProductNameFromBrand(b, true);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                        brand === b
                          ? 'bg-cyan-600 border-cyan-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setBrand('__OTHER__')}
                    className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                      brand === '__OTHER__'
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                    }`}
                  >
                    {t('+ Add New Brand')}
                  </button>
                </div>
                {brand === '__OTHER__' && (
                  <div className="flex gap-1.5 max-w-md">
                    <input
                      type="text"
                      data-enter-custom="true"
                      value={customBrand}
                      onChange={(e) => setCustomBrand(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = customBrand.trim().toUpperCase();
                          if (!clean) return;
                          erpStore.addCustomBrand(clean, currentUser.name, currentUser.role);
                          setBrand(clean);
                          setCustomBrand('');
                          if (catType === 'mobile') {
                            populateProductNameFromBrand(clean, true);
                          }
                        }
                      }}
                      placeholder={t('Enter custom brand or name...')}
                      className="flex-1 bg-slate-50 dark:bg-slate-950 border border-indigo-400 rounded-xl px-3 py-1.5 text-base md:text-xs uppercase text-slate-900 dark:text-white font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customBrand.trim();
                        if (!clean) return;
                        erpStore.addCustomBrand(clean, currentUser.name, currentUser.role);
                        setBrand(clean);
                        setCustomBrand('');
                        if (catType === 'mobile') {
                          populateProductNameFromBrand(clean, true);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px]"
                    >
                      {t('Save Brand')}
                    </button>
                  </div>
                )}
              </div>

              {/* 2. Product Name (English), Model & Item Code */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('2. Product Name (English) *')}
                  </label>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={prodNameEn}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      lastAutoFilledBrandRef.current = '';
                      setProdNameEn(v);
                      syncLocalNameFromProductAndModel(v, model);
                      if (!codeManuallyEdited) {
                        setProductCode(computeAutoItemCode(v));
                      }
                    }}
                    placeholder={t('Full English product name...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-semibold"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="text-slate-600 dark:text-slate-400 font-semibold">
                      {t('Model')}
                    </label>
                    {catType === 'mobile' && (
                      <div className="flex items-center gap-1">
                        {(['4G', '5G'] as const).map((net) => {
                          const isActive = extractNetworkTag(model) === net;
                          return (
                            <button
                              key={net}
                              type="button"
                              tabIndex={-1}
                              onClick={() => handleToggleModelNetwork(net)}
                              className={`px-1.5 py-0.5 rounded font-mono font-bold text-[10px] border leading-none transition ${
                                isActive
                                  ? 'bg-cyan-600 border-cyan-600 text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-400'
                              }`}
                            >
                              {net}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <input
                    ref={modelInputRef}
                    type="text"
                    value={model}
                    onChange={(e) => {
                      const nextModel = e.target.value.toUpperCase();
                      setModel(nextModel);
                      if (!codeManuallyEdited && (prodNameEn.trim() || nextModel.trim())) {
                        setProductCode(computeAutoItemCode(prodNameEn, { nextModel }));
                      }
                      syncLocalNameFromProductAndModel(prodNameEn, nextModel);
                    }}
                    placeholder="e.g. A35 5G / A15 4G..."
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Item Code')} {isAdmin ? t('(Admin Editable)') : t('(Auto from Name)')}
                  </label>
                  <input
                    type="text"
                    readOnly={!isAdmin}
                    value={productCode}
                    onChange={(e) => {
                      if (!isAdmin) return;
                      setCodeManuallyEdited(true);
                      setProductCode(e.target.value.toUpperCase());
                    }}
                    placeholder={t('Auto-generated from English Name')}
                    className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs uppercase text-slate-900 dark:text-white font-mono ${
                      !isAdmin ? 'opacity-75 cursor-not-allowed' : ''
                    }`}
                  />
                  {isDuplicateItemCodeWarning && (
                    <p className="text-[10px] text-rose-600 font-bold mt-1">
                      {t('Duplicate Item Code — must be unique!')}
                    </p>
                  )}
                </div>
              </div>

              {/* 3. Barcode (6-8 Digit Numeric Auto) DIRECTLY BESIDE Local / Arabic Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-cyan-50/40 dark:bg-slate-950/60 border border-cyan-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-slate-700 dark:text-slate-300 font-bold">
                      {t('3. Barcode (Auto Branch-Unique) *')}
                    </label>
                    <span className="font-mono text-[10px] font-bold text-cyan-700 dark:text-cyan-300 ltr-keep">
                      {catType === 'mobile' && activeRamStorageSpec
                        ? `${t('Label')}: ${activeRamStorageSpec} · `
                        : ''}
                      {t('Auto · Read-Only')} ({erpStore.getOrAssignBranchBarcodePrefix(targetBranchId, false)}xxxxxx)
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    disabled
                    value={barcode}
                    title={t('Auto-generated unique branch barcode (read-only)')}
                    className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                    {t('Local Name')} (
                    {effectiveLocalLang === 'ar'
                      ? t('Arabic')
                      : effectiveLocalLang === 'hi'
                      ? t('Hindi')
                      : t('Nepali')}
                    )
                  </label>
                  <input
                    type="text"
                    dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                    value={prodLocalName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocalManuallyEdited(val.trim().length > 0);
                      setProdLocalName(val);
                    }}
                    placeholder={t('Auto-translates live from English Name...')}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {catType === 'mobile' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-bold">
                        {t('RAM Quick-Select')}
                      </label>
                      <div className="flex flex-wrap gap-1 mb-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRam('');
                            setCustomRam('');
                            if (!codeManuallyEdited && prodNameEn.trim()) {
                              setProductCode(computeAutoItemCode(prodNameEn, { nextRam: '' }));
                            }
                          }}
                          className={`px-2 py-1 rounded-md font-bold text-[10px] border ${
                            ram === ''
                              ? 'bg-slate-700 border-slate-700 text-white'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {t('None')}
                        </button>
                        {['2GB', '3GB', '4GB', '6GB', '8GB', '12GB', '16GB'].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => {
                              setRam(r);
                              if (!codeManuallyEdited && prodNameEn.trim()) {
                                setProductCode(computeAutoItemCode(prodNameEn, { nextRam: r }));
                              }
                            }}
                            className={`px-2 py-1 rounded-md font-mono font-bold text-[10px] border ${
                              ram === r
                                ? 'bg-cyan-600 border-cyan-600 text-white'
                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {r}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setRam('__MANUAL__')}
                          className={`px-2 py-1 rounded-md font-bold text-[10px] border ${
                            ram === '__MANUAL__'
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                          }`}
                        >
                          {t('Manual')}
                        </button>
                      </div>
                      {ram === '__MANUAL__' && (
                        <input
                          type="text"
                          value={customRam}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setCustomRam(nextVal);
                            if (!codeManuallyEdited && prodNameEn.trim()) {
                              setProductCode(computeAutoItemCode(prodNameEn, { nextRam: nextVal }));
                            }
                          }}
                          placeholder={t('Custom RAM (e.g. 16GB)')}
                          className="w-full bg-white dark:bg-slate-900 border border-indigo-400 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                        />
                      )}
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-bold">
                        {t('Storage Quick-Select')}
                      </label>
                      <div className="flex flex-wrap gap-1 mb-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setStorage('');
                            setCustomStorage('');
                            if (!codeManuallyEdited && prodNameEn.trim()) {
                              setProductCode(computeAutoItemCode(prodNameEn, { nextStorage: '' }));
                            }
                          }}
                          className={`px-2 py-1 rounded-md font-bold text-[10px] border ${
                            storage === ''
                              ? 'bg-slate-700 border-slate-700 text-white'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {t('None')}
                        </button>
                        {['32GB', '64GB', '128GB', '256GB', '512GB', '1TB'].map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              setStorage(st);
                              if (!codeManuallyEdited && prodNameEn.trim()) {
                                setProductCode(computeAutoItemCode(prodNameEn, { nextStorage: st }));
                              }
                            }}
                            className={`px-2 py-1 rounded-md font-mono font-bold text-[10px] border ${
                              storage === st
                                ? 'bg-cyan-600 border-cyan-600 text-white'
                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setStorage('__MANUAL__')}
                          className={`px-2 py-1 rounded-md font-bold text-[10px] border ${
                            storage === '__MANUAL__'
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                          }`}
                        >
                          {t('Manual')}
                        </button>
                      </div>
                      {storage === '__MANUAL__' && (
                        <input
                          type="text"
                          value={customStorage}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setCustomStorage(nextVal);
                            if (!codeManuallyEdited && prodNameEn.trim()) {
                              setProductCode(computeAutoItemCode(prodNameEn, { nextStorage: nextVal }));
                            }
                          }}
                          placeholder={t('Custom Storage (e.g. 2TB)')}
                          className="w-full bg-white dark:bg-slate-900 border border-indigo-400 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                        />
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-semibold">
                        {t('IMEI 1 (Optional — Mobile Only)')}
                      </label>
                      <input
                        type="text"
                        value={imei1}
                        onChange={(e) => setImei1(e.target.value)}
                        placeholder={t('Optional 15-digit IMEI')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-cyan-400 dark:border-cyan-500/30 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                      />
                    </div>
                    {mobileColorEnabled ? (
                      <div>
                        <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                          {t('Color')}
                        </label>
                        <select
                          value={color}
                          onChange={(e) => setColor(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                        >
                          <option value="">{t('-- Select Color --')}</option>
                          {managedColors.map((col) => (
                            <option key={col} value={col}>
                              {col}
                            </option>
                          ))}
                          <option value="__CUSTOM__">{t('+ Add New Color / Name')}</option>
                        </select>
                        {color === '__CUSTOM__' && (
                          <div className="flex gap-1.5 mt-1.5">
                            <input
                              type="text"
                              data-enter-custom="true"
                              value={customColor}
                              onChange={(e) => setCustomColor(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const clean = customColor.trim();
                                  if (!clean) return;
                                  erpStore.addMobileColor(clean, currentUser.name, currentUser.role);
                                  setColor(clean);
                                  setCustomColor('');
                                }
                              }}
                              placeholder={t('Enter custom color...')}
                              className="flex-1 bg-slate-50 dark:bg-slate-950 border border-cyan-400 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = customColor.trim();
                                if (!clean) return;
                                erpStore.addMobileColor(clean, currentUser.name, currentUser.role);
                                setColor(clean);
                                setCustomColor('');
                              }}
                              className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[10px]"
                            >
                              {t('Save Color')}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-end">
                        <div className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-semibold">
                          {t('Color Selection Disabled in Admin Settings')}
                        </div>
                      </div>
                    )}
                    <WarrantyField value={warrantyPeriod} onChange={setWarrantyPeriod} disabled={isReadOnly} />
                  </div>
                </div>
              )}

              {/* Pricing & Auto Price Code Generator */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                      {`${t('4. Purchase Rate / Cost Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={isReadOnly}
                      value={Number(purchasePrice) || 0}
                      onChangeValue={(v) => {
                        const nextRate = v > 0 ? v : 0;
                        setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                        setPriceCodeInput(
                          nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                        );
                      }}
                      className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-bold">
                      {t('Price Code (Auto-Generated)')}
                    </label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={priceCodeInput}
                      onChange={(e) => setPriceCodeInput(e.target.value.toUpperCase())}
                      placeholder={t('Auto-fills from Purchase Rate')}
                      className="w-full bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-600 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-800 dark:text-cyan-200 font-mono font-bold uppercase tracking-wider disabled:opacity-60 ltr-keep"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                      {t('5. Selling Rate (QAR — Optional)')} {!allowEditSelling ? `• ${t('Locked')}` : ''}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={!allowEditSelling}
                      value={Number(sellingPrice) || 0}
                      onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                      placeholder={t('Optional (0 allowed)')}
                      className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-bold">
                      {`${t('Barcode Print Price (MRP / Shelf Price)')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      defaultOnBlur={0}
                      emptyWhenZero={true}
                      disabled={!allowEditBarcodePrice}
                      value={Number(mrp) || 0}
                      onChangeValue={(v) => setMrp(v === 0 ? '' : String(v))}
                      placeholder={t('Independent label price (Optional)')}
                      className="w-full bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>

              {/* Meta (No Opening Stock field — stock enters exclusively via Purchase Entry) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Min Stock Alert')}
                  </label>
                  <NumericInput
                    mode="integer"
                    min={0}
                    defaultOnBlur={0}
                    value={Number(minStockAlert) || 0}
                    onChangeValue={(v) => setMinStockAlert(String(v))}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Supplier Name (Optional)')}
                  </label>
                  <input
                    type="text"
                    list="unified-mobile-supplier-options"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder={t('Supplier name...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                  <datalist id="unified-mobile-supplier-options">
                    {supplierOptions.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Description / Specs')}
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t('Product notes / compatibility...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowAdvancedMeta((v) => !v)}
                  className="text-[11px] font-bold text-slate-600 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-cyan-300 underline"
                >
                  {showAdvancedMeta
                    ? t('Hide Advanced Aliases (Historical Barcodes / Names)')
                    : t('+ Advanced Aliases (Historical Barcodes / Names)')}
                </button>
                {showAdvancedMeta && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Historical Barcodes (comma)')}
                      </label>
                      <input
                        type="text"
                        value={histBarcodes}
                        onChange={(e) => setHistBarcodes(e.target.value)}
                        placeholder={t('Old supplier barcodes...')}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 font-mono text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Historical Names (comma)')}
                      </label>
                      <input
                        type="text"
                        value={histNames}
                        onChange={(e) => setHistNames(e.target.value)}
                        placeholder={t('Old item titles...')}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Bottom Action Footer */}
          <div className="flex flex-wrap justify-end gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={requestCloseAddProductModal}
              className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs"
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              disabled={isReadOnly}
              onClick={() => handleSaveProduct(false)}
              className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-black disabled:opacity-50 text-xs"
            >
              {mode === 'purchase' ? t('Save & Add to Purchase') : t('Save Item')}
            </button>
            <button
              type="button"
              disabled={isReadOnly}
              onClick={() => handleSaveProduct(true)}
              className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-cyan-400 dark:border-cyan-500/40 text-cyan-700 dark:text-cyan-300 font-black flex items-center gap-1.5 disabled:opacity-50 text-xs"
            >
              <Printer className="w-3.5 h-3.5" /> {t('Save & Print Label')}
            </button>
          </div>
        </div>
        <CatalogLiveSidePreview
          analysis={duplicateAnalysis}
          branchName={erpStore.getBranchName(targetBranchId)}
          categoryType={activeCatalogCategory}
        />
        </div>
      </div>

      <QuickUnifiedBarcodeModal
        item={printLabelItem}
        onClose={() => {
          setPrintLabelItem(null);
          if (pendingCloseAfterPrint) {
            setPendingCloseAfterPrint(false);
            onClose();
          }
        }}
        canViewPricePoints={canViewPricePoints}
        currentUser={currentUser}
      />
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
