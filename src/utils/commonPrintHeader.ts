import { erpStore } from '../services/erpStore';
import { resolveTranslatedName } from '../services/autoTranslate';
import { getPrintFontStack } from '../services/unifiedPrintStyleService';
import { getCountryRulesForCurrency } from './countryRules';

export interface CommonPrintHeaderData {
  branchId: string;
  shopNameEn: string;
  shopNameAr: string;
  branchTitle: string;
  branchCode: string;
  showBranchSubtitle: boolean;
  address: string;
  addressAr: string;
  phone: string;
  crNumber: string;
  vatNumber?: string;
  printRegLabel?: string;
  printTaxLabel?: string;
  logoUrl: string;
}

export interface CommonPrintHeaderOverrides {
  shopNameEn?: string;
  shopNameAr?: string;
  branchTitle?: string;
  address?: string;
  addressAr?: string;
  phone?: string;
  crNumber?: string;
  vatNumber?: string;
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isGenericShopPlaceholder(val?: string | null): boolean {
  const clean = String(val || '').trim().toLowerCase();
  return !clean || clean === 'my erp shop' || clean === 'my shop erp' || clean === 'shop erp';
}

/**
 * Single Source of Truth for ALL printable modules (Sales Invoice, Cash Sale, Shop Access,
 * Daily Cash Closing, Reports, Stock Master, Cashbook, Party Statements).
 *
 * Strictly resolves branding from the active/document branch record with zero hardcoded branch names
 * and zero cross-branch data leakage. Works automatically for all existing and future branches.
 */
export function resolveCommonPrintHeaderData(
  branchId?: string | null,
  overrides?: CommonPrintHeaderOverrides
): CommonPrintHeaderData {
  const settings = erpStore.settings;
  const isAll = branchId === 'ALL';
  const rawBranchId =
    !isAll && branchId
      ? branchId
      : erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL'
      ? erpStore.openedBranchId
      : erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL'
      ? erpStore.activeBranchId
      : erpStore.getDefaultBranchId();

  const resolvedBranchId = isAll ? 'ALL' : erpStore.resolveCanonicalBranchId(rawBranchId);
  const branch = !isAll
    ? erpStore.branches.find((b) => erpStore.isSameBranch(b.id, resolvedBranchId)) || null
    : null;

  const liveBranchShopName = (branch?.shopName || '').trim();
  const liveBranchName = (branch?.name || '').trim();
  const nonGenericGlobalShopName = !isGenericShopPlaceholder(settings.shopNameEn)
    ? (settings.shopNameEn || '').trim()
    : '';

  const shopNameEn =
    (overrides?.shopNameEn || '').trim() ||
    liveBranchShopName ||
    liveBranchName ||
    nonGenericGlobalShopName ||
    (isAll ? 'MY ERP SHOP' : erpStore.getBranchName(resolvedBranchId));

  const branchTitle =
    (overrides?.branchTitle || '').trim() ||
    (isAll ? 'All Branches' : liveBranchName || erpStore.getBranchName(resolvedBranchId));

  const branchCode = !isAll && branch?.branchCode ? branch.branchCode.trim() : '';

  // All print headers show Shop Name, Address, and Mobile Number only (no extra branch subtitle line)
  const showBranchSubtitle = false;

  const address =
    (overrides?.address || '').trim() ||
    (branch?.address || '').trim() ||
    (settings.addressEn || '').trim();

  const rawAddressAr =
    (overrides?.addressAr || '').trim() ||
    (branch?.addressAr || '').trim() ||
    (address ? resolveTranslatedName(address, 'ar') : '');
  const addressAr =
    rawAddressAr && rawAddressAr.trim() !== address.trim() ? rawAddressAr.trim() : '';

  const phone =
    (overrides?.phone || '').trim() ||
    (branch?.phone || '').trim() ||
    (settings.phone || '').trim();

  const countryRules = getCountryRulesForCurrency(settings.currency);

  const rawCrNumber =
    (overrides?.crNumber || '').trim() ||
    (branch ? (branch.taxGstNumber || '').trim() : (settings.crNumber || '').trim());
  const crNumber = /^(10984523\/qar|10984523)$/i.test(rawCrNumber) ? '' : rawCrNumber;

  const vatNumber =
    (overrides?.vatNumber || '').trim() ||
    (settings.vatNumber || '').trim();

  const shopNameMatchesLiveBranch =
    Boolean(liveBranchShopName) &&
    shopNameEn.trim().toLowerCase() === liveBranchShopName.trim().toLowerCase();

  const rawAr =
    (overrides?.shopNameAr || '').trim() ||
    (branch?.shopNameAr || '').trim() ||
    resolveTranslatedName(shopNameEn, 'ar') ||
    (shopNameMatchesLiveBranch && settings.shopNameAr && !isGenericShopPlaceholder(settings.shopNameEn)
      ? settings.shopNameAr.trim()
      : '');

  const shopNameAr = rawAr && rawAr.trim() !== shopNameEn.trim() ? rawAr.trim() : '';

  const logoUrl = !isAll ? erpStore.getDocumentLogoUrl(resolvedBranchId) || '' : '';

  return {
    branchId: resolvedBranchId,
    shopNameEn,
    shopNameAr,
    branchTitle,
    branchCode,
    showBranchSubtitle,
    address,
    addressAr,
    phone,
    crNumber,
    vatNumber,
    printRegLabel: countryRules.printRegLabel,
    printTaxLabel: countryRules.printTaxLabel,
    logoUrl,
  };
}

export interface CommonPrintHeaderHtmlOptions {
  layout: 'a4' | 'a5' | 'thermal58' | 'thermal76' | 'thermal80';
  documentTitle: string;
  documentSubtitle?: string;
  rightMetaHtml?: string;
  dir?: 'ltr' | 'rtl';
  showLogo?: boolean;
}

/**
 * Renders the exact Sales Invoice Maroon Masthead (A4/A5) or Centered Bilingual Masthead (Thermal 58/76/80mm)
 * as self-contained inline HTML for HTML-based print builders (Shop Access Print, Daily Cash Closing Print, etc.).
 */
export function renderCommonPrintHeaderHtml(
  data: CommonPrintHeaderData,
  opts: CommonPrintHeaderHtmlOptions
): string {
  const isThermal =
    opts.layout === 'thermal58' || opts.layout === 'thermal76' || opts.layout === 'thermal80';
  const compact58 = opts.layout === 'thermal58';
  const isA5 = opts.layout === 'a5';
  const showLogo = opts.showLogo !== false;
  const unifiedFont = getPrintFontStack();
  const arabicFont = `'Noto Sans Arabic', ${unifiedFont}`;

  if (isThermal) {
    const arFont = compact58 ? 12.5 : opts.layout === 'thermal76' ? 14 : 15;
    const enFont = compact58 ? 12 : opts.layout === 'thermal76' ? 13.5 : 14.5;
    const metaFont = compact58 ? 9.5 : 10.5;
    const docFont = compact58 ? 11.5 : 13;

    return `
      <div data-erp-common-invoice-header="true" style="font-family: ${unifiedFont}; text-align: center; border-bottom: 1.5px solid #000000; padding-bottom: ${compact58 ? 6 : 8}px; margin-bottom: ${compact58 ? 7 : 9}px; word-break: break-word;">
        ${
          showLogo && data.logoUrl
            ? `<div style="margin-bottom: 4px;"><img src="${escapeHtml(data.logoUrl)}" alt="${escapeHtml(data.shopNameEn)}" style="max-height: ${compact58 ? 36 : 44}px; max-width: ${compact58 ? 120 : 160}px; object-fit: contain; margin: 0 auto; display: block;" /></div>`
            : ''
        }
        <div style="font-size: ${enFont}px; font-weight: 800; letter-spacing: 0.3px; text-transform: uppercase; color: #000000; line-height: 1.25;">${escapeHtml(data.shopNameEn)}</div>
        ${
          data.shopNameAr
            ? `<div dir="rtl" style="font-family: ${arabicFont}; font-size: ${arFont}px; font-weight: 700; color: #000000; line-height: 1.35;">${escapeHtml(data.shopNameAr)}</div>`
            : ''
        }
        ${
          data.showBranchSubtitle
            ? `<div style="font-size: ${metaFont + 0.5}px; font-weight: 700; color: #000000; margin-top: 2px;">${escapeHtml(data.branchTitle)}${data.branchCode ? ` (${escapeHtml(data.branchCode)})` : ''}</div>`
            : ''
        }
        ${
          data.address
            ? `<div style="font-size: ${metaFont}px; color: #111827; margin-top: 2px;">${escapeHtml(data.address)}</div>`
            : ''
        }
        ${
          data.addressAr
            ? `<div dir="rtl" style="font-family: ${arabicFont}; font-size: ${metaFont}px; color: #111827; margin-top: 1px; line-height: 1.3;">${escapeHtml(data.addressAr)}</div>`
            : ''
        }
        ${
          data.phone
            ? `<div style="font-size: ${metaFont}px; font-family: ${unifiedFont}; font-variant-numeric: tabular-nums; color: #111827; direction: ltr; margin-top: 1px;">Mob No: ${escapeHtml(data.phone)}</div>`
            : ''
        }
        ${
          data.crNumber
            ? `<div style="font-size: ${Math.max(8.5, metaFont - 0.5)}px; font-family: ${unifiedFont}; font-variant-numeric: tabular-nums; color: #111827; direction: ltr; margin-top: 1px;">${escapeHtml(data.printRegLabel || 'CR')}: ${escapeHtml(data.crNumber)}</div>`
            : ''
        }
        ${
          data.printTaxLabel && data.vatNumber
            ? `<div style="font-size: ${Math.max(8.5, metaFont - 0.5)}px; font-family: ${unifiedFont}; font-variant-numeric: tabular-nums; color: #111827; direction: ltr; margin-top: 1px;">${escapeHtml(data.printTaxLabel)}: ${escapeHtml(data.vatNumber)}</div>`
            : ''
        }
        ${
          opts.documentTitle
            ? `<div style="margin-top: 6px; padding-top: 5px; border-top: 1px dashed #000000; font-size: ${docFont}px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px; color: #000000;">${escapeHtml(opts.documentTitle)}</div>`
            : ''
        }
        ${
          opts.documentSubtitle
            ? `<div style="font-size: ${Math.max(8.5, metaFont - 0.5)}px; color: #334155; margin-top: 2px;">${escapeHtml(opts.documentSubtitle)}</div>`
            : ''
        }
        ${opts.rightMetaHtml || ''}
      </div>
    `;
  }

  // A4 / A5 Classic Bilingual Maroon Masthead (100% matching Sales Invoice Header)
  const metaParts = [
    data.showBranchSubtitle ? `${data.branchTitle}${data.branchCode ? ` (${data.branchCode})` : ''}` : '',
    data.address,
    data.phone ? `Tel: ${data.phone}` : '',
    data.crNumber ? `${data.printRegLabel || 'CR'}: ${data.crNumber}` : '',
    data.printTaxLabel && data.vatNumber ? `${data.printTaxLabel}: ${data.vatNumber}` : '',
  ].filter(Boolean);

  const logoSize = isA5 ? 44 : 54;
  const monogram = (data.shopNameEn || 'ER').slice(0, 2).toUpperCase();

  return `
    <header data-erp-common-invoice-header="true" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; border-bottom: 2px solid #781239; padding-bottom: ${isA5 ? 8 : 10}px; margin-bottom: ${isA5 ? 10 : 14}px; font-family: ${unifiedFont};">
      <div style="display: flex; align-items: center; gap: ${isA5 ? 9 : 12}px; min-width: 0;">
        ${
          showLogo && data.logoUrl
            ? `<img src="${escapeHtml(data.logoUrl)}" alt="${escapeHtml(data.shopNameEn)}" style="width: ${logoSize}px; height: ${logoSize}px; object-fit: contain; border: 1px solid rgba(120,18,57,0.35); border-radius: 4px; padding: 2px; flex-shrink: 0; background: #ffffff;" />`
            : showLogo
            ? `<div style="width: ${logoSize}px; height: ${logoSize}px; background: #781239; color: #ffffff; display: flex; flex-direction: column; align-items: center; justify-content: center; font-weight: 700; border-radius: 4px; flex-shrink: 0; line-height: 1;"><span style="font-size: ${isA5 ? 15 : 18}px; letter-spacing: -0.5px;">${escapeHtml(monogram)}</span><span style="font-size: 7px; text-transform: uppercase; letter-spacing: 0.8px; margin-top: 2px;">ERP</span></div>`
            : ''
        }
        <div style="min-width: 0;">
          <div style="font-size: ${isA5 ? 15 : 19}px; font-weight: 800; letter-spacing: 0.3px; color: #781239; text-transform: uppercase; line-height: 1.2;">${escapeHtml(data.shopNameEn)}</div>
          ${
            data.shopNameAr
              ? `<div dir="rtl" style="font-family: ${arabicFont}; font-size: ${isA5 ? 14 : 17}px; font-weight: 700; color: #781239; line-height: 1.3; text-align: left;">${escapeHtml(data.shopNameAr)}</div>`
              : ''
          }
          ${
            metaParts.length > 0
              ? `<div style="font-size: ${isA5 ? 9.5 : 10.5}px; color: #5c1a36; margin-top: 2px; line-height: 1.35;">${escapeHtml(metaParts.join(' • '))}</div>`
              : ''
          }
          ${
            data.addressAr
              ? `<div dir="rtl" style="font-family: ${arabicFont}; font-size: ${isA5 ? 9.5 : 10.5}px; color: #5c1a36; margin-top: 1px; line-height: 1.3; text-align: left;">${escapeHtml(data.addressAr)}</div>`
              : ''
          }
        </div>
      </div>
      <div style="text-align: right; flex-shrink: 0; font-variant-numeric: tabular-nums;">
        ${
          opts.documentTitle
            ? `<div style="font-size: ${isA5 ? 12.5 : 15}px; font-weight: 800; color: #781239; text-transform: uppercase; letter-spacing: 0.3px;">${escapeHtml(opts.documentTitle)}</div>`
            : ''
        }
        ${
          opts.documentSubtitle
            ? `<div style="font-size: ${isA5 ? 9.5 : 10.5}px; color: #475569; margin-top: 2px;">${escapeHtml(opts.documentSubtitle)}</div>`
            : ''
        }
        ${opts.rightMetaHtml || ''}
      </div>
    </header>
  `;
}

export interface CommonPrintFooterHtmlOptions {
  layout: 'a4' | 'a5' | 'thermal58' | 'thermal76' | 'thermal80';
  signatures?: string[];
  noteText?: string;
  printedAtLabel?: string;
}

/**
 * Renders the unified MY ERP SHOP Common Print Footer (Signatures + Branch Name + Timestamp)
 * for all HTML-based print builders so every document shares the exact same bottom design.
 */
export function renderCommonPrintFooterHtml(
  data: CommonPrintHeaderData,
  opts: CommonPrintFooterHtmlOptions
): string {
  const isThermal =
    opts.layout === 'thermal58' || opts.layout === 'thermal76' || opts.layout === 'thermal80';
  const sigs = (opts.signatures || []).filter(Boolean);
  const sigHtml =
    sigs.length > 0
      ? `<div class="erp-common-signatures" style="grid-template-columns: repeat(${Math.min(3, sigs.length)}, minmax(0, 1fr));">
          ${sigs
            .map(
              (label) =>
                `<div><div class="erp-common-sig-line"></div><div class="erp-common-sig-label">${escapeHtml(label)}</div></div>`
            )
            .join('')}
        </div>`
      : '';
  const printedStamp = opts.printedAtLabel || new Date().toLocaleString();
  if (isThermal) {
    return `
      ${sigHtml}
      <footer data-erp-common-print-footer="true" class="erp-common-footer">
        ${opts.noteText ? `<div style="font-weight: 700; margin-bottom: 2px;">${escapeHtml(opts.noteText)}</div>` : ''}
        <div>${escapeHtml(data.shopNameEn)}${data.showBranchSubtitle ? ` • ${escapeHtml(data.branchTitle)}` : ''}</div>
        <div>${escapeHtml(printedStamp)}</div>
      </footer>
    `;
  }
  return `
    ${sigHtml}
    <footer data-erp-common-print-footer="true" class="erp-common-footer">
      <span>${escapeHtml(data.shopNameEn)}${data.showBranchSubtitle ? ` — ${escapeHtml(data.branchTitle)}` : ''}${opts.noteText ? ` • ${escapeHtml(opts.noteText)}` : ''}</span>
      <span>Printed: ${escapeHtml(printedStamp)}</span>
    </footer>
  `;
}
