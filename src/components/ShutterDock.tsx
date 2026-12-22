import { useRef, type ChangeEvent } from 'react';
import { Camera, Image as ImageIcon, Clock, Loader2 } from 'lucide-react';
import { formatCooldownLabel, type CooldownStatus } from '../lib/time';

interface ShutterDockProps {
  cooldown: CooldownStatus;
  processing: boolean;
  onFileSelected: (file: File) => void;
}

export function ShutterDock({
  cooldown,
  processing,
  onFileSelected,
}: ShutterDockProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const albumInputRef = useRef<HTMLInputElement>(null);

  const disabled = processing || !cooldown.canUpload;

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Always reset value so re-selecting the same photo still triggers onChange
    e.target.value = '';
    if (file) {
      onFileSelected(file);
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 pointer-events-none pb-safe">
      <div className="mx-auto w-full max-w-lg px-4 pb-4 flex flex-col items-center gap-2">
        {/* Visually-hidden (sr-only rather than display:none for reliable iOS Safari PWA triggering) */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleChange}
          tabIndex={-1}
          className="sr-only"
          aria-hidden="true"
        />
        <input
          ref={albumInputRef}
          type="file"
          accept="image/*"
          onChange={handleChange}
          tabIndex={-1}
          className="sr-only"
          aria-hidden="true"
        />

        {processing ? (
          <div className="pointer-events-auto max-w-full flex items-center gap-2.5 rounded-full border border-warm-200/90 dark:border-warm-700 glass-surface px-4 py-2.5 shadow-xl shadow-warm-900/15 dark:shadow-black/50 text-xs font-medium text-warm-800 dark:text-warm-100">
            <Loader2 className="w-4 h-4 shrink-0 animate-spin text-terracotta-500" />
            <span className="min-w-0 leading-snug break-words">
              正在压缩并由 Rust/WASM 清除 EXIF/GPS...
            </span>
          </div>
        ) : !cooldown.canUpload ? (
          <div className="pointer-events-auto max-w-full flex items-center gap-3 rounded-full border border-warm-200/90 dark:border-warm-700 glass-surface pl-2.5 pr-4 py-2 shadow-xl shadow-warm-900/15 dark:shadow-black/50">
            <button
              type="button"
              disabled
              aria-label={formatCooldownLabel(cooldown.remainingSeconds)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warm-200/80 dark:bg-warm-800 text-warm-400 dark:text-warm-500 cursor-not-allowed"
            >
              <Clock className="w-4 h-4 text-terracotta-500/80" />
            </button>
            <div className="text-left leading-tight min-w-0">
              <p className="text-xs font-semibold text-warm-900 dark:text-warm-50">
                {formatCooldownLabel(cooldown.remainingSeconds)}
              </p>
              <p className="text-[10px] text-warm-500 dark:text-warm-400">
                好友照片持续实时更新 · 删除本小时照片可重拍
              </p>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto max-w-full flex items-center gap-3 rounded-full border border-warm-200/90 dark:border-warm-700/90 glass-surface px-3 py-2 shadow-xl shadow-warm-900/15 dark:shadow-black/50">
            {/* Album picker (without capture attribute) */}
            <button
              type="button"
              disabled={disabled}
              onClick={() => albumInputRef.current?.click()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-warm-100 dark:bg-warm-800 text-warm-700 dark:text-warm-200 hover:bg-warm-200 dark:hover:bg-warm-700 active:scale-95 transition-all disabled:opacity-40"
              aria-label="从相册选择照片"
              title="从相册选择"
            >
              <ImageIcon className="w-5 h-5" />
            </button>

            {/* Primary Camera Shutter */}
            <button
              type="button"
              disabled={disabled}
              onClick={() => cameraInputRef.current?.click()}
              className="flex h-14 shrink-0 items-center gap-2 rounded-full bg-terracotta-500 hover:bg-terracotta-600 active:scale-95 pl-5 pr-6 text-white font-medium text-sm shadow-md shadow-terracotta-500/30 transition-all disabled:opacity-40"
              aria-label="拍照上传本小时照片"
            >
              <Camera className="w-5 h-5" />
              <span>拍下此刻</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
