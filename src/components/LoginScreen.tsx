import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  UserCheck,
  Eye,
  EyeOff,
  Lock,
  GitBranch,
  KeyRound,
  AlertTriangle,
  Sun,
  Moon,
  ArrowRight,
  ChevronLeft,
  Building2,
  Shield,
  CheckCircle2,
  Truck,
  Globe,
  Crown,
  Users,
  ClipboardCheck,
  LogIn,
  BarChart3,
  Layers,
  Box,
  Wrench,
  Cloud,
  MonitorSmartphone,
  Zap,
  Settings,
  Maximize2,
  Minimize2,
  X,
  Upload,
  RotateCcw,
  Loader2,
  Download,
  RefreshCw,
} from 'lucide-react';
import { EmployeeUser, Language, ThemeMode } from '../types/erp';
import { erpStore } from '../services/erpStore';
import {
  checkLoginLockout,
  loadRememberedLoginHint,
  saveRememberedLoginHint,
  clearRememberedLoginHint,
} from '../services/security';
import { useLanguage } from '../i18n/LanguageContext';
import { APP_VERSION } from '../config/appVersion';
import {
  checkForAppUpdates,
  performOneClickDirectUpdate,
  resolveUpdateVersionSummary,
  useDesktopUpdater,
} from '../services/appUpdateService';
import {
  redirectResultReady,
  ensureCloudSession,
  isEmbeddedIframe,
  isPopupBlockedError,
} from '../firebase';
import {
  getDetectedLocalBackupSummary,
  type DetectedLocalBackupSummary,
} from '../services/localFolderBackup';
import {
  buildRestorePreviewFromJson,
  parseAndPreviewExcelBackup,
  parseAndPreviewZipBackup,
  type RestorePreviewSummary,
} from '../services/backupRestoreCenterService';
import { CloudLoadDiagnosticBanner } from './CloudLoadDiagnosticBanner';
import { PowerControls } from './PowerControls';
import {
  SoftwareBrandLogo,
  OFFICIAL_SOFTWARE_NAME,
  OFFICIAL_SOFTWARE_AUTHOR,
} from './SoftwareBrandLogo';

interface LoginScreenProps {
  onAuthenticated: (
    user: EmployeeUser,
    loginFlow: 'admin' | 'staff' | 'supervisor' | 'driver',
    branchId: string,
    rememberMe?: boolean
  ) => void;
  themeMode: ThemeMode;
  onToggleTheme: (next: ThemeMode) => void;
  sessionNotice?: string | null;
}

type LoginFlow = 'select' | 'admin' | 'staff' | 'supervisor' | 'driver';
type GlassQuality = 'on' | 'reduced' | 'off';
type UiAnimMode = 'smooth' | 'off';

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onAuthenticated,
  themeMode,
  onToggleTheme,
  sessionNotice,
}) => {
  const { language, setLanguage, t, dir, isRtl, supportedLanguages } = useLanguage();
  const initialHintRef = useRef(loadRememberedLoginHint());
  const [flow, setFlow] = useState<LoginFlow>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('portal') === 'driver' || window.location.hash === '#driver') {
        return 'driver';
      }
    }
    const hint = initialHintRef.current;
    if (hint?.rememberMe && hint.flow && ['admin', 'staff', 'supervisor', 'driver'].includes(hint.flow)) {
      return hint.flow;
    }
    return 'select';
  });

  // Admin Login State (Password-Only)
  const [adminUser, setAdminUser] = useState(() =>
    initialHintRef.current?.rememberMe ? initialHintRef.current.adminUser || '' : ''
  );
  const [adminPass, setAdminPass] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);

  // Subscribe to live Firestore branch list so newly created branches appear immediately without reload
  const [, setStoreTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  // Staff Login State (Branch Step -> Staff Step) — exclude deactivated & archived branches
  const activeBranches = erpStore.branches.filter(
    (b) => b.isActive !== false && b.status !== 'inactive' && !b.isDeleted
  );
  const [selectedBranchId, setSelectedBranchId] = useState(() => {
    const rememberedBranchId = initialHintRef.current?.rememberMe
      ? initialHintRef.current.branchId || ''
      : '';
    if (rememberedBranchId && activeBranches.some((b) => b.id === rememberedBranchId)) {
      return rememberedBranchId;
    }
    return activeBranches[0]?.id || rememberedBranchId || '';
  });
  useEffect(() => {
    if (activeBranches.length > 0 && !activeBranches.some((b) => b.id === selectedBranchId)) {
      const rememberedBranchId = initialHintRef.current?.rememberMe
        ? initialHintRef.current.branchId || ''
        : '';
      if (rememberedBranchId && activeBranches.some((b) => b.id === rememberedBranchId)) {
        setSelectedBranchId(rememberedBranchId);
      } else {
        setSelectedBranchId(activeBranches[0].id);
      }
    }
  }, [activeBranches.length, selectedBranchId]);
  const [branchPassword, setBranchPassword] = useState('');
  const [showBranchPass, setShowBranchPass] = useState(false);
  const [staffIdentifier, setStaffIdentifier] = useState(() =>
    initialHintRef.current?.rememberMe ? initialHintRef.current.staffIdentifier || '' : ''
  );
  const [staffPassword, setStaffPassword] = useState('');
  const [showStaffPass, setShowStaffPass] = useState(false);

  // Supervisor Login State
  const [supUser, setSupUser] = useState(() =>
    initialHintRef.current?.rememberMe ? initialHintRef.current.supUser || '' : ''
  );
  const [supPass, setSupPass] = useState('');
  const [showSupPass, setShowSupPass] = useState(false);

  // Driver Login State
  const [driverIdentifier, setDriverIdentifier] = useState(() =>
    initialHintRef.current?.rememberMe ? initialHintRef.current.driverIdentifier || '' : ''
  );
  const [driverPassword, setDriverPassword] = useState('');
  const [showDriverPass, setShowDriverPass] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [rememberMe, setRememberMe] = useState(() =>
    initialHintRef.current ? Boolean(initialHintRef.current.rememberMe) : true
  );

  // Header Quick Display Settings & Direct Update Popover, Fullscreen Control
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const [updatePopoverOpen, setUpdatePopoverOpen] = useState(false);
  const [updateActionBusy, setUpdateActionBusy] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const updateRef = useRef<HTMLDivElement | null>(null);
  const updater = useDesktopUpdater();
  const loginUpdateSummary = resolveUpdateVersionSummary(updater);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [glassQuality, setGlassQuality] = useState<GlassQuality>(() => {
    if (typeof document === 'undefined') return 'on';
    const current = document.documentElement.dataset.liquidGlass;
    return current === 'reduced' || current === 'off' ? current : 'on';
  });
  const [uiAnimMode, setUiAnimMode] = useState<UiAnimMode>(() => {
    if (typeof document === 'undefined') return 'smooth';
    return document.documentElement.dataset.uiAnimations === 'off' ? 'off' : 'smooth';
  });

  // Automatic Display Auto-Fit (fits entire Login Portal inside one single desktop screen regardless of monitor height/DPI)
  const mainViewportRef = useRef<HTMLElement | null>(null);
  const stageContentRef = useRef<HTMLDivElement | null>(null);
  const [desktopFitScale, setDesktopFitScale] = useState<number>(1);
  const [desktopFitHeightPx, setDesktopFitHeightPx] = useState<number | null>(null);

  // Forgot Password / Request Change & Super Admin Recovery Modal State
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetTab, setResetTab] = useState<'staff' | 'super_admin'>('staff');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [resetDesiredPassword, setResetDesiredPassword] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  // Super Admin Recovery Form State
  const [saMethod, setSaMethod] = useState<'google_email' | 'recovery_code'>('google_email');
  const [saRecoveryCode, setSaRecoveryCode] = useState('');
  const [saNewPassword, setSaNewPassword] = useState('');
  const [saConfirmPassword, setSaConfirmPassword] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);
  const [showSaRecCode, setShowSaRecCode] = useState(false);
  const [showSaNewPwd, setShowSaNewPwd] = useState(false);
  const [showSaConfirmPwd, setShowSaConfirmPwd] = useState(false);
  const [saBusy, setSaBusy] = useState(false);
  const [showEmailFallback, setShowEmailFallback] = useState(false);
  const [fbFallbackEmail, setFbFallbackEmail] = useState('');
  const [fbFallbackPassword, setFbFallbackPassword] = useState('');

  // Hidden Offline Backup Restore Modal State (for Firebase Quota Exhausted / Offline Recovery)
  const loginBackupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [detectedBackup, setDetectedBackup] = useState<DetectedLocalBackupSummary | null>(null);
  const [backupDetecting, setBackupDetecting] = useState(false);
  const [backupRestoring, setBackupRestoring] = useState(false);
  const [loginRestoreNotice, setLoginRestoreNotice] = useState<string | null>(null);
  const [loginRestoreError, setLoginRestoreError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void redirectResultReady.then((user) => {
      if (!mounted) return;
      setErrorMsg((prev) => (prev && isPopupBlockedError(prev) ? null : prev));
      setResetError((prev) => (prev && isPopupBlockedError(prev) ? null : prev));
      if (user && !user.isAnonymous && user.email) {
        setResetNotice((prev) => prev || `Google account verified: ${user.email}`);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const check = () => {
      const l = checkLoginLockout();
      setLockoutSeconds(l.locked ? l.remainingSeconds : 0);
    };
    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Recompute automatic single-screen fit on desktop whenever display size, fullscreen, or active form changes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const recomputeFit = () => {
      const isDesktop = window.innerWidth >= 1024;
      const viewportEl = mainViewportRef.current;
      const contentEl = stageContentRef.current;
      if (!isDesktop || !viewportEl || !contentEl) {
        setDesktopFitScale(1);
        setDesktopFitHeightPx(null);
        return;
      }
      const availH = viewportEl.clientHeight;
      const naturalH = contentEl.scrollHeight;
      if (availH <= 0 || naturalH <= 0) return;

      const safeBudget = Math.max(240, availH - 8);
      if (naturalH > safeBudget) {
        const nextScale = Math.max(0.62, Math.min(1, Number((safeBudget / naturalH).toFixed(4))));
        setDesktopFitScale(nextScale);
        setDesktopFitHeightPx(Math.ceil(naturalH * nextScale));
      } else {
        setDesktopFitScale(1);
        setDesktopFitHeightPx(null);
      }
    };

    const rafId = window.requestAnimationFrame(recomputeFit);
    window.addEventListener('resize', recomputeFit);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(recomputeFit);
      if (mainViewportRef.current) ro.observe(mainViewportRef.current);
      if (stageContentRef.current) ro.observe(stageContentRef.current);
    }
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', recomputeFit);
      ro?.disconnect();
    };
  }, [flow, isFullscreen, errorMsg, sessionNotice, lockoutSeconds, language, loginRestoreNotice, loginRestoreError]);

  // Pure read-only auto-detection of newest real local backup file when hidden restore modal opens (never creates any dummy file)
  useEffect(() => {
    if (!backupModalOpen) return;
    let active = true;
    const detectBackup = async () => {
      setBackupDetecting(true);
      try {
        const summary = await getDetectedLocalBackupSummary();
        if (active) {
          setDetectedBackup(summary);
        }
      } catch {
        if (active) {
          setDetectedBackup(null);
        }
      } finally {
        if (active) {
          setBackupDetecting(false);
        }
      }
    };
    void detectBackup();
    return () => {
      active = false;
    };
  }, [backupModalOpen, erpStore.offlineHydrated, activeBranches.length]);

  // Hidden keyboard shortcut (Ctrl+Shift+B) to open Offline Backup Restore modal
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSettingsOpen(false);
        setResetModalOpen(false);
        setLoginRestoreError(null);
        setBackupModalOpen((prev) => !prev);
      } else if (e.key === 'Escape' && backupModalOpen && !backupRestoring) {
        setBackupModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [backupModalOpen, backupRestoring]);

  useEffect(() => {
    if (!settingsOpen) return;
    const handleOutside = (event: PointerEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!updatePopoverOpen) return;
    const handleOutside = (event: PointerEvent) => {
      if (updateRef.current && !updateRef.current.contains(event.target as Node)) {
        setUpdatePopoverOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setUpdatePopoverOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [updatePopoverOpen]);

  // Lightweight silent update check on Login Screen (never interrupts offline usage)
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const timer = setTimeout(() => {
      void checkForAppUpdates({ silent: true });
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  const handleLoginHeaderCheckUpdate = async () => {
    if (updateActionBusy) return;
    setUpdateFeedback(null);
    setUpdateActionBusy(true);
    try {
      const snap = await checkForAppUpdates({ force: true });
      const sum = resolveUpdateVersionSummary(snap);
      if (snap.phase === 'error' && snap.errorMessage) {
        setUpdateFeedback({ type: 'err', text: snap.errorMessage });
      } else if (sum.hasNewerVersion && sum.newerAvailableVersion) {
        setUpdateFeedback({
          type: 'ok',
          text: `${t('Update Available')}: v${sum.newerAvailableVersion}`,
        });
      } else {
        setUpdateFeedback({
          type: 'ok',
          text: `${t('Up to date')} (v${sum.installedVersion})`,
        });
      }
    } finally {
      setUpdateActionBusy(false);
    }
  };

  const handleLoginHeaderDirectUpdate = async () => {
    if (updateActionBusy || updater.phase === 'downloading' || updater.phase === 'installing') return;
    setUpdateFeedback(null);
    setUpdateActionBusy(true);
    setUpdatePopoverOpen(true);
    try {
      const res = await performOneClickDirectUpdate({ forceCheck: false });
      if (!res.ok) {
        setUpdateFeedback({ type: 'err', text: res.error || t('Update failed.') });
      } else if (res.message) {
        setUpdateFeedback({ type: 'ok', text: res.message });
      }
    } finally {
      setUpdateActionBusy(false);
    }
  };

  const applyGlassQuality = (next: GlassQuality) => {
    setGlassQuality(next);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.liquidGlass = next;
    }
  };

  const applyAnimationMode = (next: UiAnimMode) => {
    setUiAnimMode(next);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.uiAnimations = next;
    }
  };

  const canUseFullscreen =
    typeof document !== 'undefined' &&
    Boolean(document.fullscreenEnabled || (document.documentElement && document.documentElement.requestFullscreen));

  const handleToggleFullscreen = async () => {
    if (typeof document === 'undefined') return;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Ignore if fullscreen is blocked by embedded iframe policy
    }
  };

  const resetInputs = (nextFlow: LoginFlow) => {
    setErrorMsg(null);
    setAdminPass('');
    setBranchPassword('');
    setStaffPassword('');
    setSupPass('');
    setDriverPassword('');
    setShowAdminPass(false);
    setShowBranchPass(false);
    setShowStaffPass(false);
    setShowSupPass(false);
    setShowDriverPass(false);
    setFlow(nextFlow);
  };

  const selectedBranch = activeBranches.find((b) => b.id === selectedBranchId) || activeBranches[0];

  const handleAdminSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const user = erpStore.authenticateAdmin(adminUser, adminPass);
      if (rememberMe) {
        saveRememberedLoginHint({
          rememberMe: true,
          flow: 'admin',
          adminUser: adminUser.trim() || user.username || user.email || '',
        });
      } else {
        clearRememberedLoginHint();
      }
      onAuthenticated(user, 'admin', erpStore.activeBranchId, rememberMe);
    } catch (err: any) {
      setErrorMsg(err.message || 'Authentication failed.');
      const l = checkLoginLockout();
      if (l.locked) setLockoutSeconds(l.remainingSeconds);
    }
  };

  const handleStaffSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!selectedBranch) {
      setErrorMsg('No active branch available.');
      return;
    }
    try {
      const user = erpStore.authenticateStaff(
        selectedBranch.id,
        branchPassword,
        staffIdentifier,
        staffPassword
      );
      if (rememberMe) {
        saveRememberedLoginHint({
          rememberMe: true,
          flow: 'staff',
          branchId: selectedBranch.id,
          staffIdentifier: staffIdentifier.trim() || user.username || user.employeeCode || '',
        });
      } else {
        clearRememberedLoginHint();
      }
      onAuthenticated(user, 'staff', selectedBranch.id, rememberMe);
    } catch (err: any) {
      setErrorMsg(err.message || 'Staff authentication failed.');
      const l = checkLoginLockout();
      if (l.locked) setLockoutSeconds(l.remainingSeconds);
    }
  };

  const handleSupervisorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const user = erpStore.authenticateSupervisor(supUser, supPass);
      if (rememberMe) {
        saveRememberedLoginHint({
          rememberMe: true,
          flow: 'supervisor',
          supUser: supUser.trim() || user.username || user.employeeCode || '',
        });
      } else {
        clearRememberedLoginHint();
      }
      onAuthenticated(user, 'supervisor', erpStore.getDefaultBranchId(user.branchId), rememberMe);
    } catch (err: any) {
      setErrorMsg(err.message || 'Supervisor authentication failed.');
      const l = checkLoginLockout();
      if (l.locked) setLockoutSeconds(l.remainingSeconds);
    }
  };

  const handleDriverSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const user = erpStore.authenticateDriver(driverIdentifier, driverPassword);
      if (rememberMe) {
        saveRememberedLoginHint({
          rememberMe: true,
          flow: 'driver',
          driverIdentifier: driverIdentifier.trim() || user.username || user.employeeCode || '',
        });
      } else {
        clearRememberedLoginHint();
      }
      onAuthenticated(user, 'driver', erpStore.getDefaultBranchId(user.branchId), rememberMe);
    } catch (err: any) {
      setErrorMsg(err.message || 'Driver authentication failed.');
      const l = checkLoginLockout();
      if (l.locked) setLockoutSeconds(l.remainingSeconds);
    }
  };

  const handleSubmitPasswordRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetNotice(null);
    if (!resetIdentifier.trim()) {
      setResetError('Enter your username, employee code, or email.');
      return;
    }
    setResetSubmitting(true);
    try {
      await erpStore.submitPasswordChangeRequest(
        resetIdentifier.trim(),
        resetReason.trim() || 'Requested from login screen',
        resetDesiredPassword.trim() || undefined
      );
      setResetNotice('Password reset request sent to Admin Notification Bell & Inbox.');
      setResetIdentifier('');
      setResetReason('');
      setResetDesiredPassword('');
    } catch (err: any) {
      setResetError(err?.message || 'Unable to submit password request.');
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleConnectCloudFromBanner = async () => {
    setErrorMsg(null);
    const u = await erpStore.signInCloudWithGoogle(undefined, undefined, true);
    if (u?.email) {
      setResetNotice(`Google Cloud connected: ${u.email}`);
    }
  };

  const handleVerifyGoogleForRecovery = async () => {
    setResetError(null);
    setResetNotice(null);
    setSaBusy(true);
    try {
      const u = await erpStore.signInCloudWithGoogle(undefined, undefined, true);
      if (u?.email) {
        setResetNotice(`Google account verified: ${u.email}`);
      } else if (u?.uid) {
        setResetNotice('Cloud fallback session active. You may use Email & Password or Admin Recovery Code.');
      }
    } catch (err: any) {
      if (isPopupBlockedError(err)) {
        const anon = await ensureCloudSession().catch(() => null);
        if (anon) {
          setResetError(null);
          setResetNotice('Fallback cloud session active cleanly.');
        } else {
          setResetError(null);
          setShowEmailFallback(true);
        }
      } else {
        setResetError(err?.message || 'Google authentication failed or cancelled.');
        if (isEmbeddedIframe()) {
          setShowEmailFallback(true);
        }
      }
    } finally {
      setSaBusy(false);
    }
  };

  const handleEmailFallbackSignIn = async () => {
    setResetError(null);
    setResetNotice(null);
    if (!fbFallbackEmail.trim() || !fbFallbackPassword) {
      setResetError('Enter your Firebase Email and Password for fallback verification.');
      return;
    }
    setSaBusy(true);
    try {
      const u = await erpStore.signInCloudWithEmailPassword(fbFallbackEmail.trim(), fbFallbackPassword);
      setResetNotice(`Verified via Email fallback: ${u.email || u.uid}`);
      setFbFallbackPassword('');
      setShowEmailFallback(false);
    } catch (err: any) {
      if (!isPopupBlockedError(err)) {
        setResetError(err?.message || 'Email/Password sign-in failed.');
      }
    } finally {
      setSaBusy(false);
    }
  };

  const handleSuperAdminReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetNotice(null);
    if (saNewPassword.trim().length < 4) {
      setResetError('New Super Admin password must be at least 4 characters.');
      return;
    }
    if (saNewPassword !== saConfirmPassword) {
      setResetError('New password and confirmation do not match.');
      return;
    }
    setSaBusy(true);
    try {
      await erpStore.verifyAndResetSuperAdminCredentials({
        method: saMethod,
        recoveryCodeInput: saRecoveryCode,
        newPassword: saNewPassword.trim(),
      });
      setResetNotice('Super Admin password reset and synced cleanly. You may now log in.');
      setSaRecoveryCode('');
      setSaNewPassword('');
      setSaConfirmPassword('');
    } catch (err: any) {
      setResetError(err?.message || 'Super Admin verification failed.');
    } finally {
      setSaBusy(false);
    }
  };

  const applyValidatedRestorePreview = async (
    preview: RestorePreviewSummary,
    label: string
  ) => {
    if (!preview.valid || !preview.normalizedJsonPayload) {
      throw new Error(preview.error || t('Selected backup file is invalid or empty.'));
    }
    if (preview.counts.branches === 0 && preview.totalIncomingRecords === 0) {
      throw new Error(t('Backup file does not contain any branch or ERP data to restore.'));
    }
    const res = await erpStore.restoreLocalBackupSafely(
      preview.normalizedJsonPayload,
      'Login Screen Restore',
      undefined,
      {
        replaceInMemoryCollections: activeBranches.length === 0,
        silentToast: false,
      }
    );
    const loadedBranches = erpStore.branches.filter(
      (b) => b.isActive !== false && b.status !== 'inactive' && !b.isDeleted
    );
    if (loadedBranches.length > 0) {
      setSelectedBranchId((prev) =>
        loadedBranches.some((b) => b.id === prev) ? prev : loadedBranches[0].id
      );
    }
    setLoginRestoreError(null);
    setLoginRestoreNotice(
      t('Restored {branches} branches & {count} records locally from "{file}". Ready to login.', {
        branches: loadedBranches.length || res.branchesRestored,
        count: res.restoredRecords,
        file: label,
      })
    );
    setBackupModalOpen(false);
  };

  const handleRestoreDetectedBackup = async () => {
    if (backupRestoring || !detectedBackup?.jsonContent) return;
    setBackupRestoring(true);
    setLoginRestoreError(null);
    setLoginRestoreNotice(null);
    try {
      const preview = await buildRestorePreviewFromJson(
        detectedBackup.jsonContent,
        'offline_db',
        detectedBackup.fileName
      );
      await applyValidatedRestorePreview(preview, detectedBackup.fileName);
    } catch (err: any) {
      setLoginRestoreError(err?.message || t('Unable to restore detected local backup.'));
    } finally {
      setBackupRestoring(false);
    }
  };

  const handleLoginBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBackupRestoring(true);
    setLoginRestoreError(null);
    setLoginRestoreNotice(null);
    try {
      const lowerName = file.name.toLowerCase();
      let preview: RestorePreviewSummary;
      if (lowerName.endsWith('.zip')) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        preview = await parseAndPreviewZipBackup(bytes, file.name);
      } else if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        preview = await parseAndPreviewExcelBackup(bytes, file.name);
      } else {
        const text = await file.text();
        preview = await buildRestorePreviewFromJson(text, 'local_json', file.name);
      }
      await applyValidatedRestorePreview(preview, file.name);
    } catch (err: any) {
      setLoginRestoreError(err?.message || t('Failed to restore selected backup file.'));
    } finally {
      setBackupRestoring(false);
    }
  };

  const isDark =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const openRecoveryModal = () => {
    setSettingsOpen(false);
    setResetError(null);
    setResetNotice(null);
    setResetTab(flow === 'admin' ? 'super_admin' : 'staff');
    setResetModalOpen(true);
  };

  const openHiddenBackupModal = () => {
    setSettingsOpen(false);
    setResetModalOpen(false);
    setLoginRestoreError(null);
    setBackupModalOpen(true);
  };

  const crestTitle =
    flow === 'select'
      ? t('Login Portal')
      : flow === 'admin'
      ? t('ADMIN LOGIN')
      : flow === 'staff'
      ? t('SALESMAN / STAFF LOGIN')
      : flow === 'supervisor'
      ? t('STORE & SUPERVISOR PORTAL')
      : t('DRIVER PORTAL');

  const portalCapabilities = [
    { icon: Layers, label: t('Multi-Branch Management') },
    { icon: Box, label: t('Stock & Inventory Control') },
    { icon: BarChart3, label: t('Sales & Billing (POS)') },
    { icon: Wrench, label: t('Service & Repair Management') },
    { icon: ShieldCheck, label: t('Accounts & Cash Control') },
    { icon: Cloud, label: t('Online / Offline Sync & Backup') },
  ];

  return (
    <div
      dir={dir}
      data-login-autofit="true"
      className="login-glass-canvas login-glass-autofit flex flex-col justify-between transition-colors"
    >
      {/* Pure CSS Ambient Light Ribbons */}
      <div aria-hidden="true" className="login-glass-ribbon login-glass-ribbon--top" />
      <div aria-hidden="true" className="login-glass-ribbon login-glass-ribbon--right" />

      {/* Top Navigation Header */}
      <header className="relative z-30 w-full max-w-6xl mx-auto shrink-0 flex items-center justify-between gap-2 sm:gap-4 flex-wrap">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white/90 dark:bg-white/15 p-0.5 shadow-lg shadow-pink-500/25 ring-1 ring-white/60 flex items-center justify-center shrink-0 overflow-hidden">
            <SoftwareBrandLogo
              size="sm"
              alt="MY ERP SHOP Official Logo"
              className="w-full h-full rounded-[14px]"
            />
          </div>
          <div className="min-w-0">
            <h1 className="font-extrabold text-sm sm:text-base lg:text-lg tracking-tight text-slate-900 dark:text-white leading-tight truncate">
              {OFFICIAL_SOFTWARE_NAME}
            </h1>
            <p className="text-[10.5px] sm:text-xs text-slate-600 dark:text-sky-200/80 font-medium truncate">
              {t('Retail · Service · Stock · Accounts')}
            </p>
          </div>
        </div>

        {/* Right Controls: Direct Update, Language, Dark Mode, Fullscreen, Settings */}
        <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 shrink-0 w-full sm:w-auto">
          <div ref={updateRef} className="sm:relative">
            {(() => {
              const hasNew = loginUpdateSummary.hasNewerVersion || updater.restartRequired || updater.phase === 'downloaded';
              const targetVer = loginUpdateSummary.newerAvailableVersion || loginUpdateSummary.latestAvailableVersion;
              const isBusy =
                updateActionBusy ||
                updater.phase === 'checking' ||
                updater.phase === 'downloading' ||
                updater.phase === 'installing';
              return (
                <button
                  type="button"
                  data-testid="login-header-update-btn"
                  onClick={() => {
                    setSettingsOpen(false);
                    if (hasNew && !isBusy) {
                      void handleLoginHeaderDirectUpdate();
                    } else {
                      setUpdatePopoverOpen((prev) => !prev);
                    }
                  }}
                  aria-label={t('Software Update')}
                  aria-expanded={updatePopoverOpen}
                  title={
                    hasNew
                      ? `${t('Update & Restart')} v${targetVer}`
                      : `${t('Check Update')} (v${loginUpdateSummary.installedVersion})`
                  }
                  className={
                    hasNew
                      ? 'inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] sm:min-h-[40px] rounded-full text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/30 border border-emerald-400/60 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300'
                      : 'login-glass-chip inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] sm:min-h-[40px] rounded-full text-xs font-semibold text-slate-800 dark:text-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400'
                  }
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : hasNew ? (
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-cyan-600 dark:text-sky-300 shrink-0" />
                  )}
                  <span className="whitespace-nowrap ltr-keep text-[11px] sm:text-xs">
                    {updater.phase === 'downloading'
                      ? `${Math.round(updater.progressPercent)}%`
                      : updater.phase === 'installing' || updater.restartRequired
                      ? t('Restarting...')
                      : hasNew
                      ? `${t('Update')} v${targetVer}`
                      : t('Update')}
                  </span>
                </button>
              );
            })()}

            {updatePopoverOpen && (
              <div
                data-testid="login-header-update-popover"
                className={`absolute left-0 right-0 sm:left-auto ${isRtl ? 'sm:left-0 sm:right-auto' : 'sm:right-0'} top-full mt-2 w-full sm:w-72 rounded-2xl p-3.5 z-40 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-sky-300/25 shadow-2xl text-xs space-y-2.5 text-slate-800 dark:text-slate-100`}
              >
                <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-white/10 pb-2">
                  <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5 text-cyan-600 dark:text-sky-400" />
                    {t('Software Update')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setUpdatePopoverOpen(false)}
                    aria-label={t('Close')}
                    className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">{t('Current Version')}:</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">
                    v{loginUpdateSummary.installedVersion}
                  </span>
                </div>

                {loginUpdateSummary.hasNewerVersion && (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{t('New Version')}:</span>
                    <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-300 ltr-keep">
                      v{loginUpdateSummary.newerAvailableVersion}
                    </span>
                  </div>
                )}

                {updater.phase === 'downloading' && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10.5px] font-semibold text-cyan-700 dark:text-sky-300">
                      <span>{t('Downloading & installing...')}</span>
                      <span className="font-mono tabular-nums">{Math.round(updater.progressPercent)}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-200"
                        style={{ width: `${Math.min(100, Math.max(0, updater.progressPercent))}%` }}
                      />
                    </div>
                  </div>
                )}

                {(updateFeedback || updater.errorMessage) && (
                  <div
                    className={`p-2 rounded-xl text-[11px] font-semibold leading-snug ${
                      updateFeedback?.type === 'err' || updater.phase === 'error'
                        ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                        : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                    }`}
                  >
                    {updateFeedback?.text || updater.errorMessage}
                  </div>
                )}

                <div className="flex flex-col gap-1.5 pt-1">
                  {(loginUpdateSummary.hasNewerVersion || updater.restartRequired || updater.phase === 'downloaded') && (
                    <button
                      type="button"
                      disabled={updateActionBusy || updater.phase === 'downloading' || updater.phase === 'installing'}
                      onClick={() => void handleLoginHeaderDirectUpdate()}
                      className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition"
                    >
                      {updater.phase === 'downloading' || updater.phase === 'installing' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {updater.restartRequired || updater.phase === 'downloaded'
                          ? `${t('Restart & Apply')} v${loginUpdateSummary.latestAvailableVersion}`
                          : `${t('Update & Restart')} v${loginUpdateSummary.newerAvailableVersion}`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={updateActionBusy || updater.phase === 'checking' || updater.phase === 'downloading'}
                    onClick={() => void handleLoginHeaderCheckUpdate()}
                    className="w-full py-1.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100 font-semibold flex items-center justify-center gap-1.5 transition"
                  >
                    {updater.phase === 'checking' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>{updater.phase === 'checking' ? t('Checking...') : t('Check for Updates')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <label className="login-glass-chip inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] sm:min-h-[40px] rounded-full text-xs font-semibold text-slate-800 dark:text-white cursor-pointer">
              <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-sky-300 shrink-0" />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as Language)}
                aria-label={t('Interface Language')}
                className="bg-transparent text-slate-900 dark:text-white font-semibold focus:outline-none text-xs cursor-pointer"
              >
                {supportedLanguages.map((lang) => (
                  <option key={lang.id} value={lang.id} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                    {lang.nativeLabel}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => onToggleTheme(isDark ? 'light' : 'dark')}
              aria-label={isDark ? t('Light Mode') : t('Dark Mode')}
              title={isDark ? t('Light Mode') : t('Dark Mode')}
              className="login-glass-chip inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full text-slate-800 dark:text-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-300" />
              ) : (
                <Moon className="w-4 h-4 text-indigo-700" />
              )}
            </button>

            {canUseFullscreen && (
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                aria-label={isFullscreen ? t('Exit Fullscreen') : t('Toggle Fullscreen')}
                title={isFullscreen ? t('Exit Fullscreen') : t('Toggle Fullscreen')}
                className="login-glass-chip hidden sm:inline-flex items-center justify-center w-10 h-10 rounded-full text-slate-800 dark:text-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}

            <div ref={settingsRef} className="sm:relative">
              <button
                type="button"
                onClick={() => {
                  setUpdatePopoverOpen(false);
                  setSettingsOpen((prev) => !prev);
                }}
                aria-label={t('Settings')}
                aria-expanded={settingsOpen}
                title={t('Login Display Settings')}
                className="login-glass-chip inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full text-slate-800 dark:text-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <Settings className="w-4 h-4" />
              </button>

              {settingsOpen && (
                <div
                  data-testid="login-header-settings-popover"
                  className={`absolute left-0 right-0 sm:left-auto ${isRtl ? 'sm:left-0 sm:right-auto' : 'sm:right-0'} top-full mt-2 w-full sm:w-64 rounded-2xl p-4 z-40 bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-sky-300/25 shadow-2xl text-xs space-y-3.5 text-slate-800 dark:text-slate-100`}
                >
                <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-white/10 pb-2">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {t('Login Display Settings')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    aria-label={t('Close')}
                    className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Theme Selector */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t('Theme')}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleTheme('light')}
                      className={`py-2 px-2.5 rounded-xl font-semibold flex items-center justify-center gap-1.5 border transition ${
                        !isDark
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-transparent hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      <span>{t('Light Mode')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTheme('dark')}
                      className={`py-2 px-2.5 rounded-xl font-semibold flex items-center justify-center gap-1.5 border transition ${
                        isDark
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-transparent hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      <span>{t('Dark Mode')}</span>
                    </button>
                  </div>
                </div>

                {/* Glass Quality */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t('Glass Effect')}
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {([
                      ['on', t('Full')],
                      ['reduced', t('Light Blur')],
                      ['off', t('Off')],
                    ] as const).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => applyGlassQuality(val)}
                        className={`py-1.5 px-2 rounded-lg font-semibold text-[11px] transition ${
                          glassQuality === val
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Animation Toggle */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t('Animations')}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyAnimationMode('smooth')}
                      className={`py-1.5 px-2 rounded-lg font-semibold text-[11px] transition ${
                        uiAnimMode === 'smooth'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {t('Smooth')}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyAnimationMode('off')}
                      className={`py-1.5 px-2 rounded-lg font-semibold text-[11px] transition ${
                        uiAnimMode === 'off'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {t('Off')}
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/80 dark:border-white/10 space-y-1.5">
                  <button
                    type="button"
                    onClick={openRecoveryModal}
                    className="w-full py-2 px-3 rounded-xl bg-blue-50 dark:bg-sky-500/15 text-blue-700 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-500/25 font-semibold flex items-center justify-center gap-1.5 transition"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{t('Forgot Password / Super Admin Recovery')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={openHiddenBackupModal}
                    className="w-full py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 font-semibold flex items-center justify-center gap-1.5 transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t('Offline Backup Restore')}</span>
                  </button>
                </div>
              </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Center Hero + Liquid Glass Portal Stage (Auto-Fits Single Screen on Desktop) */}
      <main
        ref={mainViewportRef}
        className="relative z-10 w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col items-center justify-start sm:justify-center py-3 sm:py-4 lg:py-2"
      >
        <div
          className="w-full flex flex-col items-center justify-center"
          style={
            desktopFitHeightPx !== null
              ? { height: `${desktopFitHeightPx}px`, overflow: 'visible' }
              : undefined
          }
        >
          <div
            ref={stageContentRef}
            className="w-full flex flex-col items-center"
            style={
              desktopFitScale < 1
                ? {
                    transform: `scale(${desktopFitScale})`,
                    transformOrigin: 'center center',
                  }
                : undefined
            }
          >
            {/* Hero Brand Lockup */}
            <div className="text-center flex flex-col items-center space-y-1.5 mb-5 sm:mb-6 lg:mb-5 px-2">
              <div className="w-14 h-14 sm:w-16 sm:h-16 lg:w-[60px] lg:h-[60px] rounded-[18px] bg-white/90 dark:bg-white/15 p-1 shadow-xl shadow-pink-500/30 ring-2 ring-white/70 dark:ring-pink-200/40 flex items-center justify-center overflow-hidden">
                <SoftwareBrandLogo
                  size="md"
                  alt="MY ERP SHOP Official Logo"
                  className="w-full h-full rounded-[14px]"
                />
              </div>

              <div className="space-y-0.5">
                <h2 className="text-2xl sm:text-3xl lg:text-[32px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight text-balance">
                  {OFFICIAL_SOFTWARE_NAME}
                </h2>
                <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-sky-100/85">
                  {t('Business Management System')}
                </p>
              </div>

              {flow === 'select' && (
                <div className="login-glass-chip inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 px-3.5 py-1 rounded-full text-[11px] sm:text-xs font-medium text-slate-700 dark:text-sky-100/90 mt-0.5">
                  <span>{t('Multi-Branch')}</span>
                  <span aria-hidden="true" className="opacity-45">|</span>
                  <span>{t('Stock')}</span>
                  <span aria-hidden="true" className="opacity-45">|</span>
                  <span>{t('Sales')}</span>
                  <span aria-hidden="true" className="opacity-45">|</span>
                  <span>{t('Service')}</span>
                  <span aria-hidden="true" className="opacity-45">|</span>
                  <span>{t('Accounts')}</span>
                </div>
              )}
            </div>

            {/* Main Frosted Liquid Glass Stage */}
            <section className="login-glass-stage w-full pt-6 sm:pt-7 pb-4 sm:pb-5 px-4 sm:px-6 lg:px-6">
              {/* Overlapping Top Crest ("Login Portal" / Active Portal Name) */}
              <div className="flex justify-center -mt-10 sm:-mt-11 mb-4 sm:mb-4">
                <div className="login-glass-crest inline-flex items-center gap-2 px-5 sm:px-6 py-1.5 rounded-full text-xs sm:text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                  <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-sky-200 shrink-0" />
                  <span className="whitespace-nowrap">{crestTitle}</span>
                </div>
              </div>

              {/* Alerts & Cloud Diagnostics */}
              <div className="space-y-2.5 mb-3.5 empty:mb-0">
                {lockoutSeconds > 0 && (
                  <div className="p-3 rounded-2xl bg-rose-500/15 dark:bg-rose-500/20 border border-rose-500/40 text-rose-800 dark:text-rose-100 text-xs flex items-center gap-2.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-300" />
                    <span>
                      {t('Security Lockout Active: Please wait {seconds} seconds before trying again.', {
                        seconds: lockoutSeconds,
                      })}
                    </span>
                  </div>
                )}

                {sessionNotice && (
                  <div className="p-3 rounded-2xl bg-amber-500/15 dark:bg-amber-500/20 border border-amber-500/40 text-amber-900 dark:text-amber-100 text-xs flex items-center gap-2.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-300" />
                    <span>{sessionNotice}</span>
                  </div>
                )}

                {errorMsg && !isPopupBlockedError(errorMsg) && (
                  <div className="p-3 rounded-2xl bg-rose-500/15 dark:bg-rose-500/20 border border-rose-500/40 text-rose-800 dark:text-rose-100 text-xs flex items-center gap-2.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-300" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <CloudLoadDiagnosticBanner compact onConnectCloud={handleConnectCloudFromBanner} />
              </div>

              {/* STEP 0: FOUR PREMIUM LIQUID GLASS PORTAL CARDS */}
              {flow === 'select' && (
                <div key="flow-select" className="login-flow-enter space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 lg:gap-4">
                    {/* CARD 1: ADMIN LOGIN */}
                    <button
                      type="button"
                      onClick={() => resetInputs('admin')}
                      className="login-portal-card login-portal-card--admin group flex flex-col items-center text-center p-4 sm:p-5 min-h-[218px] lg:min-h-[224px] justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                    >
                      <div className="relative z-10 flex flex-col items-center w-full">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-500 via-purple-600 to-indigo-600 text-white shadow-lg shadow-violet-600/40 ring-2 ring-white/55 flex items-center justify-center mb-3 transition-transform duration-150 group-hover:scale-105">
                          <Crown className="w-6 h-6 text-amber-200" />
                        </div>
                        <h3 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                          {t('ADMIN LOGIN')}
                        </h3>
                        <p className="text-[11px] font-semibold text-violet-700 dark:text-violet-200 mt-0.5">
                          {t('Super Admin / Branch Admin')}
                        </p>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-200/85 mt-2 leading-snug max-w-[24ch]">
                          {t('Full system access and branch management.')}
                        </p>
                      </div>

                      <div className="relative z-10 w-full mt-3.5">
                        <span className="w-full min-h-[44px] px-4 py-2 rounded-full bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 group-hover:brightness-110 text-white font-bold text-xs sm:text-[13px] shadow-lg shadow-violet-700/35 ring-1 ring-white/30 inline-flex items-center justify-center gap-2 transition">
                          <LogIn className="w-4 h-4 shrink-0" />
                          <span className="whitespace-nowrap">{t('Enter Portal')}</span>
                          <ArrowRight className={`w-4 h-4 shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                        </span>
                      </div>
                    </button>

                    {/* CARD 2: SALESMAN / STAFF LOGIN */}
                    <button
                      type="button"
                      onClick={() => resetInputs('staff')}
                      className="login-portal-card login-portal-card--staff group flex flex-col items-center text-center p-4 sm:p-5 min-h-[218px] lg:min-h-[224px] justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      <div className="relative z-10 flex flex-col items-center w-full">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 via-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-600/40 ring-2 ring-white/55 flex items-center justify-center mb-3 transition-transform duration-150 group-hover:scale-105">
                          <Users className="w-6 h-6 text-white" />
                        </div>
                        <h3 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                          {t('SALESMAN / STAFF LOGIN')}
                        </h3>
                        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-200 mt-0.5">
                          {t('Branch Staff')}
                        </p>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-200/85 mt-2 leading-snug max-w-[24ch]">
                          {t('Select active branch and login with staff credentials.')}
                        </p>
                      </div>

                      <div className="relative z-10 w-full mt-3.5">
                        <span className="w-full min-h-[44px] px-4 py-2 rounded-full bg-gradient-to-r from-emerald-500 via-emerald-600 to-teal-600 group-hover:brightness-110 text-white font-bold text-xs sm:text-[13px] shadow-lg shadow-emerald-700/35 ring-1 ring-white/30 inline-flex items-center justify-center gap-2 transition">
                          <GitBranch className="w-4 h-4 shrink-0" />
                          <span className="whitespace-nowrap">{t('Select Branch')}</span>
                          <ArrowRight className={`w-4 h-4 shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                        </span>
                      </div>
                    </button>

                    {/* CARD 3: STORE & SUPERVISOR PORTAL */}
                    <button
                      type="button"
                      onClick={() => resetInputs('supervisor')}
                      className="login-portal-card login-portal-card--supervisor group flex flex-col items-center text-center p-4 sm:p-5 min-h-[218px] lg:min-h-[224px] justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                    >
                      <div className="relative z-10 flex flex-col items-center w-full">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 via-orange-500 to-amber-600 text-white shadow-lg shadow-amber-600/40 ring-2 ring-white/55 flex items-center justify-center mb-3 transition-transform duration-150 group-hover:scale-105">
                          <ClipboardCheck className="w-6 h-6 text-white" />
                        </div>
                        <h3 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                          {t('STORE & SUPERVISOR PORTAL')}
                        </h3>
                        <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-200 mt-0.5">
                          {t('Main Store · Supervisor')}
                        </p>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-200/85 mt-2 leading-snug max-w-[24ch]">
                          {t('Store management, cash handover confirmation and monitoring.')}
                        </p>
                      </div>

                      <div className="relative z-10 w-full mt-3.5">
                        <span className="w-full min-h-[44px] px-4 py-2 rounded-full bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 group-hover:brightness-110 text-white font-bold text-xs sm:text-[13px] shadow-lg shadow-amber-700/35 ring-1 ring-white/30 inline-flex items-center justify-center gap-2 transition">
                          <BarChart3 className="w-4 h-4 shrink-0" />
                          <span className="whitespace-nowrap">{t('Supervisor Login')}</span>
                          <ArrowRight className={`w-4 h-4 shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                        </span>
                      </div>
                    </button>

                    {/* CARD 4: DRIVER PORTAL */}
                    <button
                      type="button"
                      onClick={() => resetInputs('driver')}
                      className="login-portal-card login-portal-card--driver group flex flex-col items-center text-center p-4 sm:p-5 min-h-[218px] lg:min-h-[224px] justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    >
                      <div className="relative z-10 flex flex-col items-center w-full">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 via-blue-600 to-blue-700 text-white shadow-lg shadow-blue-600/40 ring-2 ring-white/55 flex items-center justify-center mb-3 transition-transform duration-150 group-hover:scale-105">
                          <Truck className="w-6 h-6 text-white" />
                        </div>
                        <h3 className="text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                          {t('DRIVER PORTAL')}
                        </h3>
                        <p className="text-[11px] font-semibold text-blue-700 dark:text-sky-200 mt-0.5">
                          {t('Delivery / Collection')}
                        </p>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-200/85 mt-2 leading-snug max-w-[24ch]">
                          {t('Assigned delivery cash pickup and supervisor portal.')}
                        </p>
                      </div>

                      <div className="relative z-10 w-full mt-3.5">
                        <span className="w-full min-h-[44px] px-4 py-2 rounded-full bg-gradient-to-r from-sky-500 via-blue-600 to-blue-700 group-hover:brightness-110 text-white font-bold text-xs sm:text-[13px] shadow-lg shadow-blue-700/35 ring-1 ring-white/30 inline-flex items-center justify-center gap-2 transition">
                          <Truck className="w-4 h-4 shrink-0" />
                          <span className="whitespace-nowrap">{t('Driver Login')}</span>
                          <ArrowRight className={`w-4 h-4 shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                        </span>
                      </div>
                    </button>
                  </div>

                  {/* Integrated ERP Capabilities Row */}
                  <div className="pt-3 border-t border-slate-900/10 dark:border-white/15 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {portalCapabilities.map(({ icon: Icon, label }) => (
                      <div
                        key={label}
                        className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-sky-100/85 min-w-0"
                      >
                        <Icon className="w-3.5 h-3.5 text-blue-600 dark:text-sky-300 shrink-0" />
                        <span className="leading-snug truncate">{label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

          {/* FLOW 1: ADMIN LOGIN */}
          {flow === 'admin' && (
            <form
              key="flow-admin"
              onSubmit={handleAdminSubmit}
              className="login-flow-enter login-glass-form-panel p-5 sm:p-6 space-y-4 max-w-md mx-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => resetInputs('select')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-sky-200 hover:text-violet-700 dark:hover:text-white min-h-[36px]"
                >
                  <ChevronLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                  <span>{t('Back to Role Selection')}</span>
                </button>
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-amber-200 flex items-center justify-center shadow">
                  <Crown className="w-5 h-5" />
                </div>
              </div>

              <div className="space-y-0.5">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {t('ADMIN LOGIN')}
                </h3>
                <p className="text-xs text-slate-600 dark:text-sky-100/75">
                  {t('Admin / Owner Authentication (Username & Password)')}
                </p>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                    {t('Admin Username / Employee Code / Email *')}
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="off"
                    value={adminUser}
                    onChange={(e) => setAdminUser(e.target.value)}
                    placeholder={t('Enter username or employee ID')}
                    className="login-glass-input px-3.5 py-2.5"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                    {t('Admin Password *')}
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={adminPass}
                      onChange={(e) => setAdminPass(e.target.value)}
                      placeholder={t('Enter password')}
                      className={`login-glass-input px-3.5 py-2.5 ${isRtl ? 'pl-11' : 'pr-11'} font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPass(!showAdminPass)}
                      className={`absolute ${isRtl ? 'left-3' : 'right-3'} top-1/2 -translate-y-1/2 text-slate-500 dark:text-sky-200/70 hover:text-slate-900 dark:hover:text-white p-1`}
                      aria-label={showAdminPass ? t('Hide password') : t('Show password')}
                    >
                      {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-sky-100/85 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRememberMe(checked);
                    if (!checked) clearRememberedLoginHint();
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                />
                <span>{t('Remember Me on this device (stay logged in for 30 days)')}</span>
              </label>

              <button
                type="submit"
                disabled={lockoutSeconds > 0}
                className="w-full min-h-[46px] py-3 rounded-full bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 hover:brightness-110 disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-lg shadow-violet-700/35 ring-1 ring-white/25 transition flex items-center justify-center gap-2"
              >
                <KeyRound className="w-4 h-4" />
                <span>{t('Verify & Sign In as Admin')}</span>
              </button>
            </form>
          )}

          {/* FLOW 2: SALESMAN / STAFF LOGIN */}
          {flow === 'staff' && (
            <form
              key="flow-staff"
              onSubmit={handleStaffSubmit}
              className="login-flow-enter space-y-4 max-w-xl mx-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => resetInputs('select')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-sky-200 hover:text-emerald-700 dark:hover:text-white min-h-[36px]"
                >
                  <ChevronLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                  <span>{t('Back to Role Selection')}</span>
                </button>
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow">
                  <Users className="w-5 h-5" />
                </div>
              </div>

              {/* Step 1: Branch Selection & Branch Password */}
              <div className="login-glass-form-panel p-4 sm:p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-extrabold text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 shrink-0" />
                    <span>{t('Step 1: Branch Selection & Access Gate')}</span>
                  </span>
                  {selectedBranch && (
                    <span className="font-mono font-bold text-[11px] text-emerald-800 dark:text-emerald-200 ltr-keep">
                      ID: {selectedBranch.branchCode}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                      {t('Working Branch *')}
                    </label>
                    <select
                      value={selectedBranchId}
                      onChange={(e) => setSelectedBranchId(e.target.value)}
                      className="login-glass-input px-3 py-2 font-semibold"
                    >
                      {activeBranches.length === 0 ? (
                        <option value="">
                          {t('No branches loaded')}
                        </option>
                      ) : (
                        activeBranches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.branchCode})
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                      {t('Branch Access Password *')}
                    </label>
                    <div className="relative">
                      <input
                        type={showBranchPass ? 'text' : 'password'}
                        required={erpStore.settings.enforceBranchPasswordForStaff !== false}
                        autoComplete="off"
                        value={branchPassword}
                        onChange={(e) => setBranchPassword(e.target.value)}
                        placeholder={t('Enter branch password')}
                        className={`login-glass-input px-3 py-2 ${isRtl ? 'pl-10' : 'pr-10'} font-mono`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowBranchPass(!showBranchPass)}
                        aria-label={showBranchPass ? t('Hide password') : t('Show password')}
                        className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-1/2 -translate-y-1/2 text-slate-500 dark:text-sky-200/70 hover:text-slate-900 dark:hover:text-white p-1`}
                      >
                        {showBranchPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Step 2: Individual Staff Account */}
              <div className="login-glass-form-panel p-4 sm:p-5 space-y-3 text-xs">
                <span className="font-extrabold text-slate-800 dark:text-white text-xs flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-300 shrink-0" />
                  <span>{t('Step 2: Individual Staff Credentials')}</span>
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                      {t('Staff ID / Username *')}
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      value={staffIdentifier}
                      onChange={(e) => setStaffIdentifier(e.target.value)}
                      placeholder={t('Enter staff ID or username')}
                      className="login-glass-input px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                      {t('Staff Password *')}
                    </label>
                    <div className="relative">
                      <input
                        type={showStaffPass ? 'text' : 'password'}
                        required
                        autoComplete="off"
                        value={staffPassword}
                        onChange={(e) => setStaffPassword(e.target.value)}
                        placeholder={t('Enter password')}
                        className={`login-glass-input px-3 py-2 ${isRtl ? 'pl-10' : 'pr-10'} font-mono`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowStaffPass(!showStaffPass)}
                        aria-label={showStaffPass ? t('Hide password') : t('Show password')}
                        className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-1/2 -translate-y-1/2 text-slate-500 dark:text-sky-200/70 hover:text-slate-900 dark:hover:text-white p-1`}
                      >
                        {showStaffPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-sky-100/85 cursor-pointer select-none px-1">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRememberMe(checked);
                    if (!checked) clearRememberedLoginHint();
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>{t('Remember Me on this device (stay logged in for 30 days)')}</span>
              </label>

              <button
                type="submit"
                disabled={lockoutSeconds > 0}
                className="w-full min-h-[46px] py-3 rounded-full bg-gradient-to-r from-emerald-500 via-emerald-600 to-teal-600 hover:brightness-110 disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-lg shadow-emerald-700/35 ring-1 ring-white/25 transition flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>{t('Verify Branch & Sign In as Staff')}</span>
              </button>
            </form>
          )}

          {/* FLOW 3: SUPERVISOR LOGIN */}
          {flow === 'supervisor' && (
            <form
              key="flow-supervisor"
              onSubmit={handleSupervisorSubmit}
              className="login-flow-enter login-glass-form-panel p-5 sm:p-6 space-y-4 max-w-md mx-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => resetInputs('select')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-sky-200 hover:text-amber-700 dark:hover:text-white min-h-[36px]"
                >
                  <ChevronLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                  <span>{t('Back to Role Selection')}</span>
                </button>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-200">
                    {t('SUPERVISOR LOGIN')}
                  </span>
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 text-white flex items-center justify-center shadow">
                    <ClipboardCheck className="w-5 h-5" />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-500/15 dark:bg-amber-500/20 border border-amber-500/35 text-[11.5px] text-amber-900 dark:text-amber-100 font-medium leading-relaxed">
                {t('Store & Supervisor Portal login for Main Store operations, cash handover confirmation, and authorized branch monitoring.')}
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                    {t('Supervisor Username / Employee Code *')}
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="off"
                    value={supUser}
                    onChange={(e) => setSupUser(e.target.value)}
                    placeholder={t('Enter supervisor ID or username')}
                    className="login-glass-input px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                    {t('Password *')}
                  </label>
                  <div className="relative">
                    <input
                      type={showSupPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={supPass}
                      onChange={(e) => setSupPass(e.target.value)}
                      placeholder={t('Enter password')}
                      className={`login-glass-input px-3.5 py-2.5 ${isRtl ? 'pl-11' : 'pr-11'} font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSupPass(!showSupPass)}
                      aria-label={showSupPass ? t('Hide password') : t('Show password')}
                      className={`absolute ${isRtl ? 'left-3' : 'right-3'} top-1/2 -translate-y-1/2 text-slate-500 dark:text-sky-200/70 hover:text-slate-900 dark:hover:text-white p-1`}
                    >
                      {showSupPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-sky-100/85 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRememberMe(checked);
                    if (!checked) clearRememberedLoginHint();
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>{t('Remember Me on this device (stay logged in for 30 days)')}</span>
              </label>

              <button
                type="submit"
                disabled={lockoutSeconds > 0}
                className="w-full min-h-[46px] py-3 rounded-full bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:brightness-110 disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-lg shadow-amber-700/35 ring-1 ring-white/25 transition flex items-center justify-center gap-2"
              >
                <UserCheck className="w-4 h-4" />
                <span>{t('Sign In to Supervisor Monitor')}</span>
              </button>
            </form>
          )}

          {/* FLOW 4: DRIVER PORTAL LOGIN */}
          {flow === 'driver' && (
            <form
              key="flow-driver"
              onSubmit={handleDriverSubmit}
              className="login-flow-enter login-glass-form-panel p-5 sm:p-6 space-y-4 max-w-md mx-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => resetInputs('select')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-sky-200 hover:text-blue-700 dark:hover:text-white min-h-[36px]"
                >
                  <ChevronLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                  <span>{t('Back to Role Selection')}</span>
                </button>
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-400 to-blue-700 text-white flex items-center justify-center shadow">
                  <Truck className="w-5 h-5" />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-500/15 dark:bg-sky-500/20 border border-blue-500/35 text-[11.5px] text-blue-950 dark:text-sky-100 font-medium leading-relaxed">
                {t('Isolated Driver Portal: View assigned cash pickup bills, record collected cash, and submit challans to Supervisor.')}
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                    {t('Driver Username / Employee Code *')}
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="off"
                    value={driverIdentifier}
                    onChange={(e) => setDriverIdentifier(e.target.value)}
                    placeholder={t('Enter driver username or ID')}
                    className="login-glass-input px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-sky-100 mb-1.5">
                    {t('Driver Password *')}
                  </label>
                  <div className="relative">
                    <input
                      type={showDriverPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={driverPassword}
                      onChange={(e) => setDriverPassword(e.target.value)}
                      placeholder={t('Enter password')}
                      className={`login-glass-input px-3.5 py-2.5 ${isRtl ? 'pl-11' : 'pr-11'} font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowDriverPass(!showDriverPass)}
                      aria-label={showDriverPass ? t('Hide password') : t('Show password')}
                      className={`absolute ${isRtl ? 'left-3' : 'right-3'} top-1/2 -translate-y-1/2 text-slate-500 dark:text-sky-200/70 hover:text-slate-900 dark:hover:text-white p-1`}
                    >
                      {showDriverPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-sky-100/85 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRememberMe(checked);
                    if (!checked) clearRememberedLoginHint();
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>{t('Remember Me on this device (stay logged in for 30 days)')}</span>
              </label>

              <button
                type="submit"
                disabled={lockoutSeconds > 0}
                className="w-full min-h-[46px] py-3 rounded-full bg-gradient-to-r from-sky-500 via-blue-600 to-blue-700 hover:brightness-110 disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-lg shadow-blue-700/35 ring-1 ring-white/25 transition flex items-center justify-center gap-2"
              >
                <Truck className="w-4 h-4" />
                <span>{t('Sign In to Driver Portal')}</span>
              </button>
            </form>
          )}

              {/* Compact Login Restore Status Banner */}
              {(loginRestoreNotice || loginRestoreError) && (
                <div
                  className={`mt-2.5 px-3 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center justify-between gap-2 ${
                    loginRestoreError
                      ? 'bg-rose-500/15 dark:bg-rose-500/20 border-rose-500/40 text-rose-800 dark:text-rose-100'
                      : 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/40 text-emerald-800 dark:text-emerald-100'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {loginRestoreError ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-300" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" />
                    )}
                    <span className="truncate">{loginRestoreError || loginRestoreNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginRestoreError(null);
                      setLoginRestoreNotice(null);
                    }}
                    aria-label={t('Close')}
                    className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Clean Bottom Utility Bar (Backup Restore Kept Hidden From Casual Clicks) */}
              <div className="pt-2.5 mt-3 border-t border-slate-900/10 dark:border-white/15 flex items-center justify-center">
                <button
                  type="button"
                  onClick={openRecoveryModal}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-sky-200 hover:text-blue-900 dark:hover:text-white hover:underline min-h-[32px] px-2"
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('Forgot Password / Super Admin Recovery')}</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Password Reset Request & Super Admin Recovery Modal */}
      {resetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 liquid-glass-backdrop p-4 overflow-y-auto">
          <div className="bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-sky-300/25 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl text-xs my-auto text-slate-900 dark:text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                <span>{t('Password Recovery & Reset')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white font-bold px-2 py-1"
              >
                {t('Close')}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setResetError(null);
                  setResetNotice(null);
                  setResetTab('staff');
                }}
                className={`py-2 rounded-lg font-bold transition ${
                  resetTab === 'staff'
                    ? 'bg-blue-600 text-white shadow'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t('Staff Reset Request')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetError(null);
                  setResetNotice(null);
                  setResetTab('super_admin');
                }}
                className={`py-2 rounded-lg font-bold transition ${
                  resetTab === 'super_admin'
                    ? 'bg-violet-600 text-white shadow'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t('Super Admin Recovery')}
              </button>
            </div>

            {resetError && !isPopupBlockedError(resetError) && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 font-semibold">
                {resetError}
              </div>
            )}
            {resetNotice && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-200 font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{resetNotice}</span>
              </div>
            )}

            {resetTab === 'staff' ? (
              <form onSubmit={handleSubmitPasswordRequest} className="space-y-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Username / Employee Code / Email *')}
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    placeholder={t('Enter username, employee code, or email')}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Reason / Note for Admin *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={resetReason}
                    onChange={(e) => setResetReason(e.target.value)}
                    placeholder={t('Reason for password reset request')}
                    className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Requested New Password (Optional)')}
                  </label>
                  <div className="relative">
                    <input
                      type={showResetPwd ? 'text' : 'password'}
                      value={resetDesiredPassword}
                      onChange={(e) => setResetDesiredPassword(e.target.value)}
                      placeholder={t('Leave blank if Admin should set it')}
                      className={`w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 ${isRtl ? 'pl-9' : 'pr-9'} text-slate-900 dark:text-white font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPwd((s) => !s)}
                      aria-label={showResetPwd ? t('Hide password') : t('Show password')}
                      className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white`}
                    >
                      {showResetPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setResetModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                  >
                    {t('Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={resetSubmitting}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold"
                  >
                    {resetSubmitting ? t('Sending...') : t('Send Request to Admin')}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSuperAdminReset} className="space-y-3">
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px]">
                  {t('Verify Super Admin ownership using your authorized Google Account OR your stored Admin Recovery Code.')}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSaMethod('google_email')}
                    className={`p-2 rounded-xl border font-bold text-[11px] ${
                      saMethod === 'google_email'
                        ? 'border-violet-500 bg-violet-50 dark:bg-violet-950/50 text-violet-800 dark:text-violet-200'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t('Verified Google Email')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaMethod('recovery_code')}
                    className={`p-2 rounded-xl border font-bold text-[11px] ${
                      saMethod === 'recovery_code'
                        ? 'border-violet-500 bg-violet-50 dark:bg-violet-950/50 text-violet-800 dark:text-violet-200'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t('Admin Recovery Code')}
                  </button>
                </div>

                {saMethod === 'google_email' ? (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {t('Signed-in Google Account')}:{' '}
                      <strong className="font-mono text-slate-900 dark:text-white ltr-keep">
                        {erpStore.firebaseUser?.email || t('Not signed in')}
                      </strong>
                    </div>
                    <button
                      type="button"
                      disabled={saBusy}
                      onClick={handleVerifyGoogleForRecovery}
                      className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:opacity-90 text-white font-bold"
                    >
                      {saBusy
                        ? t('Verifying Google Account...')
                        : erpStore.firebaseUser
                        ? t('Switch / Re-verify Google Account')
                        : t('Sign in with Owner Google Account')}
                    </button>
                    {(isEmbeddedIframe() || showEmailFallback) && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                            {t('Embedded Frame Email/Password Fallback')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowEmailFallback((v) => !v)}
                            className="text-[10px] font-bold text-blue-600 dark:text-sky-400 underline"
                          >
                            {showEmailFallback ? t('Hide') : t('Use Email/Password')}
                          </button>
                        </div>
                        {showEmailFallback && (
                          <div className="space-y-1.5">
                            <input
                              type="email"
                              value={fbFallbackEmail}
                              onChange={(e) => setFbFallbackEmail(e.target.value)}
                              placeholder={t('Firebase Email')}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-white"
                            />
                            <input
                              type="password"
                              value={fbFallbackPassword}
                              onChange={(e) => setFbFallbackPassword(e.target.value)}
                              placeholder={t('Firebase Password')}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={saBusy}
                              onClick={handleEmailFallbackSignIn}
                              className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold"
                            >
                              {saBusy ? t('Signing in...') : t('Sign in with Email & Password')}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {t('Admin Recovery Code *')}
                    </label>
                    <div className="relative">
                      <input
                        type={showSaRecCode ? 'text' : 'password'}
                        required
                        autoComplete="off"
                        value={saRecoveryCode}
                        onChange={(e) => setSaRecoveryCode(e.target.value)}
                        placeholder={t('Enter configured recovery code')}
                        className={`w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 ${isRtl ? 'pl-9' : 'pr-9'} text-slate-900 dark:text-white font-mono`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowSaRecCode((s) => !s)}
                        aria-label={showSaRecCode ? t('Hide recovery code') : t('Show recovery code')}
                        className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white`}
                      >
                        {showSaRecCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('New Super Admin Password *')}
                  </label>
                  <div className="relative">
                    <input
                      type={showSaNewPwd ? 'text' : 'password'}
                      required
                      minLength={4}
                      autoComplete="off"
                      value={saNewPassword}
                      onChange={(e) => setSaNewPassword(e.target.value)}
                      placeholder={t('Minimum 4 characters')}
                      className={`w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 ${isRtl ? 'pl-9' : 'pr-9'} text-slate-900 dark:text-white font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSaNewPwd((s) => !s)}
                      aria-label={showSaNewPwd ? t('Hide password') : t('Show password')}
                      className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white`}
                    >
                      {showSaNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Confirm New Password *')}
                  </label>
                  <div className="relative">
                    <input
                      type={showSaConfirmPwd ? 'text' : 'password'}
                      required
                      minLength={4}
                      autoComplete="off"
                      value={saConfirmPassword}
                      onChange={(e) => setSaConfirmPassword(e.target.value)}
                      placeholder={t('Repeat new password')}
                      className={`w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 ${isRtl ? 'pl-9' : 'pr-9'} text-slate-900 dark:text-white font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSaConfirmPwd((s) => !s)}
                      aria-label={showSaConfirmPwd ? t('Hide password') : t('Show password')}
                      className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white`}
                    >
                      {showSaConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={openHiddenBackupModal}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300 font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t('Offline Backup Restore')}</span>
                  </button>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setResetModalOpen(false)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                    >
                      {t('Cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={saBusy}
                      className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-black"
                    >
                      {saBusy ? t('Resetting...') : t('Reset Super Admin Credentials')}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Hidden Admin Offline Backup Restore Modal (Opened from Settings, Super Admin Recovery, or Ctrl+Shift+B) */}
      {backupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 liquid-glass-backdrop p-4 overflow-y-auto">
          <div className="bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-sky-300/25 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl text-xs my-auto text-slate-900 dark:text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>{t('Offline Backup Restore')}</span>
              </h3>
              <button
                type="button"
                disabled={backupRestoring}
                onClick={() => setBackupModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white font-bold px-2 py-1 disabled:opacity-50"
              >
                {t('Close')}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 text-[11px] leading-relaxed">
              {t('Restore branches, stock, and ERP records locally on this computer when offline or when Firebase quota is exhausted. Cloud data is never modified and no dummy files are created.')}
            </div>

            {loginRestoreError && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{loginRestoreError}</span>
              </div>
            )}

            <input
              ref={loginBackupInputRef}
              type="file"
              accept=".json,.zip,.xlsx,.xls,application/json,application/zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => void handleLoginBackupFileSelected(e)}
              className="hidden"
            />

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  {t('Auto-Detected Local Backup')}
                </span>
                {backupDetecting && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>{t('Checking...')}</span>
                  </span>
                )}
              </div>

              {detectedBackup ? (
                <div className="space-y-2">
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                    <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                      {detectedBackup.fileName}
                    </div>
                    {detectedBackup.branchNames.length > 0 && (
                      <div className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
                        <Building2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{detectedBackup.branchNames.join(', ')}</span>
                      </div>
                    )}
                    {detectedBackup.savedAt && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {Number.isFinite(Date.parse(detectedBackup.savedAt))
                          ? new Date(detectedBackup.savedAt).toLocaleString()
                          : detectedBackup.savedAt}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={backupRestoring}
                    onClick={() => void handleRestoreDetectedBackup()}
                    className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 transition"
                  >
                    {backupRestoring ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <RotateCcw className="w-4 h-4" />
                    )}
                    <span>
                      {detectedBackup.branchCount > 0
                        ? t('Restore Auto-Backup ({count} Branch)', {
                            count: detectedBackup.branchCount,
                          })
                        : t('Restore Detected Backup')}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {backupDetecting
                    ? t('Scanning saved auto-backup folder...')
                    : t('No automatic backup file detected on this device.')}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={backupRestoring}
                onClick={() => {
                  setLoginRestoreError(null);
                  loginBackupInputRef.current?.click();
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 transition"
              >
                {backupRestoring ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>{t('Restore Backup File (.json / .xlsx / .zip)')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Premium Responsive Footer */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto shrink-0 pt-2 flex flex-col md:flex-row items-center justify-between gap-2.5 text-[11px] text-slate-700 dark:text-sky-100/80">
        <div className="flex items-center gap-2.5">
          <div className="login-glass-chip w-8 h-8 rounded-full flex items-center justify-center text-blue-700 dark:text-sky-200 shrink-0">
            <MonitorSmartphone className="w-4 h-4" />
          </div>
          <div className={isRtl ? 'text-right' : 'text-left'}>
            <div className="font-bold text-slate-900 dark:text-white leading-tight">
              {t('Desktop & Mobile Ready')}
            </div>
            <div className="text-[10.5px] text-slate-600 dark:text-sky-200/75">
              {t('Windows · Web · Android')}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-center">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white">
            <Zap className="w-3.5 h-3.5 text-blue-600 dark:text-sky-300 shrink-0" />
            <span>{t('Fast · Secure · Reliable')}</span>
          </span>
          <span aria-hidden="true" className="opacity-45 hidden sm:inline">·</span>
          <span className="text-slate-600 dark:text-sky-100/75">
            {t('Secure System')} · {OFFICIAL_SOFTWARE_AUTHOR} (<span className="font-mono ltr-keep">+9779800961009</span>)
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="login-glass-chip px-3 py-1.5 rounded-full font-bold text-slate-900 dark:text-white text-[11px] whitespace-nowrap ltr-keep">
            {OFFICIAL_SOFTWARE_NAME} v{APP_VERSION}
          </div>
          {erpStore.settings.powerButtonsEnabled !== false && <PowerControls inline />}
        </div>
      </footer>
    </div>
  );
};
