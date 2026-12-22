import { useEffect, useState } from 'react';
import { ShieldCheck, Trash2, Maximize2, Sparkles } from 'lucide-react';
import type { PostItem } from '../lib/backend';
import { formatBytes } from '../lib/imagePipeline';
import { formatRelativeTime } from '../lib/time';

interface PhotoCardProps {
  post: PostItem;
  isOwn: boolean;
  nowMs: number;
  onPreview: (post: PostItem) => void;
  onDelete: (post: PostItem) => Promise<void>;
  onRefreshUrl: (storagePath: string) => Promise<string | null>;
  onUrlRefreshed?: (postId: string, freshUrl: string) => void;
}

export function PhotoCard({
  post,
  isOwn,
  nowMs,
  onPreview,
  onDelete,
  onRefreshUrl,
  onUrlRefreshed,
}: PhotoCardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [imgSrc, setImgSrc] = useState(post.imageUrl);
  const [retriedUrl, setRetriedUrl] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgSrc(post.imageUrl);
    setRetriedUrl(false);
    setImgError(false);
  }, [post.imageUrl]);

  const initial = post.userName.trim().charAt(0).toUpperCase() || '?';
  const relTime = formatRelativeTime(post.createdAt, nowMs);

  const handleImageError = async () => {
    if (!retriedUrl) {
      setRetriedUrl(true);
      const fresh = await onRefreshUrl(post.storagePath);
      if (fresh) {
        setImgSrc(fresh);
        setImgError(false);
        onUrlRefreshed?.(post.id, fresh);
        return;
      }
    }
    setImgError(true);
  };

  const handleImageAreaClick = async () => {
    if (imgError || !imgSrc) {
      const fresh = await onRefreshUrl(post.storagePath);
      if (fresh) {
        setImgSrc(fresh);
        setImgError(false);
        onUrlRefreshed?.(post.id, fresh);
      }
      return;
    }
    onPreview({ ...post, imageUrl: imgSrc });
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(post);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <article
      className={`overflow-hidden rounded-3xl border border-warm-200/85 dark:border-warm-800/90 bg-white dark:bg-warm-900 shadow-sm shadow-warm-900/[0.03] transition-all ${
        post.isNew ? 'animate-fade-in-up ring-2 ring-terracotta-400/35' : ''
      }`}
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-warm-100 dark:bg-warm-800 text-sm font-semibold text-warm-700 dark:text-warm-200">
            {initial}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="truncate text-sm font-semibold text-warm-900 dark:text-warm-50">
                {post.userName}
              </span>
              {isOwn && (
                <span className="shrink-0 rounded-full bg-terracotta-500/12 px-2 py-0.5 text-[10px] font-medium text-terracotta-600 dark:text-terracotta-400">
                  我
                </span>
              )}
              {post.isNew && (
                <span className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                  <Sparkles className="w-2.5 h-2.5 shrink-0" />
                  刚刚同步
                </span>
              )}
            </div>
            <time
              dateTime={post.createdAt}
              className="block text-[11px] text-warm-500 dark:text-warm-400"
            >
              {relTime}
            </time>
          </div>
        </div>

        {isOwn && !confirmDelete && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="shrink-0 p-2 rounded-full text-warm-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
            aria-label="删除照片并允许重新拍摄"
            title="删除后可立即重拍本小时照片"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {isOwn && confirmDelete && (
        <div className="mx-3 mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/85 dark:bg-rose-950/35 px-3 py-2">
          <p className="min-w-0 flex-1 basis-[140px] text-[11px] leading-snug text-rose-700 dark:text-rose-300">
            删除后可立即重拍本小时照片
          </p>
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="whitespace-nowrap rounded-full bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-50"
            >
              {deleting ? '删除中' : '确认删除'}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
              className="whitespace-nowrap rounded-full bg-white dark:bg-warm-800 border border-warm-200 dark:border-warm-700 px-3 py-1.5 text-xs text-warm-700 dark:text-warm-200"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {/* Photo */}
      <div className="px-2.5">
        <button
          type="button"
          onClick={() => void handleImageAreaClick()}
          className="group relative block w-full overflow-hidden rounded-2xl bg-warm-100 dark:bg-warm-800 focus:outline-none focus:ring-2 focus:ring-terracotta-500/40"
          aria-label={imgError || !imgSrc ? '刷新照片签名链接' : `全屏查看 ${post.userName} 的照片`}
        >
          {imgError || !imgSrc ? (
            <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 text-xs text-warm-500 dark:text-warm-400">
              <span>私密签名链接已过期或加载失败</span>
              <span className="underline">轻触刷新重试</span>
            </div>
          ) : (
            <img
              src={imgSrc}
              alt={post.caption || `${post.userName} 的每小时照片`}
              loading="lazy"
              onError={() => void handleImageError()}
              className="w-full max-h-[68vh] object-cover transition-transform duration-300 group-hover:scale-[1.01]"
            />
          )}
          <span className="pointer-events-none absolute right-2.5 bottom-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/40 text-white opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm">
            <Maximize2 className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>

      {/* Caption & Privacy Metadata */}
      <div className="px-4 py-3 space-y-1.5">
        {post.caption && (
          <p className="text-sm text-warm-900 dark:text-warm-100 leading-relaxed break-words">
            {post.caption}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 text-[11px] text-warm-400 dark:text-warm-500">
          <span className="inline-flex items-center gap-1 min-w-0 truncate">
            <ShieldCheck className="w-3 h-3 shrink-0 text-emerald-600/80 dark:text-emerald-400/80" />
            <span className="truncate">已去 EXIF/GPS · {formatBytes(post.sizeBytes)}</span>
          </span>
          <span className="shrink-0 font-mono text-[10px] opacity-80">
            #{post.sha256.slice(0, 8)}
          </span>
        </div>
      </div>
    </article>
  );
}
