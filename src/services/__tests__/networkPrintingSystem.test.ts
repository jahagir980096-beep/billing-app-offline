import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import net from 'node:net';
import { createRequire } from 'node:module';

import {
  DEFAULT_EPSON_TM_U220_CONFIG,
  buildEpsonTmU220EscPosDocument,
  buildEpsonTmU220TestPrintEscPos,
  dispatchEpsonTmU220EscPos,
  getEpsonTmU220Columns,
  sanitizeEpsonTmU220Config,
} from '../epsonTmU220Engine';
import {
  DEFAULT_ZEBRA_GC420T_CONFIG,
  sanitizeZebraGC420tConfig,
} from '../zebraConfigService';
import {
  buildTestBarcodeItem,
  buildZebraConfigZpl,
  mmToZebraDots,
  zebraPrinterTransport,
} from '../zebraPrinterEngine';
import {
  DEFAULT_BARCODE_PRINTER_PROFILE,
  DEFAULT_BILL_PRINTER_PROFILE,
  formatConnectionModeLabel,
  mergeBarcodeProfileIntoZebraConfig,
  mergeBillProfileIntoEpsonConfig,
  modalFormatToPaperSize,
  paperSizeToModalFormat,
  printerProfileStore,
  profileModeToZebraConnectionType,
} from '../printerProfileService';
import {
  DEFAULT_NETWORK_PRINTER_PORT,
  listInstalledSystemPrinters,
  sendRawBytesToNetworkPrinter,
  testNetworkPrinterConnection,
  tryElectronSilentHtmlPrint,
  validateLanPrinterAddress,
} from '../networkPrintTransport';
import { printHtmlInHiddenIframe } from '../../utils/directPrint';
import { printBarcodeBatchWithZebraFallback } from '../../components/UnifiedBarcodeSticker';

const require = createRequire(import.meta.url);
const networkPrinterCjs = require('../../../electron/networkPrinter.cjs');

let mockServer: net.Server;
let mockPort = 0;
let receivedChunks: Buffer[] = [];
let closedUnusedPort = 0;

function installDesktopBridgeWiredToRealTcp() {
  (globalThis as any).window = (globalThis as any).window || { setTimeout };
  if (typeof (globalThis as any).window.setTimeout !== 'function') {
    (globalThis as any).window.setTimeout = setTimeout;
  }
  (globalThis as any).window.myErpDesktop = {
    isDesktop: true,
    platform: 'win32',
    printer: {
      listSystemPrinters: vi.fn(async () => ({
        ok: true,
        printers: [
          {
            name: 'ZDesigner GC420t',
            displayName: 'ZDesigner GC420t',
            description: 'Zebra GC420t Thermal Label Printer',
            status: 0,
            isDefault: false,
            portName: 'USB001',
          },
          {
            name: 'EPSON TM-U220 Receipt',
            displayName: 'EPSON TM-U220 Receipt',
            description: 'Epson Impact Receipt Printer',
            status: 0,
            isDefault: true,
            portName: 'ESDPRT001',
          },
          {
            name: 'HP LaserJet Pro A4',
            displayName: 'HP LaserJet Pro A4',
            description: 'A4 Office Printer',
            status: 0,
            isDefault: false,
            portName: '192.168.1.200',
          },
        ],
      })),
      testTcpPrinter: async (payload: { ipAddress: string; port?: number; timeoutMs?: number }) =>
        networkPrinterCjs.testTcpPrinterConnection(payload),
      sendRawTcp: async (payload: {
        ipAddress: string;
        port?: number;
        dataBase64?: string;
        dataText?: string;
        timeoutMs?: number;
      }) => networkPrinterCjs.sendRawTcpPrintJob(payload),
      printHtmlSilent: vi.fn(async (payload: { html: string; printerName?: string; silent?: boolean }) => ({
        ok: Boolean(payload?.html && payload.html.length > 0),
        printerName: payload?.printerName || 'EPSON TM-U220 Receipt',
        code: 'PRINTED',
      })),
    },
  };
}

function removeDesktopBridge() {
  if ((globalThis as any).window) {
    delete (globalThis as any).window.myErpDesktop;
  }
}

describe('MY ERP SHOP — USB + LAN + Wi-Fi Printing System Verification', () => {
  beforeAll(async () => {
    // Start a real local loopback TCP listener acting as a Raw Port 9100 printer
    mockServer = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        receivedChunks.push(Buffer.from(chunk));
      });
    });

    await new Promise<void>((resolve, reject) => {
      mockServer.once('error', reject);
      mockServer.listen(0, '127.0.0.1', () => {
        const addr = mockServer.address();
        if (addr && typeof addr === 'object') {
          mockPort = addr.port;
        }
        resolve();
      });
    });

    // Reserve and immediately close a second ephemeral port so connection is guaranteed refused (offline printer test)
    const tempServer = net.createServer();
    await new Promise<void>((resolve) => {
      tempServer.listen(0, '127.0.0.1', () => {
        const addr = tempServer.address();
        if (addr && typeof addr === 'object') {
          closedUnusedPort = addr.port;
        }
        tempServer.close(() => resolve());
      });
    });
  });

  afterEach(() => {
    receivedChunks = [];
    removeDesktopBridge();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (mockServer) {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    }
  });

  // =========================================================================
  // 1. USB REGRESSION TEST
  // =========================================================================
  describe('1. USB Regression & Existing Profile Preservation', () => {
    it('keeps USB / OS Driver as safe default for Epson TM-U220, Zebra GC420t, and Printer Profiles', () => {
      expect(DEFAULT_EPSON_TM_U220_CONFIG.connectionMode).toBe('browser_driver');
      expect(DEFAULT_EPSON_TM_U220_CONFIG.port).toBe(9100);
      expect(DEFAULT_EPSON_TM_U220_CONFIG.silentPrint).toBe(false);

      expect(DEFAULT_ZEBRA_GC420T_CONFIG.connectionType).toBe('browser_direct');
      expect(DEFAULT_ZEBRA_GC420T_CONFIG.widthMm).toBe(52);
      expect(DEFAULT_ZEBRA_GC420T_CONFIG.heightMm).toBe(25);
      expect(DEFAULT_ZEBRA_GC420T_CONFIG.port).toBe(9100);

      expect(DEFAULT_BARCODE_PRINTER_PROFILE.connectionMode).toBe('browser_driver');
      expect(DEFAULT_BARCODE_PRINTER_PROFILE.port).toBe(9100);
      expect(DEFAULT_BILL_PRINTER_PROFILE.connectionMode).toBe('browser_driver');
      expect(DEFAULT_BILL_PRINTER_PROFILE.port).toBe(9100);
    });

    it('preserves existing legacy USB/WebUSB/Bridge configurations without resetting fields', () => {
      const sanitizedEpson = sanitizeEpsonTmU220Config({
        connectionMode: 'webusb',
        paperWidthMm: 76,
        hardwareFont: 'FONT_B',
        autoCut: true,
        localBridgeUrl: 'http://127.0.0.1:18181/print',
      });
      expect(sanitizedEpson.connectionMode).toBe('webusb');
      expect(sanitizedEpson.paperWidthMm).toBe(76);
      expect(sanitizedEpson.hardwareFont).toBe('FONT_B');
      expect(sanitizedEpson.autoCut).toBe(true);
      expect(sanitizedEpson.localBridgeUrl).toBe('http://127.0.0.1:18181/print');
      expect(sanitizedEpson.port).toBe(9100);

      const sanitizedZebra = sanitizeZebraGC420tConfig({
        connectionType: 'webserial',
        widthMm: 52,
        heightMm: 25,
        printMethod: 'DIRECT_THERMAL',
        darkness: 18,
      });
      expect(sanitizedZebra.connectionType).toBe('webserial');
      expect(sanitizedZebra.widthMm).toBe(52);
      expect(sanitizedZebra.heightMm).toBe(25);
      expect(sanitizedZebra.darkness).toBe(18);
    });

    it('dispatches Epson TM-U220 browser_driver (USB OS Driver) cleanly without network calls', async () => {
      const testDoc = buildEpsonTmU220TestPrintEscPos(
        'BLUE MAX',
        'بلو ماكس',
        'Al Sadd, Doha',
        '+974 5555 0000',
        DEFAULT_EPSON_TM_U220_CONFIG
      );
      const res = await dispatchEpsonTmU220EscPos(testDoc.bytes, DEFAULT_EPSON_TM_U220_CONFIG);
      expect(res.ok).toBe(true);
      expect(res.transport).toBe('browser_driver');
    });

    it('preserves strict branch isolation and per-PC local overrides in printerProfileStore', () => {
      const branchA = printerProfileStore.resolveBillProfile('branch-a-test');
      const branchB = printerProfileStore.resolveBillProfile('branch-b-test');
      expect(branchA.profile.connectionMode).toBe('browser_driver');
      expect(branchB.profile.connectionMode).toBe('browser_driver');

      // Ensure LAN / Wi-Fi labels exist alongside USB / Driver labels
      expect(formatConnectionModeLabel('browser_driver')).toContain('USB');
      expect(formatConnectionModeLabel('lan_tcp')).toContain('LAN');
      expect(formatConnectionModeLabel('wifi_tcp')).toContain('Wi-Fi');
    });
  });

  // =========================================================================
  // 2. ZEBRA ZPL II TEST (LAN & WI-FI OVER REAL LOOPBACK TCP)
  // =========================================================================
  describe('2. Zebra GC420t ZPL II Engine over LAN & Wi-Fi Raw TCP', () => {
    it('transmits exact Zebra GC420t 52x25mm ZPL II bytes over LAN TCP socket', async () => {
      installDesktopBridgeWiredToRealTcp();
      const zebraCfg = sanitizeZebraGC420tConfig({
        ...DEFAULT_ZEBRA_GC420T_CONFIG,
        connectionType: 'lan_tcp',
        ipAddress: '127.0.0.1',
        port: mockPort,
      });
      const zplPayload = buildZebraConfigZpl(zebraCfg, false);
      expect(zplPayload).toContain('^XA');
      expect(zplPayload).toContain('^PW416');
      expect(zplPayload).toContain('^LL200');
      expect(zplPayload).toContain('^XZ');

      const result = await zebraPrinterTransport.sendRawZpl(zplPayload, zebraCfg);
      expect(result.sent).toBe(true);
      expect(result.transport).toBe('lan_tcp');

      // Give loopback socket a tiny tick to flush final chunk
      await new Promise((r) => setTimeout(r, 40));
      const receivedText = Buffer.concat(receivedChunks).toString('utf8');
      expect(receivedText).toBe(zplPayload);
    });

    it('transmits Zebra GC420t ZPL II bytes over Wi-Fi TCP socket', async () => {
      installDesktopBridgeWiredToRealTcp();
      const zebraCfg = sanitizeZebraGC420tConfig({
        ...DEFAULT_ZEBRA_GC420T_CONFIG,
        connectionType: 'wifi_tcp',
        ipAddress: '127.0.0.1',
        port: mockPort,
      });
      const sampleItem = buildTestBarcodeItem('BLUE MAX');
      expect(sampleItem.branchName).toBe('BLUE MAX');
      const zplPayload = `^XA^PW416^LL200^FO20,20^A0N,28,28^FD${sampleItem.branchName}^FS^XZ`;

      const result = await zebraPrinterTransport.sendRawZpl(zplPayload, zebraCfg);
      expect(result.sent).toBe(true);
      expect(result.transport).toBe('wifi_tcp');

      await new Promise((r) => setTimeout(r, 40));
      const receivedText = Buffer.concat(receivedChunks).toString('utf8');
      expect(receivedText.trim()).toBe(zplPayload);
      expect(receivedText.endsWith('\n')).toBe(true);
    });
  });

  // =========================================================================
  // 3. EPSON TM-U220 ESC/POS TEST (LAN & WI-FI OVER REAL LOOPBACK TCP)
  // =========================================================================
  describe('3. Epson TM-U220 ESC/POS Engine over LAN & Wi-Fi Raw TCP', () => {
    it('transmits exact Epson ESC/POS binary bytes (init + text + auto-cut) over LAN TCP', async () => {
      installDesktopBridgeWiredToRealTcp();
      const epsonLanCfg = sanitizeEpsonTmU220Config({
        ...DEFAULT_EPSON_TM_U220_CONFIG,
        connectionMode: 'lan_tcp',
        ipAddress: '127.0.0.1',
        port: mockPort,
        autoCut: true,
      });

      const doc = buildEpsonTmU220EscPosDocument(
        {
          shopNameEn: 'BLUE MAX',
          shopNameAr: 'بلو ماكس',
          branchAddress: 'Al Sadd Main, Doha',
          branchPhone: '+974 5555 0000',
          documentTitleEn: 'SALES RECEIPT',
          documentNumber: 'INV-TEST-1001',
          dateStr: '2026-12-02',
          timeStr: '10:30',
          partyLabel: 'Customer',
          partyName: 'Walk-in Customer',
          staffName: 'Cashier',
          paymentMethod: 'Cash',
          currency: 'QAR',
          items: [{ nameEn: 'Samsung A17 5G', quantity: 1, unitPrice: 650, total: 650 }],
          totalQty: 1,
          subTotal: 650,
          discount: 0,
          grandTotal: 650,
          paidAmount: 650,
        },
        epsonLanCfg
      );

      expect(doc.bytes[0]).toBe(0x1b); // ESC
      expect(doc.bytes[1]).toBe(0x40); // @ initialize

      const res = await dispatchEpsonTmU220EscPos(doc.bytes, epsonLanCfg);
      expect(res.ok).toBe(true);
      expect(res.transport).toBe('lan_tcp');

      await new Promise((r) => setTimeout(r, 40));
      const receivedBuf = Buffer.concat(receivedChunks);
      expect(receivedBuf.length).toBe(doc.bytes.length);
      expect(receivedBuf.equals(Buffer.from(doc.bytes))).toBe(true);
      expect(receivedBuf.toString('latin1')).toContain('BLUE MAX');
      expect(receivedBuf.toString('latin1')).toContain('INV-TEST-1001');
      // Verify ESC/POS GS V partial cut sequence is present
      expect(receivedBuf.includes(Buffer.from([0x1d, 0x56]))).toBe(true);
    });

    it('transmits Epson ESC/POS test print over Wi-Fi TCP', async () => {
      installDesktopBridgeWiredToRealTcp();
      const epsonWifiCfg = sanitizeEpsonTmU220Config({
        ...DEFAULT_EPSON_TM_U220_CONFIG,
        connectionMode: 'wifi_tcp',
        ipAddress: '127.0.0.1',
        port: mockPort,
      });

      const testDoc = buildEpsonTmU220TestPrintEscPos(
        'BLUE MAX',
        'بلو ماكس',
        'Al Sadd, Doha',
        '+974 5555 0000',
        epsonWifiCfg
      );
      const res = await dispatchEpsonTmU220EscPos(testDoc.bytes, epsonWifiCfg);
      expect(res.ok).toBe(true);
      expect(res.transport).toBe('wifi_tcp');

      await new Promise((r) => setTimeout(r, 40));
      const receivedBuf = Buffer.concat(receivedChunks);
      expect(receivedBuf.equals(Buffer.from(testDoc.bytes))).toBe(true);
    });
  });

  // =========================================================================
  // 4. LAN & WI-FI CONNECTION TEST + WEB APP LAN RELAY FALLBACK
  // =========================================================================
  describe('4. LAN / Wi-Fi Connection Tests & Web App LAN Print Relay', () => {
    it('succeeds in LAN and Wi-Fi connection probes against live TCP socket', async () => {
      installDesktopBridgeWiredToRealTcp();
      const lanProbe = await testNetworkPrinterConnection({
        ipAddress: '127.0.0.1',
        port: mockPort,
        transportMode: 'lan_tcp',
      });
      expect(lanProbe.ok).toBe(true);
      expect(lanProbe.via).toBe('electron_tcp');
      expect(typeof lanProbe.latencyMs).toBe('number');

      const wifiZebraStatus = await zebraPrinterTransport.testTcpConnection(
        '127.0.0.1',
        mockPort,
        'wifi_tcp'
      );
      expect(wifiZebraStatus.connected).toBe(true);
      expect(wifiZebraStatus.transport).toBe('wifi_tcp');
    });

    it('routes Web App browser clients through /api/print/test-tcp and /api/print/send-tcp relay', async () => {
      // Desktop bridge intentionally NOT installed (simulates Web Browser on another shop PC)
      const fetchMock = vi.fn(async (url: string) => {
        if (url === '/api/print/test-tcp') {
          return {
            status: 200,
            ok: true,
            json: async () => ({
              ok: true,
              ipAddress: '192.168.1.120',
              port: 9100,
              latencyMs: 12,
              code: 'CONNECTED',
              message: 'Connected to printer at 192.168.1.120:9100 (12 ms).',
            }),
          } as any;
        }
        return {
          status: 200,
          ok: true,
          json: async () => ({
            ok: true,
            bytesSent: 18,
            ipAddress: '192.168.1.120',
            port: 9100,
            latencyMs: 15,
            code: 'SENT',
            message: 'Sent 18 bytes to 192.168.1.120:9100.',
          }),
        } as any;
      });
      vi.stubGlobal('fetch', fetchMock);

      const testRes = await testNetworkPrinterConnection({
        ipAddress: '192.168.1.120',
        port: DEFAULT_NETWORK_PRINTER_PORT,
        transportMode: 'lan_tcp',
      });
      expect(testRes.ok).toBe(true);
      expect(testRes.via).toBe('web_lan_relay');

      const sendRes = await sendRawBytesToNetworkPrinter({
        ipAddress: '192.168.1.120',
        port: 9100,
        data: '^XA^FO20,20^FDTEST^FS^XZ',
        transportMode: 'wifi_tcp',
        protocol: 'zpl',
      });
      expect(sendRes.ok).toBe(true);
      expect(sendRes.via).toBe('web_lan_relay');
      expect(sendRes.bytesSent).toBe(18);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  // =========================================================================
  // 5. OFFLINE PRINTER, WRONG IP, BLOCKED IP & INVALID PORT TESTS
  // =========================================================================
  describe('5. Offline Printer, Wrong IP, Security Allowlist & Payload Bounds', () => {
    it('rejects wrong IP formats with clear INVALID_IP messages', () => {
      for (const badIp of ['', '999.1.1.1', '192.168.01.10', 'printer.local', '192.168.1.0']) {
        const clientCheck = validateLanPrinterAddress(badIp, 9100);
        const serverCheck = networkPrinterCjs.validateNetworkPrinterTarget(badIp, 9100);
        expect(clientCheck.ok).toBe(false);
        expect(clientCheck.code).toBe('INVALID_IP');
        expect(serverCheck.ok).toBe(false);
        expect(serverCheck.code).toBe('INVALID_IP');
      }
    });

    it('blocks public Internet, cloud metadata, and broadcast IPs (SSRF protection)', () => {
      for (const blockedIp of ['8.8.8.8', '1.1.1.1', '169.254.169.254', '0.0.0.0', '192.168.1.255']) {
        const clientCheck = validateLanPrinterAddress(blockedIp, 9100);
        const serverCheck = networkPrinterCjs.validateNetworkPrinterTarget(blockedIp, 9100);
        expect(clientCheck.ok).toBe(false);
        expect(clientCheck.code).toBe('BLOCKED_IP');
        expect(serverCheck.ok).toBe(false);
        expect(serverCheck.code).toBe('BLOCKED_IP');
      }
    });

    it('rejects non-printer ports on LAN IPs and allows valid LAN printer ports (9100-9199, 515, 631)', () => {
      for (const badPort of [22, 80, 443, 3389, 0, 70000]) {
        expect(validateLanPrinterAddress('192.168.1.100', badPort).code).toBe('INVALID_PORT');
        expect(networkPrinterCjs.validateNetworkPrinterTarget('192.168.1.100', badPort).code).toBe(
          'INVALID_PORT'
        );
      }
      for (const [ip, port] of [
        ['192.168.1.100', 9100],
        ['10.0.0.45', 9100],
        ['172.16.5.20', 9101],
        ['192.168.1.50', 515],
        ['192.168.1.50', 631],
      ] as const) {
        expect(validateLanPrinterAddress(ip, port).ok).toBe(true);
        expect(networkPrinterCjs.validateNetworkPrinterTarget(ip, port).ok).toBe(true);
      }
    });

    it('reports clear REFUSED error when network printer is offline / port closed', async () => {
      installDesktopBridgeWiredToRealTcp();
      const offlineTest = await testNetworkPrinterConnection({
        ipAddress: '127.0.0.1',
        port: closedUnusedPort,
        timeoutMs: 1500,
      });
      expect(offlineTest.ok).toBe(false);
      expect(offlineTest.code).toBe('REFUSED');
      expect(offlineTest.message.toLowerCase()).toContain('refused');

      const offlinePrint = await sendRawBytesToNetworkPrinter({
        ipAddress: '127.0.0.1',
        port: closedUnusedPort,
        data: '^XA^XZ',
        timeoutMs: 1500,
      });
      expect(offlinePrint.ok).toBe(false);
      expect(offlinePrint.code).toBe('REFUSED');
      expect(offlinePrint.bytesSent).toBe(0);
    });

    it('rejects empty and >2MB oversized print payloads cleanly', async () => {
      const emptyRes = await networkPrinterCjs.sendRawTcpPrintJob({
        ipAddress: '127.0.0.1',
        port: mockPort,
        dataText: '',
      });
      expect(emptyRes.ok).toBe(false);
      expect(emptyRes.code).toBe('EMPTY_PAYLOAD');

      const hugeText = 'A'.repeat(2 * 1024 * 1024 + 10);
      const hugeRes = await networkPrinterCjs.sendRawTcpPrintJob({
        ipAddress: '127.0.0.1',
        port: mockPort,
        dataText: hugeText,
      });
      expect(hugeRes.ok).toBe(false);
      expect(hugeRes.code).toBe('PAYLOAD_TOO_LARGE');
    });
  });

  // =========================================================================
  // 6. WINDOWS INSTALLED PRINTERS DISCOVERY & SILENT PRINT FALLBACK
  // =========================================================================
  describe('6. Windows Installed Printers & Silent Print Bridge', () => {
    it('discovers Windows installed printers in Electron Desktop mode and supports silent print', async () => {
      installDesktopBridgeWiredToRealTcp();
      const list = await listInstalledSystemPrinters();
      expect(list.ok).toBe(true);
      expect(list.runtime).toBe('electron');
      expect(list.printers.map((p) => p.name)).toContain('ZDesigner GC420t');
      expect(list.printers.map((p) => p.name)).toContain('EPSON TM-U220 Receipt');
      expect(list.printers.map((p) => p.name)).toContain('HP LaserJet Pro A4');

      const silentRes = await tryElectronSilentHtmlPrint({
        html: '<html><body>Test Receipt</body></html>',
        printerName: 'EPSON TM-U220 Receipt',
        silent: true,
      });
      expect(silentRes.ok).toBe(true);
      expect(silentRes.printerName).toBe('EPSON TM-U220 Receipt');
    });

    it('falls back safely in Web Browser mode without throwing errors', async () => {
      const list = await listInstalledSystemPrinters();
      expect(list.ok).toBe(false);
      expect(list.runtime).toBe('web');
      expect(list.printers).toEqual([]);

      const silentRes = await tryElectronSilentHtmlPrint({
        html: '<html><body>Fallback Test</body></html>',
        silent: true,
      });
      expect(silentRes.ok).toBe(false);
      expect(silentRes.code).toBe('NOT_DESKTOP');
    });
  });

  // =========================================================================
  // 7. A4, THERMAL RECEIPT (58/76/80mm) & BARCODE (52x25mm) COMPATIBILITY
  // =========================================================================
  describe('7. A4, Thermal Receipt & 52x25mm Barcode Format Compatibility', () => {
    it('preserves A4, 80mm, 76mm, and 58mm paper size mappings and column widths', () => {
      expect(modalFormatToPaperSize('a4')).toBe('A4');
      expect(modalFormatToPaperSize('thermal80')).toBe('80mm');
      expect(modalFormatToPaperSize('thermal76')).toBe('76mm');
      expect(modalFormatToPaperSize('thermal58')).toBe('58mm');

      expect(paperSizeToModalFormat('A4')).toBe('a4');
      expect(paperSizeToModalFormat('80mm')).toBe('thermal80');
      expect(paperSizeToModalFormat('76mm')).toBe('thermal76');
      expect(paperSizeToModalFormat('58mm')).toBe('thermal58');

      expect(
        getEpsonTmU220Columns({
          ...DEFAULT_EPSON_TM_U220_CONFIG,
          paperWidthMm: 76,
          hardwareFont: 'FONT_B',
        })
      ).toBe(40);
      expect(
        getEpsonTmU220Columns({
          ...DEFAULT_EPSON_TM_U220_CONFIG,
          paperWidthMm: 57.5,
          hardwareFont: 'FONT_B',
        })
      ).toBe(30);
    });

    it('preserves exact Zebra GC420t 52x25mm 203-DPI dot dimensions', () => {
      expect(mmToZebraDots(52)).toBe(416);
      expect(mmToZebraDots(25)).toBe(200);
    });
  });

  // =========================================================================
  // 8. FINAL WIRING: PROFILE MAPPING, ELECTRON SILENT GUARD & STRICT ZEBRA BLOCK
  // =========================================================================
  describe('8. Bill & Barcode Profile Mapping, Electron Silent Guard & Strict Network Block', () => {
    it('merges Per-PC BillPrinterProfile (LAN/Wi-Fi IP, Port, silentPrint) into Epson config without altering receipt layout', () => {
      const merged = mergeBillProfileIntoEpsonConfig(
        DEFAULT_EPSON_TM_U220_CONFIG,
        {
          ...DEFAULT_BILL_PRINTER_PROFILE,
          printerName: 'EPSON TM-U220 Receipt',
          connectionMode: 'lan_tcp',
          ipAddress: '192.168.1.101',
          port: 9100,
          silentPrint: true,
        },
        'device'
      );
      expect(merged.connectionMode).toBe('lan_tcp');
      expect(merged.ipAddress).toBe('192.168.1.101');
      expect(merged.port).toBe(9100);
      expect(merged.silentPrint).toBe(true);
      // Preserves existing Epson hardware parameters untouched
      expect(merged.paperWidthMm).toBe(76);
      expect(merged.autoCut).toBe(true);
      expect(merged.hardwareFont).toBe('FONT_A');
    });

    it('merges Per-PC BarcodePrinterProfile (LAN/Wi-Fi IP, Port, silentPrint) into Zebra config without altering 52x25mm', () => {
      const merged = mergeBarcodeProfileIntoZebraConfig(
        DEFAULT_ZEBRA_GC420T_CONFIG,
        {
          ...DEFAULT_BARCODE_PRINTER_PROFILE,
          printerName: 'ZDesigner GC420t',
          connectionMode: 'wifi_tcp',
          ipAddress: '192.168.1.102',
          port: 9101,
          silentPrint: true,
        },
        'device'
      );
      expect(merged.connectionType).toBe('wifi_tcp');
      expect(merged.ipAddress).toBe('192.168.1.102');
      expect(merged.port).toBe(9101);
      expect(merged.silentPrint).toBe(true);
      expect(merged.widthMm).toBe(52);
      expect(merged.heightMm).toBe(25);
      expect(profileModeToZebraConnectionType('local_bridge')).toBe('network_bridge');
      expect(profileModeToZebraConnectionType('browser_driver')).toBe('browser_direct');
    });

    it('routes printHtmlInHiddenIframe silently in Electron without opening browser dialog, and strictly blocks PRINTER_NOT_FOUND', async () => {
      const iframePrintSpy = vi.fn();
      const windowPrintSpy = vi.fn();
      const removeChildSpy = vi.fn();
      const fakeIframe: any = {
        id: '',
        style: {},
        setAttribute: vi.fn(),
        parentNode: { removeChild: removeChildSpy },
        contentDocument: {
          open: vi.fn(),
          write: vi.fn(),
          close: vi.fn(),
          querySelectorAll: () => [],
          readyState: 'complete',
        },
        contentWindow: {
          document: null,
          focus: vi.fn(),
          print: iframePrintSpy,
          requestAnimationFrame: (cb: () => void) => cb(),
        },
      };
      fakeIframe.contentWindow.document = fakeIframe.contentDocument;

      const origDoc = (globalThis as any).document;
      (globalThis as any).document = {
        getElementById: () => null,
        createElement: () => fakeIframe,
        querySelectorAll: () => [],
        body: { appendChild: vi.fn() },
      };

      try {
        // Case A: Electron Silent Print succeeds -> zero browser print dialog
        installDesktopBridgeWiredToRealTcp();
        (globalThis as any).window.print = windowPrintSpy;
        printHtmlInHiddenIframe('<div>Epson Bill</div>', {
          pageCss: 'size: 76mm auto; margin: 0;',
          printerName: 'EPSON TM-U220 Receipt',
          silent: true,
          strictSilentPrinter: true,
        });
        await new Promise((r) => setTimeout(r, 20));
        expect((globalThis as any).window.myErpDesktop.printer.printHtmlSilent).toHaveBeenCalledTimes(1);
        expect(iframePrintSpy).not.toHaveBeenCalled();
        expect(windowPrintSpy).not.toHaveBeenCalled();

        // Case B: Electron returns PRINTER_NOT_FOUND -> invokes onSilentPrintError and NEVER falls back to wrong OS default printer
        (globalThis as any).window.myErpDesktop.printer.printHtmlSilent = vi.fn(async () => ({
          ok: false,
          code: 'PRINTER_NOT_FOUND',
          error: 'Installed printer "Missing Zebra" was not found on this computer.',
        }));
        const errorSpy = vi.fn();
        printHtmlInHiddenIframe('<div>Barcode Label</div>', {
          pageCss: 'size: 52mm 25mm; margin: 0;',
          printerName: 'Missing Zebra',
          silent: true,
          strictSilentPrinter: true,
          onSilentPrintError: errorSpy,
        });
        await new Promise((r) => setTimeout(r, 20));
        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect(errorSpy.mock.calls[0][0].code).toBe('PRINTER_NOT_FOUND');
        expect(iframePrintSpy).not.toHaveBeenCalled();
        expect(windowPrintSpy).not.toHaveBeenCalled();
      } finally {
        (globalThis as any).document = origDoc;
      }
    });

    it('strictly blocks browser/OS print fallback when Zebra LAN/Wi-Fi has wrong IP or is offline', async () => {
      installDesktopBridgeWiredToRealTcp();
      const sampleSticker = {
        branchName: 'BLUE MAX',
        nameEn: 'Samsung A17 5G',
        nameSecondary: 'سامسونج A17 5G',
        barcode: '629104294069',
        itemCode: 'SAM-A17',
        priceCode: 'POR',
        sellingPrice: 650,
        currency: 'QAR' as const,
      };

      // Case 1: Wrong IP on LAN -> returns network_error, NEVER calls onFallbackPrint
      const fallbackSpyWrongIp = vi.fn();
      const wrongIpRes = await printBarcodeBatchWithZebraFallback({
        entries: [{ item: sampleSticker, copies: 1 }],
        cfg: sanitizeZebraGC420tConfig({
          ...DEFAULT_ZEBRA_GC420T_CONFIG,
          connectionType: 'lan_tcp',
          ipAddress: '999.1.1.1',
          port: 9100,
        }),
        fallbackContainerEl: null,
        jobTitle: 'Wrong-IP-Zebra-Test',
        printerName: 'Zebra GC420t',
        onFallbackPrint: fallbackSpyWrongIp,
      });
      expect(wrongIpRes.mode).toBe('network_error');
      expect(wrongIpRes.error).toBeTruthy();
      expect(fallbackSpyWrongIp).not.toHaveBeenCalled();

      // Case 2: Offline Printer (closed TCP port) on Wi-Fi -> returns network_error, NEVER calls onFallbackPrint
      const fallbackSpyOffline = vi.fn();
      const offlineRes = await printBarcodeBatchWithZebraFallback({
        entries: [{ item: sampleSticker, copies: 1 }],
        cfg: sanitizeZebraGC420tConfig({
          ...DEFAULT_ZEBRA_GC420T_CONFIG,
          connectionType: 'wifi_tcp',
          ipAddress: '127.0.0.1',
          port: closedUnusedPort,
        }),
        fallbackContainerEl: null,
        jobTitle: 'Offline-Zebra-Test',
        printerName: 'Zebra GC420t',
        onFallbackPrint: fallbackSpyOffline,
      });
      expect(offlineRes.mode).toBe('network_error');
      expect((offlineRes.error || '').toLowerCase()).toContain('refused');
      expect(fallbackSpyOffline).not.toHaveBeenCalled();

      // Case 3: Online Mock TCP Zebra on LAN -> sends ZPL directly with zero browser fallback
      const fallbackSpyOnline = vi.fn();
      const onlineRes = await printBarcodeBatchWithZebraFallback({
        entries: [{ item: sampleSticker, copies: 1 }],
        cfg: sanitizeZebraGC420tConfig({
          ...DEFAULT_ZEBRA_GC420T_CONFIG,
          connectionType: 'lan_tcp',
          ipAddress: '127.0.0.1',
          port: mockPort,
        }),
        fallbackContainerEl: null,
        jobTitle: 'Online-Zebra-Test',
        printerName: 'Zebra GC420t',
        onFallbackPrint: fallbackSpyOnline,
      });
      expect(onlineRes.mode).toBe('zebra_zpl');
      expect(onlineRes.transport).toBe('lan_tcp');
      expect(fallbackSpyOnline).not.toHaveBeenCalled();
    });
  });
});
