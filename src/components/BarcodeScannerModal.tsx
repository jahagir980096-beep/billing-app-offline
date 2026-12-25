import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Search,
  X,
  Barcode,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Loader2,
} from 'lucide-react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { erpStore } from '../services/erpStore';
import { playTone, unlockMobileAudio } from '../services/notifySave';
import { useLanguage } from '../i18n/LanguageContext';
import { useCostVisibility } from '../contexts/CostVisibilityContext';
import { formatProductDisplayName, formatRamStorage } from '../utils/productSpecFormat';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onItemDetected: (item: {
    type: 'mobile' | 'watch' | 'accessory';
    id: string;
    nameEn: string;
    brand: string;
    model: string;
    code: string;
    color?: string;
    price: number;
    purchaseCost?: number;
    imei1?: string;
    stock: number;
  }) => void;
  onRawCodeDetected?: (code: string) => void;
  scanTitle?: string;
  continuousMode?: boolean;
  autoStartCamera?: boolean;
  keepStreamAlive?: boolean;
  barcodeOnlyLookup?: boolean;
}

const SCANNER_DEVICE_ID_KEY = 'my_erp_scanner_device_id';
const SCANNER_PERMISSION_KEY = 'my_erp_scanner_permission_granted';

function readStoredScannerDeviceId(): string | null {
  try {
    const val = window.localStorage.getItem(SCANNER_DEVICE_ID_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function readStoredScannerPermission(): boolean {
  try {
    return window.localStorage.getItem(SCANNER_PERMISSION_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveScannerCameraState(deviceId: string | null | undefined, granted: boolean): void {
  try {
    window.localStorage.setItem(SCANNER_PERMISSION_KEY, granted ? 'true' : 'false');
    if (granted && deviceId && deviceId.trim()) {
      window.localStorage.setItem(SCANNER_DEVICE_ID_KEY, deviceId.trim());
    }
  } catch {
    // Ignore storage quota/private mode errors
  }
}

function isStreamLive(stream: MediaStream | null): stream is MediaStream {
  if (!stream) return false;
  const tracks = stream.getVideoTracks();
  return tracks.length > 0 && tracks.some((tr) => tr.readyState === 'live');
}

const SUPPORTED_ZXING_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.QR_CODE,
  BarcodeFormat.DATA_MATRIX,
];

const NATIVE_DETECTOR_FORMATS = [
  'code_128',
  'code_39',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'itf',
  'codabar',
  'qr_code',
  'data_matrix',
];

function createConfiguredZxingReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_ZXING_FORMATS);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

function triggerScanFeedbackHapticAndBeep(): void {
  try {
    unlockMobileAudio();
    playTone('success');
  } catch {
    // Ignore audio context restriction
  }
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(80);
    }
  } catch {
    // Ignore vibration errors
  }
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onItemDetected,
  onRawCodeDetected,
  scanTitle,
  continuousMode = false,
  autoStartCamera = true,
  keepStreamAlive = true,
  barcodeOnlyLookup = false,
}) => {
  const { t, dir } = useLanguage();
  const { isCostRevealed } = useCostVisibility();
  const [manualCode, setManualCode] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const [availableCameras, setAvailableCameras] = useState<{ id: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(() => readStoredScannerDeviceId());
  const [cameraSwitchTick, setCameraSwitchTick] = useState(0);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [photoScanning, setPhotoScanning] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const torchOnRef = useRef(false);
  const selectedCameraIdRef = useRef<string | null>(readStoredScannerDeviceId());
  const explicitSwitchDeviceIdRef = useRef<string | null>(null);
  const zxingReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const nativeDetectorRef = useRef<any>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanTickRef = useRef(0);
  const scanGenRef = useRef(0);
  const isStartingRef = useRef(false);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const lookupRef = useRef<(code: string) => void>(() => {});

  const getZxingReader = (): BrowserMultiFormatReader => {
    if (!zxingReaderRef.current) {
      zxingReaderRef.current = createConfiguredZxingReader();
    }
    return zxingReaderRef.current;
  };

  const getScanCanvas = (): HTMLCanvasElement => {
    if (!scanCanvasRef.current) {
      scanCanvasRef.current = document.createElement('canvas');
    }
    return scanCanvasRef.current;
  };

  const initNativeBarcodeDetector = async () => {
    if (nativeDetectorRef.current !== null) return;
    if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
      nativeDetectorRef.current = false;
      return;
    }
    try {
      const DetectorCtor = (window as any).BarcodeDetector;
      if (typeof DetectorCtor.getSupportedFormats === 'function') {
        const supported: string[] = await DetectorCtor.getSupportedFormats();
        const usable = NATIVE_DETECTOR_FORMATS.filter((f) => supported.includes(f));
        nativeDetectorRef.current =
          usable.length > 0 ? new DetectorCtor({ formats: usable }) : false;
      } else {
        nativeDetectorRef.current = new DetectorCtor({ formats: NATIVE_DETECTOR_FORMATS });
      }
    } catch {
      nativeDetectorRef.current = false;
    }
  };

  // Pause decode loop & video playback without stopping MediaStreamTracks so multi-item scans reuse permission cleanly
  const pauseScannerSession = () => {
    scanGenRef.current += 1;
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (torchOnRef.current && videoTrackRef.current) {
      videoTrackRef.current
        .applyConstraints({ advanced: [{ torch: false } as any] })
        .catch(() => {});
    }
    torchOnRef.current = false;
    setTorchOn(false);

    const vid = videoRef.current;
    if (vid) {
      try {
        vid.pause();
      } catch {
        // Ignore pause error
      }
      vid.srcObject = null;
    }
  };

  // Fully stop MediaStreamTracks and release hardware camera (only on Stop Camera, Switch Cam, POS exit, or unmount)
  const stopCameraFully = () => {
    pauseScannerSession();
    setTorchSupported(false);

    const activeTrack = videoTrackRef.current;
    videoTrackRef.current = null;
    if (activeTrack) {
      try {
        activeTrack.stop();
      } catch {
        // Ignore stop error
      }
    }

    const activeStream = streamRef.current;
    streamRef.current = null;
    if (activeStream) {
      activeStream.getTracks().forEach((tr) => {
        try {
          tr.stop();
        } catch {
          // Ignore stop error
        }
      });
    }

    const vid = videoRef.current;
    if (vid) {
      const vidStream = vid.srcObject as MediaStream | null;
      if (vidStream) {
        vidStream.getTracks().forEach((tr) => {
          try {
            tr.stop();
          } catch {
            // Ignore stop error
          }
        });
      }
      vid.srcObject = null;
    }
  };

  // Fully release camera only when leaving the POS/scanner view (unmount) or keepStreamAlive becomes false
  useEffect(() => {
    if (!keepStreamAlive) {
      setCameraActive(false);
      setCameraLoading(false);
      stopCameraFully();
    }
  }, [keepStreamAlive]);

  useEffect(() => {
    return () => {
      stopCameraFully();
    };
  }, []);

  // Auto-start / resume camera when modal opens (if enabled)
  useEffect(() => {
    if (isOpen) {
      setCameraError(null);
      setCameraNotice(null);
      setScanFeedback(null);
      if (autoStartCamera) {
        setCameraActive(true);
      }
    } else {
      setCameraLoading(false);
      pauseScannerSession();
    }
  }, [isOpen, autoStartCamera]);

  // USB / Bluetooth / Zebra Keyboard-Wedge Scanner listener
  useEffect(() => {
    if (!isOpen) return;

    let buffer = '';
    let lastKeyTime = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' &&
        document.activeElement.id !== 'scannerManualInput'
      ) {
        return;
      }

      const now = Date.now();
      if (lastKeyTime && now - lastKeyTime > 85) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter' || e.key === 'Tab') {
        if (buffer.length >= 3) {
          e.preventDefault();
          const scanned = buffer.trim();
          buffer = '';
          unlockMobileAudio();
          lookupRef.current(scanned);
        } else {
          buffer = '';
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen]);

  // Manage live camera lifecycle (reuses existing live stream without re-prompting)
  useEffect(() => {
    let cancelled = false;
    if (isOpen && cameraActive) {
      const timer = window.setTimeout(() => {
        if (!cancelled) {
          void startCamera(() => cancelled);
        }
      }, 40);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        pauseScannerSession();
      };
    }
    setCameraLoading(false);
    pauseScannerSession();
    return () => {
      cancelled = true;
      pauseScannerSession();
    };
  }, [isOpen, cameraActive, cameraSwitchTick]);

  const handleDecodedRawText = (rawText: string) => {
    const clean = rawText.trim();
    const now = Date.now();
    if (!clean) return;
    if (lastScannedRef.current.code === clean && now - lastScannedRef.current.at < 1200) {
      return;
    }
    lastScannedRef.current = { code: clean, at: now };
    lookupRef.current(clean);
  };

  const decodeCanvasWithHybridEngine = async (canvas: HTMLCanvasElement): Promise<string | null> => {
    // 1. Fast native BarcodeDetector if available (Chrome/Edge/Android WebView)
    if (nativeDetectorRef.current && nativeDetectorRef.current !== false) {
      try {
        const detected = await nativeDetectorRef.current.detect(canvas);
        if (Array.isArray(detected) && detected.length > 0) {
          const val = String(detected[0]?.rawValue || '').trim();
          if (val) return val;
        }
      } catch {
        // Fall through to @zxing/browser
      }
    }

    // 2. Universal @zxing/browser MultiFormatReader (iOS Safari + all browsers, 1D + QR)
    try {
      const result = getZxingReader().decodeFromCanvas(canvas);
      const val = result?.getText()?.trim();
      if (val) return val;
    } catch {
      // Normal when no barcode exists in current frame
    }

    return null;
  };

  const scheduleFrameLoop = (myGen: number, isCancelled: () => boolean) => {
    const runTick = async () => {
      if (isCancelled() || myGen !== scanGenRef.current) return;

      const vid = videoRef.current;
      if (
        vid &&
        vid.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        vid.videoWidth > 0 &&
        vid.videoHeight > 0
      ) {
        try {
          const canvas = getScanCanvas();
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            const vw = vid.videoWidth;
            const vh = vid.videoHeight;
            const tickIndex = scanTickRef.current++;

            if (tickIndex % 2 === 0) {
              // Even ticks: fast, crisp center strip optimized for 1D Barcode / IMEI stickers on mobile CPUs
              const sx = Math.floor(vw * 0.06);
              const sy = Math.floor(vh * 0.24);
              const sw = Math.max(1, Math.floor(vw * 0.88));
              const sh = Math.max(1, Math.floor(vh * 0.52));
              const targetW = Math.min(760, sw);
              const targetH = Math.max(1, Math.round((sh * targetW) / sw));
              canvas.width = targetW;
              canvas.height = targetH;
              ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, targetW, targetH);
            } else {
              // Odd ticks: full video frame for QR codes or wide framing
              const targetW = Math.min(760, vw);
              const targetH = Math.max(1, Math.round((vh * targetW) / vw));
              canvas.width = targetW;
              canvas.height = targetH;
              ctx.drawImage(vid, 0, 0, vw, vh, 0, 0, targetW, targetH);
            }

            const decoded = await decodeCanvasWithHybridEngine(canvas);
            if (decoded && !isCancelled() && myGen === scanGenRef.current) {
              handleDecodedRawText(decoded);
            }
          }
        } catch {
          // Continue scanning next frame
        }
      }

      if (!isCancelled() && myGen === scanGenRef.current) {
        const nextDelay = nativeDetectorRef.current && nativeDetectorRef.current !== false ? 80 : 100;
        scanTimerRef.current = window.setTimeout(runTick, nextDelay);
      }
    };

    scanTimerRef.current = window.setTimeout(runTick, 80);
  };

  const startCamera = async (isCancelled: () => boolean = () => false) => {
    if (isStartingRef.current) return;
    isStartingRef.current = true;
    pauseScannerSession();
    const myGen = ++scanGenRef.current;
    setCameraError(null);
    setCameraNotice(null);

    const hasExistingLiveStream =
      !explicitSwitchDeviceIdRef.current && isStreamLive(streamRef.current);

    if (!hasExistingLiveStream) {
      setCameraLoading(true);
    }

    const inIframe = typeof window !== 'undefined' && window.self !== window.top;

    if (
      !window.isSecureContext &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
    ) {
      setCameraError(
        t('Live camera requires HTTPS. Open over HTTPS, use "Scan from Photo / Upload Image", or enter Barcode/IMEI below.')
      );
      setCameraActive(false);
      setCameraLoading(false);
      isStartingRef.current = false;
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        inIframe
          ? t('Live camera is blocked inside this embedded frame. Use "Scan from Photo / Upload Image" or open the app in your mobile browser.')
          : t('Camera API is unavailable in this browser. Use "Scan from Photo / Upload Image" or a USB/Bluetooth scanner.')
      );
      setCameraActive(false);
      setCameraLoading(false);
      isStartingRef.current = false;
      return;
    }

    try {
      await initNativeBarcodeDetector();

      if (isCancelled() || myGen !== scanGenRef.current) {
        return;
      }

      let stream: MediaStream;
      const switchTargetId = explicitSwitchDeviceIdRef.current;
      explicitSwitchDeviceIdRef.current = null;

      if (!switchTargetId && isStreamLive(streamRef.current)) {
        // Reuse already-active camera session without calling getUserMedia again
        stream = streamRef.current;
      } else {
        if (switchTargetId && streamRef.current) {
          stopCameraFully();
        }
        const storedId = readStoredScannerPermission() ? readStoredScannerDeviceId() : null;
        const preferredId = switchTargetId || selectedCameraIdRef.current || storedId;

        const videoConstraints: MediaTrackConstraints = switchTargetId
          ? {
              deviceId: { exact: switchTargetId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : preferredId
          ? {
              deviceId: { ideal: preferredId },
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

        // Single getUserMedia request — no duplicate device-probing calls
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: videoConstraints,
        });
      }

      if (isCancelled() || myGen !== scanGenRef.current) {
        // Only stop newly created stream if we aren't preserving an existing session stream
        if (stream !== streamRef.current) {
          stream.getTracks().forEach((tr) => tr.stop());
        }
        return;
      }

      streamRef.current = stream;
      const [track] = stream.getVideoTracks();
      videoTrackRef.current = track || null;

      if (track) {
        track.onended = () => {
          if (streamRef.current === stream) {
            streamRef.current = null;
            videoTrackRef.current = null;
          }
        };
        const resolvedDeviceId = track.getSettings?.().deviceId || null;
        if (resolvedDeviceId) {
          selectedCameraIdRef.current = resolvedDeviceId;
          setSelectedCameraId(resolvedDeviceId);
        }
        saveScannerCameraState(resolvedDeviceId, true);

        try {
          const caps = (track.getCapabilities?.() || {}) as Record<string, any>;
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            track
              .applyConstraints({
                advanced: [{ focusMode: 'continuous' } as any],
              })
              .catch(() => {});
          }
          setTorchSupported(Boolean(caps.torch));
          setTorchOn(false);
        } catch {
          setTorchSupported(false);
        }
      } else {
        saveScannerCameraState(null, true);
      }

      // Attach stream cleanly for iOS Safari & Android Chrome
      const vid = videoRef.current;
      if (!vid) {
        throw new Error('Video preview element not mounted');
      }
      vid.setAttribute('playsinline', 'true');
      vid.setAttribute('webkit-playsinline', 'true');
      vid.playsInline = true;
      vid.muted = true;
      vid.autoplay = true;
      if (vid.srcObject !== stream) {
        vid.srcObject = stream;
      }

      await new Promise<void>((resolve) => {
        if (vid.readyState >= HTMLMediaElement.HAVE_METADATA) {
          resolve();
          return;
        }
        const done = () => {
          vid.removeEventListener('loadedmetadata', done);
          resolve();
        };
        vid.addEventListener('loadedmetadata', done, { once: true });
        window.setTimeout(done, 800);
      });

      if (isCancelled() || myGen !== scanGenRef.current) {
        pauseScannerSession();
        return;
      }

      await vid.play();

      // Enumerate available cameras AFTER permission is granted (never triggers a prompt)
      if (availableCameras.length === 0) {
        navigator.mediaDevices
          .enumerateDevices?.()
          .then((devices) => {
            if (isCancelled() || myGen !== scanGenRef.current) return;
            const videoInputs = devices
              .filter((d) => d.kind === 'videoinput')
              .map((d, idx) => ({
                id: d.deviceId,
                label: d.label || `Camera ${idx + 1}`,
              }));
            setAvailableCameras(videoInputs);
          })
          .catch(() => {});
      }

      setCameraLoading(false);
      scheduleFrameLoop(myGen, isCancelled);
    } catch (err: any) {
      if (isCancelled() || myGen !== scanGenRef.current) return;
      stopCameraFully();
      const errName = String(err?.name || '');
      const errMsg = String(err?.message || err || '').toLowerCase();

      if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errName === 'SecurityError' ||
        errMsg.includes('permission') ||
        errMsg.includes('denied')
      ) {
        saveScannerCameraState(null, false);
        setCameraError(
          inIframe
            ? t('Camera access is blocked by iframe or browser permissions. Tap "Scan from Photo / Upload Image" below, open directly in Safari/Chrome, or use USB/manual entry.')
            : t('Camera permission was denied. Enable Camera access in Safari/Chrome site settings and tap Retry Camera, or use "Scan from Photo / Upload Image".')
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError' || errMsg.includes('not found')) {
        setCameraError(
          t('No camera detected on this device. Use "Scan from Photo / Upload Image", a USB/Bluetooth barcode scanner, or manual entry.')
        );
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError(
          t('Camera is currently busy in another app or tab. Close other camera apps and tap Retry Camera.')
        );
      } else {
        setCameraError(
          `${t('Could not start live camera')} (${err?.message || errName || t('device unavailable')}). ${t('Tap Retry Camera or use "Scan from Photo / Upload Image".')}`
        );
      }
      setCameraActive(false);
      setCameraLoading(false);
    } finally {
      isStartingRef.current = false;
    }
  };

  const toggleTorch = async () => {
    const track = videoTrackRef.current;
    if (!track || !torchSupported) return;
    const nextTorch = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextTorch } as any],
      });
      torchOnRef.current = nextTorch;
      setTorchOn(nextTorch);
    } catch {
      setCameraNotice(t('Flashlight control is not permitted by this camera lens.'));
    }
  };

  const switchCamera = () => {
    if (availableCameras.length < 2) return;
    const currentDeviceId =
      selectedCameraId || selectedCameraIdRef.current || videoTrackRef.current?.getSettings?.().deviceId || null;
    const idx = availableCameras.findIndex((c) => c.id === currentDeviceId);
    const next = availableCameras[(idx + 1) % availableCameras.length];
    if (next) {
      explicitSwitchDeviceIdRef.current = next.id;
      selectedCameraIdRef.current = next.id;
      setSelectedCameraId(next.id);
      saveScannerCameraState(next.id, true);
      stopCameraFully();
      setCameraSwitchTick((n) => n + 1);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    unlockMobileAudio();
    setCameraError(null);
    setScanFeedback(null);
    setPhotoScanning(true);

    const objectUrl = URL.createObjectURL(file);
    try {
      await initNativeBarcodeDetector();

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Unable to load selected image'));
        el.src = objectUrl;
      });

      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const baseW = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const baseH = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable');

      const tryDecodeRotated = async (deg: number): Promise<string | null> => {
        if (deg === 90 || deg === 270) {
          canvas.width = baseH;
          canvas.height = baseW;
        } else {
          canvas.width = baseW;
          canvas.height = baseH;
        }
        ctx.save();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((deg * Math.PI) / 180);
        ctx.drawImage(img, -baseW / 2, -baseH / 2, baseW, baseH);
        ctx.restore();
        return decodeCanvasWithHybridEngine(canvas);
      };

      let found: string | null = await tryDecodeRotated(0);

      // Center horizontal strip crop on 0° photo (helpful for cluttered mobile box IMEI labels)
      if (!found) {
        const cropW = Math.min(1400, Math.max(1, Math.floor(baseW * 0.84)));
        const cropH = Math.max(1, Math.floor((img.naturalHeight * 0.50 * cropW) / (img.naturalWidth * 0.84 || 1)));
        canvas.width = cropW;
        canvas.height = cropH;
        ctx.clearRect(0, 0, cropW, cropH);
        ctx.drawImage(
          img,
          Math.floor(img.naturalWidth * 0.08),
          Math.floor(img.naturalHeight * 0.25),
          Math.max(1, Math.floor(img.naturalWidth * 0.84)),
          Math.max(1, Math.floor(img.naturalHeight * 0.50)),
          0,
          0,
          cropW,
          cropH
        );
        found = await decodeCanvasWithHybridEngine(canvas);
      }

      if (!found) {
        found = (await tryDecodeRotated(90)) || (await tryDecodeRotated(270));
      }

      if (found) {
        lookupRef.current(found);
      } else {
        setCameraError(
          t('No barcode, IMEI, or QR code detected in that photo. Capture closer in good lighting and keep the barcode flat.')
        );
      }
    } catch (err: any) {
      setCameraError(err?.message || t('Failed to read image file for barcode scanning.'));
    } finally {
      URL.revokeObjectURL(objectUrl);
      setPhotoScanning(false);
    }
  };

  const activeBranchId = erpStore.openedBranchId || erpStore.activeBranchId;

  const lookupAndSelectCode = (code: string) => {
    const trimmed = code.trim();
    const clean = trimmed.toLowerCase();
    if (!clean) return;
    setCameraError(null);

    if (onRawCodeDetected) {
      triggerScanFeedbackHapticAndBeep();
      onRawCodeDetected(trimmed);
      setManualCode('');
      setScanFeedback(`${t('Scanned')}: ${trimmed}`);
      if (!continuousMode) {
        pauseScannerSession();
        onClose();
      }
      return;
    }

    const emitDetected = (payload: {
      type: 'mobile' | 'watch' | 'accessory';
      id: string;
      nameEn: string;
      brand: string;
      model: string;
      code: string;
      color?: string;
      price: number;
      purchaseCost?: number;
      imei1?: string;
      stock: number;
    }) => {
      triggerScanFeedbackHapticAndBeep();
      onItemDetected(payload);
      setManualCode('');
      setScanFeedback(`${t('Added')}: ${payload.nameEn}`);
      if (!continuousMode) {
        pauseScannerSession();
        onClose();
      }
    };

    // Build candidate code variants (exact, stripped spaces/hyphens, stripped leading zeros)
    const compact = clean.replace(/[\s-]+/g, '');
    const noLeadingZeros = compact.replace(/^0+/, '');
    const candidates = Array.from(new Set([trimmed, compact, noLeadingZeros].filter(Boolean)));

    // 1. Primary PC-Parity Engine: erpStore.resolveBarcodeScan (supports batchBarcode, historicalBarcodes, IMEI, SKU, itemCode, fastSearchIndex)
    for (const candidate of candidates) {
      const resolved = erpStore.resolveBarcodeScan(candidate, activeBranchId, 'all', { includeZeroStock: true });
      if (resolved?.product) {
        const p = resolved.product;
        const mappedType: 'mobile' | 'watch' | 'accessory' =
          p.itemType === 'mobile' ? 'mobile' : p.itemType === 'watch' ? 'watch' : 'accessory';
        emitDetected({
          type: mappedType,
          id: p.id,
          nameEn:
            mappedType === 'mobile'
              ? formatProductDisplayName(p.nameEn || `${p.brand} ${p.model}`, p.ram, p.storage, (p.raw as any)?.storageRam)
              : p.nameEn || `${p.brand} ${p.model}`.trim(),
          brand: p.brand || '',
          model: p.model || '',
          code: resolved.matchedBatch?.batchBarcode || p.barcode || p.productCode || trimmed,
          color: p.color,
          imei1: barcodeOnlyLookup ? undefined : (resolved.exactImeiUnit?.imei1 || p.imei1),
          price: Number(p.sellingPrice || p.barcodePrintPrice || p.mrp || 0),
          purchaseCost: Number(p.purchasePrice || 0),
          stock: Math.max(0, Number(p.availableStock ?? (mappedType === 'mobile' ? 1 : 0))),
        });
        return;
      }
    }

    const matchesAnyCode = (val?: string | null): boolean => {
      if (!val) return false;
      const v = val.trim().toLowerCase();
      if (!v) return false;
      const vCompact = v.replace(/[\s-]+/g, '');
      const vNoZero = vCompact.replace(/^0+/, '');
      return (
        v === clean ||
        vCompact === compact ||
        (noLeadingZeros.length >= 4 && vNoZero === noLeadingZeros)
      );
    };

    const branchMobiles = erpStore.filterByBranch(erpStore.mobilePhones, activeBranchId);
    const branchWatches = erpStore.filterByBranch(erpStore.watches, activeBranchId);
    const branchAccessories = erpStore.filterByBranch(erpStore.accessories, activeBranchId);

    const foundMobile = branchMobiles.find(
      (m) =>
        !m.isDeleted &&
        m.status === 'in_stock' &&
        (matchesAnyCode(m.barcode) ||
          matchesAnyCode(m.productCode) ||
          m.historicalBarcodes?.some((hb) => matchesAnyCode(hb)) ||
          (!barcodeOnlyLookup &&
            (matchesAnyCode(m.imei1) || matchesAnyCode(m.imei2) || matchesAnyCode(m.serialNumber))))
    );

    if (foundMobile) {
      emitDetected({
        type: 'mobile',
        id: foundMobile.id,
        nameEn: formatProductDisplayName(
          foundMobile.nameEn || `${foundMobile.brand} ${foundMobile.model}`,
          foundMobile.ram,
          foundMobile.storage,
          foundMobile.storageRam
        ),
        brand: foundMobile.brand,
        model: foundMobile.model,
        code: foundMobile.barcode || foundMobile.productCode || '',
        color: foundMobile.color,
        imei1: barcodeOnlyLookup ? undefined : foundMobile.imei1,
        price: foundMobile.sellingPrice,
        purchaseCost: foundMobile.purchasePrice,
        stock: 1,
      });
      return;
    }

    const foundWatch = branchWatches.find(
      (w) =>
        !w.isDeleted &&
        (matchesAnyCode(w.barcode) ||
          matchesAnyCode(w.itemCode) ||
          matchesAnyCode(w.serialNumber) ||
          w.historicalBarcodes?.some((hb) => matchesAnyCode(hb)))
    );

    if (foundWatch) {
      emitDetected({
        type: 'watch',
        id: foundWatch.id,
        nameEn: foundWatch.nameEn || `${foundWatch.brand} ${foundWatch.model}`,
        brand: foundWatch.brand,
        model: foundWatch.model,
        code: foundWatch.barcode,
        color: foundWatch.color,
        price: foundWatch.sellingPrice,
        purchaseCost: foundWatch.purchasePrice,
        stock: foundWatch.stock,
      });
      return;
    }

    const foundAcc = branchAccessories.find(
      (a) =>
        !a.isDeleted &&
        (matchesAnyCode(a.barcode) ||
          matchesAnyCode(a.itemCode) ||
          matchesAnyCode(a.sku) ||
          a.historicalBarcodes?.some((hb) => matchesAnyCode(hb)))
    );

    if (foundAcc) {
      emitDetected({
        type: 'accessory',
        id: foundAcc.id,
        nameEn: foundAcc.nameEn,
        brand: foundAcc.brand,
        model: foundAcc.modelCompatibility || '',
        code: foundAcc.barcode,
        color: foundAcc.color,
        price: foundAcc.sellingPrice,
        purchaseCost: foundAcc.purchasePrice,
        stock: foundAcc.stock,
      });
      return;
    }

    setCameraError(`${t('No item found matching Barcode / IMEI')}: ${trimmed}`);
  };

  lookupRef.current = lookupAndSelectCode;

  const { filteredMobiles, filteredWatches, filteredAccessories } = useMemo(() => {
    if (!isOpen) {
      return { filteredMobiles: [], filteredWatches: [], filteredAccessories: [] };
    }
    const q = searchQuery.trim().toLowerCase();
    const mobiles = erpStore
      .filterByBranch(erpStore.mobilePhones, activeBranchId)
      .filter(
        (m) =>
          !m.isDeleted &&
          m.status === 'in_stock' &&
          (!q ||
            m.model.toLowerCase().includes(q) ||
            m.brand.toLowerCase().includes(q) ||
            (m.nameEn || '').toLowerCase().includes(q) ||
            m.imei1.toLowerCase().includes(q) ||
            (m.barcode || '').toLowerCase().includes(q))
      );
    const watches = erpStore
      .filterByBranch(erpStore.watches, activeBranchId)
      .filter(
        (w) =>
          !w.isDeleted &&
          (!q ||
            w.model.toLowerCase().includes(q) ||
            w.brand.toLowerCase().includes(q) ||
            (w.nameEn || '').toLowerCase().includes(q) ||
            w.barcode.toLowerCase().includes(q) ||
            (w.itemCode || '').toLowerCase().includes(q))
      );
    const accessories = erpStore
      .filterByBranch(erpStore.accessories, activeBranchId)
      .filter(
        (a) =>
          !a.isDeleted &&
          (!q ||
            a.nameEn.toLowerCase().includes(q) ||
            (a.localName || '').toLowerCase().includes(q) ||
            a.barcode.toLowerCase().includes(q) ||
            (a.itemCode || '').toLowerCase().includes(q) ||
            a.sku.toLowerCase().includes(q))
      );
    return { filteredMobiles: mobiles, filteredWatches: watches, filteredAccessories: accessories };
  }, [isOpen, searchQuery, activeBranchId]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      dir={dir}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm px-2.5 sm:p-4 pt-[max(env(safe-area-inset-top,0px),10px)] pb-[max(env(safe-area-inset-bottom,0px),10px)]"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-100 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-400 flex items-center justify-center shrink-0">
              <Barcode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                {scanTitle || t('Barcode & IMEI Scanner')}
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {continuousMode
                  ? t('Continuous 1D Barcode + IMEI + QR • ZXing Multi-Format Ready')
                  : t('1D Barcode + IMEI + QR • Camera, Photo Upload & USB/BT Ready')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              pauseScannerSession();
              onClose();
            }}
            aria-label={t('Close')}
            className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Controls Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800/50 text-cyan-800 dark:text-cyan-300 text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  cameraLoading
                    ? 'bg-amber-500 animate-ping'
                    : cameraActive
                    ? 'bg-emerald-500 animate-pulse'
                    : 'bg-slate-400'
                }`}
              />
              <span className="font-semibold">
                {cameraLoading
                  ? t('Starting Rear HD Camera...')
                  : cameraActive
                  ? t('Live Camera Active (Code-128 / 39 / EAN / UPC / ITF / QR)')
                  : t('Camera Paused • Photo & USB / Bluetooth Active')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {cameraActive && torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition font-bold text-xs ${
                    torchOn
                      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm'
                      : 'bg-slate-800 hover:bg-slate-700 text-white'
                  }`}
                >
                  {torchOn ? <Flashlight className="w-3.5 h-3.5" /> : <FlashlightOff className="w-3.5 h-3.5" />}
                  {torchOn ? t('Light ON') : t('Flashlight')}
                </button>
              )}

              {cameraActive && availableCameras.length > 1 && (
                <button
                  type="button"
                  onClick={switchCamera}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition font-medium text-xs"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('Switch Cam')}
                </button>
              )}

              <button
                type="button"
                disabled={photoScanning}
                onClick={() => {
                  unlockMobileAudio();
                  fileInputRef.current?.click();
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white rounded-lg transition font-bold text-xs"
              >
                {photoScanning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="w-3.5 h-3.5" />
                )}
                <span>{photoScanning ? t('Reading Photo...') : t('Scan from Photo / Upload Image')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  unlockMobileAudio();
                  setCameraError(null);
                  setCameraNotice(null);
                  if (cameraActive) {
                    stopCameraFully();
                    setCameraActive(false);
                  } else {
                    setCameraActive(true);
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg transition font-bold text-xs"
              >
                <Camera className="w-3.5 h-3.5" />
                {cameraActive ? t('Stop Camera') : t('Start Camera')}
              </button>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handlePhotoUpload}
            className="hidden"
          />

          {/* Camera Viewport */}
          {cameraActive && (
            <div className="relative rounded-xl overflow-hidden border border-cyan-500/50 bg-slate-950 flex flex-col">
              <div className="relative w-full h-56 sm:h-64 bg-black flex items-center justify-center overflow-hidden">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover block"
                />
                {/* Guided Scan Box Overlay */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                  <div className="w-[86%] max-w-sm h-[52%] rounded-xl border-2 border-cyan-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.42)] relative">
                    <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-rose-500/80 shadow-[0_0_8px_rgba(244,63,94,0.9)]" />
                  </div>
                </div>
                {cameraLoading && (
                  <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2 text-cyan-300 text-xs font-bold">
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span>{t('Initializing Camera Stream...')}</span>
                  </div>
                )}
              </div>
              <div className="py-1.5 px-3 text-[11px] font-mono text-cyan-300 bg-slate-950/95 w-full text-center">
                {t('Align 1D Barcode, IMEI Sticker, or QR Code inside box')}
              </div>
            </div>
          )}

          {cameraNotice && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{cameraNotice}</span>
            </div>
          )}

          {scanFeedback && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{scanFeedback}</span>
            </div>
          )}

          {cameraError && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-rose-50 dark:bg-red-950/40 border border-rose-300 dark:border-red-800 text-rose-800 dark:text-red-300 text-xs rounded-xl">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{cameraError}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={photoScanning}
                  onClick={() => {
                    unlockMobileAudio();
                    fileInputRef.current?.click();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px]"
                >
                  {t('Scan Photo')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    unlockMobileAudio();
                    setCameraError(null);
                    setCameraActive(false);
                    window.setTimeout(() => setCameraActive(true), 120);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px]"
                >
                  {t('Retry Camera')}
                </button>
              </div>
            </div>
          )}

          {/* Manual Entry */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              unlockMobileAudio();
              lookupAndSelectCode(manualCode);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Barcode className="absolute start-3 top-2.5 w-4 h-4 text-slate-400" />
              <input
                id="scannerManualInput"
                type="text"
                enterKeyHint="go"
                dir="ltr"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.keyCode === 13) {
                    e.preventDefault();
                    unlockMobileAudio();
                    lookupAndSelectCode(manualCode);
                  }
                }}
                placeholder={t('Type or scan Barcode / IMEI & press Enter...')}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl ps-9 pe-3 py-2 text-base md:text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold shrink-0"
            >
              {t('Add / Match')}
            </button>
          </form>

          {/* Live Inventory Quick Picker */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {t('Live Inventory Catalog')}
              </h4>
              <div className="relative w-48">
                <Search className="absolute start-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('Filter item...')}
                  className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-lg ps-7 pe-2 py-1 text-base md:text-xs"
                />
              </div>
            </div>

            <div className="max-h-48 overflow-y-auto space-y-1.5 pe-1">
              {filteredMobiles.slice(0, 15).map((mob) => (
                <div
                  key={mob.id}
                  onClick={() => {
                    unlockMobileAudio();
                    const lookupCode = mob.barcode || mob.imei1 || mob.serialNumber || '';
                    if (lookupCode) {
                      lookupAndSelectCode(lookupCode);
                    } else {
                      triggerScanFeedbackHapticAndBeep();
                      onItemDetected({
                        type: 'mobile',
                        id: mob.id,
                        nameEn: formatProductDisplayName(mob.nameEn || `${mob.brand} ${mob.model}`, mob.ram, mob.storage, mob.storageRam),
                        brand: mob.brand || '',
                        model: mob.model || '',
                        code: mob.barcode || mob.imei1 || mob.id,
                        imei1: mob.imei1,
                        price: Number(mob.sellingPrice || 0),
                        purchaseCost: Number(mob.purchasePrice || 0),
                        stock: 1,
                      });
                    }
                  }}
                  className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 hover:border-cyan-500 cursor-pointer flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {formatProductDisplayName(mob.nameEn || `${mob.brand} ${mob.model}`, mob.ram, mob.storage, mob.storageRam)}
                    </span>
                    <p className="text-[10px] font-mono text-slate-500 ltr-keep truncate">
                      {[mob.barcode, mob.imei1, formatRamStorage(mob.ram, mob.storage, mob.storageRam)].filter(Boolean).join(' • ')}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono ltr-keep">
                    <div className="font-bold text-emerald-600">Sell: QAR {Number(mob.sellingPrice || 0).toFixed(2)}</div>
                    {isCostRevealed && (
                      <div className="text-[10px] text-slate-500">Cost: QAR {Number(mob.purchasePrice || 0).toFixed(2)}</div>
                    )}
                  </div>
                </div>
              ))}
              {filteredWatches.slice(0, 15).map((wat) => (
                <div
                  key={wat.id}
                  onClick={() => {
                    unlockMobileAudio();
                    lookupAndSelectCode(wat.barcode || wat.serialNumber || wat.id);
                  }}
                  className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 hover:border-amber-500 cursor-pointer flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">{wat.brand} {wat.model}</span>
                    <p className="text-[10px] font-mono text-slate-500 ltr-keep">{wat.barcode} • {t('Stock')}: {wat.stock}</p>
                  </div>
                  <div className="shrink-0 text-right font-mono ltr-keep">
                    <div className="font-bold text-emerald-600">Sell: QAR {Number(wat.sellingPrice || 0).toFixed(2)}</div>
                    {isCostRevealed && (
                      <div className="text-[10px] text-slate-500">Cost: QAR {Number(wat.purchasePrice || 0).toFixed(2)}</div>
                    )}
                  </div>
                </div>
              ))}
              {filteredAccessories.slice(0, 20).map((acc) => (
                <div
                  key={acc.id}
                  onClick={() => {
                    unlockMobileAudio();
                    lookupAndSelectCode(acc.barcode || acc.sku || acc.id);
                  }}
                  className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 hover:border-purple-500 cursor-pointer flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">{acc.nameEn}</span>
                    <p className="text-[10px] font-mono text-slate-500 ltr-keep">{acc.barcode} • {t('Stock')}: {acc.stock}</p>
                  </div>
                  <div className="shrink-0 text-right font-mono ltr-keep">
                    <div className="font-bold text-emerald-600">Sell: QAR {Number(acc.sellingPrice || 0).toFixed(2)}</div>
                    {isCostRevealed && (
                      <div className="text-[10px] text-slate-500">Cost: QAR {Number(acc.purchasePrice || 0).toFixed(2)}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {continuousMode && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => {
                  pauseScannerSession();
                  onClose();
                }}
                className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-black"
              >
                {t('Done Scanning')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
