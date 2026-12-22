import { Camera, RefreshCw, AlertTriangle, Users } from 'lucide-react';

export function FeedSkeleton() {
  return (
    <div className="space-y-4" aria-label="加载照片流中">
      {[0, 1].map((idx) => (
        <div
          key={idx}
          className="overflow-hidden rounded-3xl border border-warm-200/70 dark:border-warm-800 bg-white dark:bg-warm-900 p-3.5 animate-pulse"
        >
          <div className="flex items-center gap-2.5 mb-3">
            <div className="h-9 w-9 rounded-full bg-warm-200 dark:bg-warm-800" />
            <div className="space-y-1.5 flex-1">
              <div className="h-3.5 w-24 rounded-full bg-warm-200 dark:bg-warm-800" />
              <div className="h-2.5 w-16 rounded-full bg-warm-100 dark:bg-warm-800/70" />
            </div>
          </div>
          <div className="aspect-[4/3] w-full rounded-2xl bg-warm-100 dark:bg-warm-800/80" />
          <div className="mt-3 h-3 w-2/3 rounded-full bg-warm-100 dark:bg-warm-800/70" />
        </div>
      ))}
    </div>
  );
}

interface EmptyFeedProps {
  friendCount: number;
  onOpenFriends: () => void;
}

export function EmptyFeed({ friendCount, onOpenFriends }: EmptyFeedProps) {
  return (
    <div className="rounded-3xl border border-dashed border-warm-300/90 dark:border-warm-700 bg-white/60 dark:bg-warm-900/50 px-6 py-14 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-terracotta-500/12 text-terracotta-500">
        <Camera className="w-7 h-7" />
      </div>
      <h2 className="text-base font-semibold text-warm-900 dark:text-warm-50">
        此刻还没有照片
      </h2>
      <p className="mt-1.5 text-sm text-warm-500 dark:text-warm-400 leading-relaxed max-w-xs mx-auto">
        点击下方快门拍下这一小时的第一张照片，或邀请好友一起实时同步此刻。
      </p>
      {friendCount === 0 && (
        <button
          type="button"
          onClick={onOpenFriends}
          className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-warm-900 dark:bg-warm-100 text-warm-50 dark:text-warm-900 px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity"
        >
          <Users className="w-3.5 h-3.5" />
          通过动态码或邮箱添加好友
        </button>
      )}
    </div>
  );
}

interface FeedErrorProps {
  message: string;
  onRetry: () => void;
}

export function FeedError({ message, onRetry }: FeedErrorProps) {
  return (
    <div className="rounded-3xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 p-5 text-center">
      <AlertTriangle className="w-6 h-6 text-rose-500 mx-auto mb-2" />
      <p className="text-sm font-medium text-rose-900 dark:text-rose-200">
        无法加载照片流
      </p>
      <p className="mt-1 text-xs text-rose-700/80 dark:text-rose-300/80 break-words">
        {message}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-medium text-white transition-colors"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        重新加载
      </button>
    </div>
  );
}
