import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Branch Cash Voucher Notification Open Fix & Slim Android Bundle Safety', () => {
  it('opens OfficialCashVoucherModal directly from NotificationBell with strict branch isolation and fallback deep-linking', () => {
    const bellSrc = fs.readFileSync(path.join(ROOT, 'src/components/NotificationBell.tsx'), 'utf8');
    const routingSrc = fs.readFileSync(path.join(ROOT, 'src/utils/notificationRouting.ts'), 'utf8');
    expect(bellSrc).toContain("import { OfficialCashVoucherModal } from './OfficialCashVoucherModal';");
    expect(bellSrc).toContain('findAuthorizedCashVoucherForNotification(n, currentUser)');
    expect(bellSrc).toContain('setPreviewVoucher(matchedVoucher);');
    expect(bellSrc).toContain('createPortal(');
    expect(bellSrc).toContain('<OfficialCashVoucherModal');
    expect(routingSrc).toContain('export function isCashVoucherNotification(');
    expect(routingSrc).toContain('export function findAuthorizedCashVoucherForNotification(');
    expect(routingSrc).toContain('erpStore.dailyCashVouchers.find((v) => v.id === rawId)');
    expect(routingSrc).toContain('CV-\\d{4}-\\d+');
    expect(routingSrc).toContain('isAdminRole(user.role)');
    expect(routingSrc).toContain('resolveCanonicalBranchId(branchId)');
  });

  it('handles DailyCashVoucher deep-links in DailyCashManagementView while preserving closing record routing and F9 safety', () => {
    const cashSrc = fs.readFileSync(path.join(ROOT, 'src/components/DailyCashManagementView.tsx'), 'utf8');
    expect(cashSrc).toContain("import { OfficialCashVoucherModal } from './OfficialCashVoucherModal';");
    expect(cashSrc).toContain('erpStore.dailyCashRecords.find((r) => r.id === rawId)');
    expect(cashSrc).toContain('erpStore.dailyCashVouchers.find((v) => v.id === rawId)');
    expect(cashSrc).toContain('String(v.voucherNumber || \'\').toLowerCase() === rawIdLower');
    expect(cashSrc).toContain('resolveBranchCashCollectionById(rawId)');
    expect(cashSrc).toContain('setPreviewVoucher(targetVoucher);');
    expect(cashSrc).toContain('closingPrintState || previewVoucher');
    expect(cashSrc).toContain('<OfficialCashVoucherModal');
  });

  it('excludes only unused public/assets/aistudio chat screenshots from Git and the Android APK bundle', () => {
    const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    expect(gitignore).toContain('public/assets/aistudio/');
    expect(fs.existsSync(path.join(ROOT, 'android/app/src/main/assets/public/assets/aistudio'))).toBe(false);

    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['android:sync']).toContain('android/app/src/main/assets/public/assets/aistudio');

    const workflow = fs.readFileSync(
      path.join(ROOT, '.github/workflows/publish-github-release.yml'),
      'utf8'
    );
    expect(workflow).toContain('android/app/src/main/assets/public/assets/aistudio');
    expect(workflow).toContain('java-version: \'21\'');
  });
});
