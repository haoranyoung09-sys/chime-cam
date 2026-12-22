import { useEffect, useState } from 'react';
import { X, ShieldCheck, Fingerprint, RefreshCw } from 'lucide-react';
import type { PostItem } from '../lib/backend';
import { formatBytes } from '../lib/imagePipeline';
import { formatRelativeTime } from '../lib/time';

interface LightboxModalProps {
  post: PostItem;
  onRefreshUrl: (storagePath: string) => Promise<string | null>;
  onUrlRefreshed?: (postId: string, freshUrl: string) => void;
  onClose: () => void;
}

export function LightboxModal({
  post,
  onRefreshUrl,
  onUrlRefreshed,
  onClose,
}: LightboxModalProps) {
  const [imgSrc, setImgSrc] = useState(post.imageUrl);
  const [retried, setRetried] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgSrc(post.imageUrl);
    setRetried(false);
    setImgError(false);
  }, [post.id, post.imageUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const tryRefresh = async () => {
    const fresh = await onRefreshUrl(post.storagePath);
    if (fresh) {
      setImgSrc(fresh);
      setImgError(false);
      onUrlRefreshed?.(post.id, fresh);
      return true;
    }
    return false;
  };

  const handleImageError = async () => {
    if (!retried) {
      setRetried(true);
      if (await tryRefresh()) return;
    }
    setImgError(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95 text-warm-50 pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label={`${post.userName} 的照片全屏预览`}
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between gap-3 px-4 py-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{post.userName}</p>
          <p className="text-xs text-warm-400">{formatRelativeTime(post.createdAt)}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
          aria-label="关闭全屏预览"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main Photo */}
      <div className="flex-1 flex items-center justify-center px-3 overflow-hidden">
        {imgError || !imgSrc ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void tryRefresh();
            }}
            className="flex flex-col items-center gap-2 rounded-2xl bg-white/10 px-6 py-5 text-xs text-warm-200 hover:bg-white/15"
          >
            <RefreshCw className="w-5 h-5" />
            <span>私密签名链接已过期，点击刷新</span>
          </button>
        ) : (
          <img
            src={imgSrc}
            alt={post.caption || `${post.userName} 的照片`}
            onClick={(e) => e.stopPropagation()}
            onError={() => void handleImageError()}
            className="max-h-[78dvh] max-w-full rounded-xl object-contain select-none"
          />
        )}
      </div>

      {/* Footer Info */}
      <div
        className="px-5 py-4 space-y-1.5 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        {post.caption && (
          <p className="text-sm text-warm-100 leading-relaxed max-w-md mx-auto break-words">
            {post.caption}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-warm-400">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Rust/WASM 已抹除 EXIF · {formatBytes(post.sizeBytes)}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[10px]">
            <Fingerprint className="w-3 h-3" />
            {post.sha256.slice(0, 16)}...
          </span>
        </div>
      </div>
    </div>
  );
}
