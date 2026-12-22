import { Users } from 'lucide-react';
import type { UserProfile } from '../lib/backend';
import { BrandMark } from './BrandMark';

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
    <header className="w-full sticky top-0 z-30 ios-glass-bar pt-safe">
      <div className="mx-auto w-full max-w-lg flex items-center justify-between gap-2 px-4 h-[54px]">
        {/* Left brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandMark className="w-7 h-7 rounded-[8px] shadow-sm shadow-black/15 shrink-0" />
          <h1 className="truncate text-[16px] font-semibold tracking-[-0.025em] text-ink-900 dark:text-ink-50">
            ChimeCam
          </h1>
        </div>

        {/* Right glass controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenFriends}
            className="ios-glass-control relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-medium text-ink-800 dark:text-ink-100 active:scale-[0.96] transition-all"
            aria-label={`管理好友与动态码（${friendCount} 位好友）`}
          >
            <Users className="w-3.5 h-3.5 shrink-0 text-ink-600 dark:text-ink-300" />
            <span>好友</span>
            {friendCount > 0 && incomingRequestCount === 0 && (
              <span className="text-[11px] tabular-nums text-ink-400 dark:text-ink-400">
                {friendCount}
              </span>
            )}
            {incomingRequestCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-chime-500 px-1 text-[10px] font-semibold tabular-nums text-white shadow-sm">
                {incomingRequestCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenProfile}
            className="ios-glass-control inline-flex items-center gap-1.5 rounded-full pl-1 pr-2.5 py-1 text-[12px] font-medium text-ink-800 dark:text-ink-100 active:scale-[0.96] transition-all max-w-[104px] sm:max-w-[136px]"
            aria-label="修改昵称或退出登录"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-900 text-white dark:bg-white dark:text-ink-950 text-[11px] font-semibold">
              {initial}
            </span>
            <span className="truncate">{user.displayName}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
