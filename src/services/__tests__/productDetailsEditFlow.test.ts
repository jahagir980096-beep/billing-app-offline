import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import { hashSecretSync } from '../security';
import { EmployeeUser, MobileDevice } from '../../types/erp';

const EMP_PASS = 'emp#edit2026';
const OTHER_PASS = 'other#pass99';

const SALES_EMP: EmployeeUser = {
  id: 'emp-prod-edit-1',
  employeeCode: 'PE-01',
  username: 'pe.sales',
  name: 'Rafi Staff',
  email: 'rafi@example.com',
  phone: '+97450003333',
  role: 'branch_admin',
  branchId: 'br-main',
  authorizedBranchIds: ['br-main'],
  passwordHash: hashSecretSync(EMP_PASS),
  allowedModules: ['dashboard', 'inventory'],
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const OTHER_EMP: EmployeeUser = {
  id: 'emp-prod-edit-2',
  employeeCode: 'PE-02',
  username: 'pe.other',
  name: 'Other Staff',
  email: 'other@example.com',
  phone: '+97450004444',
  role: 'salesman',
  branchId: 'br-main',
  authorizedBranchIds: ['br-main'],
  passwordHash: hashSecretSync(OTHER_PASS),
  allowedModules: ['dashboard', 'inventory'],
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('Product Details / Barcode Manager Bug Fixes (Foreground Stacking, F2 Edit, Password Gate, RAM Persistence)', () => {
  const originalMobiles = [...erpStore.mobilePhones];
  const originalEmployees = [...erpStore.employees];

  beforeEach(() => {
    erpStore.employees = [SALES_EMP, OTHER_EMP];
  });

  afterEach(() => {
    erpStore.mobilePhones = [...originalMobiles];
    erpStore.employees = [...originalEmployees];
  });

  it('persists RAM updates cleanly from both updateProductFromBarcode (Barcode Manager) and updateProductCategoryOrDetails (Product Details)', async () => {
    const mob: MobileDevice = {
      id: 'mob-ram-test-1',
      branchId: 'br-main',
      brand: 'Samsung',
      model: 'Galaxy S25',
      nameEn: 'Samsung Galaxy S25',
      productCode: 'SG-S25-TEST',
      barcode: '11009988',
      imei1: '',
      ram: '8GB',
      storage: '256GB',
      storageRam: '8GB / 256GB',
      color: 'Black',
      purchasePrice: 2100,
      sellingPrice: 2600,
      warrantyPeriod: '1 Year',
      status: 'in_stock',
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    erpStore.mobilePhones = [mob, ...originalMobiles];

    // 1. Update RAM via Barcode Manager Edit
    await erpStore.updateProductFromBarcode(
      {
        id: mob.id,
        itemType: 'mobile',
        nameEn: mob.nameEn!,
        itemCode: mob.productCode!,
        barcode: mob.barcode!,
        brand: mob.brand,
        model: mob.model,
        ram: '12GB',
        storage: '512GB',
        sellingPrice: 2700,
      },
      SALES_EMP.name,
      SALES_EMP.role
    );

    const afterBarcodeEdit = erpStore.mobilePhones.find((m) => m.id === mob.id);
    expect(afterBarcodeEdit?.ram).toBe('12GB');
    expect(afterBarcodeEdit?.storage).toBe('512GB');
    expect(afterBarcodeEdit?.storageRam).toBe('12GB / 512GB');

    // 2. Update RAM via Product Details Edit
    await erpStore.updateProductCategoryOrDetails(
      {
        itemId: mob.id,
        module: 'mobile',
        ram: '16GB',
        storage: '1TB',
      },
      SALES_EMP.name,
      SALES_EMP.role
    );

    const afterDetailsEdit = erpStore.mobilePhones.find((m) => m.id === mob.id);
    expect(afterDetailsEdit?.ram).toBe('16GB');
    expect(afterDetailsEdit?.storage).toBe('1TB');
    expect(afterDetailsEdit?.storageRam).toBe('16GB / 1TB');
  });

  it('strictly verifies ONLY the logged-in employee own password before entering Edit Mode', () => {
    expect(erpStore.verifyLoggedInEmployeePassword(SALES_EMP, '')).toBe(false);
    expect(erpStore.verifyLoggedInEmployeePassword(SALES_EMP, 'wrong-password')).toBe(false);
    // Another employee's valid password must NEVER unlock SALES_EMP edit mode
    expect(erpStore.verifyLoggedInEmployeePassword(SALES_EMP, OTHER_PASS)).toBe(false);
    // Own password succeeds
    expect(erpStore.verifyLoggedInEmployeePassword(SALES_EMP, EMP_PASS)).toBe(true);
  });

  it('enforces foreground portal z-index hierarchy, F2 Edit visibility on double-click, capture-phase F2 handling, password modal, and RAM UI in Barcode Manager & Product Details', () => {
    const rootDir = path.resolve(__dirname, '../../..');

    const detailsSrc = fs.readFileSync(path.join(rootDir, 'src/components/ProductStockDetailsModal.tsx'), 'utf8');
    const barcodeSrc = fs.readFileSync(path.join(rootDir, 'src/components/BarcodeManagerView.tsx'), 'utf8');
    const inventorySrc = fs.readFileSync(path.join(rootDir, 'src/components/InventoryView.tsx'), 'utf8');
    const addSrc = fs.readFileSync(path.join(rootDir, 'src/components/UnifiedAddProductModal.tsx'), 'utf8');
    const stickerSrc = fs.readFileSync(path.join(rootDir, 'src/components/UnifiedBarcodeSticker.tsx'), 'utf8');
    const pwdSrc = fs.readFileSync(path.join(rootDir, 'src/components/EmployeeEditPasswordModal.tsx'), 'utf8');

    // 1. Strict foreground portal layering: Add (110) < Details (120) < Edit (130) < Barcode Print (140) < Password Modal (150)
    expect(addSrc).toContain('z-[110]');
    expect(addSrc).toContain('createPortal');

    expect(detailsSrc).toContain('z-[120]');
    expect(detailsSrc).toContain('createPortal');
    expect(detailsSrc).toContain('data-testid="product-details-f2-edit-btn"');
    expect(detailsSrc).toContain("t('F2 Edit')");
    expect(detailsSrc).toContain('EmployeeEditPasswordModal');
    expect(detailsSrc).toContain("window.addEventListener('keydown', handleModalHotkeys, true)");

    expect(barcodeSrc).toContain('z-[130]');
    expect(barcodeSrc).toContain('createPortal');
    expect(barcodeSrc).toContain('EmployeeEditPasswordModal');
    expect(barcodeSrc).toContain('if (e.key !== \'F2\' || isReadOnly || editTarget || readOnlyDetailsTarget || pendingEditRow) return;');
    expect(barcodeSrc).toContain("editTarget.ram");

    expect(inventorySrc).toContain("z-[130]");
    expect(inventorySrc).toContain("z-[110]");
    expect(inventorySrc).toContain('createPortal');
    expect(inventorySrc).toContain('EmployeeEditPasswordModal');

    expect(stickerSrc).toContain('z-[140]');
    expect(stickerSrc).toContain('createPortal');

    expect(pwdSrc).toContain('z-[150]');
    expect(pwdSrc).toContain('createPortal');
    expect(pwdSrc).toContain('verifyLoggedInEmployeePassword');
  });
});
