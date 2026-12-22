import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck, X, Send, Loader2, Fingerprint } from 'lucide-react';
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
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-4 pb-safe"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
      onClick={() => {
        if (!uploading) onCancel();
      }}
    >
      <div
        className="animate-slide-up w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-3xl border border-warm-200/80 dark:border-warm-800 bg-warm-50 dark:bg-warm-900 p-4 sm:p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2
            id="preview-modal-title"
            className="min-w-0 truncate text-base font-semibold text-warm-900 dark:text-warm-50"
          >
            确认发布本小时照片
          </h2>
          <button
            type="button"
            disabled={uploading}
            onClick={onCancel}
            className="shrink-0 p-2 rounded-full text-warm-400 hover:text-warm-800 dark:hover:text-warm-100 disabled:opacity-40"
            aria-label="取消上传"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sanitized preview image */}
        <div className="overflow-hidden rounded-2xl bg-warm-200/60 dark:bg-warm-800 mb-3.5">
          <img
            src={photo.previewUrl}
            alt="待发布照片预览"
            className="w-full max-h-[45vh] object-contain mx-auto"
          />
        </div>

        {/* Rust/WASM Privacy Audit Card */}
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 mb-4 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-emerald-800 dark:text-emerald-300 font-medium">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span className="min-w-0 leading-snug">Rust/WASM 隐私脱敏已完成</span>
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px]">
              {formatBytes(photo.finalSize)} / 500 KB
            </span>
          </div>

          <p className="text-[11px] text-emerald-700/85 dark:text-emerald-300/80 leading-relaxed break-words">
            {photo.strippedTags.length > 0
              ? `已剔除 ${photo.strippedTags.join('、')} 等隐私元数据（约 ${formatBytes(photo.metadataBytesRemoved)}）`
              : '已通过二进制魔数与结构检验，确认不含 EXIF / GPS / 设备标识元数据'}
          </p>

          <div className="flex items-center gap-1 text-[10px] font-mono text-emerald-700/75 dark:text-emerald-400/75 min-w-0">
            <Fingerprint className="w-3 h-3 shrink-0" />
            <span className="min-w-0 truncate">SHA-256: {photo.sha256}</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="photo-caption"
                className="text-xs font-medium text-warm-600 dark:text-warm-400"
              >
                一句短配文（可选）
              </label>
              <span className="text-[11px] text-warm-400">{caption.length}/60</span>
            </div>
            <input
              id="photo-caption"
              type="text"
              maxLength={60}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="记录一下此刻的心情或小事..."
              className="w-full rounded-2xl border border-warm-200 dark:border-warm-700 bg-white dark:bg-warm-950 px-3.5 py-2.5 text-sm text-warm-900 dark:text-warm-50 placeholder:text-warm-400 focus:outline-none focus:ring-2 focus:ring-terracotta-500/40 focus:border-terracotta-500"
            />
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={uploading}
              onClick={onCancel}
              className="flex-1 rounded-2xl border border-warm-200 dark:border-warm-700 py-3 text-sm font-medium text-warm-700 dark:text-warm-300 hover:bg-warm-100 dark:hover:bg-warm-800 transition-colors disabled:opacity-40"
            >
              重新选择
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="flex-[1.6] inline-flex items-center justify-center gap-2 rounded-2xl bg-terracotta-500 hover:bg-terracotta-600 text-white py-3 text-sm font-medium shadow-sm transition-colors disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>正在加密上传...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>立即同步给好友</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
