import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Trash2, Maximize2, MessageCircle, ArrowUp, X } from 'lucide-react';
import type { PostItem } from '../lib/backend';
import { formatRelativeTime } from '../lib/time';

interface PhotoCardProps {
  post: PostItem;
  currentUserId: string;
  isOwn: boolean;
  nowMs: number;
  onPreview: (post: PostItem) => void;
  onDelete: (post: PostItem) => Promise<void>;
  onAddComment: (postId: string, body: string) => Promise<void>;
  onDeleteComment: (postId: string, commentId: string) => Promise<void>;
  onRefreshUrl: (storagePath: string) => Promise<string | null>;
  onUrlRefreshed?: (postId: string, freshUrl: string) => void;
}

export function PhotoCard({
  post,
  currentUserId,
  isOwn,
  nowMs,
  onPreview,
  onDelete,
  onAddComment,
  onDeleteComment,
  onRefreshUrl,
  onUrlRefreshed,
}: PhotoCardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [imgSrc, setImgSrc] = useState(post.imageUrl);
  const [retriedUrl, setRetriedUrl] = useState(false);
  const [imgError, setImgError] = useState(false);

  const [commentInputOpen, setCommentInputOpen] = useState(false);
  const [showAllComments, setShowAllComments] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);

  const comments = post.comments ?? [];
  const visibleComments = showAllComments ? comments : comments.slice(-3);
  const hiddenCommentCount = comments.length - visibleComments.length;

  useEffect(() => {
    setImgSrc(post.imageUrl);
    setRetriedUrl(false);
    setImgError(false);
  }, [post.imageUrl]);

  useEffect(() => {
    if (commentInputOpen) {
      commentInputRef.current?.focus();
    }
  }, [commentInputOpen]);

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

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault();
    const clean = commentDraft.trim();
    if (!clean || submittingComment) return;
    setSubmittingComment(true);
    try {
      await onAddComment(post.id, clean);
      setCommentDraft('');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleRemoveComment = async (commentId: string) => {
    if (deletingCommentId) return;
    setDeletingCommentId(commentId);
    try {
      await onDeleteComment(post.id, commentId);
    } finally {
      setDeletingCommentId(null);
    }
  };

  return (
    <article
      className={`ios-glass-card overflow-hidden rounded-[28px] transition-all ${
        post.isNew ? 'animate-fade-in-up' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-900/[0.07] dark:bg-white/[0.1] text-[12px] font-semibold text-ink-800 dark:text-ink-100">
            {initial}
          </div>
          <div className="min-w-0 flex items-baseline gap-2">
            <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-ink-900 dark:text-ink-50">
              {post.userName}
            </span>
            <time
              dateTime={post.createdAt}
              className="shrink-0 text-[11px] tabular-nums text-ink-400 dark:text-ink-500"
            >
              {relTime}
            </time>
            {post.isNew && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-chime-500 self-center"
                title="刚刚同步"
              />
            )}
          </div>
        </div>

        {isOwn && !confirmDelete && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="shrink-0 p-1.5 rounded-full text-ink-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] transition-colors"
            aria-label="删除照片并允许重新拍摄"
            title="删除后可立即重拍本小时照片"
          >
            <Trash2 className="w-[15px] h-[15px]" />
          </button>
        )}
      </div>

      {isOwn && confirmDelete && (
        <div className="mx-3 mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-rose-500/[0.08] dark:bg-rose-500/[0.14] border border-rose-500/20 px-3.5 py-2">
          <p className="min-w-0 flex-1 basis-[140px] text-[12px] leading-snug text-rose-700 dark:text-rose-300">
            删除后可立即重拍本小时照片
          </p>
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="whitespace-nowrap rounded-full bg-rose-600 hover:bg-rose-700 px-3 py-1 text-[12px] font-medium text-white transition-colors disabled:opacity-50"
            >
              {deleting ? '删除中' : '删除'}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
              className="whitespace-nowrap rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-3 py-1 text-[12px] text-ink-700 dark:text-ink-200"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {/* Photo Frame */}
      <div className="px-2">
        <button
          type="button"
          onClick={() => void handleImageAreaClick()}
          className="group relative block w-full overflow-hidden rounded-[20px] bg-ink-100/80 dark:bg-ink-800/80 ring-1 ring-black/[0.04] dark:ring-white/[0.07] focus:outline-none focus:ring-2 focus:ring-ink-900/20 dark:focus:ring-white/30"
          aria-label={imgError || !imgSrc ? '刷新照片签名链接' : `全屏查看 ${post.userName} 的照片`}
        >
          {imgError || !imgSrc ? (
            <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 text-xs text-ink-500 dark:text-ink-400">
              <span>照片链接已过期</span>
              <span className="text-[11px] underline underline-offset-2">轻触刷新</span>
            </div>
          ) : (
            <img
              src={imgSrc}
              alt={post.caption || `${post.userName} 的每小时照片`}
              loading="lazy"
              onError={() => void handleImageError()}
              className="w-full max-h-[70vh] object-cover transition-transform duration-500 ease-out group-hover:scale-[1.01]"
            />
          )}
          <span className="pointer-events-none absolute right-2.5 bottom-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/35 text-white/95 opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-md border border-white/15">
            <Maximize2 className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>

      {/* Caption & Comments */}
      <div className="px-4 pt-3 pb-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          {post.caption ? (
            <p className="min-w-0 flex-1 text-[14px] text-ink-900 dark:text-ink-100 leading-[1.55] break-words">
              {post.caption}
            </p>
          ) : (
            <span className="flex-1" />
          )}

          <button
            type="button"
            onClick={() => setCommentInputOpen((open) => !open)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-black/[0.045] dark:bg-white/[0.07] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] px-2.5 py-1 text-[12px] font-medium text-ink-600 dark:text-ink-300 active:scale-[0.96] transition-all"
            aria-label={comments.length > 0 ? `查看或添加评论（${comments.length} 条）` : '添加评论'}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span className="tabular-nums">{comments.length > 0 ? comments.length : '评论'}</span>
          </button>
        </div>

        {(comments.length > 0 || commentInputOpen) && (
          <div className="pt-2.5 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2">
            {hiddenCommentCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllComments(true)}
                className="text-[11px] font-medium text-ink-400 hover:text-ink-800 dark:hover:text-ink-200 transition-colors"
              >
                查看更早的 {hiddenCommentCount} 条评论
              </button>
            )}

            {visibleComments.length > 0 && (
              <ul className="space-y-1.5">
                {visibleComments.map((comment) => {
                  const canDelete = isOwn || comment.userId === currentUserId;
                  return (
                    <li
                      key={comment.id}
                      className="flex items-start justify-between gap-2 text-[13px] leading-relaxed"
                    >
                      <p className="min-w-0 flex-1 text-ink-700 dark:text-ink-200 break-words">
                        <span className="font-semibold text-ink-900 dark:text-ink-50 mr-1.5">
                          {comment.userName}
                        </span>
                        <span>{comment.body}</span>
                        <span className="ml-1.5 text-[11px] tabular-nums text-ink-400 dark:text-ink-500 whitespace-nowrap">
                          {formatRelativeTime(comment.createdAt, nowMs)}
                        </span>
                      </p>
                      {canDelete && (
                        <button
                          type="button"
                          disabled={deletingCommentId === comment.id}
                          onClick={() => void handleRemoveComment(comment.id)}
                          className="shrink-0 mt-0.5 p-0.5 rounded-full text-ink-400 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40 transition-colors"
                          aria-label="删除评论"
                          title="删除评论"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {commentInputOpen && (
              <form onSubmit={handleSubmitComment} className="flex items-center gap-2 pt-0.5">
                <input
                  ref={commentInputRef}
                  type="text"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  maxLength={200}
                  placeholder="说点什么..."
                  className="ios-input min-w-0 flex-1 rounded-full px-3.5 py-1.5 text-[13px] text-ink-900 dark:text-ink-50 placeholder:text-ink-400 focus:outline-none transition-colors"
                />
                <button
                  type="submit"
                  disabled={!commentDraft.trim() || submittingComment}
                  className="ios-btn-primary shrink-0 flex h-7 w-7 items-center justify-center rounded-full active:scale-95 disabled:opacity-30 transition-all"
                  aria-label="发送评论"
                >
                  <ArrowUp className="w-3.5 h-3.5 stroke-[2.4]" />
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
