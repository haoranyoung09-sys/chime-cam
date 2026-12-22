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
      <div className="ios-glass-subcard flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-[12px] text-ink-600 dark:text-ink-300">
        <Share className="w-3.5 h-3.5 shrink-0 text-ink-500 dark:text-ink-400" />
        <p className="flex-1 min-w-0 leading-snug break-words">
          Safari 底部点「分享 → 添加到主屏幕」体验更流畅
        </p>
        <button
          type="button"
          onClick={handleDismiss}
          className="shrink-0 p-1 rounded-full text-ink-400 hover:text-ink-800 dark:hover:text-ink-200 transition-colors"
          aria-label="关闭安装提示"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
