/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Offline-First Local Staff Auth & Secure Admin Password Verification Service.
 * Operates 100% locally with zero Firebase Auth or network calls.
 */
import { EmployeeUser } from '../types/erp';
import {
  checkAdminConfirmLockout,
  isAdminRole,
  isSuperAdmin,
  recordAdminConfirmAttempt,
  verifySecret,
} from './security';

export interface SecondaryAuthProvisionResult {
  provisioned: boolean;
  uid?: string;
  skippedReason?: string;
  error?: string;
}

export async function provisionStaffAuthSecondaryApp(
  email: string | undefined,
  passwordPlain: string | undefined
): Promise<SecondaryAuthProvisionResult> {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanPassword = (passwordPlain || '').trim();
  if (!cleanEmail || cleanPassword.length < 4) {
    return {
      provisioned: false,
      skippedReason: 'Saved encrypted staff password locally (Offline Mode).',
    };
  }
  return {
    provisioned: true,
    uid: `local-${Date.now().toString(36)}`,
    skippedReason: 'Offline Mode: Staff account provisioned in local encrypted store.',
  };
}

export async function sendStaffPasswordResetSecondaryApp(
  email: string | undefined
): Promise<{ sent: boolean; message: string }> {
  const cleanEmail = (email || '').trim().toLowerCase();
  return {
    sent: false,
    message: cleanEmail
      ? `Offline Mode: Reset password directly in Staff Management for ${cleanEmail}.`
      : 'Offline Mode: Reset staff password directly in Staff Management.',
  };
}

export async function fetchAuditNetworkContext(): Promise<{
  ipAddress: string;
  rateLimited?: boolean;
  retryAfterSec?: number;
}> {
  return { ipAddress: 'local-offline-device' };
}

export interface AdminPasswordVerifyOptions {
  currentUser: EmployeeUser;
  password: string;
  requireSuperAdmin?: boolean;
  resolveLatestAdminRecord?: (userId: string) => EmployeeUser | undefined;
}

export interface AdminPasswordVerifyResult {
  verified: boolean;
  ipAddress: string;
  error?: string;
  locked?: boolean;
  remainingAttempts?: number;
  remainingSeconds?: number;
}

export async function verifyAdminPasswordSecurely(
  options: AdminPasswordVerifyOptions
): Promise<AdminPasswordVerifyResult> {
  const { currentUser, password, requireSuperAdmin = false, resolveLatestAdminRecord } = options;

  const lock = checkAdminConfirmLockout();
  if (lock.locked) {
    return {
      verified: false,
      ipAddress: 'local-offline-device',
      locked: true,
      remainingAttempts: 0,
      remainingSeconds: lock.remainingSeconds,
      error: `Too many failed confirmation attempts. Locked for ${lock.remainingSeconds}s.`,
    };
  }

  const latest = resolveLatestAdminRecord ? resolveLatestAdminRecord(currentUser.id) : currentUser;
  const activeActor = latest || currentUser;
  if (!activeActor || activeActor.status !== 'active' || activeActor.isDeleted) {
    return {
      verified: false,
      ipAddress: 'local-offline-device',
      error: 'Your admin account is inactive or archived. Re-login required.',
    };
  }
  const hasRequiredRole = requireSuperAdmin
    ? isSuperAdmin(activeActor.role)
    : isAdminRole(activeActor.role);
  if (!hasRequiredRole) {
    return {
      verified: false,
      ipAddress: 'local-offline-device',
      error: requireSuperAdmin
        ? 'Access Denied: Only Super Admin can perform this action.'
        : 'Access Denied: Only Admin or Super Admin can perform this action.',
    };
  }

  const trimmed = (password || '').trim();
  if (!trimmed) {
    return {
      verified: false,
      ipAddress: 'local-offline-device',
      error: 'Please enter your current Admin password.',
    };
  }

  const localPasswordMatch =
    Boolean(activeActor.passwordHash) && verifySecret(trimmed, activeActor.passwordHash);

  if (!localPasswordMatch) {
    const attempt = recordAdminConfirmAttempt(false, 5, 60);
    return {
      verified: false,
      ipAddress: 'local-offline-device',
      locked: attempt.locked,
      remainingAttempts: attempt.remainingAttempts,
      remainingSeconds: attempt.remainingSeconds,
      error: attempt.locked
        ? `Too many failed confirmation attempts. Locked for ${attempt.remainingSeconds}s.`
        : `Incorrect Admin password. (${attempt.remainingAttempts} attempts remaining)`,
    };
  }

  recordAdminConfirmAttempt(true, 5, 60);
  return {
    verified: true,
    ipAddress: 'local-offline-device',
  };
}
