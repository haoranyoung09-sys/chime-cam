import { useRef, type ChangeEvent } from 'react';
import { Image as ImageIcon, Clock, Loader2 } from 'lucide-react';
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
      <div className="mx-auto w-full max-w-lg px-4 pb-5 flex flex-col items-center">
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
          <div className="pointer-events-auto ios-glass-pill max-w-full flex items-center gap-2.5 rounded-full px-4 py-3 text-[13px] font-medium text-ink-800 dark:text-ink-100">
            <Loader2 className="w-4 h-4 shrink-0 animate-spin text-chime-500" />
            <span>正在处理照片…</span>
          </div>
        ) : !cooldown.canUpload ? (
          <div className="pointer-events-auto ios-glass-pill max-w-full flex items-center gap-3 rounded-full pl-2.5 pr-4 py-2">
            <button
              type="button"
              disabled
              aria-label={formatCooldownLabel(cooldown.remainingSeconds)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-ink-500 dark:text-ink-400 cursor-not-allowed"
            >
              <Clock className="w-4 h-4" />
            </button>
            <div className="text-left leading-tight min-w-0">
              <p className="text-[12.5px] font-semibold tabular-nums text-ink-900 dark:text-ink-50">
                {formatCooldownLabel(cooldown.remainingSeconds)}
              </p>
              <p className="text-[11px] text-ink-500 dark:text-ink-400">
                删除本小时照片可重拍
              </p>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto ios-glass-pill max-w-full flex items-center gap-2 rounded-full p-1.5">
            {/* Album picker (without capture attribute) */}
            <button
              type="button"
              disabled={disabled}
              onClick={() => albumInputRef.current?.click()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.09] text-ink-700 dark:text-ink-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.15] active:scale-95 transition-all disabled:opacity-40"
              aria-label="从相册选择照片"
              title="从相册选择"
            >
              <ImageIcon className="w-[18px] h-[18px]" />
            </button>

            {/* Primary Camera Shutter */}
            <button
              type="button"
              disabled={disabled}
              onClick={() => cameraInputRef.current?.click()}
              className="ios-btn-primary flex h-11 shrink-0 items-center gap-2.5 rounded-full pl-3.5 pr-5 font-medium text-[14px] tracking-[-0.01em] active:scale-[0.96] transition-all disabled:opacity-40"
              aria-label="拍照上传本小时照片"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full border-[1.75px] border-current/80">
                <span className="h-2 w-2 rounded-full bg-chime-500" />
              </span>
              <span>拍下此刻</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
