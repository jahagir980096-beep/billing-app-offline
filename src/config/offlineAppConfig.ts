/**
 * Billing App — Offline-Only & Single-Branch Configuration
 *
 * This standalone edition operates 100% offline using local IndexedDB +
 * local file/folder/Excel/ZIP backup & restore with zero cloud/Firebase dependency.
 */
export const OFFLINE_ONLY_MODE = true;
export const SINGLE_BRANCH_MODE = true;
export const MAX_ACTIVE_BRANCHES = 1;

export const APP_BRAND_NAME = 'Billing App';
export const APP_COMPANY_SUBTITLE = 'Billing App – Offline POS & Billing System';
export const OFFLINE_IDB_NAME = 'billing_app_offline_v1';
export const OFFLINE_RECOVERY_META_KEY = 'billing_app_local_recovery_meta_v1';
export const DEFAULT_SINGLE_BRANCH_ID = 'br-offline-001';
