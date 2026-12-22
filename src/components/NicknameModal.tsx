import { useEffect, useState, type FormEvent } from 'react';
import { UserRound, LogOut, X } from 'lucide-react';
import type { UserProfile } from '../lib/backend';

interface NicknameModalProps {
  user: UserProfile;
  required?: boolean;
  onSave: (nickname: string) => Promise<void>;
  onSignOut?: () => Promise<void>;
  onClose?: () => void;
}

export function NicknameModal({
  user,
  required = false,
  onSave,
  onSignOut,
  onClose,
}: NicknameModalProps) {
  const [name, setName] = useState(user.nicknameSet ? user.displayName : '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (required || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [required, onClose, busy]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 24) return;
    setBusy(true);
    try {
      await onSave(trimmed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm p-4 pb-safe"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nickname-modal-title"
      onClick={() => {
        if (!required && !busy) onClose?.();
      }}
    >
      <div
        className="animate-slide-up w-full max-w-sm rounded-3xl border border-warm-200/80 dark:border-warm-800 bg-warm-50 dark:bg-warm-900 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-terracotta-500/12 text-terracotta-600 dark:text-terracotta-400">
              <UserRound className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="nickname-modal-title"
                className="text-base font-semibold text-warm-900 dark:text-warm-50 truncate"
              >
                {required ? '给自己取个昵称' : '个人资料与账号'}
              </h2>
              <p className="text-xs text-warm-500 dark:text-warm-400 truncate">
                {required ? '好友将在照片流中看到你的昵称' : user.email ?? '已安全登录'}
              </p>
            </div>
          </div>
          {!required && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 p-2 rounded-full text-warm-400 hover:text-warm-800 dark:hover:text-warm-100"
              aria-label="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="nickname-input"
                className="text-xs font-medium text-warm-600 dark:text-warm-400"
              >
                展示昵称
              </label>
              <span className="text-[11px] text-warm-400">{name.trim().length}/24</span>
            </div>
            <input
              id="nickname-input"
              type="text"
              maxLength={24}
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：小禾、Leo"
              className="w-full rounded-2xl border border-warm-200 dark:border-warm-700 bg-white dark:bg-warm-950 px-4 py-3 text-base text-warm-900 dark:text-warm-50 placeholder:text-warm-400 focus:outline-none focus:ring-2 focus:ring-terracotta-500/40 focus:border-terracotta-500"
            />
          </div>

          <button
            type="submit"
            disabled={busy || name.trim().length === 0}
            className="w-full rounded-2xl bg-terracotta-500 hover:bg-terracotta-600 text-white font-medium py-3 text-sm transition-colors disabled:opacity-50"
          >
            {busy ? '保存中...' : required ? '进入 ChimeCam' : '保存昵称'}
          </button>
        </form>

        {!required && onSignOut && (
          <div className="mt-4 pt-4 border-t border-warm-200/80 dark:border-warm-800">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-warm-200 dark:border-warm-700 py-2.5 text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              退出登录
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
