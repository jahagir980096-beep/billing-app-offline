'use strict';

/**
 * MY ERP SHOP — Secure LAN / Wi-Fi Raw TCP Socket Printer Transport (Port 9100)
 *
 * Shared by Electron Desktop Main Process and Local Web App Print Relay.
 * Zero external dependencies — uses Node.js built-in `node:net`.
 *
 * Security Guarantees:
 * - Accepts ONLY strict IPv4 literals in Private RFC 1918 LAN ranges
 *   (192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12) or explicit loopback (127.0.0.1).
 * - Blocks public internet IPs, DNS hostnames, link-local cloud metadata (169.254.x.x),
 *   broadcast/multicast, and non-printer system ports.
 * - Enforces hard payload size limits (2 MB) and strict connection/write timeouts.
 * - Never executes shell commands.
 */

const net = require('node:net');

const DEFAULT_RAW_PRINT_PORT = 9100;
const MAX_RAW_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB ceiling
const MIN_TIMEOUT_MS = 800;
const MAX_TIMEOUT_MS = 15000;

/**
 * Standard safe network printer ports allowed on Private LAN / Wi-Fi targets:
 * - 9100..9199: HP JetDirect / Raw Socket (single & multi-port USB-to-LAN/Wi-Fi print servers)
 * - 515: LPD / LPR
 * - 631: IPP
 */
function isAllowedPrinterPort(port, isLoopback) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  if ((port >= 9100 && port <= 9199) || port === 515 || port === 631) {
    return true;
  }
  // Allow ephemeral test/bridge ports ONLY on strict loopback 127.0.0.1
  if (isLoopback && port >= 1024 && port <= 65535) {
    return true;
  }
  return false;
}

/**
 * Validates and classifies an IPv4 printer address and TCP port.
 * Rejects malformed strings, DNS hostnames, public IPs, and metadata addresses.
 *
 * @param {unknown} rawIp
 * @param {unknown} rawPort
 * @returns {{ ok: true, ipAddress: string, port: number, scope: 'lan' | 'loopback' } | { ok: false, code: string, message: string }}
 */
function validateNetworkPrinterTarget(rawIp, rawPort = DEFAULT_RAW_PRINT_PORT) {
  const ipStr = typeof rawIp === 'string' ? rawIp.trim() : '';
  if (!ipStr) {
    return {
      ok: false,
      code: 'INVALID_IP',
      message: 'Printer IP address is required (e.g. 192.168.1.100).',
    };
  }

  // Strictly match dotted IPv4 literal — no hostnames, no URLs, no whitespace, no IPv6
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipStr);
  if (!match) {
    return {
      ok: false,
      code: 'INVALID_IP',
      message: `Invalid IPv4 address "${ipStr}". Enter a valid LAN/Wi-Fi IP such as 192.168.1.100.`,
    };
  }

  const octets = [match[1], match[2], match[3], match[4]];
  const nums = [];
  for (const part of octets) {
    // Reject leading zeros (e.g. 010) to avoid octal ambiguity
    if (part.length > 1 && part.startsWith('0')) {
      return {
        ok: false,
        code: 'INVALID_IP',
        message: `Invalid IPv4 octet "${part}" in "${ipStr}". Remove leading zeros.`,
      };
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return {
        ok: false,
        code: 'INVALID_IP',
        message: `Invalid IPv4 address "${ipStr}". Each number must be between 0 and 255.`,
      };
    }
    nums.push(n);
  }

  const [a, b, c, d] = nums;
  const canonicalIp = `${a}.${b}.${c}.${d}`;

  // Explicitly block 0.0.0.0, broadcast, link-local metadata (169.254.x.x), multicast (224+)
  if (a === 0 || (a === 169 && b === 254) || a >= 224 || d === 255) {
    return {
      ok: false,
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
      code: 'BLOCKED_IP',
      message: `IP address ${canonicalIp} is outside local LAN/Wi-Fi ranges (192.168.x.x, 10.x.x.x, 172.16-31.x.x).`,
    };
  }

  // Reject network address (.0 on /24 for 192.168.x.0)
  if (isPrivate192 && d === 0) {
    return {
      ok: false,
      code: 'INVALID_IP',
      message: `IP address ${canonicalIp} is a network address, not a printer host IP.`,
    };
  }

  const parsedPort =
    rawPort === undefined || rawPort === null || rawPort === ''
      ? DEFAULT_RAW_PRINT_PORT
      : Number(rawPort);

  if (!Number.isInteger(parsedPort) || !isAllowedPrinterPort(parsedPort, isLoopback)) {
    return {
      ok: false,
      code: 'INVALID_PORT',
      message: `Invalid printer port "${String(rawPort)}". Use Raw TCP Port 9100 (allowed: 9100-9199, 515, 631).`,
    };
  }

  return {
    ok: true,
    ipAddress: canonicalIp,
    port: parsedPort,
    scope: isLoopback ? 'loopback' : 'lan',
  };
}

function clampTimeout(rawTimeout, fallback) {
  const n = Number(rawTimeout);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, Math.round(n)));
}

function classifyTcpError(err, ipAddress, port) {
  const code = (err && err.code) || '';
  if (code === 'ETIMEDOUT' || code === 'TIMEOUT') {
    return {
      code: 'TIMEOUT',
      message: `Printer at ${ipAddress}:${port} did not respond (timed out). Check that the printer is powered ON, connected to LAN/Wi-Fi, and using the correct Static IP.`,
    };
  }
  if (code === 'ECONNREFUSED') {
    return {
      code: 'REFUSED',
      message: `Connection refused by ${ipAddress}:${port}. Verify the printer IP address and ensure Raw TCP Port ${port} is enabled on the printer or print server.`,
    };
  }
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return {
      code: 'HOST_UNREACHABLE',
      message: `Printer ${ipAddress} is unreachable from this computer's network. Confirm both PC and printer are on the same router/subnet.`,
    };
  }
  if (code === 'ECONNRESET' || code === 'EPIPE') {
    return {
      code: 'CONNECTION_RESET',
      message: `Printer at ${ipAddress}:${port} closed the connection unexpectedly. Check paper/ribbon status and try again.`,
    };
  }
  return {
    code: 'NETWORK_ERROR',
    message: `Unable to reach printer at ${ipAddress}:${port} (${(err && err.message) || 'Network error'}).`,
  };
}

/**
 * Tests TCP reachability to a LAN or Wi-Fi network printer (IP + Port 9100).
 * Opens and cleanly closes a TCP socket without printing any paper.
 *
 * @param {{ ipAddress: string, port?: number, timeoutMs?: number }} options
 * @returns {Promise<{ ok: boolean, ipAddress: string, port: number, latencyMs?: number, code: string, message: string }>}
 */
function testTcpPrinterConnection(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const validation = validateNetworkPrinterTarget(opts.ipAddress, opts.port);
  if (!validation.ok) {
    return Promise.resolve({
      ok: false,
      ipAddress: String(opts.ipAddress || '').trim(),
      port: Number(opts.port) || DEFAULT_RAW_PRINT_PORT,
      code: validation.code,
      message: validation.message,
    });
  }

  const { ipAddress, port } = validation;
  const timeoutMs = clampTimeout(opts.timeoutMs, 3000);
  const startedAt = Date.now();

  return new Promise((resolve) => {
    let settled = false;
    const socket = new net.Socket();

    const finish = (result) => {
      if (settled) return;
      settled = true;
      try {
        socket.removeAllListeners();
        socket.destroy();
      } catch {
        // ignore cleanup errors
      }
      resolve(result);
    };

    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      const latencyMs = Math.max(1, Date.now() - startedAt);
      finish({
        ok: true,
        ipAddress,
        port,
        latencyMs,
        code: 'CONNECTED',
        message: `Connected to network printer at ${ipAddress}:${port} (${latencyMs} ms).`,
      });
    });

    socket.once('timeout', () => {
      const mapped = classifyTcpError({ code: 'TIMEOUT' }, ipAddress, port);
      finish({
        ok: false,
        ipAddress,
        port,
        code: mapped.code,
        message: mapped.message,
      });
    });

    socket.once('error', (err) => {
      const mapped = classifyTcpError(err, ipAddress, port);
      finish({
        ok: false,
        ipAddress,
        port,
        code: mapped.code,
        message: mapped.message,
      });
    });

    try {
      socket.connect({ host: ipAddress, port, family: 4 });
    } catch (err) {
      const mapped = classifyTcpError(err, ipAddress, port);
      finish({
        ok: false,
        ipAddress,
        port,
        code: mapped.code,
        message: mapped.message,
      });
    }
  });
}

function normalizePayloadToBuffer(options) {
  if (Buffer.isBuffer(options.data)) {
    return options.data;
  }
  if (options.data instanceof Uint8Array) {
    return Buffer.from(options.data.buffer, options.data.byteOffset, options.data.byteLength);
  }
  if (typeof options.dataBase64 === 'string' && options.dataBase64.length > 0) {
    return Buffer.from(options.dataBase64, 'base64');
  }
  if (typeof options.dataText === 'string' && options.dataText.length > 0) {
    return Buffer.from(options.dataText, 'utf8');
  }
  return null;
}

/**
 * Sends raw ZPL II (Zebra GC420t) or raw ESC/POS (Epson TM-U220 / Thermal POS) bytes
 * directly over Raw TCP (Port 9100) to a LAN or Wi-Fi network printer.
 *
 * @param {{ ipAddress: string, port?: number, data?: Buffer | Uint8Array, dataBase64?: string, dataText?: string, timeoutMs?: number }} options
 * @returns {Promise<{ ok: boolean, bytesSent: number, ipAddress: string, port: number, latencyMs?: number, code: string, message: string }>}
 */
function sendRawTcpPrintJob(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const validation = validateNetworkPrinterTarget(opts.ipAddress, opts.port);
  if (!validation.ok) {
    return Promise.resolve({
      ok: false,
      bytesSent: 0,
      ipAddress: String(opts.ipAddress || '').trim(),
      port: Number(opts.port) || DEFAULT_RAW_PRINT_PORT,
      code: validation.code,
      message: validation.message,
    });
  }

  const buf = normalizePayloadToBuffer(opts);
  if (!buf || buf.length === 0) {
    return Promise.resolve({
      ok: false,
      bytesSent: 0,
      ipAddress: validation.ipAddress,
      port: validation.port,
      code: 'EMPTY_PAYLOAD',
      message: 'Print payload is empty.',
    });
  }

  if (buf.length > MAX_RAW_PAYLOAD_BYTES) {
    return Promise.resolve({
      ok: false,
      bytesSent: 0,
      ipAddress: validation.ipAddress,
      port: validation.port,
      code: 'PAYLOAD_TOO_LARGE',
      message: `Print job exceeds ${(MAX_RAW_PAYLOAD_BYTES / (1024 * 1024)).toFixed(0)} MB safety limit.`,
    });
  }

  const { ipAddress, port } = validation;
  const timeoutMs = clampTimeout(opts.timeoutMs, 6000);
  const startedAt = Date.now();

  return new Promise((resolve) => {
    let settled = false;
    let writeDone = false;
    const socket = new net.Socket();

    const finish = (result) => {
      if (settled) return;
      settled = true;
      try {
        socket.removeAllListeners();
        socket.destroy();
      } catch {
        // ignore cleanup errors
      }
      resolve(result);
    };

    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      try {
        socket.setNoDelay(true);
        socket.end(buf, () => {
          writeDone = true;
        });
      } catch (err) {
        const mapped = classifyTcpError(err, ipAddress, port);
        finish({
          ok: false,
          bytesSent: 0,
          ipAddress,
          port,
          code: mapped.code,
          message: mapped.message,
        });
      }
    });

    socket.once('finish', () => {
      writeDone = true;
      const latencyMs = Math.max(1, Date.now() - startedAt);
      finish({
        ok: true,
        bytesSent: buf.length,
        ipAddress,
        port,
        latencyMs,
        code: 'SENT',
        message: `Sent ${buf.length} bytes to ${ipAddress}:${port} (${latencyMs} ms).`,
      });
    });

    socket.once('close', (hadError) => {
      if (!settled && !hadError && writeDone) {
        const latencyMs = Math.max(1, Date.now() - startedAt);
        finish({
          ok: true,
          bytesSent: buf.length,
          ipAddress,
          port,
          latencyMs,
          code: 'SENT',
          message: `Sent ${buf.length} bytes to ${ipAddress}:${port} (${latencyMs} ms).`,
        });
      }
    });

    socket.once('timeout', () => {
      const mapped = classifyTcpError({ code: 'TIMEOUT' }, ipAddress, port);
      finish({
        ok: false,
        bytesSent: 0,
        ipAddress,
        port,
        code: mapped.code,
        message: mapped.message,
      });
    });

    socket.once('error', (err) => {
      const mapped = classifyTcpError(err, ipAddress, port);
      finish({
        ok: false,
        bytesSent: 0,
        ipAddress,
        port,
        code: mapped.code,
        message: mapped.message,
      });
    });

    try {
      socket.connect({ host: ipAddress, port, family: 4 });
    } catch (err) {
      const mapped = classifyTcpError(err, ipAddress, port);
      finish({
        ok: false,
        bytesSent: 0,
        ipAddress,
        port,
        code: mapped.code,
        message: mapped.message,
      });
    }
  });
}

module.exports = {
  DEFAULT_RAW_PRINT_PORT,
  MAX_RAW_PAYLOAD_BYTES,
  validateNetworkPrinterTarget,
  testTcpPrinterConnection,
  sendRawTcpPrintJob,
};
