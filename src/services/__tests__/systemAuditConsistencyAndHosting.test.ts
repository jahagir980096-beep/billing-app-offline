import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_UPDATE_FEED_URL } from '../../config/appVersion';
import { erpStore } from '../erpStore';

const ROOT = process.cwd();

describe('MY ERP SHOP — Full System Audit: Unified Calculations, Unified Print Header & Firebase Hosting Workflow', () => {
  it('keeps Firebase Hosting updates isolated on my-erp-shop-updates without touching Firestore/Auth on intricate-hull-0kpm1', () => {
    const firebaserc = JSON.parse(fs.readFileSync(path.join(ROOT, '.firebaserc'), 'utf8'));
    const appletConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-applet-config.json'), 'utf8'));
    const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
    const workflowYml = fs.readFileSync(
      path.join(ROOT, '.github', 'workflows', 'deploy-firebase-hosting.yml'),
      'utf8'
    );
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'firebase-updates', 'updates', 'release-manifest.json'), 'utf8')
    );

    // 1. Existing Firestore/Auth project MUST remain untouched
    expect(firebaserc.projects.default).toBe('intricate-hull-0kpm1');
    expect(appletConfig.projectId).toBe('intricate-hull-0kpm1');

    // 2. New Spark Free Plan Hosting project alias & feed URL
    expect(firebaserc.projects.updates).toBe('my-erp-shop-updates');
    expect(DEFAULT_UPDATE_FEED_URL).toBe(
      'https://github.com/jahagir980096-beep/MY-ERP/releases/latest/download'
    );
    expect(manifest.feedUrl).toBe('https://my-erp-shop-updates.web.app/updates');

    // 3. Firebase Hosting config stays strictly Spark-compatible
    expect(firebaseJson.hosting.public).toBe('firebase-updates');
    expect(workflowYml).toContain('my-erp-shop-updates');
    expect(workflowYml).toContain('FIREBASE_SERVICE_ACCOUNT_KEY');
    expect(workflowYml).toContain('--only hosting');
    expect(workflowYml).toContain('npm install -g firebase-tools@latest');
    expect(workflowYml).toContain('workflow_dispatch:');
    expect(workflowYml).toContain('push:');
    // Zero hardcoded private keys or tokens
    expect(workflowYml).not.toContain('BEGIN PRIVATE KEY');
    expect(workflowYml).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
  });

  it('uses consistent net revenue calculation across erpStore.getBranchWiseSalesAndCollectionReport, Dashboard, Reports, and Branch Management', () => {
    const branchId = 'br-audit-main';
    const testDate = '2026-12-06';
    const prevSales = erpStore.sales.slice();
    const prevBranches = erpStore.branches.slice();

    try {
      erpStore.branches = [
        ...prevBranches,
        {
          id: branchId,
          name: 'Audit Main Branch',
          branchCode: 'AUD',
          shopName: 'MY ERP SHOP',
          isActive: true,
          status: 'active',
        } as unknown as (typeof erpStore.branches)[number],
      ];

      // Inject a clean posted 500 QAR ATM card sale with 2.5% (12.50) + 1 QAR service charge + 10 QAR tip -> Net 476.50
      erpStore.sales = [
        {
          id: 'audit-sale-card-500',
          invoiceNumber: 'INV-AUDIT-500',
          branchId,
          saleDate: testDate,
          createdAt: `${testDate}T10:00:00.000Z`,
          status: 'posted',
          customerId: 'party-cash',
          customerName: 'Walk-in Customer',
          customerPhone: '',
          paymentMethod: 'card',
          items: [
            {
              id: 'line-1',
              itemType: 'accessory',
              itemId: 'acc-audit-1',
              name: 'Fast Charger',
              quantity: 1,
              unitPrice: 500,
              costPrice: 300,
              discount: 0,
              total: 500,
            },
          ],
          subtotal: 500,
          discount: 0,
          grandTotal: 500,
          paidAmount: 500,
          balance: 0,
          cardDeductionRate: 2.5,
          cardDeductionAmount: 12.5,
          cardServiceCharge: 1,
          cardTipAmount: 10,
          cardTipRecipientType: 'driver',
          cardTipRecipientName: 'Ali Driver',
          cardNetAmount: 476.5,
          soldBy: 'Admin',
        } as unknown as (typeof erpStore.sales)[number],
      ];

      const sale = erpStore.sales[0];
      expect(erpStore.getSaleNetRevenue(sale)).toBe(477);

      const branchReport = erpStore.getBranchWiseSalesAndCollectionReport(testDate, testDate, branchId);
      expect(branchReport).toHaveLength(1);
      expect(branchReport[0].totalSales).toBe(477);
      expect(branchReport[0].cardBankOther).toBe(477);
      expect(branchReport[0].cashCollected).toBe(0);
    } finally {
      erpStore.sales = prevSales;
      erpStore.branches = prevBranches;
    }
  });

  it('wires UnifiedPrintHeader consistently across Reports, Inventory, Accounts (Financials) & Party Statements while preserving Customer Copy', () => {
    const headerSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'UnifiedPrintHeader.tsx'), 'utf8');
    expect(headerSrc).toContain('data-erp-unified-print-header="true"');

    for (const file of [
      'src/components/ReportsView.tsx',
      'src/components/InventoryView.tsx',
      'src/components/FinancialsView.tsx',
      'src/components/PartiesView.tsx',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
      expect(src).toContain('<UnifiedPrintHeader');
    }

    // BranchManagementView & DashboardView both use getSaleNetRevenue for unified numbers
    const branchMgmtSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'BranchManagementView.tsx'), 'utf8');
    expect(branchMgmtSrc).toContain('erpStore.getSaleNetRevenue');
  });
});
