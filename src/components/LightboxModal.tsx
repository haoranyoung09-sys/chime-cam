import { useEffect, useState } from 'react';
import { X, RefreshCw } from 'lucide-react';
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
      className="fixed inset-0 z-50 flex flex-col bg-black/88 backdrop-blur-2xl text-white pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label={`${post.userName} 的照片全屏预览`}
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between gap-3 px-5 py-3.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="text-[14px] font-semibold tracking-[-0.01em] truncate">{post.userName}</p>
          <p className="text-[11px] tabular-nums text-white/55">
            {formatRelativeTime(post.createdAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 flex h-9 w-9 items-center justify-center rounded-full bg-white/12 hover:bg-white/20 border border-white/15 text-white backdrop-blur-md active:scale-95 transition-all"
          aria-label="关闭全屏预览"
        >
          <X className="w-4 h-4" />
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
            className="flex flex-col items-center gap-2 rounded-2xl bg-white/10 border border-white/15 px-6 py-5 text-xs text-white/85 hover:bg-white/15 backdrop-blur-md"
          >
            <RefreshCw className="w-5 h-5" />
            <span>链接已过期，点击刷新</span>
          </button>
        ) : (
          <img
            src={imgSrc}
            alt={post.caption || `${post.userName} 的照片`}
            onClick={(e) => e.stopPropagation()}
            onError={() => void handleImageError()}
            className="max-h-[78dvh] max-w-full rounded-2xl object-contain select-none shadow-2xl"
          />
        )}
      </div>

      {/* Footer Info */}
      <div
        className="px-5 py-4 space-y-2 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        {post.caption && (
          <p className="text-[14px] text-white/95 leading-relaxed max-w-md mx-auto break-words">
            {post.caption}
          </p>
        )}
        <p className="text-[11px] text-white/45 font-mono">
          已去 EXIF · {formatBytes(post.sizeBytes)} · {post.sha256.slice(0, 12)}
        </p>
      </div>
    </div>
  );
}
