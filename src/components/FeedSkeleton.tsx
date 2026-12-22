import { Camera, RefreshCw, AlertTriangle, Users } from 'lucide-react';

export function FeedSkeleton() {
  return (
    <div className="space-y-4" aria-label="加载照片流中">
      {[0, 1].map((idx) => (
        <div
          key={idx}
          className="ios-glass-card overflow-hidden rounded-[28px] p-3.5 animate-pulse"
        >
          <div className="flex items-center gap-2.5 mb-3 px-0.5">
            <div className="h-8 w-8 rounded-full bg-black/[0.07] dark:bg-white/[0.08]" />
            <div className="h-3.5 w-24 rounded-full bg-black/[0.07] dark:bg-white/[0.08]" />
          </div>
          <div className="aspect-[4/3] w-full rounded-[20px] bg-black/[0.05] dark:bg-white/[0.06]" />
          <div className="mt-3 h-3 w-1/2 rounded-full bg-black/[0.05] dark:bg-white/[0.06]" />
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
    <div className="ios-glass-card rounded-[28px] px-6 py-14 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-black/[0.05] dark:bg-white/[0.08] text-ink-600 dark:text-ink-300">
        <Camera className="w-5 h-5" />
      </div>
      <h2 className="text-[15px] font-semibold text-ink-900 dark:text-ink-50">
        此刻还没有照片
      </h2>
      <p className="mt-1.5 text-[13px] text-ink-500 dark:text-ink-400 leading-relaxed max-w-[260px] mx-auto">
        拍下这一小时的第一张照片，或邀请身边的好友一起记录。
      </p>
      {friendCount === 0 && (
        <button
          type="button"
          onClick={onOpenFriends}
          className="ios-btn-primary mt-5 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-medium active:scale-[0.97] transition-all"
        >
          <Users className="w-3.5 h-3.5" />
          添加好友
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
    <div className="ios-glass-card rounded-[28px] p-6 text-center">
      <AlertTriangle className="w-6 h-6 text-rose-500 mx-auto mb-2.5" />
      <p className="text-[14px] font-semibold text-ink-900 dark:text-ink-50">
        无法加载照片
      </p>
      <p className="mt-1 text-[12px] text-ink-500 dark:text-ink-400 break-words">
        {message}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="ios-btn-primary mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-medium active:scale-[0.97] transition-all"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        重试
      </button>
    </div>
  );
}
