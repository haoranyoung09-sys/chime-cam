import { useEffect, useState, type FormEvent } from 'react';
import { Check, X, Loader2 } from 'lucide-react';
import { formatBytes, type ProcessedPhoto } from '../lib/imagePipeline';

interface UploadPreviewModalProps {
  photo: ProcessedPhoto;
  uploading: boolean;
  onConfirm: (caption: string) => Promise<void>;
  onCancel: () => void;
}

export function UploadPreviewModal({
  photo,
  uploading,
  onConfirm,
  onCancel,
}: UploadPreviewModalProps) {
  const [caption, setCaption] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !uploading) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [uploading, onCancel]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (uploading) return;
    await onConfirm(caption.trim().slice(0, 60));
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-md p-3 sm:p-4 pb-safe"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
      onClick={() => {
        if (!uploading) onCancel();
      }}
    >
      <div
        className="ios-glass-sheet animate-slide-up w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-[30px] p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pb-2 sm:hidden">
          <span className="h-1 w-9 rounded-full bg-black/15 dark:bg-white/20" />
        </div>

        <div className="flex items-center justify-between gap-2 mb-3">
          <h2
            id="preview-modal-title"
            className="min-w-0 truncate text-[16px] font-semibold tracking-[-0.02em] text-ink-900 dark:text-ink-50"
          >
            发布此刻
          </h2>
          <button
            type="button"
            disabled={uploading}
            onClick={onCancel}
            className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-ink-600 dark:text-ink-300 disabled:opacity-40"
            aria-label="取消上传"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sanitized preview image */}
        <div className="overflow-hidden rounded-[20px] bg-black/[0.05] dark:bg-black/30 ring-1 ring-black/[0.05] dark:ring-white/[0.08] mb-3">
          <img
            src={photo.previewUrl}
            alt="待发布照片预览"
            className="w-full max-h-[45vh] object-contain mx-auto"
          />
        </div>

        {/* Quiet privacy verification summary */}
        <div className="ios-glass-subcard rounded-2xl px-3.5 py-2.5 mb-4 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-ink-800 dark:text-ink-100">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Check className="w-2.5 h-2.5 stroke-[2.8]" />
              </span>
              已清除 EXIF 与位置信息
            </span>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-500 dark:text-ink-400">
              {formatBytes(photo.finalSize)}
            </span>
          </div>
          {photo.strippedTags.length > 0 && (
            <p className="text-[11px] text-ink-500 dark:text-ink-400 leading-relaxed pl-5.5 break-words">
              移除了 {photo.strippedTags.join('、')}（{formatBytes(photo.metadataBytesRemoved)}）
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="photo-caption"
                className="text-[12px] font-medium text-ink-500 dark:text-ink-400"
              >
                配文（可选）
              </label>
              <span className="text-[11px] tabular-nums text-ink-400">{caption.length}/60</span>
            </div>
            <input
              id="photo-caption"
              type="text"
              maxLength={60}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="写点此刻的心情..."
              className="ios-input w-full rounded-2xl px-3.5 py-2.5 text-[14px] text-ink-900 dark:text-ink-50 placeholder:text-ink-400 focus:outline-none transition-colors"
            />
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={uploading}
              onClick={onCancel}
              className="flex-1 rounded-2xl bg-black/[0.06] dark:bg-white/[0.09] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] py-3 text-[13.5px] font-medium text-ink-700 dark:text-ink-200 transition-colors disabled:opacity-40"
            >
              重选
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="ios-btn-primary flex-[1.6] inline-flex items-center justify-center gap-2 rounded-2xl py-3 text-[13.5px] font-medium active:scale-[0.98] transition-all disabled:opacity-45"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>同步中…</span>
                </>
              ) : (
                <span>同步给好友</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
