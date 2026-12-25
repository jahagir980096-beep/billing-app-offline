import React, { useEffect, useMemo, useState } from 'react';
import {
  User,
  Phone,
  Code2,
  Building2,
  Save,
  CheckCircle2,
  ExternalLink,
  MessageSquare,
  Sparkles,
  Layers,
  Smartphone,
  Watch,
  Wrench,
  DollarSign,
  Mail,
  ArrowLeft,
  Upload,
  HelpCircle,
  BookOpen,
  RefreshCw,
  AlertCircle,
  Shield,
  Truck,
  UserCheck,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { auth } from '../firebase';
import { EmployeeUser } from '../types/erp';
import { isAdminRole, isSuperAdmin } from '../services/security';
import { resolveUserBranchScope } from '../services/supervisorDriverStoreService';
import { useLanguage } from '../i18n/LanguageContext';
import { compressShopLogoFile } from '../utils/shopLogoUpload';
import { CountryCodeSelect, PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE, OWNER_DEFAULT_PHONE, formatKnownOwnerPhone } from '../utils/phoneCountryCode';
import { useDesktopUpdater } from '../services/appUpdateService';
import { SoftwareBrandLogo, OFFICIAL_SOFTWARE_NAME, OFFICIAL_SOFTWARE_AUTHOR } from './SoftwareBrandLogo';

interface AboutMeViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
  activeBranchId?: string | null;
  portalContext?: 'admin' | 'supervisor' | 'driver' | 'branch';
}

type VersionBumpType = 'patch' | 'minor' | 'major';

const AUTO_BUMP_PREF_KEY = 'my_erp_auto_version_bump_pref_v1';

function isGenericShopPlaceholder(val?: string | null): boolean {
  const clean = String(val || '').trim().toLowerCase();
  return !clean || clean === 'my erp shop' || clean === 'my shop erp' || clean === 'shop erp';
}

function isDummyDefaultAddress(val?: string | null): boolean {
  const clean = String(val || '').trim().toLowerCase();
  return clean === 'al sadd street, doha, state of qatar';
}

function computeNextSemver(rawVersion: string, bump: VersionBumpType): string {
  const m = String(rawVersion || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return rawVersion;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export const AboutMeView: React.FC<AboutMeViewProps> = ({
  currentUser,
  onBack,
  activeBranchId: propActiveBranchId,
  portalContext,
}) => {
  const { t, language, dir, isRtl } = useLanguage();
  const updater = useDesktopUpdater();
  const isOwner = isSuperAdmin(currentUser.role);
  const isAdminAccount = isAdminRole(currentUser.role);

  const portalKind: 'admin' | 'supervisor' | 'driver' | 'branch' =
    portalContext ||
    (isAdminAccount
      ? 'admin'
      : currentUser.role === 'supervisor'
        ? 'supervisor'
        : currentUser.role === 'driver'
          ? 'driver'
          : 'branch');

  const [storeRev, setStoreRev] = useState(0);
  useEffect(() => {
    const unsub = erpStore.subscribe(() => setStoreRev((rev) => rev + 1));
    return unsub;
  }, []);

  const activeBranches = useMemo(
    () => erpStore.branches.filter((b) => !b.isDeleted),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [storeRev]
  );

  const branchScope = useMemo(
    () => resolveUserBranchScope(currentUser, activeBranches),
    [currentUser, activeBranches]
  );

  const allowedBranches = useMemo(() => {
    if (isOwner || isAdminAccount || branchScope.mode === 'all') {
      return activeBranches;
    }
    const allowedSet = new Set(branchScope.allowedBranchIds);
    return activeBranches.filter((b) => allowedSet.has(b.id));
  }, [activeBranches, branchScope, isOwner, isAdminAccount]);

  const resolvePreferredBranchId = (): string => {
    // Single-branch locked staff always see strictly their assigned branch
    const lockedId = erpStore.getLockedBranchIdForUser(currentUser);
    if (lockedId && allowedBranches.some((b) => b.id === lockedId)) {
      return lockedId;
    }
    if (allowedBranches.length === 1) {
      return allowedBranches[0].id;
    }
    // Explicit branch passed from Supervisor / Driver / Admin portal
    if (propActiveBranchId !== undefined) {
      if (!propActiveBranchId || propActiveBranchId === 'ALL') {
        return '';
      }
      if (allowedBranches.some((b) => b.id === propActiveBranchId)) {
        return propActiveBranchId;
      }
      return '';
    }
    const openedId = erpStore.openedBranchId;
    if (openedId) {
      if (openedId === 'ALL') return '';
      if (allowedBranches.some((b) => b.id === openedId)) {
        return openedId;
      }
      return '';
    }
    const activeId = erpStore.activeBranchId;
    if (activeId && activeId !== 'ALL' && allowedBranches.some((b) => b.id === activeId)) {
      return activeId;
    }
    // NEVER silently default to allowedBranches[0] (e.g. Blue Max) when user has multiple/all branches
    return '';
  };

  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => resolvePreferredBranchId());

  const openedBranchId = erpStore.openedBranchId;
  const activeBranchId = erpStore.activeBranchId;

  useEffect(() => {
    const lockedId = erpStore.getLockedBranchIdForUser(currentUser);
    if (lockedId && allowedBranches.some((b) => b.id === lockedId)) {
      if (selectedBranchId !== lockedId) setSelectedBranchId(lockedId);
      return;
    }
    if (allowedBranches.length === 1) {
      const onlyId = allowedBranches[0].id;
      if (selectedBranchId !== onlyId) setSelectedBranchId(onlyId);
      return;
    }
    if (propActiveBranchId !== undefined) {
      const next =
        propActiveBranchId && propActiveBranchId !== 'ALL' && allowedBranches.some((b) => b.id === propActiveBranchId)
          ? propActiveBranchId
          : '';
      if (selectedBranchId !== next) setSelectedBranchId(next);
      return;
    }
    if (openedBranchId) {
      const next =
        openedBranchId !== 'ALL' && allowedBranches.some((b) => b.id === openedBranchId) ? openedBranchId : '';
      if (selectedBranchId !== next) setSelectedBranchId(next);
      return;
    }
    if (selectedBranchId && allowedBranches.some((b) => b.id === selectedBranchId)) {
      return;
    }
    const nextId = resolvePreferredBranchId();
    if (nextId !== selectedBranchId) setSelectedBranchId(nextId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propActiveBranchId, openedBranchId, activeBranchId, currentUser, allowedBranches]);

  const targetBranch = useMemo(
    () => (selectedBranchId ? allowedBranches.find((b) => b.id === selectedBranchId) || null : null),
    [allowedBranches, selectedBranchId]
  );

  const isMultiBranchOverview = !targetBranch && allowedBranches.length > 1;

  const [shopNameEn, setShopNameEn] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [addressEn, setAddressEn] = useState('');
  const [defaultWhatsappCountryCode, setDefaultWhatsappCountryCode] = useState(
    erpStore.settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE
  );
  const [activeHelpTopic, setActiveHelpTopic] = useState<string>('post_sale');
  const [helpSearch, setHelpSearch] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Automatic Version Change Option (Super Admin)
  const [showVersionEditor, setShowVersionEditor] = useState(false);
  const [bumpType, setBumpType] = useState<VersionBumpType>(() => {
    try {
      const saved = localStorage.getItem(AUTO_BUMP_PREF_KEY);
      if (saved === 'patch' || saved === 'minor' || saved === 'major') return saved;
    } catch {
      // ignore storage errors
    }
    return 'patch';
  });
  const [autoBumpEnabled, setAutoBumpEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`${AUTO_BUMP_PREF_KEY}_enabled`) !== 'false';
    } catch {
      return true;
    }
  });
  const [versionNotes, setVersionNotes] = useState('');
  const [versionBusy, setVersionBusy] = useState(false);
  const [versionMsg, setVersionMsg] = useState('');
  const [versionErr, setVersionErr] = useState('');
  const [liveVersionOverride, setLiveVersionOverride] = useState<{
    version: string;
    buildNumber: string;
    releaseDate: string;
    releaseNotes: string;
  } | null>(null);

  // Sync Shop Information form strictly from the active/selected branch (or non-dummy global settings if no branch exists)
  const settingsShopName = erpStore.settings.shopNameEn;
  const settingsPhone = erpStore.settings.phone;
  const settingsEmail = erpStore.settings.email;
  const settingsAddress = erpStore.settings.addressEn;
  const settingsLogoUrl = erpStore.settings.logoUrl;
  const settingsCountryCode = erpStore.settings.defaultWhatsappCountryCode;

  useEffect(() => {
    if (targetBranch) {
      const branchShopName = (targetBranch.shopName || '').trim();
      const branchName = (targetBranch.name || '').trim();
      setShopNameEn(branchShopName || branchName);
      setPhone(formatKnownOwnerPhone(targetBranch.phone || (isOwner ? settingsPhone : '') || ''));
      setEmail((targetBranch.email || (isOwner ? settingsEmail : '') || '').trim());
      setAddressEn((targetBranch.address || '').trim());
      setLogoUrl((targetBranch.logoUrl || '').trim());
    } else if (isMultiBranchOverview) {
      setShopNameEn('');
      setPhone('');
      setEmail('');
      setAddressEn('');
      setLogoUrl('');
    } else {
      const globalShopName = (settingsShopName || '').trim();
      const globalAddress = (settingsAddress || '').trim();
      setShopNameEn(isGenericShopPlaceholder(globalShopName) ? '' : globalShopName);
      setPhone(formatKnownOwnerPhone(settingsPhone || ''));
      setEmail((settingsEmail || '').trim());
      setAddressEn(isDummyDefaultAddress(globalAddress) ? '' : globalAddress);
      setLogoUrl((settingsLogoUrl || '').trim());
    }
    setDefaultWhatsappCountryCode(settingsCountryCode || DEFAULT_PHONE_COUNTRY_CODE);
  }, [
    targetBranch?.id,
    targetBranch?.shopName,
    targetBranch?.name,
    targetBranch?.phone,
    targetBranch?.email,
    targetBranch?.address,
    targetBranch?.logoUrl,
    isMultiBranchOverview,
    isOwner,
    settingsShopName,
    settingsPhone,
    settingsEmail,
    settingsAddress,
    settingsLogoUrl,
    settingsCountryCode,
  ]);

  const displayedVersion = liveVersionOverride?.version || updater.currentVersion;
  const displayedBuildNumber = liveVersionOverride?.buildNumber || updater.buildNumber;
  const displayedReleaseDate = liveVersionOverride?.releaseDate || updater.installedReleaseDate;
  const displayedReleaseNotes = liveVersionOverride?.releaseNotes || updater.installedReleaseNotes;
  const nextVersionPreview = computeNextSemver(displayedVersion, bumpType);

  const handleToggleAutoBump = (checked: boolean) => {
    setAutoBumpEnabled(checked);
    try {
      localStorage.setItem(`${AUTO_BUMP_PREF_KEY}_enabled`, String(checked));
    } catch {
      // ignore storage errors
    }
  };

  const handleBumpTypeChange = (next: VersionBumpType) => {
    setBumpType(next);
    try {
      localStorage.setItem(AUTO_BUMP_PREF_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const handleAutoBumpVersion = async () => {
    if (!isOwner || versionBusy) return;
    setVersionBusy(true);
    setVersionMsg('');
    setVersionErr('');
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-erp-role': currentUser.role,
      };
      try {
        const token = await auth.currentUser?.getIdToken?.();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // Offline or unauthenticated Firebase session
      }
      const resp = await fetch('/api/version/bump', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          bump: bumpType,
          releaseNotes: versionNotes.trim(),
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        const fallbackHint =
          resp.status === 404 || data?.readOnly
            ? 'Run GitHub Actions Release with bump="patch" or npm run release:patch to auto-update version files.'
            : '';
        setVersionErr(
          [data?.error || `Version update failed (HTTP ${resp.status}).`, fallbackHint]
            .filter(Boolean)
            .join(' ')
        );
        return;
      }
      setLiveVersionOverride({
        version: data.version,
        buildNumber: data.buildNumber,
        releaseDate: data.releaseDate,
        releaseNotes: data.releaseNotes,
      });
      setVersionNotes('');
      setVersionMsg(`Version updated automatically: v${data.previousVersion} → v${data.version} (Build ${data.buildNumber})`);
    } catch (err) {
      setVersionErr(
        err instanceof Error
          ? `${err.message} (Use GitHub Release bump="patch" or npm run release:patch if running on static hosting.)`
          : 'Could not reach version update server.'
      );
    } finally {
      setVersionBusy(false);
    }
  };

  const handleSaveShopInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || isSaving) return;
    setSaveError('');
    setSaveSuccess(false);
    setSaveMessage('');
    setIsSaving(true);
    try {
      const cleanShopName = shopNameEn.trim();
      const cleanPhone = phone.trim();
      const cleanEmail = email.trim();
      const cleanAddress = addressEn.trim();
      const cleanLogoUrl = logoUrl.trim();

      if (targetBranch) {
        await erpStore.updateBranch(
          targetBranch.id,
          {
            shopName: cleanShopName,
            phone: cleanPhone,
            email: cleanEmail,
            address: cleanAddress,
            logoUrl: cleanLogoUrl,
          },
          currentUser.name,
          currentUser.role
        );
        if (defaultWhatsappCountryCode !== (erpStore.settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE)) {
          erpStore.updateSettings(
            { defaultWhatsappCountryCode },
            currentUser.name,
            currentUser.role
          );
        }
        setSaveMessage(`${cleanShopName || targetBranch.name} (${targetBranch.branchCode})`);
      } else {
        erpStore.updateSettings(
          {
            shopNameEn: cleanShopName,
            phone: cleanPhone,
            email: cleanEmail,
            addressEn: cleanAddress,
            defaultWhatsappCountryCode,
            logoUrl: cleanLogoUrl,
          },
          currentUser.name,
          currentUser.role
        );
        setSaveMessage(cleanShopName || t('Shop Information'));
      }

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3500);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save shop information.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div dir={dir} className="space-y-6">
      {onBack && (
        <div className="flex items-center">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700 shadow-sm transition"
          >
            <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back to Dashboard')}
          </button>
        </div>
      )}
      {/* Hero Profile Banner — Role/Portal & Branch Scoped Identity + Official MY ERP SHOP Branding */}
      {(() => {
        const accountRoleLabel =
          portalKind === 'admin'
            ? currentUser.role === 'super_admin' || currentUser.role === 'owner'
              ? t('Super Admin')
              : t('Branch Admin')
            : portalKind === 'supervisor'
              ? t('Supervisor Account')
              : portalKind === 'driver'
                ? t('Driver Portal')
                : currentUser.role.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());

        const accountBadgeLabel =
          portalKind === 'admin'
            ? t('About Admin')
            : portalKind === 'supervisor'
              ? t('About Supervisor')
              : portalKind === 'driver'
                ? t('About Driver Portal')
                : t('About Branch Account');

        const activeBranchDisplay = targetBranch
          ? `${targetBranch.shopName || targetBranch.name}${targetBranch.branchCode ? ` (${targetBranch.branchCode})` : ''}`
          : branchScope.mode === 'all' || isAdminAccount
            ? `${t('All Branches')} (${allowedBranches.length})`
            : allowedBranches.length > 0
              ? `${t('Assigned Branches')} (${allowedBranches.length})`
              : t('Not Assigned');

        const accountSummaryText =
          portalKind === 'admin'
            ? t('Admin authority for branch management, accounts, approvals, and software configuration.')
            : portalKind === 'supervisor'
              ? t('Supervisor portal for cash closing review, store monitoring, and authorized branch operations.')
              : portalKind === 'driver'
                ? t('Driver portal for assigned branch cash collections, deliveries, and voucher tracking.')
                : t('Dedicated branch account with strict isolation to your assigned branch records.');

        const AccountIcon =
          portalKind === 'admin' ? Shield : portalKind === 'driver' ? Truck : portalKind === 'supervisor' ? UserCheck : User;

        return (
          <>
            <div className="p-6 sm:p-8 bg-gradient-to-br from-white via-slate-50 to-cyan-50 dark:from-slate-900 dark:via-slate-900 dark:to-cyan-950/40 rounded-3xl border border-cyan-200 dark:border-cyan-500/30 shadow-sm dark:shadow-2xl">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex flex-col sm:flex-row items-center sm:items-center gap-5 text-center sm:text-left">
                  <div className="p-1.5 rounded-[28px] bg-gradient-to-tr from-pink-400/40 via-fuchsia-500/30 to-cyan-400/40 shadow-xl shadow-pink-500/20 shrink-0">
                    <SoftwareBrandLogo
                      size="xl"
                      alt="MY ERP SHOP Official Software Logo"
                      className="bg-white ring-2 ring-white/80 dark:ring-slate-800"
                    />
                  </div>
                  <div>
                    <div
                      data-testid="about-account-badge"
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-500/30 text-[11px] font-medium mb-1.5"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{accountBadgeLabel}</span>
                    </div>
                    <div className="flex flex-wrap items-baseline justify-center sm:justify-start gap-2.5">
                      <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                        {targetBranch
                          ? targetBranch.shopName || targetBranch.name
                          : portalKind === 'admin'
                            ? `${currentUser.name || accountRoleLabel}`
                            : portalKind === 'supervisor'
                              ? `${currentUser.name || t('Supervisor')}`
                              : portalKind === 'driver'
                                ? `${currentUser.name || t('Driver')}`
                                : OFFICIAL_SOFTWARE_NAME}
                      </h1>
                      <span className="text-sm sm:text-base font-bold text-cyan-700 dark:text-cyan-400">
                        {targetBranch?.branchCode ? `(${targetBranch.branchCode})` : accountRoleLabel}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      {OFFICIAL_SOFTWARE_NAME} · {accountRoleLabel} · {t('Branch')}:{' '}
                      <strong className="font-semibold text-slate-900 dark:text-white">{activeBranchDisplay}</strong>
                    </p>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 mt-2 text-xs">
                      <span className="font-mono text-cyan-700 dark:text-cyan-400 font-semibold" dir="ltr">
                        {targetBranch?.phone || currentUser.phone || OWNER_DEFAULT_PHONE}
                      </span>
                      <span className="font-mono text-slate-600 dark:text-slate-300 flex items-center gap-1" dir="ltr">
                        <Mail className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                        {targetBranch?.email || currentUser.email || (isOwner ? 'jahagir8525@gmail.com' : currentUser.username)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a href={`tel:${OWNER_DEFAULT_PHONE}`} className="flex items-center gap-2 px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-cyan-700 dark:text-cyan-300 font-medium text-xs rounded-xl border border-slate-300 dark:border-slate-700 transition shadow-sm">
                    <Phone className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                    <span>{t('Support')} <span className="font-mono" dir="ltr">{OWNER_DEFAULT_PHONE}</span></span>
                  </a>
                  <a href="https://wa.me/9779800961009" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs rounded-xl shadow transition">
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{t('WhatsApp')} (<span dir="ltr">{OWNER_DEFAULT_PHONE}</span>)</span>
                    <ExternalLink className="w-3 h-3 opacity-80" />
                  </a>
                </div>
              </div>
            </div>

            {/* Info Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div
                data-testid="about-account-card"
                className="p-4 bg-white dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-1.5 shadow-sm"
              >
                <div className="w-9 h-9 rounded-xl bg-cyan-100 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-400 flex items-center justify-center">
                  <AccountIcon className="w-4 h-4" />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                  {accountBadgeLabel}
                </span>
                <div className="text-base font-bold text-slate-900 dark:text-white">
                  {currentUser.name || accountRoleLabel}
                </div>
                <div className="text-[11px] font-mono text-cyan-700 dark:text-cyan-300">
                  {accountRoleLabel}
                  {currentUser.username ? ` · @${currentUser.username}` : ''}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">{accountSummaryText}</p>
              </div>

        <div className="p-4 bg-white dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-1.5 shadow-sm">
          <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
            <Phone className="w-4 h-4" />
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
            {t('Software Developer & Support')}
          </span>
          <div className="text-sm font-bold text-slate-900 dark:text-white">{OFFICIAL_SOFTWARE_AUTHOR} · Jahagir</div>
          <div className="text-sm font-mono font-bold text-emerald-700 dark:text-emerald-400" dir="ltr">{OWNER_DEFAULT_PHONE}</div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300" dir="ltr">jahagir8525@gmail.com</div>
        </div>

        <div className="p-4 bg-white dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-1.5 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-400 flex items-center justify-center shrink-0">
              <Code2 className="w-4 h-4" />
            </div>
            {isOwner && (
              <button
                type="button"
                data-testid="toggle-auto-version-panel"
                onClick={() => {
                  setShowVersionEditor((prev) => !prev);
                  setVersionErr('');
                  setVersionMsg('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-500/15 hover:bg-purple-100 dark:hover:bg-purple-500/25 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-500/30 text-[10px] font-bold transition"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{showVersionEditor ? t('Close') : 'Auto Version'}</span>
              </button>
            )}
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t('Application & Software Version')}</span>
          <div className="flex flex-wrap items-baseline gap-2" dir="ltr">
            <span className="text-base font-bold text-purple-700 dark:text-purple-300">MY ERP SHOP</span>
            <span
              data-testid="about-software-version"
              className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-200 border border-purple-200 dark:border-purple-500/30"
            >
              v{displayedVersion}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 space-y-0.5" dir="ltr">
            <div data-testid="about-software-build">
              Build: <strong className="text-slate-800 dark:text-slate-100">{displayedBuildNumber}</strong>
              {displayedReleaseDate ? ` · ${displayedReleaseDate}` : ''}
            </div>
            {updater.lastUpdateDate && (
              <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                Last Updated: {new Date(updater.lastUpdateDate).toLocaleString()}
                {updater.lastUpdateMethod ? ` (${updater.lastUpdateMethod})` : ''}
              </div>
            )}
          </div>
          {displayedReleaseNotes && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
              {displayedReleaseNotes}
            </p>
          )}

          {isOwner && showVersionEditor && (
            <div
              data-testid="auto-version-panel"
              className="mt-2 pt-2.5 border-t border-purple-200/70 dark:border-purple-500/25 space-y-2 text-[11px]"
              dir="ltr"
            >
              <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoBumpEnabled}
                  onChange={(e) => handleToggleAutoBump(e.target.checked)}
                  className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                />
                <span>Auto-bump on release (v{displayedVersion} → v{nextVersionPreview})</span>
              </label>
              <div className="grid grid-cols-3 gap-1">
                {(['patch', 'minor', 'major'] as VersionBumpType[]).map((kind) => {
                  const active = bumpType === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => handleBumpTypeChange(kind)}
                      className={`px-1.5 py-1 rounded-lg border text-[10px] font-bold transition ${
                        active
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-purple-50 dark:hover:bg-purple-950/40'
                      }`}
                    >
                      {kind.toUpperCase()} ({computeNextSemver(displayedVersion, kind)})
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={versionNotes}
                onChange={(e) => setVersionNotes(e.target.value)}
                placeholder="Release notes (optional)"
                maxLength={400}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-900 dark:text-white"
              />
              <button
                type="button"
                data-testid="auto-version-bump-btn"
                disabled={versionBusy}
                onClick={() => void handleAutoBumpVersion()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-60 text-white font-bold text-[11px] transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${versionBusy ? 'animate-spin' : ''}`} />
                <span>
                  {versionBusy
                    ? 'Updating...'
                    : `Auto Change: v${displayedVersion} → v${nextVersionPreview}`}
                </span>
              </button>
              {versionMsg && (
                <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-600/50 text-emerald-800 dark:text-emerald-200 text-[10px] font-semibold">
                  {versionMsg}
                </div>
              )}
              {versionErr && (
                <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-600/50 text-amber-800 dark:text-amber-200 text-[10px] font-semibold flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{versionErr}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
          </>
        );
      })()}

      {/* Shop / Branch Profile Section */}
      <div className="p-6 bg-white dark:bg-slate-800/50 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-700 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-100 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-400 flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-base">
                {targetBranch
                  ? `${t('Branch Information')}: ${targetBranch.shopName || targetBranch.name}`
                  : isMultiBranchOverview
                    ? portalKind === 'admin'
                      ? t('All Branches Overview')
                      : portalKind === 'supervisor'
                        ? t('Supervisor Authorized Branches')
                        : t('Driver Assigned Branches')
                    : t('Shop Information & Logo Branding')}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {targetBranch
                  ? `${t('Branch')}: ${targetBranch.shopName || targetBranch.name}${targetBranch.branchCode ? ` (${targetBranch.branchCode})` : ''}`
                  : isMultiBranchOverview
                    ? t('Select a specific branch below to view only that branch details.')
                    : t('Super Admin (Jahagir) can update store branding, printed receipt headers, and logo URL.')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {allowedBranches.length > 1 && (
              <select
                data-testid="about-branch-selector"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white"
              >
                <option value="">{t('All Authorized Branches Summary')}</option>
                {allowedBranches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.shopName || br.name} ({br.branchCode})
                  </option>
                ))}
              </select>
            )}
            {!isOwner && (
              <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-600/50 text-amber-800 dark:text-amber-300 text-xs font-semibold">
                {t('Editable by Super Admin Only')}
              </div>
            )}
          </div>
        </div>

        {saveSuccess && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-500 text-emerald-800 dark:text-emerald-200 text-xs font-bold rounded-2xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>
              {t('Shop profile & branding updated successfully!')}
              {saveMessage ? ` — ${saveMessage}` : ''}
            </span>
          </div>
        )}

        {saveError && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/80 border border-rose-300 dark:border-rose-500 text-rose-800 dark:text-rose-200 text-xs font-bold rounded-2xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>{saveError}</span>
          </div>
        )}

        {isMultiBranchOverview ? (
          <div data-testid="about-multi-branch-summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {allowedBranches.map((br) => (
              <button
                key={br.id}
                type="button"
                onClick={() => setSelectedBranchId(br.id)}
                className="text-left p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 hover:bg-cyan-50 dark:hover:bg-cyan-950/30 border border-slate-200 dark:border-slate-700 hover:border-cyan-400 transition space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white truncate">{br.shopName || br.name}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 shrink-0">
                    {br.branchCode}
                  </span>
                </div>
                {br.address && <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{br.address}</div>}
                {br.phone && <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400" dir="ltr">{br.phone}</div>}
              </button>
            ))}
          </div>
        ) : (
        <form onSubmit={(e) => void handleSaveShopInfo(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Shop Name (English)')}</label>
              <input
                type="text"
                data-testid="about-shop-name-input"
                value={shopNameEn}
                onChange={(e) => setShopNameEn(e.target.value)}
                disabled={!isOwner}
                placeholder={t('Enter branch shop name')}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2.5 text-base md:text-xs text-slate-900 dark:text-white font-bold disabled:opacity-60"
                required
              />
            </div>

            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Country Code')}</label>
              <CountryCodeSelect
                value={defaultWhatsappCountryCode}
                onChange={setDefaultWhatsappCountryCode}
                disabled={!isOwner}
                className="py-2.5 bg-slate-50 dark:bg-slate-900"
              />
            </div>

            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Contact Number')}</label>
              <PhoneNumberInput
                value={phone}
                onChange={setPhone}
                defaultCountryCode={defaultWhatsappCountryCode}
                disabled={!isOwner}
                required
                placeholder="9800961009"
                ariaLabel={t('Contact Number')}
              />
            </div>

            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Owner / Shop Email')}</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!isOwner} dir="ltr" className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2.5 text-base md:text-xs text-slate-900 dark:text-white disabled:opacity-60" />
            </div>

            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Address (English)')}</label>
              <input
                type="text"
                data-testid="about-shop-address-input"
                value={addressEn}
                onChange={(e) => setAddressEn(e.target.value)}
                disabled={!isOwner}
                placeholder={t('Enter branch address')}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2.5 text-base md:text-xs text-slate-900 dark:text-white disabled:opacity-60"
              />
            </div>

            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Company / Shop Logo (Bills & Invoices — Separate from Software Logo)')}</label>
              <div className="flex items-center gap-2">
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt="Company Logo Preview"
                    className="w-10 h-10 rounded-lg object-contain border border-slate-300 dark:border-slate-700 bg-white p-0.5 shrink-0"
                  />
                )}
                <input type="url" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} disabled={!isOwner} placeholder="https://example.com/logo.png" dir="ltr" className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2.5 text-base md:text-xs text-slate-900 dark:text-white font-mono disabled:opacity-60" />
                {isOwner && (
                  <label className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" /> {t('Upload')}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const compact = await compressShopLogoFile(file);
                          setLogoUrl(compact);
                        } catch {
                          // ignore invalid image
                        }
                      }}
                    />
                  </label>
                )}
              </div>
            </div>
          </div>

          {isOwner && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={isSaving}
                className="flex items-center gap-2 px-6 py-2.5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-lg transition"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? t('Saving...') : t('Save Shop Information')}</span>
              </button>
            </div>
          )}
        </form>
        )}
      </div>

      {/* Department Architecture */}
      <div className="p-6 bg-white dark:bg-slate-800/40 rounded-3xl border border-slate-200 dark:border-slate-700/60 space-y-4 shadow-sm">
        <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
          <Layers className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          {t('Enterprise Department & Control Structure')}
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 bg-slate-50 dark:bg-slate-900/80 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-2 text-cyan-700 dark:text-cyan-400 font-bold"><Smartphone className="w-4 h-4" /><span>{t('Mobile Department')}</span></div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">{t('Strict IMEI 1 tracking, anti-duplicate stock lock, barcode/cost cipher, and RMA warranty.')}</p>
          </div>
          <div className="p-3.5 bg-slate-50 dark:bg-slate-900/80 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold"><Watch className="w-4 h-4" /><span>{t('Watch Department')}</span></div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">{t('Serial & barcode driven watch inventory, isolated ledger, and department sales toggles.')}</p>
          </div>
          <div className="p-3.5 bg-slate-50 dark:bg-slate-900/80 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold"><Wrench className="w-4 h-4" /><span>{t('Mobile Service Lab')}</span></div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">{t('Official job sheets with 7-item checklists, auto parts deduction, and warranty tracking.')}</p>
          </div>
          <div className="p-3.5 bg-slate-50 dark:bg-slate-900/80 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold"><DollarSign className="w-4 h-4" /><span>{t('Daily Cash & Security')}</span></div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">{t('Driver collection reconciliation, Admin Password approvals, and Supervisor read-only lock.')}</p>
          </div>
        </div>
      </div>

      {/* COMPLETE APP FEATURES & INTERACTIVE HELP / TRAINING GUIDE */}
      {(() => {
        type HelpTopic = {
          id: string;
          title: string;
          summary: string;
          steps: string[];
        };
        type LocalizedHelpGuide = {
          heading: string;
          subtitle: string;
          searchPlaceholder: string;
          topics: HelpTopic[];
        };

        const HELP_BY_LANG: Record<'en' | 'ar' | 'hi' | 'ne', LocalizedHelpGuide> = {
          en: {
            heading: 'HELP & Learning Center — MY ERP SHOP Guide',
            subtitle: 'Select a topic below or search to understand any module or feature.',
            searchPlaceholder: 'Search help topic (e.g. ATM, Watch, Print, Return)...',
            topics: [
              {
                id: 'post_sale',
                title: '1. POST SALE (Billing, Barcode & WhatsApp Bill)',
                summary: 'Fast billing for Mobiles, Watches, Accessories & Repairing with Cash, Card (ATM), Split & Credit payments.',
                steps: [
                  'Open POST SALE → scan Barcode / IMEI or search by item name to add products.',
                  'Choose Payment: CASH, CARD (ATM), SPLIT, or CREDIT. For card payments, ATM fee deduction is automatically adjusted in Net Sale.',
                  'Click Save / Print → when the invoice opens, tap the green "WhatsApp Bill" button to send the bill directly to the customer.',
                  'New bills always appear at the top of Bill History and Reports.',
                ],
              },
              {
                id: 'purchase_expense',
                title: '2. Purchase Entry, Purchase Return & EXPENSE PRODUCT',
                summary: 'Buy stock from suppliers, maintain Watch/Mobile/Accessory inventory separately, and keep shop consumables (bags, price rolls) isolated.',
                steps: [
                  'Select a Supplier in Purchase → add items → click Save & Post. Watches are automatically added to Watch Stock with a single barcode.',
                  'For shop consumables (plastic bags, price rolls, packaging), click "EXPENSE" to add them under EXPENSE PRODUCT — kept separate from normal sales stock.',
                  'When used, click "EXPENSE OUT" to deduct stock and record the expense. If entered by mistake, "Cancel & Restore" restores the stock.',
                  'Recording a Purchase Return immediately reduces stock and deducts the exact amount from the supplier payable balance.',
                ],
              },
              {
                id: 'cash_closing_atm',
                title: '3. Daily Cash Closing, ATM Card Close & ATM Cash Receive',
                summary: 'Complete shift/daily cash closing per branch, ATM Card Cash Close, and inter-branch ATM Cash Receive accounting.',
                steps: [
                  'Daily Cash Closing displays Cash Sale, Card (Net), Cash Return, Expenses, and Expected Cash for the day.',
                  'ATM CARD CASH CLOSE: When ATM funds arrive at the shop, deduct the amount from ATM Balance and add it to that branch Cash Drawer (never double-counted in Cash Closing or Profit).',
                  'ATM CARD CASH RECEIVE: When Branch A hands ATM cash to Branch B, enter the Bill Number and Amount — Sending Branch Cash decreases / ATM increases, and Receiving Branch ATM decreases / Cash increases.',
                  'Both Supervisor and Super Admin can approve Daily Cash Closings for their branches.',
                ],
              },
              {
                id: 'staff_branch',
                title: '4. Staff Creation, Roles & Multi-Branch Isolation',
                summary: 'Strict multi-branch isolation for Super Admin, Branch Admin, Supervisor, Salesman, and Driver roles.',
                steps: [
                  'When creating staff in Staff Management, enter Name, Username, Password, Role, and Permissions.',
                  'After creating staff, go to Branch Management → "Staff Branch Assignment" to assign branches.',
                  'Salesmen are assigned to 1 branch; Supervisors and Drivers can be granted "ALL BRANCH" or specific branches.',
                  'Salesmen have direct access to Warranty Collection, Warranty Diary, and Warranty Paper Creator.',
                ],
              },
              {
                id: 'reports_print',
                title: '5. Reports, Arial Thermal Print, Darkness & Backup',
                summary: '35+ Financial & Stock Reports, unified Arial print font, Print Darkness (1–5), offline-first Auto Backup & restore.',
                steps: [
                  'Opening Reports launches the full-screen "Sales & Profit Report". Item-Wise view displays Payment (CASH/CARD), ATM Gross, and Net Sale.',
                  'All prints (Invoice, Cash Close, Shop Money Excess, Warranty, Job Sheet, ATM Slip, Barcode) use the unified Arial font. Adjust Print Darkness (1–5) for lighter or darker output.',
                  'Printer settings auto-save immediately on change (Epson TM-U220, Zebra GC420t, 58/76/80mm).',
                  'Shortcuts: F2 (POS Sale), F3 (Purchase), F5 (Refresh), F7 (Stock), F8 (Reports), F9 (Cash Closing), F11 (Cost Hide/Show), Alt+B (Back).',
                ],
              },
            ],
          },
          hi: {
            heading: 'हेल्प और लर्निंग सेंटर — MY ERP SHOP गाइड',
            subtitle: 'किसी भी मॉड्यूल या फीचर को समझने के लिए नीचे विषय चुनें या खोजें।',
            searchPlaceholder: 'सहायता विषय खोजें (जैसे ATM, घड़ी, प्रिंट, रिटर्न)...',
            topics: [
              {
                id: 'post_sale',
                title: '1. पोस्ट सेल (बिलिंग, बारकोड और व्हाट्सएप बिल)',
                summary: 'मोबाइल, घड़ी, एक्सेसरीज़ और रिपेयरिंग के लिए कैश, कार्ड (ATM), स्प्लिट और उधार भुगतान के साथ तेज़ बिलिंग।',
                steps: [
                  'पोस्ट सेल खोलें → बारकोड / IMEI स्कैन करें या आइटम का नाम लिखकर जोड़ें।',
                  'भुगतान चुनें: कैश, कार्ड (ATM), स्प्लिट या क्रेडिट। कार्ड भुगतान में ATM शुल्क अपने आप नेट सेल में समायोजित हो जाता है।',
                  'सेव / प्रिंट दबाएँ → बिल खुलते ही हरा "WhatsApp Bill" बटन दबाकर ग्राहक के नंबर पर सीधे बिल भेज सकते हैं।',
                  'नया बिल हमेशा बिल हिस्ट्री और रिपोर्ट्स में सबसे ऊपर दिखता है।',
                ],
              },
              {
                id: 'purchase_expense',
                title: '2. परचेज़ एंट्री, परचेज़ रिटर्न और एक्सपेंस प्रोडक्ट',
                summary: 'सप्लायर से स्टॉक खरीदें, घड़ी/मोबाइल/एक्सेसरीज़ अलग-अलग रखें और दुकान के खर्च का सामान (बैग, प्राइस रोल) अलग रखें।',
                steps: [
                  'परचेज़ में सप्लायर चुनें → आइटम जोड़ें → सेव और पोस्ट करें। घड़ी हमेशा वॉच स्टॉक में सिंगल बारकोड के साथ जाती है।',
                  'दुकान के इस्तेमाल वाले सामान (प्लास्टिक बैग, प्राइस रोल, पैकेजिंग) के लिए "EXPENSE" बटन दबाकर एक्सपेंस प्रोडक्ट में जोड़ें — यह सामान्य सेल स्टॉक से अलग रहता है।',
                  'इस्तेमाल होने पर "EXPENSE OUT" दबाएँ (स्टॉक घटेगा और खर्च रिकॉर्ड बनेगा)। गलती होने पर "Cancel & Restore" से स्टॉक वापस आ जाएगा।',
                  'परचेज़ रिटर्न करने पर स्टॉक तुरंत कम होता है और सप्लायर का बकाया ठीक उतने ही पैसे से घट जाता है।',
                ],
              },
              {
                id: 'cash_closing_atm',
                title: '3. डेली कैश क्लोज़िंग, ATM कार्ड क्लोज़ और ATM कैश रिसीव',
                summary: 'हर ब्रांच की शिफ्ट/डेली कैश क्लोज़िंग, ATM कार्ड कैश क्लोज़ और दूसरी ब्रांच से ATM कैश रिसीव का पूरा हिसाब।',
                steps: [
                  'डेली कैश क्लोज़िंग में पूरे दिन की कैश सेल, कार्ड (नेट), कैश रिटर्न, खर्च और अपेक्षित कैश दिखता है।',
                  'ATM कार्ड कैश क्लोज़: जब ATM का पैसा दुकान में आ जाए, तब ATM बैलेंस से राशि घटाकर उसी ब्रांच के कैश ड्रॉअर में जोड़ें (यह कैश क्लोज़िंग या प्रॉफिट में दो बार नहीं गिना जाता)।',
                  'ATM कार्ड कैश रिसीव: जब ब्रांच A से ब्रांच B को ATM का पैसा मिले, तो बिल नंबर और राशि डालें — भेजने वाली ब्रांच का कैश कम / ATM बढ़ेगा और प्राप्त करने वाली ब्रांच का ATM कम / कैश बढ़ेगा।',
                  'सुपरवाइजर और सुपर एडमिन दोनों अपनी ब्रांच की कैश क्लोज़िंग अप्रूव कर सकते हैं।',
                ],
              },
              {
                id: 'staff_branch',
                title: '4. स्टाफ क्रिएशन, रोल्स और मल्टी-ब्रांच आइसोलेशन',
                summary: 'सुपर एडमिन, ब्रांच एडमिन, सुपरवाइजर, सेल्समैन और ड्राइवर के लिए सुरक्षित ब्रांच अलगाव।',
                steps: [
                  'स्टाफ मैनेजमेंट में नया स्टाफ बनाते समय नाम, यूज़रनेम, पासवर्ड, रोल और अनुमतियाँ भरें।',
                  'स्टाफ बनने के बाद ब्रांच मैनेजमेंट → "स्टाफ ब्रांच असाइनमेंट" में जाकर ब्रांच सौंपें।',
                  'सेल्समैन को केवल 1 ब्रांच मिलती है; सुपरवाइजर और ड्राइवर को "सभी ब्रांच" या चुनिंदा ब्रांच दी जा सकती है।',
                  'सेल्समैन को वारंटी कलेक्शन, वारंटी डायरी और वारंटी पेपर क्रिएटर सीधे खोलने की अनुमति मिलती है।',
                ],
              },
              {
                id: 'reports_print',
                title: '5. रिपोर्ट्स, एरियल थर्मल प्रिंट, डार्कनेस और बैकअप',
                summary: '35+ वित्तीय और स्टॉक रिपोर्ट्स, एकसमान एरियल फ़ॉन्ट, प्रिंट डार्कनेस (1–5), ऑफ़लाइन ऑटो बैकअप और रिस्टोर।',
                steps: [
                  'रिपोर्ट्स खोलते ही फुल-स्क्रीन में "सेल्स और प्रॉफिट रिपोर्ट" खुलती है। आइटम-वाइज़ में भुगतान (कैश/कार्ड), ATM ग्रॉस और नेट सेल दिखता है।',
                  'सभी प्रिंट्स (बिल, कैश क्लोज़, शॉप मनी एक्सेस, वारंटी, जॉब शीट, ATM स्लिप, बारकोड) में एक ही एरियल फ़ॉन्ट है। प्रिंट डार्कनेस स्लाइडर (1–5) से प्रिंट हल्का या गहरा कर सकते हैं।',
                  'प्रिंटर सेटिंग्स बदलते ही अपने आप सेव हो जाती हैं (Epson TM-U220, Zebra GC420t, 58/76/80mm)।',
                  'शॉर्टकट्स: F2 (पीओएस सेल), F3 (परचेज़), F5 (रिफ्रेश), F7 (स्टॉक), F8 (रिपोर्ट्स), F9 (कैश क्लोज़िंग), F11 (कॉस्ट दिखाएँ/छुपाएँ), Alt+B (वापस)।',
                ],
              },
            ],
          },
          ar: {
            heading: 'مركز المساعدة والتعلم — دليل MY ERP SHOP',
            subtitle: 'اختر موضوعاً أدناه أو ابحث لفهم أي وحدة أو ميزة في النظام.',
            searchPlaceholder: 'ابحث في مواضيع المساعدة (مثل ATM، ساعة، طباعة، مرتجع)...',
            topics: [
              {
                id: 'post_sale',
                title: '1. نقطة البيع (الفواتير، الباركود وفاتورة واتساب)',
                summary: 'فوترة سريعة للهواتف والساعات والإكسسوارات والصيانة مع الدفع النقدي والبطاقة (ATM) والدفع المقسم والآجل.',
                steps: [
                  'افتح نقطة البيع → امسح الباركود أو IMEI أو ابحث باسم الصنف لإضافته.',
                  'اختر طريقة الدفع: نقدي أو بطاقة (ATM) أو مقسم أو آجل. في الدفع بالبطاقة يتم خصم رسوم ATM تلقائياً في صافي المبيعات.',
                  'اضغط حفظ / طباعة → عند فتح الفاتورة اضغط الزر الأخضر "واتساب" لإرسال الفاتورة مباشرة إلى رقم العميل.',
                  'تظهر الفواتير الجديدة دائماً في أعلى سجل الفواتير والتقارير.',
                ],
              },
              {
                id: 'purchase_expense',
                title: '2. إدخال المشتريات، مرتجع المشتريات ومستلزمات المصروفات',
                summary: 'شراء المخزون من الموردين وفصل مخزون الساعات والهواتف والإكسسوارات وعزل مستلزمات المتجر (الأكياس، لفات الأسعار).',
                steps: [
                  'اختر المورد في المشتريات → أضف الأصناف → اضغط حفظ وترحيل. تُضاف الساعات تلقائياً إلى مخزون الساعات بباركود موحد.',
                  'لمستلزمات المتجر (الأكياس، لفات التسعير، التغليف) اضغط "EXPENSE" لإضافتها في منتجات المصروفات — منفصلة عن مخزون البيع.',
                  'عند الاستخدام اضغط "EXPENSE OUT" لخصم المخزون وتسجيل المصروف، وعند الخطأ استخدم "إلغاء واستعادة" لإرجاع المخزون.',
                  'عند تسجيل مرتجع مشتريات ينخفض المخزون فوراً ويُخصم المبلغ نفسه من رصيد المورد.',
                ],
              },
              {
                id: 'cash_closing_atm',
                title: '3. إغلاق النقد اليومي، إغلاق بطاقة ATM واستلام نقد ATM',
                summary: 'حساب كامل لإغلاق النقد اليومي لكل فرع وإغلاق نقد بطاقة ATM واستلام نقد ATM بين الفروع.',
                steps: [
                  'يعرض إغلاق النقد اليومي المبيعات النقدية وصافي البطاقة ومرتجعات النقد والمصروفات والنقد المتوقع لليوم.',
                  'إغلاق نقد ATM: عند وصول مبلغ ATM إلى المتجر يتم خصمه من رصيد ATM وإضافته إلى درج النقد بالفرع (دون احتسابه مرتين في الإغلاق أو الربح).',
                  'استلام نقد ATM: عند تحويل نقد ATM من الفرع A إلى الفرع B أدخل رقم الفاتورة والمبلغ — ينخفض نقد الفرع المرسل ويزيد ATM، والعكس في الفرع المستلم.',
                  'يمكن لكل من المشرف والمدير العام اعتماد إغلاق النقد اليومي للفروع.',
                ],
              },
              {
                id: 'staff_branch',
                title: '4. إنشاء الموظفين، الصلاحيات وعزل الفروع',
                summary: 'عزل صارم للفروع للمدير العام ومدير الفرع والمشرف والبائع والسائق.',
                steps: [
                  'عند إنشاء موظف في إدارة الموظفين أدخل الاسم واسم المستخدم وكلمة المرور والدور والصلاحيات.',
                  'بعد إنشاء الموظف انتقل إلى إدارة الفروع → "تعيين فرع الموظف" لتحديد الفروع.',
                  'يُعيَّن البائع لفرع واحد فقط؛ ويمكن منح المشرف والسائق "جميع الفروع" أو فروعاً محددة.',
                  'يمتلك البائع صلاحية الوصول المباشر لتحصيل الضمان ودفتر الضمان ومنشئ ورقة الضمان.',
                ],
              },
              {
                id: 'reports_print',
                title: '5. التقارير، الطباعة الحرارية Arial، درجة التعتيم والنسخ الاحتياطي',
                summary: 'أكثر من 35 تقريراً مالياً ومخزنياً، خط Arial موحد للطباعة، درجة التعتيم (1–5)، ونسخ احتياطي تلقائي بدون إنترنت.',
                steps: [
                  'عند فتح التقارير يظهر "تقرير المبيعات والأرباح" بملء الشاشة مع عرض طريقة الدفع وإجمالي ATM وصافي البيع.',
                  'تستخدم جميع المطبوعات خط Arial الموحد، ويمكنك ضبط درجة التعتيم (1–5) لجعل الطباعة أخف أو أغمق.',
                  'تُحفظ إعدادات الطابعة تلقائياً فور تغييرها (Epson TM-U220 و Zebra GC420t و 58/76/80mm).',
                  'الاختصارات: F2 (المبيعات)، F3 (المشتريات)، F5 (تحديث)، F7 (المخزون)، F8 (التقارير)، F9 (إغلاق النقد)، F11 (إظهار/إخفاء التكلفة)، Alt+B (رجوع).',
                ],
              },
            ],
          },
          ne: {
            heading: 'हेल्प र लर्निङ सेन्टर — MY ERP SHOP गाइड',
            subtitle: 'कुनै पनि मोड्युल वा सुविधा बुझ्न तलको विषय छान्नुहोस् वा खोज्नुहोस्।',
            searchPlaceholder: 'सहायता विषय खोज्नुहोस् (जस्तै ATM, घडी, प्रिन्ट, रिटर्न)...',
            topics: [
              {
                id: 'post_sale',
                title: '1. पोस्ट सेल (बिलिङ, बारकोड र व्हाट्सएप बिल)',
                summary: 'मोबाइल, घडी, एक्सेसरीज र मर्मतका लागि नगद, कार्ड (ATM), स्प्लिट र उधारो भुक्तानीसहित छिटो बिलिङ।',
                steps: [
                  'पोस्ट सेल खोल्नुहोस् → बारकोड / IMEI स्क्यान गर्नुहोस् वा सामानको नाम लेखेर थप्नुहोस्।',
                  'भुक्तानी छान्नुहोस्: नगद, कार्ड (ATM), स्प्लिट वा क्रेडिट। कार्ड भुक्तानीमा ATM शुल्क स्वतः नेट सेलमा समायोजन हुन्छ।',
                  'सेभ / प्रिन्ट थिच्नुहोस् → बिल खुल्नेबित्तिकै हरियो "WhatsApp Bill" बटन थिचेर ग्राहकको नम्बरमा सिधै बिल पठाउन सकिन्छ।',
                  'नयाँ बिल सधैं बिल हिस्ट्री र रिपोर्ट्सको सबैभन्दा माथि देखिन्छ।',
                ],
              },
              {
                id: 'purchase_expense',
                title: '2. परचेज एन्ट्री, परचेज रिटर्न र एक्सपेन्स प्रोडक्ट',
                summary: 'सप्लायरबाट स्टक किन्नुहोस्, घडी/मोबाइल/एक्सेसरीज अलग राख्नुहोस् र पसलको खर्चका सामान (झोला, प्राइस रोल) अलग राख्नुहोस्।',
                steps: [
                  'परचेजमा सप्लायर छान्नुहोस् → सामान थप्नुहोस् → सेभ र पोस्ट गर्नुहोस्। घडी सधैं वाच स्टकमा सिंगल बारकोडसहित जान्छ।',
                  'पसलमा प्रयोग हुने सामान (प्लास्टिक झोला, प्राइस रोल, प्याकेजिङ) का लागि "EXPENSE" बटन थिचेर एक्सपेन्स प्रोडक्टमा थप्नुहोस् — यो सामान्य बिक्री स्टकबाट अलग रहन्छ।',
                  'प्रयोग भएपछि "EXPENSE OUT" थिच्नुहोस् (स्टक घट्छ र खर्च रेकर्ड बन्छ)। गल्ती भएमा "Cancel & Restore" बाट स्टक फिर्ता आउँछ।',
                  'परचेज रिटर्न गर्दा स्टक तुरुन्त घट्छ र सप्लायरको बाँकी रकम त्यति नै पैसाले घट्छ।',
                ],
              },
              {
                id: 'cash_closing_atm',
                title: '3. दैनिक नगद क्लोजिङ, ATM कार्ड क्लोज र ATM नगद प्राप्त',
                summary: 'प्रत्येक शाखाको शिफ्ट/दैनिक नगद क्लोजिङ, ATM कार्ड नगद क्लोज र अर्को शाखाबाट ATM नगद प्राप्तको पूरा हिसाब।',
                steps: [
                  'दैनिक नगद क्लोजिङमा दिनभरिको नगद बिक्री, कार्ड (नेट), नगद फिर्ता, खर्च र अपेक्षित नगद देखिन्छ।',
                  'ATM कार्ड नगद क्लोज: ATM को पैसा पसलमा आएपछि ATM ब्यालेन्सबाट घटाएर सोही शाखाको नगद ड्रअरमा थप्नुहोस् (यो क्लोजिङ वा नाफामा दोहोरिँदैन)।',
                  'ATM कार्ड नगद प्राप्त: शाखा A बाट शाखा B मा ATM पैसा आउँदा बिल नम्बर र रकम राख्नुहोस् — पठाउने शाखाको नगद घट्छ / ATM बढ्छ र पाउने शाखाको ATM घट्छ / नगद बढ्छ।',
                  'सुपरभाइजर र सुपर एडमिन दुवैले आफ्नो शाखाको नगद क्लोजिङ स्वीकृत गर्न सक्छन्।',
                ],
              },
              {
                id: 'staff_branch',
                title: '4. स्टाफ निर्माण, भूमिका र मल्टी-शाखा आइसोलेसन',
                summary: 'सुपर एडमिन, शाखा एडमिन, सुपरभाइजर, सेल्सम्यान र ड्राइभरका लागि कडा शाखा पृथकीकरण।',
                steps: [
                  'स्टाफ म्यानेजमेन्टमा नयाँ स्टाफ बनाउँदा नाम, युजरनेम, पासवर्ड, भूमिका र अनुमतिहरू भर्नुहोस्।',
                  'स्टाफ बनेपछि शाखा म्यानेजमेन्ट → "स्टाफ शाखा असाइनमेन्ट" मा गएर शाखा तोक्नुहोस्।',
                  'सेल्सम्यानलाई केवल १ शाखा दिइन्छ; सुपरभाइजर र ड्राइभरलाई "सबै शाखा" वा तोकिएको शाखा दिन सकिन्छ।',
                  'सेल्सम्यानले वारन्टी कलेक्सन, वारन्टी डायरी र वारन्टी पेपर क्रिएटर सिधै खोल्न पाउँछन्।',
                ],
              },
              {
                id: 'reports_print',
                title: '5. रिपोर्ट्स, एरियल थर्मल प्रिन्ट, डार्कनेस र ब्याकअप',
                summary: '३५+ वित्तीय र स्टक रिपोर्ट्स, एकसमान एरियल फन्ट, प्रिन्ट डार्कनेस (1–5), अफलाइन अटो ब्याकअप र रिस्टोर।',
                steps: [
                  'रिपोर्ट्स खोल्नेबित्तिकै फुल-स्क्रिनमा "सेल्स र प्रफिट रिपोर्ट" खुल्छ। आइटम-वाइजमा भुक्तानी (नगद/कार्ड), ATM ग्रस र नेट सेल देखिन्छ।',
                  'सबै प्रिन्ट (बिल, क्यास क्लोज, शप मनी एक्सेस, वारन्टी, जब शीट, ATM स्लिप, बारकोड) मा एउटै एरियल फन्ट छ। डार्कनेस स्लाइडर (1–5) बाट प्रिन्ट हल्का वा गाढा बनाउन सकिन्छ।',
                  'प्रिन्टर सेटिङ्स परिवर्तन गर्नेबित्तिकै स्वतः सेभ हुन्छन् (Epson TM-U220, Zebra GC420t, 58/76/80mm)।',
                  'सर्टकटहरू: F2 (पीओएस सेल), F3 (परचेज), F5 (रिफ्रेस), F7 (स्टक), F8 (रिपोर्ट्स), F9 (नगद क्लोजिङ), F11 (कस्ट देखाउने/लुकाउने), Alt+B (पछाडि)।',
                ],
              },
            ],
          },
        };

        const activeGuide = HELP_BY_LANG[language] || HELP_BY_LANG.en;
        const helpTopics = activeGuide.topics;

        const q = helpSearch.trim().toLowerCase();
        const filteredTopics = q
          ? helpTopics.filter(
              (item) =>
                item.title.toLowerCase().includes(q) ||
                item.summary.toLowerCase().includes(q) ||
                item.steps.some((s) => s.toLowerCase().includes(q))
            )
          : helpTopics;
        const selectedTopic =
          filteredTopics.find((item) => item.id === activeHelpTopic) || filteredTopics[0] || helpTopics[0];

        return (
          <div
            data-erp-help-guide="true"
            className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <HelpCircle className="w-5 h-5 text-[#7D1747] dark:text-[#E9B7C8]" />
                  <span>{activeGuide.heading}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeGuide.subtitle}
                </p>
              </div>
              <input
                type="search"
                value={helpSearch}
                onChange={(e) => setHelpSearch(e.target.value)}
                placeholder={activeGuide.searchPlaceholder}
                className="w-full sm:w-72 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                {filteredTopics.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => setActiveHelpTopic(topic.id)}
                    className={`w-full ${isRtl ? 'text-right' : 'text-left'} px-3 py-2.5 rounded-xl border text-xs font-bold transition flex items-center gap-2 ${
                      selectedTopic.id === topic.id
                        ? 'bg-[#7D1747] text-white border-[#7D1747] shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-950/70 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-[#7D1747]/50'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{topic.title}</span>
                  </button>
                ))}
              </div>

              <div className="lg:col-span-2 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white">{selectedTopic.title}</h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{selectedTopic.summary}</p>
                </div>
                <ol className="space-y-2 text-xs text-slate-800 dark:text-slate-200 list-decimal list-inside">
                  {selectedTopic.steps.map((step, idx) => (
                    <li key={idx} className="leading-relaxed bg-white dark:bg-slate-900 px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800">
                      {step}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
