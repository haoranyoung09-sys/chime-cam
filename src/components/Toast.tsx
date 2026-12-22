import { Check, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 flex flex-col items-center gap-2 px-4 pt-safe pointer-events-none"
      aria-live="polite"
      role="status"
    >
      <div className="h-2.5" />
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Check className="w-3 h-3 stroke-[2.8]" />
            </span>
          ) : toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
          ) : (
            <Info className="w-4 h-4 shrink-0 text-ink-500 dark:text-ink-300" />
          );

        return (
          <div
            key={toast.id}
            className="ios-glass-pill pointer-events-auto animate-fade-in-up flex items-center gap-2.5 max-w-sm w-auto rounded-full pl-3 pr-2.5 py-2"
          >
            {icon}
            <p className="text-[13px] font-medium text-ink-900 dark:text-ink-50 leading-snug min-w-0 break-words">
              {toast.text}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="shrink-0 p-1 rounded-full text-ink-400 hover:text-ink-800 dark:hover:text-ink-200 transition-colors"
              aria-label="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
