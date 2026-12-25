import { auth } from '../firebase';
import type { DesktopSystemPrinter } from '../../electron/types';

export type NetworkPrinterTransportMode = 'lan_tcp' | 'wifi_tcp';

export interface NetworkPrinterValidationResult {
  ok: boolean;
  ipAddress: string;
  port: number;
  code: string;
  message: string;
}

export interface NetworkPrinterTestResult {
  ok: boolean;
  ipAddress: string;
  port: number;
  latencyMs?: number;
  code: string;
  message: string;
  via: 'electron_tcp' | 'web_lan_relay' | 'validation';
}

export interface NetworkPrinterSendResult {
  ok: boolean;
  bytesSent: number;
  ipAddress: string;
  port: number;
  latencyMs?: number;
  code: string;
  message: string;
  via: 'electron_tcp' | 'web_lan_relay' | 'validation';
}

export interface SystemPrintersDiscoveryResult {
  ok: boolean;
  printers: DesktopSystemPrinter[];
  runtime: 'electron' | 'web';
  error?: string;
}

export const DEFAULT_NETWORK_PRINTER_PORT = 9100;

export function isDesktopPrinterBridgeAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.myErpDesktop?.isDesktop && window.myErpDesktop?.printer)
  );
}

/**
 * Client-side mirror of the strict private-LAN IPv4 & port validator
 * so invalid IPs / ports produce immediate, clear feedback before opening any socket.
 */
export function validateLanPrinterAddress(
  rawIp?: string | null,
  rawPort: number | string | undefined = DEFAULT_NETWORK_PRINTER_PORT
): NetworkPrinterValidationResult {
  const ipStr = typeof rawIp === 'string' ? rawIp.trim() : '';
  const fallbackPort = Number(rawPort) || DEFAULT_NETWORK_PRINTER_PORT;

  if (!ipStr) {
    return {
      ok: false,
      ipAddress: '',
      port: fallbackPort,
      code: 'INVALID_IP',
      message: 'Printer IP address is required (e.g. 192.168.1.100).',
    };
  }

  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipStr);
  if (!match) {
    return {
      ok: false,
      ipAddress: ipStr,
      port: fallbackPort,
      code: 'INVALID_IP',
      message: `Invalid IPv4 address "${ipStr}". Enter a valid LAN/Wi-Fi IP such as 192.168.1.100.`,
    };
  }

  const parts = [match[1], match[2], match[3], match[4]];
  const nums: number[] = [];
  for (const part of parts) {
    if (part.length > 1 && part.startsWith('0')) {
      return {
        ok: false,
        ipAddress: ipStr,
        port: fallbackPort,
        code: 'INVALID_IP',
        message: `Invalid IPv4 octet "${part}" in "${ipStr}". Remove leading zeros.`,
      };
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return {
        ok: false,
        ipAddress: ipStr,
        port: fallbackPort,
        code: 'INVALID_IP',
        message: `Invalid IPv4 address "${ipStr}". Each number must be between 0 and 255.`,
      };
    }
    nums.push(n);
  }

  const [a, b, c, d] = nums;
  const canonicalIp = `${a}.${b}.${c}.${d}`;

  if (a === 0 || (a === 169 && b === 254) || a >= 224 || d === 255) {
    return {
      ok: false,
      ipAddress: canonicalIp,
      port: fallbackPort,
      code: 'BLOCKED_IP',
      message: `IP address ${canonicalIp} is reserved and cannot be used as a network printer.`,
    };
  }

  const isLoopback = a === 127 && b === 0 && c === 0 && d === 1;
  const isPrivate10 = a === 10;
  const isPrivate172 = a === 172 && b >= 16 && b <= 31;
  const isPrivate192 = a === 192 && b === 168;

  if (!isLoopback && !isPrivate10 && !isPrivate172 && !isPrivate192) {
    return {
      ok: false,
      ipAddress: canonicalIp,
      port: fallbackPort,
      code: 'BLOCKED_IP',
      message: `IP address ${canonicalIp} is outside local LAN/Wi-Fi ranges (192.168.x.x, 10.x.x.x, 172.16-31.x.x).`,
    };
  }

  if (isPrivate192 && d === 0) {
    return {
      ok: false,
      ipAddress: canonicalIp,
      port: fallbackPort,
      code: 'INVALID_IP',
      message: `IP address ${canonicalIp} is a network address, not a printer host IP.`,
    };
  }

  const parsedPort =
    rawPort === undefined || rawPort === '' ? DEFAULT_NETWORK_PRINTER_PORT : Number(rawPort);
  const allowedPort =
    Number.isInteger(parsedPort) &&
    ((parsedPort >= 9100 && parsedPort <= 9199) ||
      parsedPort === 515 ||
      parsedPort === 631 ||
      (isLoopback && parsedPort >= 1024 && parsedPort <= 65535));

  if (!allowedPort) {
    return {
      ok: false,
      ipAddress: canonicalIp,
      port: Number.isInteger(parsedPort) ? parsedPort : DEFAULT_NETWORK_PRINTER_PORT,
      code: 'INVALID_PORT',
      message: `Invalid printer port "${String(rawPort)}". Use Raw TCP Port 9100 (allowed: 9100-9199, 515, 631).`,
    };
  }

  return {
    ok: true,
    ipAddress: canonicalIp,
    port: parsedPort,
    code: 'VALID',
    message: `Valid network printer target (${canonicalIp}:${parsedPort}).`,
  };
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

async function buildRelayAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  try {
    const user = auth.currentUser;
    if (user && typeof user.getIdToken === 'function') {
      const token = await user.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  } catch {
    // Allow relay endpoint to return clean 401 if unauthenticated
  }
  return headers;
}

/**
 * Lists Windows / OS installed printers when running inside the Electron Desktop App.
 * Returns an empty list gracefully in Web Browser mode.
 */
export async function listInstalledSystemPrinters(): Promise<SystemPrintersDiscoveryResult> {
  if (!isDesktopPrinterBridgeAvailable()) {
    return {
      ok: false,
      printers: [],
      runtime: 'web',
      error: 'System printer discovery is available in the Windows Electron Desktop App.',
    };
  }
  try {
    const res = await window.myErpDesktop!.printer!.listSystemPrinters();
    return {
      ok: Boolean(res?.ok),
      printers: Array.isArray(res?.printers) ? res.printers : [],
      runtime: 'electron',
      error: res?.error,
    };
  } catch (err: any) {
    return {
      ok: false,
      printers: [],
      runtime: 'electron',
      error: err?.message || 'Unable to read Windows installed printers.',
    };
  }
}

/**
 * Tests TCP reachability to a LAN or Wi-Fi network printer (IP + Port 9100).
 * Uses Electron Native TCP IPC on Desktop App and falls back to the secure Web App LAN Print Relay (`/api/print/test-tcp`).
 */
export async function testNetworkPrinterConnection(options: {
  ipAddress: string;
  port?: number;
  timeoutMs?: number;
  transportMode?: NetworkPrinterTransportMode;
}): Promise<NetworkPrinterTestResult> {
  const check = validateLanPrinterAddress(options.ipAddress, options.port ?? DEFAULT_NETWORK_PRINTER_PORT);
  if (!check.ok) {
    return {
      ok: false,
      ipAddress: check.ipAddress,
      port: check.port,
      code: check.code,
      message: check.message,
      via: 'validation',
    };
  }

  // 1. Electron Desktop App (Direct OS Node.js TCP socket — works 100% offline on local LAN/Wi-Fi)
  if (isDesktopPrinterBridgeAvailable()) {
    try {
      const res = await window.myErpDesktop!.printer!.testTcpPrinter({
        ipAddress: check.ipAddress,
        port: check.port,
        timeoutMs: options.timeoutMs ?? 3000,
      });
      return {
        ok: Boolean(res?.ok),
        ipAddress: res?.ipAddress || check.ipAddress,
        port: res?.port || check.port,
        latencyMs: res?.latencyMs,
        code: res?.code || (res?.ok ? 'CONNECTED' : 'NETWORK_ERROR'),
        message: res?.message || (res?.ok ? 'Connected.' : 'Connection failed.'),
        via: 'electron_tcp',
      };
    } catch (err: any) {
      return {
        ok: false,
        ipAddress: check.ipAddress,
        port: check.port,
        code: 'IPC_ERROR',
        message: err?.message || 'Desktop printer TCP test failed.',
        via: 'electron_tcp',
      };
    }
  }

  // 2. Web App Mode -> Secure LAN Print Relay on local ERP server (/api/print/test-tcp)
  if (typeof fetch === 'undefined') {
    return {
      ok: false,
      ipAddress: check.ipAddress,
      port: check.port,
      code: 'UNSUPPORTED_RUNTIME',
      message: 'Network TCP printing requires the Windows Desktop App or a local LAN Print Relay server.',
      via: 'web_lan_relay',
    };
  }

  try {
    const headers = await buildRelayAuthHeaders();
    const res = await fetch('/api/print/test-tcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ipAddress: check.ipAddress,
        port: check.port,
        timeoutMs: options.timeoutMs ?? 3000,
        transportMode: options.transportMode || 'lan_tcp',
      }),
    });
    const payload = await res.json().catch(() => null);
    if (!payload || typeof payload !== 'object') {
      return {
        ok: false,
        ipAddress: check.ipAddress,
        port: check.port,
        code: `HTTP_${res.status}`,
        message: `LAN Print Relay returned HTTP ${res.status}. Ensure the local ERP server is running on the shop network.`,
        via: 'web_lan_relay',
      };
    }
    return {
      ok: Boolean(payload.ok),
      ipAddress: payload.ipAddress || check.ipAddress,
      port: payload.port || check.port,
      latencyMs: payload.latencyMs,
      code: payload.code || (payload.ok ? 'CONNECTED' : 'RELAY_ERROR'),
      message: payload.message || payload.error || (payload.ok ? 'Connected via LAN Relay.' : 'LAN Relay error.'),
      via: 'web_lan_relay',
    };
  } catch (err: any) {
    return {
      ok: false,
      ipAddress: check.ipAddress,
      port: check.port,
      code: 'RELAY_UNREACHABLE',
      message: `LAN Print Relay unavailable (${err?.message || 'Network error'}). Use the Windows Desktop App or start the local LAN ERP server.`,
      via: 'web_lan_relay',
    };
  }
}

/**
 * Sends raw ZPL II or raw ESC/POS bytes to a LAN or Wi-Fi network printer (IP + Port 9100).
 * Uses Electron Native TCP IPC on Desktop App and Secure LAN Print Relay (`/api/print/send-tcp`) on Web App.
 */
export async function sendRawBytesToNetworkPrinter(options: {
  ipAddress: string;
  port?: number;
  data: Uint8Array | string;
  timeoutMs?: number;
  transportMode?: NetworkPrinterTransportMode;
  protocol?: 'zpl' | 'escpos';
}): Promise<NetworkPrinterSendResult> {
  const check = validateLanPrinterAddress(options.ipAddress, options.port ?? DEFAULT_NETWORK_PRINTER_PORT);
  if (!check.ok) {
    return {
      ok: false,
      bytesSent: 0,
      ipAddress: check.ipAddress,
      port: check.port,
      code: check.code,
      message: check.message,
      via: 'validation',
    };
  }

  const isBinary = options.data instanceof Uint8Array;
  const dataBase64 = isBinary ? uint8ArrayToBase64(options.data as Uint8Array) : undefined;
  const dataText = !isBinary ? String(options.data || '') : undefined;

  if ((!dataBase64 || dataBase64.length === 0) && (!dataText || dataText.length === 0)) {
    return {
      ok: false,
      bytesSent: 0,
      ipAddress: check.ipAddress,
      port: check.port,
      code: 'EMPTY_PAYLOAD',
      message: 'Print job payload is empty.',
      via: 'validation',
    };
  }

  // 1. Electron Desktop App (Direct TCP Port 9100)
  if (isDesktopPrinterBridgeAvailable()) {
    try {
      const res = await window.myErpDesktop!.printer!.sendRawTcp({
        ipAddress: check.ipAddress,
        port: check.port,
        dataBase64,
        dataText,
        timeoutMs: options.timeoutMs ?? 6000,
      });
      return {
        ok: Boolean(res?.ok),
        bytesSent: Number(res?.bytesSent) || 0,
        ipAddress: res?.ipAddress || check.ipAddress,
        port: res?.port || check.port,
        latencyMs: res?.latencyMs,
        code: res?.code || (res?.ok ? 'SENT' : 'NETWORK_ERROR'),
        message: res?.message || (res?.ok ? 'Print job sent.' : 'Failed to send print job.'),
        via: 'electron_tcp',
      };
    } catch (err: any) {
      return {
        ok: false,
        bytesSent: 0,
        ipAddress: check.ipAddress,
        port: check.port,
        code: 'IPC_ERROR',
        message: err?.message || 'Desktop TCP print dispatch failed.',
        via: 'electron_tcp',
      };
    }
  }

  // 2. Web App Mode -> Secure LAN Print Relay (/api/print/send-tcp)
  if (typeof fetch === 'undefined') {
    return {
      ok: false,
      bytesSent: 0,
      ipAddress: check.ipAddress,
      port: check.port,
      code: 'UNSUPPORTED_RUNTIME',
      message: 'Network TCP printing requires the Windows Desktop App or a local LAN Print Relay server.',
      via: 'web_lan_relay',
    };
  }

  try {
    const headers = await buildRelayAuthHeaders();
    const res = await fetch('/api/print/send-tcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ipAddress: check.ipAddress,
        port: check.port,
        dataBase64,
        dataText,
        timeoutMs: options.timeoutMs ?? 6000,
        transportMode: options.transportMode || 'lan_tcp',
        protocol: options.protocol || (isBinary ? 'escpos' : 'zpl'),
      }),
    });
    const payload = await res.json().catch(() => null);
    if (!payload || typeof payload !== 'object') {
      return {
        ok: false,
        bytesSent: 0,
        ipAddress: check.ipAddress,
        port: check.port,
        code: `HTTP_${res.status}`,
        message: `LAN Print Relay returned HTTP ${res.status}. Switch to USB / OS Driver or check the local shop server.`,
        via: 'web_lan_relay',
      };
    }
    return {
      ok: Boolean(payload.ok),
      bytesSent: Number(payload.bytesSent) || 0,
      ipAddress: payload.ipAddress || check.ipAddress,
      port: payload.port || check.port,
      latencyMs: payload.latencyMs,
      code: payload.code || (payload.ok ? 'SENT' : 'RELAY_ERROR'),
      message: payload.message || payload.error || (payload.ok ? 'Print sent via LAN Relay.' : 'LAN Relay print failed.'),
      via: 'web_lan_relay',
    };
  } catch (err: any) {
    return {
      ok: false,
      bytesSent: 0,
      ipAddress: check.ipAddress,
      port: check.port,
      code: 'RELAY_UNREACHABLE',
      message: `LAN Print Relay unreachable (${err?.message || 'Network error'}). You can continue printing via USB / OS Driver.`,
      via: 'web_lan_relay',
    };
  }
}

/**
 * Dispatches an HTML document silently to a Windows installed printer via Electron Desktop IPC.
 * Returns `{ ok: false }` gracefully on Web browsers so callers fall back cleanly to `iframeWin.print()`.
 */
export async function tryElectronSilentHtmlPrint(options: {
  html: string;
  printerName?: string;
  silent?: boolean;
  copies?: number;
}): Promise<{ ok: boolean; printerName?: string; code?: string; error?: string }> {
  if (!isDesktopPrinterBridgeAvailable()) {
    return { ok: false, code: 'NOT_DESKTOP', error: 'Silent OS print requires the Windows Desktop App.' };
  }
  try {
    const res = await window.myErpDesktop!.printer!.printHtmlSilent({
      html: options.html,
      printerName: options.printerName,
      silent: options.silent !== false,
      copies: options.copies,
    });
    return {
      ok: Boolean(res?.ok),
      printerName: res?.printerName,
      code: res?.code,
      error: res?.error,
    };
  } catch (err: any) {
    return {
      ok: false,
      code: 'IPC_ERROR',
      error: err?.message || 'Electron silent print failed.',
    };
  }
}
