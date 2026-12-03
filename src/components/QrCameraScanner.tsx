import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff, QrCode, Search, UserCheck } from 'lucide-react';
import type { RosterStudent } from '../types/app';

interface QrCameraScannerProps {
  roster: RosterStudent[];
  onScanValue: (rawQr: string) => void;
  disabled?: boolean;
}

export function QrCameraScanner({ roster, onScanValue, disabled }: QrCameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [quickFilter, setQuickFilter] = useState('');

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera API is not supported in this browser context. Use manual ID or quick-scan below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
          scanFrame();
        }
      });
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Camera permission denied or unavailable (${err.message}). Use Counter Quick-Scan below.`
          : 'Unable to access camera. Use Counter Quick-Scan below.'
      );
      setCameraActive(false);
    }
  };

  const scanFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert',
        });
        if (code && code.data) {
          onScanValue(code.data);
          stopCamera();
          return;
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanFrame);
  };

  const filteredRoster = roster
    .filter((s) => {
      if (!quickFilter.trim()) return true;
      const q = quickFilter.toLowerCase();
      return (
        s.studentId.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        s.college.toLowerCase().includes(q)
      );
    })
    .slice(0, 5);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden relative">
        {cameraActive ? (
          <div className="relative aspect-[4/3] sm:aspect-video w-full bg-black flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-48 h-48 sm:w-52 sm:h-52 border-2 border-white/85 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.48)]" />
            </div>
            <button
              type="button"
              onClick={stopCamera}
              className="absolute bottom-3 right-3 min-h-[44px] px-4 py-2 rounded-xl bg-slate-900/90 text-white text-xs font-semibold flex items-center gap-2 hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <CameraOff className="w-4 h-4" />
              Stop Camera
            </button>
          </div>
        ) : (
          <div className="p-5 sm:p-6 flex flex-col items-center justify-center text-center min-h-[196px] sm:min-h-[210px] bg-gradient-to-br from-[#03045E] to-[#61063B] text-white">
            <div className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center mb-3">
              <QrCode className="w-6 h-6 text-white" />
            </div>
            <h4 className="text-base font-semibold">Camera QR Identification Scanner</h4>
            <p className="text-xs text-white/80 max-w-sm mt-1 leading-relaxed">
              Scan a student&apos;s official MSU-TCTO Digital ID Pass to verify enrollment and record physical cash payments.
            </p>
            <button
              type="button"
              disabled={disabled}
              onClick={startCamera}
              className="mt-4 w-full sm:w-auto justify-center min-h-[48px] px-5 py-2.5 rounded-xl bg-white text-[#03045E] text-sm font-semibold flex items-center gap-2 hover:bg-slate-100 active:scale-[0.98] disabled:opacity-50 transition-all whitespace-nowrap shrink-0"
            >
              <Camera className="w-4 h-4" />
              Activate Camera Scanner
            </button>
            {cameraError && (
              <p className="mt-3 text-xs text-amber-200 max-w-md">{cameraError}</p>
            )}
          </div>
        )}
      </div>

      {/* Direct QR Payload / Student ID Entry */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (manualInput.trim()) {
            onScanValue(manualInput.trim());
            setManualInput('');
          }
        }}
        className="flex flex-col sm:flex-row gap-2.5"
      >
        <input
          type="text"
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          disabled={disabled}
          placeholder="Paste QR payload or Student ID (e.g. 2024-01482)"
          className="flex-1 min-h-[48px] sm:min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#61063B]"
        />
        <button
          type="submit"
          disabled={disabled || !manualInput.trim()}
          className="min-h-[48px] sm:min-h-[44px] px-5 py-2 rounded-xl bg-[#03045E] text-white text-sm font-semibold hover:bg-[#03045E]/90 active:scale-[0.98] disabled:opacity-40 transition-all whitespace-nowrap shrink-0"
        >
          Verify ID
        </button>
      </form>

      {/* Preloaded Roster Quick-Scan (works 100% offline & on desktop without camera) */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Preloaded Roster Quick-Lookup ({roster.length} cached)
          </span>
          <div className="relative w-full sm:w-52">
            <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={quickFilter}
              onChange={(e) => setQuickFilter(e.target.value)}
              placeholder="Filter name or ID"
              className="w-full min-h-[42px] sm:min-h-[36px] pl-9 sm:pl-8 pr-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {filteredRoster.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
              No matching students in preloaded roster.
            </div>
          ) : (
            filteredRoster.map((student) => (
              <button
                key={student.studentId}
                type="button"
                disabled={disabled}
                onClick={() => onScanValue(student.qrPassCode)}
                className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 active:bg-slate-100 dark:active:bg-slate-800 transition-colors disabled:opacity-50"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {student.fullName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    <span className="font-mono-num">{student.studentId}</span>
                    <span className="mx-1.5">·</span>
                    <span>{student.college}</span>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#61063B] dark:text-pink-300 flex items-center gap-1 whitespace-nowrap shrink-0">
                  <UserCheck className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  Scan QR
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
