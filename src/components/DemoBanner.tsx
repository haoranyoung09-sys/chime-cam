import { Radio } from 'lucide-react';

interface DemoBannerProps {
  onSimulateFriendPost?: () => void;
  simulating?: boolean;
}

export function DemoBanner({ onSimulateFriendPost, simulating }: DemoBannerProps) {
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-3">
      <div className="ios-glass-subcard flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2 text-[12px] text-ink-600 dark:text-ink-300">
        <div className="flex flex-1 basis-[200px] items-center gap-2 min-w-0">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
          <span className="min-w-0 truncate">本地演示模式 · 数据保存在浏览器本地</span>
        </div>
        {onSimulateFriendPost && (
          <button
            type="button"
            disabled={simulating}
            onClick={onSimulateFriendPost}
            className="shrink-0 ml-auto inline-flex items-center gap-1 rounded-full bg-black/[0.06] dark:bg-white/[0.1] hover:bg-black/[0.1] dark:hover:bg-white/[0.16] px-2.5 py-1 text-[11px] font-medium text-ink-800 dark:text-ink-100 transition-colors disabled:opacity-45"
          >
            <Radio className="w-3 h-3 shrink-0" />
            {simulating ? '推送中…' : '模拟好友发图'}
          </button>
        )}
      </div>
    </div>
  );
}
