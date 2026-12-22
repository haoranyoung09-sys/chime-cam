import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck, Mail, KeyRound, ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import type { BackendAdapter, UserProfile } from '../lib/backend';

interface AuthScreenProps {
  backend: BackendAdapter;
  onAuthenticated: (profile: UserProfile) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function AuthScreen({ backend, onAuthenticated, onNotify }: AuthScreenProps) {
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [demoHint, setDemoHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleSendOtp = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
      onNotify('error', '请输入有效的邮箱地址');
      return;
    }

    setBusy(true);
    try {
      const res = await backend.sendEmailOtp(trimmed);
      if (!res.ok) {
        onNotify('error', res.message);
        return;
      }
      setDemoHint(res.demoOtpHint ?? null);
      setStep('otp');
      setOtp('');
      setResendCooldown(60);
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '发送验证码失败');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    const digits = otp.replace(/\D/g, '');
    if (digits.length !== 6) {
      onNotify('error', '请输入完整的 6 位数字验证码');
      return;
    }

    setBusy(true);
    try {
      const profile = await backend.verifyEmailOtp(email.trim().toLowerCase(), digits);
      onNotify('success', '验证成功，欢迎回到 ChimeCam');
      onAuthenticated(profile);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '验证码验证失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full flex-1 flex flex-col justify-center px-5 py-8">
      <div className="mx-auto w-full max-w-sm">
        {/* Brand emblem */}
        <div className="flex flex-col items-center text-center mb-8">
          <img
            src={`${import.meta.env.BASE_URL}icon-192.png`}
            alt="ChimeCam"
            className="w-20 h-20 rounded-[22px] shadow-md shadow-warm-900/10 dark:shadow-black/40 mb-4"
          />
          <h1 className="text-2xl font-semibold tracking-tight text-warm-900 dark:text-warm-50">
            ChimeCam
          </h1>
          <p className="mt-1.5 text-sm text-warm-600 dark:text-warm-400 leading-relaxed">
            每小时定格一张此刻，仅在私密好友间实时同步
          </p>
        </div>

        {backend.mode === 'demo' && (
          <div className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-300/70 dark:border-amber-700/50 bg-amber-50/90 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span className="min-w-0 break-words">
              当前为<strong>本地演示模式</strong>（未配置 Supabase `.env`）。输入任意邮箱即可获取模拟 6 位验证码，并体验完整的 Rust/WASM 脱敏、动态码加好友与实时照片流。
            </span>
          </div>
        )}

        <div className="rounded-3xl border border-warm-200/80 dark:border-warm-800 bg-white/90 dark:bg-warm-900/90 p-6 shadow-sm">
          {step === 'email' ? (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-warm-600 dark:text-warm-400 mb-1.5"
                >
                  邮箱登录 / 注册（免密码 6 位验证码）
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-warm-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-2xl border border-warm-200 dark:border-warm-700 bg-warm-50 dark:bg-warm-950 pl-10 pr-4 py-3 text-base text-warm-900 dark:text-warm-50 placeholder:text-warm-400 focus:outline-none focus:ring-2 focus:ring-terracotta-500/40 focus:border-terracotta-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-terracotta-500 hover:bg-terracotta-600 active:scale-[0.99] text-white font-medium py-3.5 text-sm shadow-sm transition-all disabled:opacity-50"
              >
                <span>{busy ? '发送中...' : '获取 6 位验证码'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-[11px] text-center text-warm-500 dark:text-warm-400 leading-relaxed">
                全程在 App 内输入验证码完成登录，不会跳出 iOS 主屏幕 PWA
              </p>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs text-warm-500 dark:text-warm-400">
                <span className="min-w-0 truncate">验证码已发至 {email.trim().toLowerCase()}</span>
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setOtp('');
                    setDemoHint(null);
                  }}
                  className="shrink-0 text-terracotta-600 dark:text-terracotta-400 hover:underline"
                >
                  更换邮箱
                </button>
              </div>

              {demoHint && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <span>
                    演示验证码：<strong className="font-mono text-sm tracking-widest">{demoHint}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOtp(demoHint)}
                    className="shrink-0 rounded-full bg-amber-900/10 dark:bg-amber-400/20 px-2.5 py-1 font-medium hover:bg-amber-900/20"
                  >
                    一键填入
                  </button>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-otp"
                  className="block text-xs font-medium text-warm-600 dark:text-warm-400 mb-1.5"
                >
                  输入 6 位数字验证码
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-warm-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    autoFocus
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full rounded-2xl border border-warm-200 dark:border-warm-700 bg-warm-50 dark:bg-warm-950 pl-10 pr-4 py-3 text-center font-mono text-xl tracking-[0.45em] text-warm-900 dark:text-warm-50 placeholder:text-warm-300 dark:placeholder:text-warm-700 focus:outline-none focus:ring-2 focus:ring-terracotta-500/40 focus:border-terracotta-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || otp.length !== 6}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-terracotta-500 hover:bg-terracotta-600 active:scale-[0.99] text-white font-medium py-3.5 text-sm shadow-sm transition-all disabled:opacity-50"
              >
                {busy ? '验证中...' : '验证并进入 ChimeCam'}
              </button>

              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={busy || resendCooldown > 0}
                  onClick={() => handleSendOtp()}
                  className="inline-flex items-center gap-1.5 text-xs text-warm-500 hover:text-warm-800 dark:hover:text-warm-200 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {resendCooldown > 0 ? `${resendCooldown} 秒后可重新发送` : '重新发送验证码'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Privacy guarantee footer */}
        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-warm-500 dark:text-warm-400">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="min-w-0 leading-relaxed">
            Rust/WASM 本地清除 EXIF/GPS · 私有桶短效签名 · 仅好友可见
          </span>
        </div>
      </div>
    </div>
  );
}
