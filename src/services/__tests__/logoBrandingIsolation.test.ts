import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { erpStore } from '../erpStore';
import {
  OFFICIAL_SOFTWARE_AUTHOR,
  OFFICIAL_SOFTWARE_ICON_URL,
  OFFICIAL_SOFTWARE_LOGO_URL,
  OFFICIAL_SOFTWARE_NAME,
} from '../../components/SoftwareBrandLogo';

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');

describe('MY ERP SHOP — Official Software Logo & Strict Company/Branch Logo Isolation', () => {
  const originalBranches = [...erpStore.branches];
  const originalSettingsLogo = erpStore.settings.logoUrl;
  const originalActiveBranch = erpStore.activeBranchId;
  const originalOpenedBranch = erpStore.openedBranchId;

  afterEach(() => {
    erpStore.branches = [...originalBranches];
    erpStore.settings = { ...erpStore.settings, logoUrl: originalSettingsLogo };
    erpStore.activeBranchId = originalActiveBranch;
    erpStore.openedBranchId = originalOpenedBranch;
  });

  it('1. Official Software Logo assets and multi-resolution Windows ICO exist and are valid', () => {
    const requiredAssets = [
      'public/brand/my-erp-shop-logo.png',
      'public/brand/my-erp-shop-icon-64.png',
      'public/brand/my-erp-shop-icon-192.png',
      'public/brand/my-erp-shop-icon-512.png',
      'public/favicon.ico',
      'build/icon.ico',
      'build/icon.png',
    ];

    for (const relPath of requiredAssets) {
      const absPath = path.join(ROOT_DIR, relPath);
      expect(fs.existsSync(absPath), `Missing asset: ${relPath}`).toBe(true);
      expect(fs.statSync(absPath).size, `Empty asset: ${relPath}`).toBeGreaterThan(500);
    }

    // Verify build/icon.ico has valid Windows ICO header and includes 256px + standard sizes
    const icoBuf = fs.readFileSync(path.join(ROOT_DIR, 'build/icon.ico'));
    expect(icoBuf.readUInt16LE(0)).toBe(0); // reserved
    expect(icoBuf.readUInt16LE(2)).toBe(1); // type = ICO
    const iconCount = icoBuf.readUInt16LE(4);
    expect(iconCount).toBeGreaterThanOrEqual(5);

    const sizes: number[] = [];
    for (let i = 0; i < iconCount; i++) {
      const off = 6 + i * 16;
      sizes.push(icoBuf.readUInt8(off) || 256);
    }
    expect(sizes).toContain(256);
    expect(sizes).toContain(48);
    expect(sizes).toContain(32);
    expect(sizes).toContain(16);

    // Verify official branding constants
    expect(OFFICIAL_SOFTWARE_NAME).toBe('MY ERP SHOP');
    expect(OFFICIAL_SOFTWARE_AUTHOR).toBe('by Jahagir');
    expect(OFFICIAL_SOFTWARE_LOGO_URL).toBe('/brand/my-erp-shop-logo.png');
    expect(OFFICIAL_SOFTWARE_ICON_URL).toBe('/brand/my-erp-shop-icon-64.png');
  });

  it('2. Electron Builder Windows NSIS configuration wires build/icon.ico for EXE and installer shortcuts', () => {
    const builderYml = fs.readFileSync(path.join(ROOT_DIR, 'electron/electron-builder.yml'), 'utf8');
    expect(builderYml).toContain('icon: build/icon.ico');
    expect(builderYml).toContain('installerIcon: build/icon.ico');
    expect(builderYml).toContain('uninstallerIcon: build/icon.ico');
    expect(builderYml).toContain('installerHeaderIcon: build/icon.ico');
    expect(builderYml).toContain('- build/icon.ico');
    expect(builderYml).toContain('- build/icon.png');
  });

  it('3. Branch logos stay strictly isolated per branch and automatically switch when changing active branch', () => {
    const now = new Date().toISOString();
    const companyLogo = 'data:image/png;base64,COMPANY_LOGO_DATA';
    const branchALogo = 'data:image/png;base64,BRANCH_A_LOGO_DATA';
    const branchBLogo = 'data:image/png;base64,BRANCH_B_LOGO_DATA';

    erpStore.settings = { ...erpStore.settings, logoUrl: companyLogo };
    erpStore.branches = [
      {
        id: 'br-iso-a',
        branchCode: 'ISO-A',
        shopName: 'Branch A Shop',
        name: 'Branch A',
        logoUrl: branchALogo,
        address: 'Doha A',
        phone: '+97411111111',
        email: 'a@shop.test',
        managerName: 'Mgr A',
        username: 'branch_a',
        passwordHash: 'hash',
        permissions: [],
        isActive: true,
        status: 'active',
        createdAt: now,
      },
      {
        id: 'br-iso-b',
        branchCode: 'ISO-B',
        shopName: 'Branch B Shop',
        name: 'Branch B',
        logoUrl: branchBLogo,
        address: 'Doha B',
        phone: '+97422222222',
        email: 'b@shop.test',
        managerName: 'Mgr B',
        username: 'branch_b',
        passwordHash: 'hash',
        permissions: [],
        isActive: true,
        status: 'active',
        createdAt: now,
      },
      {
        id: 'br-iso-c',
        branchCode: 'ISO-C',
        shopName: 'Branch C Shop',
        name: 'Branch C',
        logoUrl: '',
        address: 'Doha C',
        phone: '+97433333333',
        email: 'c@shop.test',
        managerName: 'Mgr C',
        username: 'branch_c',
        passwordHash: 'hash',
        permissions: [],
        isActive: true,
        status: 'active',
        createdAt: now,
      },
    ];

    // Branch A resolves ONLY Branch A logo
    expect(erpStore.getBranchOwnLogoUrl('br-iso-a')).toBe(branchALogo);
    expect(erpStore.getDocumentLogoUrl('br-iso-a')).toBe(branchALogo);

    // Branch B resolves ONLY Branch B logo (never Branch A's logo)
    expect(erpStore.getBranchOwnLogoUrl('br-iso-b')).toBe(branchBLogo);
    expect(erpStore.getDocumentLogoUrl('br-iso-b')).toBe(branchBLogo);

    // Branch C has no branch-specific logo -> own logo is empty, document logo falls back to Company Logo (never Branch A/B)
    expect(erpStore.getBranchOwnLogoUrl('br-iso-c')).toBe('');
    expect(erpStore.getDocumentLogoUrl('br-iso-c')).toBe(companyLogo);

    // Switching active branch automatically updates the resolved logo
    erpStore.openedBranchId = null;
    erpStore.activeBranchId = 'br-iso-a';
    expect(erpStore.getBranchOwnLogoUrl()).toBe(branchALogo);
    expect(erpStore.getDocumentLogoUrl()).toBe(branchALogo);

    erpStore.activeBranchId = 'br-iso-b';
    expect(erpStore.getBranchOwnLogoUrl()).toBe(branchBLogo);
    expect(erpStore.getDocumentLogoUrl()).toBe(branchBLogo);

    erpStore.activeBranchId = 'ALL';
    expect(erpStore.getBranchOwnLogoUrl('ALL')).toBe('');
    expect(erpStore.getDocumentLogoUrl('ALL')).toBe(companyLogo);
  });

  it('4. Official Software Logo NEVER substitutes for Company/Branch logo on shop documents', () => {
    const now = new Date().toISOString();
    erpStore.settings = { ...erpStore.settings, logoUrl: '' };
    erpStore.branches = [
      {
        id: 'br-empty',
        branchCode: 'EMP-1',
        shopName: 'No Logo Branch',
        name: 'No Logo Branch',
        logoUrl: '',
        address: 'Doha',
        phone: '+97444444444',
        email: 'empty@shop.test',
        managerName: 'Mgr',
        username: 'empty_br',
        passwordHash: 'hash',
        permissions: [],
        isActive: true,
        status: 'active',
        createdAt: now,
      },
    ];

    // When neither branch nor company uploaded a logo, documents receive empty string (NEVER the Software Logo)
    expect(erpStore.getDocumentLogoUrl('br-empty')).toBe('');
    expect(erpStore.getDocumentLogoUrl('br-empty')).not.toBe(OFFICIAL_SOFTWARE_LOGO_URL);
    expect(erpStore.getDocumentLogoUrl('ALL')).toBe('');

    // Even if someone passes the Software Logo path into branch/company settings, document resolver blocks cross-contamination
    erpStore.branches[0].logoUrl = OFFICIAL_SOFTWARE_LOGO_URL;
    expect(erpStore.getBranchOwnLogoUrl('br-empty')).toBe('');
    expect(erpStore.getDocumentLogoUrl('br-empty')).toBe('');
  });
});
