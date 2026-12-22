import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, X } from 'lucide-react';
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
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-md p-4 pb-safe"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nickname-modal-title"
      onClick={() => {
        if (!required && !busy) onClose?.();
      }}
    >
      <div
        className="ios-glass-sheet animate-slide-up w-full max-w-sm rounded-[30px] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 mb-5">
          <div className="min-w-0">
            <h2
              id="nickname-modal-title"
              className="text-[17px] font-semibold tracking-[-0.02em] text-ink-900 dark:text-ink-50 truncate"
            >
              {required ? '取个昵称' : '个人资料'}
            </h2>
            <p className="mt-0.5 text-[12px] text-ink-500 dark:text-ink-400 truncate">
              {required ? '好友将在动态中看到这个名字' : user.email ?? '已登录'}
            </p>
          </div>
          {!required && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-ink-600 dark:text-ink-300"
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
                className="text-[12px] font-medium text-ink-500 dark:text-ink-400"
              >
                展示昵称
              </label>
              <span className="text-[11px] tabular-nums text-ink-400">{name.trim().length}/24</span>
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
              className="ios-input w-full rounded-2xl px-4 py-3 text-[15px] text-ink-900 dark:text-ink-50 placeholder:text-ink-400 focus:outline-none transition-colors"
            />
          </div>

          <button
            type="submit"
            disabled={busy || name.trim().length === 0}
            className="ios-btn-primary w-full rounded-2xl font-medium py-3 text-[14px] active:scale-[0.98] transition-all disabled:opacity-45"
          >
            {busy ? '保存中…' : required ? '进入 ChimeCam' : '保存'}
          </button>
        </form>

        {!required && onSignOut && (
          <div className="mt-4 pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-rose-500/[0.08] hover:bg-rose-500/[0.14] py-2.5 text-[13.5px] font-medium text-rose-600 dark:text-rose-400 transition-colors"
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
