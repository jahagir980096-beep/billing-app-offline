import {
  buildUnifiedPrintCss,
  getPrintFontStack,
  PRINT_GOOGLE_FONTS_LINK_HTML,
} from '../services/unifiedPrintStyleService';
import {
  isDesktopPrinterBridgeAvailable,
  tryElectronSilentHtmlPrint,
} from '../services/networkPrintTransport';

export interface DirectPrintOptions {
  pageCss: string;
  extraCss?: string;
  title?: string;
  printerName?: string;
  dir?: 'ltr' | 'rtl';
  excludeGlobalStyles?: boolean;
  /** When true on Windows Electron Desktop App, prints silently to the installed OS printer. */
  silent?: boolean;
  /** When true in Electron silent mode, strictly blocks OS print dialog fallback if the requested printer is unavailable. */
  strictSilentPrinter?: boolean;
  /** Callback invoked when Electron silent printing fails (e.g. PRINTER_NOT_FOUND) so callers can display an error instead of printing to the wrong printer. */
  onSilentPrintError?: (err: { code?: string; error?: string; printerName?: string }) => void;
  /** Optional callback invoked once the print job completes (used for sequential separate print jobs such as Customer Copy then Shop Copy). */
  onAfterPrint?: () => void;
  copies?: number;
}

const PRINT_IFRAME_ID = '__erp_direct_print_iframe';
const PRINT_SHEET_ID = '__erp_direct_print_sheet';
const PRINT_SHEET_STYLE_ID = '__erp_direct_print_sheet_style';

function isMobileOrIosPrintEnv(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
  const isAndroid = /Android/i.test(ua);
  const isTouchCompact =
    ((navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window) &&
    window.innerWidth < 1024;
  return isIos || isAndroid || isTouchCompact;
}

function buildPrintTitle(options: DirectPrintOptions): string {
  const rawBaseTitle = options.title || 'ERP Direct Print';
  const cleanPrinter = (options.printerName || '').trim();
  return cleanPrinter && !rawBaseTitle.toLowerCase().includes(cleanPrinter.toLowerCase())
    ? `${rawBaseTitle} [${cleanPrinter}]`
    : rawBaseTitle;
}

/**
 * Synchronous in-document print sheet for iOS Safari / Mobile browsers.
 *
 * Mobile Safari ignores or blanks out `iframe.contentWindow.print()` on 0×0/hidden iframes
 * and drops the print call completely if executed asynchronously after `await` / `setTimeout`.
 * Mounting a print-only container directly in `document.body` and calling `window.print()`
 * synchronously inside the tap handler preserves the user gesture and isolates the exact receipt.
 */
function runInDocumentSheetPrint(bodyHtml: string, options: DirectPrintOptions): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const prevSheet = document.getElementById(PRINT_SHEET_ID);
  if (prevSheet && prevSheet.parentNode) prevSheet.parentNode.removeChild(prevSheet);
  const prevStyle = document.getElementById(PRINT_SHEET_STYLE_ID);
  if (prevStyle && prevStyle.parentNode) prevStyle.parentNode.removeChild(prevStyle);

  const originalTitle = document.title;
  const targetTitle = buildPrintTitle(options);

  const styleEl = document.createElement('style');
  styleEl.id = PRINT_SHEET_STYLE_ID;
  styleEl.textContent = `
    #${PRINT_SHEET_ID} {
      display: none !important;
    }
    @media print {
      @page {
        ${options.pageCss}
      }
      html, body {
        display: block !important;
        margin: 0 !important;
        padding: 0 !important;
        width: auto !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
        position: static !important;
        background: #ffffff !important;
        color: #000000 !important;
        color-scheme: light !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body > *:not(#${PRINT_SHEET_ID}) {
        display: none !important;
      }
      #${PRINT_SHEET_ID} {
        display: block !important;
        position: static !important;
        width: 100% !important;
        height: auto !important;
        overflow: visible !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      #${PRINT_SHEET_ID},
      #${PRINT_SHEET_ID} *,
      #${PRINT_SHEET_ID} *::before,
      #${PRINT_SHEET_ID} *::after {
        box-sizing: border-box !important;
      }
      #${PRINT_SHEET_ID} .no-print {
        display: none !important;
      }
      ${
        options.excludeGlobalStyles
          ? ''
          : `
      #${PRINT_SHEET_ID} *:not([dir="rtl"]):not(.barcode-sticker):not(.barcode-sticker *),
      #${PRINT_SHEET_ID} *:not([dir="rtl"]):not(.barcode-sticker):not(.barcode-sticker *)::before,
      #${PRINT_SHEET_ID} *:not([dir="rtl"]):not(.barcode-sticker):not(.barcode-sticker *)::after {
        font-family: ${getPrintFontStack()} !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      #${PRINT_SHEET_ID} [dir="rtl"] {
        font-family: 'Noto Sans Arabic', ${getPrintFontStack()} !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      ${buildUnifiedPrintCss()}
      `
      }
      ${options.extraCss || ''}
    }
  `;
  document.head.appendChild(styleEl);

  const sheet = document.createElement('div');
  sheet.id = PRINT_SHEET_ID;
  sheet.setAttribute('dir', options.dir || 'ltr');
  sheet.innerHTML = bodyHtml;
  document.body.appendChild(sheet);

  let cleaned = false;
  let afterPrintNotified = false;
  const notifyAfterPrint = () => {
    if (afterPrintNotified) return;
    afterPrintNotified = true;
    options.onAfterPrint?.();
  };
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.title = originalTitle;
    if (sheet.parentNode) sheet.parentNode.removeChild(sheet);
    if (styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    notifyAfterPrint();
  };

  window.addEventListener('afterprint', cleanup, { once: true });

  try {
    document.title = targetTitle;
    window.print();
  } catch {
    cleanup();
    return;
  }

  window.setTimeout(notifyAfterPrint, 500);
  window.setTimeout(cleanup, 60000);
}

function collectHeadStylesHtml(options?: DirectPrintOptions): string {
  if (typeof document === 'undefined') return '';
  const nodes = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'));
  if (options?.excludeGlobalStyles) {
    // Only keep external font stylesheets (e.g., Google Fonts for Arabic/Unicode), never bill/global print CSS
    return nodes
      .filter((el) => el.tagName === 'LINK')
      .map((el) => {
        const href = (el as HTMLLinkElement).href;
        return href && (href.includes('fonts.googleapis') || href.includes('fonts.gstatic'))
          ? `<link rel="stylesheet" href="${href}" />`
          : '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return nodes
    .map((el) => {
      if (el.tagName === 'LINK') {
        const href = (el as HTMLLinkElement).href;
        return href ? `<link rel="stylesheet" href="${href}" />` : '';
      }
      const css = el.textContent || '';
      // Strip any @page rules injected by other modals so explicit options.pageCss always wins
      const cleaned = css.replace(/@page\s*\{[^}]*\}/gi, '');
      return `<style>${cleaned}</style>`;
    })
    .join('\n');
}

export function printHtmlInHiddenIframe(bodyHtml: string, options: DirectPrintOptions): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const cleanPrinter = (options.printerName || '').trim();
  const fullTitle = buildPrintTitle(options);

  // On mobile / iOS Safari (outside Electron Desktop App), use synchronous in-document print sheet
  // so the user gesture token is preserved and AirPrint / Save as PDF actually opens.
  if (!(options.silent && isDesktopPrinterBridgeAvailable()) && isMobileOrIosPrintEnv()) {
    runInDocumentSheetPrint(bodyHtml, options);
    return;
  }

  const existing = document.getElementById(PRINT_IFRAME_ID);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }

  const iframe = document.createElement('iframe');
  iframe.id = PRINT_IFRAME_ID;
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
  const iframeWin = iframe.contentWindow;
  if (!iframeDoc || !iframeWin) {
    runInDocumentSheetPrint(bodyHtml, options);
    return;
  }

  const headStyles = collectHeadStylesHtml(options);
  const safeTitle = fullTitle.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const billContainmentCss = options.excludeGlobalStyles
    ? ''
    : `
    html, body {
      box-sizing: border-box !important;
    }
    *, *::before, *::after {
      box-sizing: border-box !important;
    }
    body > *:not(.print-receipt-58mm):not(.print-receipt-76mm):not(.print-receipt-80mm) {
      max-width: 100% !important;
      overflow-x: hidden !important;
    }
    table {
      max-width: 100% !important;
    }
    img, svg {
      max-width: 100% !important;
    }
    `;
  const htmlDoc = `<!DOCTYPE html>
<html lang="en" dir="${options.dir || 'ltr'}">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  ${PRINT_GOOGLE_FONTS_LINK_HTML}
  ${headStyles}
  <style id="__erp_direct_print_overrides">
    @page {
      ${options.pageCss}
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      width: auto !important;
      height: auto !important;
      min-height: 0 !important;
      max-height: none !important;
      overflow: visible !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    ${
      options.excludeGlobalStyles
        ? ''
        : `
    *:not([dir="rtl"]):not(.barcode-sticker):not(.barcode-sticker *),
    *:not([dir="rtl"]):not(.barcode-sticker):not(.barcode-sticker *)::before,
    *:not([dir="rtl"]):not(.barcode-sticker):not(.barcode-sticker *)::after {
      font-family: ${getPrintFontStack()} !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    [dir="rtl"] {
      font-family: 'Noto Sans Arabic', ${getPrintFontStack()} !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    ${buildUnifiedPrintCss()}
    `
    }
    ${billContainmentCss}
    .no-print {
      display: none !important;
    }
    ${options.extraCss || ''}
    @media print {
      @page {
        ${options.pageCss}
      }
      .no-print {
        display: none !important;
      }
      ${options.extraCss || ''}
    }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`;

  const runHiddenIframePrint = () => {
    iframeDoc.open();
    iframeDoc.write(htmlDoc);
    iframeDoc.close();

    let printed = false;
    let waitingStarted = false;
    let afterPrintNotified = false;
    const notifyAfterPrint = () => {
      if (afterPrintNotified) return;
      afterPrintNotified = true;
      options.onAfterPrint?.();
    };
    const cleanup = () => {
      notifyAfterPrint();
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 500);
    };

    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      try {
        iframeWin.onafterprint = cleanup;
      } catch {}
      try {
        iframeWin.focus();
        iframeWin.print();
      } catch {
        runInDocumentSheetPrint(bodyHtml, options);
        return;
      }
      // In browsers where window.print() is blocking/synchronous, invoke callback cleanly right after dialog closes
      window.setTimeout(notifyAfterPrint, 350);
      window.setTimeout(cleanup, 60000);
    };

    const waitAndPrint = async () => {
      if (waitingStarted || printed) return;
      waitingStarted = true;
      try {
        const links = Array.from(iframeDoc.querySelectorAll('link[rel="stylesheet"]')) as HTMLLinkElement[];
        const linkPromises = links.map(
          (lnk) =>
            new Promise<void>((resolve) => {
              if (lnk.sheet) {
                resolve();
                return;
              }
              lnk.addEventListener('load', () => resolve(), { once: true });
              lnk.addEventListener('error', () => resolve(), { once: true });
            })
        );
        const fontsReady = (iframeDoc as any).fonts?.ready;
        const waits: Promise<unknown>[] = [...linkPromises];
        if (fontsReady && typeof fontsReady.then === 'function') {
          waits.push(fontsReady);
        }
        if (waits.length > 0) {
          await Promise.race([Promise.all(waits), new Promise((r) => window.setTimeout(r, 1200))]);
        }
      } catch {}
      iframeWin.requestAnimationFrame(() => {
        iframeWin.requestAnimationFrame(() => {
          window.setTimeout(triggerPrint, 60);
        });
      });
    };

    iframe.onload = () => waitAndPrint();
    if (iframeDoc.readyState === 'complete') {
      waitAndPrint();
    } else {
      window.setTimeout(waitAndPrint, 900);
    }
  };

  // Optional Native Silent OS Print in Windows Electron Desktop App.
  // Never attempts to bypass Web Browser print dialog security; runs strictly when Electron IPC bridge is present.
  if (options.silent && isDesktopPrinterBridgeAvailable()) {
    void tryElectronSilentHtmlPrint({
      html: htmlDoc,
      printerName: cleanPrinter || undefined,
      silent: true,
      copies: options.copies,
    }).then((res) => {
      if (res.ok) {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        options.onAfterPrint?.();
        return;
      }
      // STRICT SAFETY: Never silently route to the wrong OS default printer when PRINTER_NOT_FOUND or strictSilentPrinter is enabled.
      if (res.code === 'PRINTER_NOT_FOUND' || options.strictSilentPrinter || options.onSilentPrintError) {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        options.onSilentPrintError?.({
          code: res.code,
          error:
            res.error ||
            `Installed printer "${cleanPrinter || 'Unknown'}" was not found on this PC. Print cancelled to avoid printing on the wrong printer.`,
          printerName: cleanPrinter || undefined,
        });
        return;
      }
      runHiddenIframePrint();
    });
    return;
  }

  runHiddenIframePrint();
}

export function printElementInHiddenIframe(
  element: HTMLElement | null,
  options: DirectPrintOptions
): void {
  if (!element) {
    if (typeof window !== 'undefined') window.print();
    return;
  }
  printHtmlInHiddenIframe(element.outerHTML, options);
}
