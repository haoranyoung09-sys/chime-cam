import { useEffect, useState } from 'react';
import { Share, X } from 'lucide-react';

const DISMISS_KEY = 'chimecam_install_banner_dismissed_v1';

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return true;
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return mediaStandalone || iosStandalone;
}

export function InstallBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isRunningStandalone()) return;
    try {
      if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      // Ignore storage restrictions
    }
    setVisible(true);
  }, []);

  if (!visible) return null;

  const handleDismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage restrictions
    }
  };

  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-3">
      <div className="flex items-center gap-3 rounded-2xl border border-warm-200/80 dark:border-warm-800 bg-warm-100/90 dark:bg-warm-900/90 px-3.5 py-2.5 text-xs text-warm-700 dark:text-warm-300">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-terracotta-500/12 text-terracotta-600 dark:text-terracotta-400">
          <Share className="w-3.5 h-3.5" />
        </span>
        <p className="flex-1 min-w-0 leading-relaxed break-words">
          在 Safari 中点击分享 → 添加到主屏幕，获得最佳 App 体验
        </p>
        <button
          type="button"
          onClick={handleDismiss}
          className="shrink-0 p-1.5 rounded-full text-warm-400 hover:text-warm-700 dark:hover:text-warm-200 transition-colors"
          aria-label="关闭安装提示"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
