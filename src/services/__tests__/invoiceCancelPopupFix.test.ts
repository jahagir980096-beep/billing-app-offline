import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';

const ROOT = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Invoice Cancel Popup Duplicate Bug Fix & Compact Liquid Glass Sizing', () => {
  it('guards CancelConfirmDialog against duplicate confirm/cancel invocations and enforces compact content-fitted centered sizing', () => {
    const src = readSource('src/components/CancelConfirmDialog.tsx');

    // Single-fire guard prevents rapid double-click or Enter+click from firing action twice
    expect(src).toContain('const actionFiredRef = useRef(false);');
    expect(src).toContain('if (actionFiredRef.current) return;');
    expect(src).toContain('actionFiredRef.current = true;');

    // Compact, content-fitted, centered, non-fullscreen modal sizing with Apple Liquid Glass preserved
    expect(src).toContain('flex items-center justify-center p-4');
    expect(src).toContain('liquid-glass-backdrop');
    expect(src).toContain('liquid-glass-modal');
    expect(src).toContain('liquid-glass-btn-press');
    expect(src).toContain('w-fit min-w-[260px] max-w-[min(92vw,360px)] max-h-[85dvh] overflow-y-auto');

    // Must never render dialog panel as full-screen
    expect(src).not.toMatch(/role="alertdialog"[\s\S]{0,200}(h-screen|w-screen|min-h-screen|inset-0)/);
  });

  it('prevents duplicate popups on SalesBillingView Back, Escape, F3 Cancel, and Admin Invoice Cancellation', () => {
    const src = readSource('src/components/SalesBillingView.tsx');

    // Re-entrant guard on requestSalesCancel
    expect(src).toContain('if (cancelConfirmModalOpen) return;');

    // Clears parent dirty flag synchronously before navigating back
    expect(src).toMatch(/executeSalesCancelTarget[\s\S]*?onDirtyChange\?\.\(false\);[\s\S]*?if \(target === 'back' && onBack\)/);

    // Honors defaultPrevented and stops immediate propagation on Escape so App.tsx cannot stack a second popup
    expect(src).toContain('if (e.defaultPrevented) {');
    expect(src).toMatch(/if \(e\.key === 'Escape' && noOtherModalOpen && isSalesDirty\)[\s\S]{0,140}e\.stopImmediatePropagation\(\);/);

    // In-flight single-execution lock on Admin Invoice Cancellation
    expect(src).toContain('const cancelInvoiceInFlightRef = useRef(false);');
    expect(src).toContain('if (!authModal.targetSaleId || cancelInvoiceInFlightRef.current) return;');
    expect(src).toContain('cancelInvoiceInFlightRef.current = false;');

    // Admin Invoice Cancellation modal rendered in a centered, content-fitted Liquid Glass Portal
    expect(src).toContain('data-erp-invoice-auth-dialog="true"');
    expect(src).toContain('w-fit min-w-[280px] max-w-[min(92vw,400px)] max-h-[85dvh] overflow-y-auto');
  });

  it('prevents App.tsx from opening a second CancelConfirmDialog on Sales/Purchase Back or dirty Escape', () => {
    const appSrc = readSource('src/App.tsx');
    const purchaseSrc = readSource('src/components/PurchaseManagementView.tsx');

    // All 5 SalesBillingView routes pass confirmedClose: true so confirming Back never triggers App's dialog a second time
    const salesMatches = appSrc.match(/<SalesBillingView[\s\S]*?onBack=\{\(\) => handleStepBack\(\{ confirmedClose: true \}\)\}/g) || [];
    expect(salesMatches.length).toBe(5);

    // PurchaseManagementView also passes confirmedClose: true and clears dirty state before onBack
    expect(appSrc).toMatch(/<PurchaseManagementView[\s\S]*?onBack=\{\(\) => handleStepBack\(\{ confirmedClose: true \}\)\}/);
    expect(purchaseSrc).toContain('if (purchaseCancelModalOpen) return;');
    expect(purchaseSrc).toMatch(/executePurchaseCancelAction[\s\S]*?onDirtyChange\?\.\(false\);[\s\S]*?if \(action === 'back'\)/);

    // App.tsx defers dirty Sales/Purchase Escape handling to the active billing view and prevents propagation
    expect(appSrc).toContain('const isDirtyBillingCancelOwner =');
    expect(appSrc).toContain('if (isDirtyBillingCancelOwner) return;');
    expect(appSrc).toContain("document.querySelector('[data-erp-invoice-auth-dialog=\"true\"]')");

    // Other ERP confirmation dialogs remain intact
    expect(appSrc).toContain('isOpen={Boolean(pendingNavConfirm)}');
    expect(appSrc).toContain('<CancelGuardProvider>');
  });

  it('cancels a posted sales invoice strictly once in erpStore and rejects duplicate cancellation without double stock restoration', () => {
    const suffix = `cancel-test-${Date.now()}`;
    const branchId = erpStore.branches[0]?.id || 'br-main';
    const watchId = `watch-${suffix}`;
    const saleId = `sale-${suffix}`;

    erpStore.watches.push({
      id: watchId,
      branchId,
      brand: 'Casio',
      model: 'Test Watch',
      barcode: `BC-${suffix}`,
      stock: 5,
      purchasePrice: 100,
      sellingPrice: 150,
      createdAt: new Date().toISOString(),
    } as any);

    erpStore.sales.push({
      id: saleId,
      invoiceNumber: `INV-${suffix}`,
      branchId,
      saleDate: new Date().toISOString().slice(0, 10),
      type: 'watch',
      customerName: 'Walk-in Customer',
      items: [
        {
          itemId: watchId,
          itemType: 'watch',
          itemName: 'Casio Test Watch',
          barcode: `BC-${suffix}`,
          quantity: 2,
          unitPrice: 150,
          costPrice: 100,
          total: 300,
        },
      ],
      subtotal: 300,
      discount: 0,
      grandTotal: 300,
      paidAmount: 300,
      balanceDue: 0,
      paymentMethod: 'cash',
      status: 'posted',
      createdAt: new Date().toISOString(),
    } as any);

    try {
      // Before confirmation (simulating user clicking Cancel/No): invoice stays posted and stock untouched
      const beforeSale = erpStore.sales.find((s) => s.id === saleId);
      const beforeWatch = erpStore.watches.find((w) => w.id === watchId);
      expect(beforeSale?.status).toBe('posted');
      expect(beforeWatch?.stock).toBe(5);

      // Confirm once: invoice cancelled cleanly and stock restored exactly once (5 + 2 = 7)
      erpStore.cancelSalesInvoice(saleId, 'Customer cancelled', 'Test Admin', undefined, 'super_admin');
      expect(beforeSale?.status).toBe('cancelled');
      expect(beforeWatch?.stock).toBe(7);

      // Second/duplicate invocation must be rejected and stock must remain 7 (no double restoration)
      expect(() =>
        erpStore.cancelSalesInvoice(saleId, 'Duplicate attempt', 'Test Admin', undefined, 'super_admin')
      ).toThrow('Invoice is already cancelled');
      expect(beforeWatch?.stock).toBe(7);
    } finally {
      erpStore.sales = erpStore.sales.filter((s) => s.id !== saleId);
      erpStore.watches = erpStore.watches.filter((w) => w.id !== watchId);
    }
  });
});
