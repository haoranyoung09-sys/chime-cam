import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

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
      <div className="h-2" />
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
          ) : (
            <Info className="w-4 h-4 shrink-0 text-terracotta-500 dark:text-terracotta-400" />
          );

        return (
          <div
            key={toast.id}
            className="pointer-events-auto animate-fade-in-up flex items-center gap-2.5 max-w-md w-full rounded-2xl border border-warm-200/90 dark:border-warm-800 bg-white/95 dark:bg-warm-900/95 px-4 py-3 shadow-lg shadow-warm-900/10 dark:shadow-black/40 backdrop-blur-md"
          >
            {icon}
            <p className="text-sm text-warm-900 dark:text-warm-50 leading-snug flex-1 min-w-0 break-words">
              {toast.text}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="shrink-0 p-1 rounded-full text-warm-400 hover:text-warm-700 dark:hover:text-warm-200 transition-colors"
              aria-label="关闭提示"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
