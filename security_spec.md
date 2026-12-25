# Security Specification - My Shop ERP

## 1. Data Invariants
1. **Authenticated Access**: All ERP operations require an authenticated Firebase session with valid credentials.
2. **Terminal Invoices & Non-Tampering**: Once a purchase or sale invoice is marked `posted`, its original prices, items, historical branch/employee snapshots, and totals remain preserved for audits and reprints.
3. **IMEI Uniqueness**: A mobile device cannot be re-purchased or added as `in_stock` if another active item already holds that `imei1`.
4. **Immutable Governance Audit Trail (`erp_audit_logs`)**: Every Branch Management and Staff Management lifecycle mutation (`BRANCH_CREATED`, `BRANCH_UPDATED`, `BRANCH_DEACTIVATED`, `BRANCH_ACTIVATED`, `BRANCH_DELETED`, `STAFF_CREATED`, `STAFF_UPDATED`, `STAFF_TRANSFERRED`, `STAFF_DEACTIVATED`, `STAFF_ACTIVATED`, `STAFF_DELETED`) writes an append-only record to `/erp_audit_logs/{logId}` (`allow update, delete: if false`) with password hashes scrubbed.
5. **Safe Soft Delete Only for Branches & Staff**: Hard-deleting documents in `/branches/{branchId}` or `/users/{userId}` is permanently forbidden at the Firestore rule layer (`allow delete: if false`). Archival is strictly Admin-only, requires re-verified Admin password confirmation (rate-limited with lockout), passes automated dependency checks, and preserves historical snapshots and printer configurations.
6. **Deactivated Branch Operational Lock & Immediate Session Invalidation**: Deactivating or archiving a branch blocks new POS sales, purchases, vouchers, cashbook entries, transfers, service jobs, stock adjustments, and branch-level staff logins while keeping 100% read/report/reprint access intact. Deactivating, resetting password, or archiving a staff account increments `sessionVersion` to force immediate logout on active terminals.
7. **Printer Configuration Isolation & 4-Level Fallback**: Printer configurations (Epson TM-U220, Zebra GC420t 52x25mm, thermal/A4/warranty templates) are never deleted during branch/staff archival or backup restore.
8. **Session-Safe Staff Provisioning**: Creating or resetting staff Firebase Auth credentials uses an isolated Secondary Firebase App instance so the Admin's active Firebase session is never replaced or signed out.

## 2. Attack Payloads & Security Verification
1. **Unauthenticated Read**: Attempting to read `/sales`, `/branches`, `/users`, or `/erp_audit_logs` without Firebase Auth token -> Must return `PERMISSION_DENIED`.
2. **Hard-Delete Branch Tampering**: Attempting `DELETE /branches/{branchId}` directly via client SDK -> Must return `PERMISSION_DENIED` (`allow delete: if false`).
3. **Hard-Delete Employee Tampering**: Attempting `DELETE /users/{userId}` directly via client SDK -> Must return `PERMISSION_DENIED` (`allow delete: if false`).
4. **Governance Audit Log Modification/Deletion**: Attempting `UPDATE` or `DELETE` on `/erp_audit_logs/{logId}` -> Must return `PERMISSION_DENIED` (`allow update, delete: if false`).
5. **Invalid Audit Action Injection**: Attempting to create `/erp_audit_logs/{logId}` with arbitrary `actionType` or oversized string (> 300 chars) -> Must return `PERMISSION_DENIED`.
6. **Oversized Branch/Staff Field Poisoning**: Submitting branch name > 100 chars, branchCode > 30 chars, or invalid status -> Must return `PERMISSION_DENIED`.
7. **Unverified Admin Email Spoof**: Attempting protected backup settings mutation with `email == 'jahagir8525@gmail.com'` when `email_verified == false` -> Must return `PERMISSION_DENIED`.
8. **Invalid Document ID Poisoning**: Attempting to write `/erp_audit_logs/../../evil` or 200-char ID -> Rejected by `isValidId()`.
9. **Deactivated Branch Billing Bypass**: Attempting to post a POS sale, purchase, voucher, transfer, or cashbook entry for an inactive/archived branch -> Rejected by `assertBranchOperational()`.
10. **Archived/Deactivated Staff Session Replay**: Active staff terminal after Admin deactivation, password reset, or soft-delete -> Immediately logged out via real-time `onSnapshot` `sessionVersion` / `status` / `isDeleted` check.
11. **Brute-Force Admin Confirmation Modal**: Exceeding 5 failed Admin password attempts on safe soft-delete confirmation -> Rate-limited and locked out on client + server `/api/admin/audit-context`.
12. **Protected Backup Settings Hijack**: Non-admin user attempting to mutate `adminCloudEmail` or `adminBackupEmail` on `/settings/general` -> Must return `PERMISSION_DENIED`.
