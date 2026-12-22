import { Sparkles, Radio } from 'lucide-react';

interface DemoBannerProps {
  onSimulateFriendPost?: () => void;
  simulating?: boolean;
}

export function DemoBanner({ onSimulateFriendPost, simulating }: DemoBannerProps) {
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300/70 dark:border-amber-700/50 bg-amber-50/90 dark:bg-amber-950/40 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200">
        <div className="flex flex-1 basis-[240px] items-start gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 leading-relaxed break-words">
            <strong>本地演示模式</strong> · 未配置 Supabase 环境变量（Rust/WASM 脱敏真实运行）
          </span>
        </div>
        {onSimulateFriendPost && (
          <button
            type="button"
            disabled={simulating}
            onClick={onSimulateFriendPost}
            className="shrink-0 ml-auto inline-flex items-center gap-1 rounded-full bg-amber-900/10 dark:bg-amber-400/15 hover:bg-amber-900/20 dark:hover:bg-amber-400/25 px-2.5 py-1 font-medium transition-colors disabled:opacity-50"
          >
            <Radio className="w-3 h-3 shrink-0" />
            {simulating ? '推送中...' : '模拟好友发图'}
          </button>
        )}
      </div>
    </div>
  );
}
