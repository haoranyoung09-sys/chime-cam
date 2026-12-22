import { Users, ShieldCheck } from 'lucide-react';
import type { UserProfile } from '../lib/backend';

interface HeaderProps {
  user: UserProfile;
  friendCount: number;
  incomingRequestCount: number;
  onOpenFriends: () => void;
  onOpenProfile: () => void;
}

export function Header({
  user,
  friendCount,
  incomingRequestCount,
  onOpenFriends,
  onOpenProfile,
}: HeaderProps) {
  const initial = user.displayName.trim().charAt(0).toUpperCase() || '?';

  return (
    <header className="w-full sticky top-0 z-30 glass-surface border-b border-warm-200/70 dark:border-warm-800/80 pt-safe">
      <div className="mx-auto w-full max-w-lg flex items-center justify-between gap-2 px-3 min-[375px]:px-4 h-14">
        {/* Left brand */}
        <div className="flex items-center gap-2 min-[375px]:gap-2.5 min-w-0">
          <img
            src={`${import.meta.env.BASE_URL}icon-192.png`}
            alt="ChimeCam"
            className="w-7 h-7 min-[375px]:w-8 min-[375px]:h-8 rounded-xl shadow-sm shrink-0"
          />
          <div className="leading-tight min-w-0">
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-warm-900 dark:text-warm-50">
              ChimeCam
            </h1>
            <div className="flex items-center gap-1 text-[10px] text-warm-500 dark:text-warm-400 min-w-0">
              <ShieldCheck className="w-3 h-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate">私密同步 · {friendCount} 位好友</span>
            </div>
          </div>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenFriends}
            className="relative inline-flex items-center gap-1 min-[375px]:gap-1.5 whitespace-nowrap rounded-full border border-warm-200/90 dark:border-warm-800 bg-white/80 dark:bg-warm-900/80 px-2 min-[375px]:px-2.5 sm:px-3 py-1.5 text-xs font-medium text-warm-800 dark:text-warm-100 hover:bg-warm-100 dark:hover:bg-warm-800 transition-colors"
            aria-label="管理好友与动态码"
          >
            <Users className="w-3.5 h-3.5 shrink-0 text-terracotta-500" />
            <span>好友</span>
            {incomingRequestCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-terracotta-500 px-1 text-[10px] font-semibold text-white">
                {incomingRequestCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenProfile}
            className="inline-flex items-center gap-1.5 rounded-full border border-warm-200/90 dark:border-warm-800 bg-white/80 dark:bg-warm-900/80 pl-1 pr-2 min-[375px]:pl-1.5 min-[375px]:pr-2.5 sm:pr-3 py-1 text-xs font-medium text-warm-800 dark:text-warm-100 hover:bg-warm-100 dark:hover:bg-warm-800 transition-colors max-w-[72px] min-[360px]:max-w-[92px] min-[375px]:max-w-[116px] sm:max-w-[132px]"
            aria-label="修改昵称或退出登录"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-terracotta-500/15 text-terracotta-600 dark:text-terracotta-400 text-[11px] font-semibold">
              {initial}
            </span>
            <span className="truncate">{user.displayName}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
