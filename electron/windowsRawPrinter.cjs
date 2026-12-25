'use strict';

/**
 * MY ERP SHOP — Native Windows Raw USB Spooler Transport (winspool.drv RAW passthrough)
 *
 * Allows the Windows Desktop EXE (Electron) to send raw ZPL commands directly to ANY
 * USB-connected Zebra GC420t / ZDesigner printer via Windows Spooler in "RAW" mode:
 * - Direct Thermal (^MTD · No Ribbon) & Thermal Transfer (^MTT · With Ribbon) switch
 *   hardware NVRAM immediately without Zebra Browser Print or Zadig/WinUSB hacks.
 * - Works automatically across any USB port (USB001 / USB002 / USB003) bound to the Windows printer.
 * - Zero external npm dependencies; uses built-in Windows PowerShell + winspool.drv P/Invoke.
 * - Printer name and temp payload path are passed strictly via process environment variables
 *   (never interpolated into shell strings) and execFile() is invoked with shell: false.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const MAX_RAW_ZPL_BYTES = 4 * 1024 * 1024; // 4 MB safety ceiling

const PS_RAW_SPOOLER_SCRIPT = `
$ErrorActionPreference = 'Stop'
$printerName = $env:MY_ERP_RAW_PRINTER
$filePath = $env:MY_ERP_RAW_FILE
$docTitle = $env:MY_ERP_RAW_DOC
if ([string]::IsNullOrWhiteSpace($printerName)) { throw 'Missing printer name.' }
if ([string]::IsNullOrWhiteSpace($filePath) -or -not (Test-Path -LiteralPath $filePath)) { throw 'Missing raw print file.' }
if ([string]::IsNullOrWhiteSpace($docTitle)) { $docTitle = 'MY ERP SHOP Raw ZPL' }

$src = @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class MyErpRawSpooler {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFOW {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }

  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);

  [DllImport("winspool.drv", EntryPoint = "ClosePrinter", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOW di);

  [DllImport("winspool.drv", EntryPoint = "EndDocPrinter", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", EntryPoint = "StartPagePrinter", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", EntryPoint = "EndPagePrinter", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", EntryPoint = "WritePrinter", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

  public static int SendFile(string printerName, string filePath, string docName) {
    byte[] bytes = File.ReadAllBytes(filePath);
    if (bytes.Length == 0) throw new InvalidOperationException("Empty print payload.");
    IntPtr hPrinter = IntPtr.Zero;
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) {
      throw new InvalidOperationException("OpenPrinter failed for '" + printerName + "' (Win32 error " + Marshal.GetLastWin32Error() + ").");
    }
    try {
      DOCINFOW di = new DOCINFOW();
      di.pDocName = docName;
      di.pDataType = "RAW";
      if (!StartDocPrinter(hPrinter, 1, di)) {
        throw new InvalidOperationException("StartDocPrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ").");
      }
      try {
        if (!StartPagePrinter(hPrinter)) {
          throw new InvalidOperationException("StartPagePrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ").");
        }
        try {
          IntPtr pUnmanaged = Marshal.AllocCoTaskMem(bytes.Length);
          try {
            Marshal.Copy(bytes, 0, pUnmanaged, bytes.Length);
            int written = 0;
            if (!WritePrinter(hPrinter, pUnmanaged, bytes.Length, out written)) {
              throw new InvalidOperationException("WritePrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ").");
            }
            return written;
          } finally {
            Marshal.FreeCoTaskMem(pUnmanaged);
          }
        } finally {
          EndPagePrinter(hPrinter);
        }
      } finally {
        EndDocPrinter(hPrinter);
      }
    } finally {
      ClosePrinter(hPrinter);
    }
  }
}
"@

Add-Type -TypeDefinition $src -Language CSharp
$bytesWritten = [MyErpRawSpooler]::SendFile($printerName, $filePath, $docTitle)
Write-Output ("OK:" + $bytesWritten)
`.trim();

/**
 * Resolves the best matching installed Windows Zebra printer name from Electron's OS printer list.
 * Never accidentally picks a receipt or A4 office printer unless explicitly requested by exact name.
 *
 * @param {Array<{ name?: string, displayName?: string, description?: string }>} installedPrinters
 * @param {string} [preferredName]
 * @returns {string}
 */
function resolveInstalledZebraPrinterName(installedPrinters, preferredName = '') {
  const list = Array.isArray(installedPrinters) ? installedPrinters : [];
  if (list.length === 0) return '';

  const pref = String(preferredName || '').trim().toLowerCase();
  if (pref) {
    const exact = list.find(
      (p) =>
        String(p?.name || '').trim().toLowerCase() === pref ||
        String(p?.displayName || '').trim().toLowerCase() === pref
    );
    if (exact && exact.name) return String(exact.name);

    const partial = list.find((p) => {
      const hay = `${p?.name || ''} ${p?.displayName || ''}`.toLowerCase();
      return hay.includes(pref) || (pref.includes('gc420') && hay.includes('gc420'));
    });
    if (partial && partial.name) return String(partial.name);
  }

  const gc420t = list.find((p) => /gc420t/i.test(`${p?.name || ''} ${p?.displayName || ''}`));
  if (gc420t && gc420t.name) return String(gc420t.name);

  const anyGc420 = list.find((p) => /gc420/i.test(`${p?.name || ''} ${p?.displayName || ''}`));
  if (anyGc420 && anyGc420.name) return String(anyGc420.name);

  const anyZebra = list.find((p) =>
    /zebra|zdesigner|zpl|gk420|gx420|zd\d{3}/i.test(`${p?.name || ''} ${p?.displayName || ''} ${p?.description || ''}`)
  );
  if (anyZebra && anyZebra.name) return String(anyZebra.name);

  return '';
}

/**
 * Sends raw ZPL / ESC-POS bytes directly to an installed Windows printer via winspool.drv RAW mode.
 *
 * @param {{ printerName: string, dataText?: string, dataBase64?: string, docTitle?: string, timeoutMs?: number }} options
 * @returns {Promise<{ ok: boolean, printerName?: string, bytesWritten?: number, error?: string }>}
 */
async function sendRawBytesToWindowsPrinter(options) {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      error: 'Direct Windows USB Raw Spooler is supported only on Windows.',
    };
  }

  const printerName = String(options?.printerName || '').trim();
  if (!printerName) {
    return {
      ok: false,
      error: 'No installed Zebra printer was found in Windows Printers & Scanners.',
    };
  }

  let payloadBuffer = null;
  if (typeof options?.dataBase64 === 'string' && options.dataBase64.trim()) {
    payloadBuffer = Buffer.from(options.dataBase64.trim(), 'base64');
  } else if (typeof options?.dataText === 'string' && options.dataText.length > 0) {
    payloadBuffer = Buffer.from(options.dataText, 'utf8');
  }

  if (!payloadBuffer || payloadBuffer.length === 0) {
    return { ok: false, error: 'Empty raw ZPL payload.' };
  }
  if (payloadBuffer.length > MAX_RAW_ZPL_BYTES) {
    return { ok: false, error: 'Raw print job exceeds 4 MB safety limit.' };
  }

  const docTitle = String(options?.docTitle || 'MY ERP SHOP ZPL Job')
    .replace(/[\r\n]/g, ' ')
    .trim()
    .slice(0, 120);
  const timeoutMs = Math.max(3000, Math.min(30000, Number(options?.timeoutMs) || 12000));

  const tmpFile = path.join(
    os.tmpdir(),
    `my-erp-raw-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.prn`
  );

  try {
    fs.writeFileSync(tmpFile, payloadBuffer);
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    const psExe = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

    const result = await new Promise((resolve) => {
      execFile(
        psExe,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_RAW_SPOOLER_SCRIPT],
        {
          windowsHide: true,
          timeout: timeoutMs,
          maxBuffer: 1024 * 1024,
          env: {
            ...process.env,
            MY_ERP_RAW_PRINTER: printerName,
            MY_ERP_RAW_FILE: tmpFile,
            MY_ERP_RAW_DOC: docTitle,
          },
        },
        (err, stdout, stderr) => {
          if (err) {
            const detail = String(stderr || stdout || err.message || 'Raw spooler print failed.')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 260);
            resolve({ ok: false, printerName, error: detail });
            return;
          }
          const out = String(stdout || '').trim();
          const match = /OK:(\d+)/.exec(out);
          resolve({
            ok: true,
            printerName,
            bytesWritten: match ? Number(match[1]) : payloadBuffer.length,
          });
        }
      );
    });
    return result;
  } catch (err) {
    return {
      ok: false,
      printerName,
      error: err instanceof Error ? err.message : 'Failed to spool raw ZPL to Windows printer.',
    };
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

module.exports = {
  resolveInstalledZebraPrinterName,
  sendRawBytesToWindowsPrinter,
};
