import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, Upload, X } from 'lucide-react';

interface MedicineBoxCameraModalProps {
  medicationLabel?: string;
  onCapture: (jpegDataUrl: string) => void;
  onClose: () => void;
}

const MAX_DIM = 720;

function compressImageElementToJpeg(
  source: HTMLVideoElement | HTMLImageElement,
  naturalWidth: number,
  naturalHeight: number
): string {
  const scale = naturalWidth > MAX_DIM ? MAX_DIM / naturalWidth : 1;
  const targetW = Math.max(1, Math.round(naturalWidth * scale));
  const targetH = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas for image capture.');
  }
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/jpeg', 0.82);
}

export const MedicineBoxCameraModal: React.FC<MedicineBoxCameraModalProps> = ({
  medicationLabel,
  onCapture,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'unavailable'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setPreviewDataUrl(null);
      setCameraError(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraState('unavailable');
        setCameraError(
          'Live browser camera is unavailable in this environment. Use the file or device camera picker below.'
        );
        return;
      }

      setCameraState('starting');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraState('ready');
      } catch (err: unknown) {
        setCameraState('unavailable');
        const msg = err instanceof Error ? err.message : 'Camera permission denied or no camera detected.';
        setCameraError(
          `Unable to access live camera (${msg}). You can capture or upload a medicine box photo using your device picker below.`
        );
      }
    },
    [stopStream]
  );

  useEffect(() => {
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [facingMode, startCamera, stopStream]);

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('Camera stream is not ready yet. Please wait a moment and try again.');
      return;
    }
    try {
      const dataUrl = compressImageElementToJpeg(video, video.videoWidth, video.videoHeight);
      setPreviewDataUrl(dataUrl);
      stopStream();
    } catch (err: unknown) {
      setCameraError(err instanceof Error ? err.message : 'Failed to capture camera frame.');
    }
  };

  const handleFallbackFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setCameraError('Select a JPEG, PNG, or WEBP image of the medicine box.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        try {
          const compressed = compressImageElementToJpeg(img, img.naturalWidth, img.naturalHeight);
          setPreviewDataUrl(compressed);
          setCameraError(null);
          stopStream();
        } catch (err: unknown) {
          setCameraError(err instanceof Error ? err.message : 'Unable to process selected photo.');
        }
      };
      img.onerror = () => {
        setCameraError('Unable to decode selected image file.');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmUse = () => {
    if (!previewDataUrl) return;
    stopStream();
    onCapture(previewDataUrl);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="medicine-box-camera-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-teal-700" />
            <div>
              <h3 id="medicine-box-camera-title" className="text-sm font-bold text-slate-900">
                Capture Physical Medicine Box Photo
              </h3>
              {medicationLabel && (
                <div className="text-[11px] text-slate-500">
                  For: <span className="font-medium text-slate-800">{medicationLabel}</span>
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Close camera modal"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          {cameraError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              {cameraError}
            </div>
          )}

          {/* Live Viewfinder OR Captured Preview */}
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
            {previewDataUrl ? (
              <img
                src={previewDataUrl}
                alt={medicationLabel ? `${medicationLabel} medicine box` : 'Captured medicine box'}
                className="h-full w-full object-contain"
              />
            ) : cameraState === 'unavailable' ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-slate-300">
                <Camera className="h-8 w-8 text-slate-400" />
                <p className="max-w-xs text-xs text-slate-300">
                  Use your device camera or select a photo of the physical medicine strip or box label.
                </p>
                <button
                  type="button"
                  onClick={() => fallbackInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Take or Choose Box Photo
                </button>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 text-xs font-medium text-white">
                    Starting camera viewfinder...
                  </div>
                )}
                {cameraState === 'ready' && (
                  <div className="pointer-events-none absolute inset-4 rounded-lg border border-dashed border-white/60">
                    <span className="absolute bottom-2 left-2 rounded bg-black/65 px-2 py-0.5 text-[11px] text-white">
                      Center medicine box label & strength inside frame
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          <input
            ref={fallbackInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={handleFallbackFileChange}
            className="hidden"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {!previewDataUrl && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Flip Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => fallbackInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Choose Photo
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {previewDataUrl ? (
                <>
                  <button
                    type="button"
                    onClick={() => void startCamera(facingMode)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retake Photo
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmUse}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Use Medicine Box Photo
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={cameraState !== 'ready'}
                  onClick={handleCaptureFrame}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Capture Box Photo
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
