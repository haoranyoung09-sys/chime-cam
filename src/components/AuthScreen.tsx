import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import type { BackendAdapter, UserProfile } from '../lib/backend';
import { BrandMark } from './BrandMark';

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
      onNotify('success', '欢迎回到 ChimeCam');
      onAuthenticated(profile);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '验证码验证失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full flex-1 flex flex-col justify-center px-5 py-10">
      <div className="mx-auto w-full max-w-[360px]">
        {/* Brand mark */}
        <div className="flex flex-col items-center text-center mb-9">
          <BrandMark className="w-[68px] h-[68px] rounded-[18px] shadow-xl shadow-black/15 dark:shadow-black/50 mb-5" />
          <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-ink-900 dark:text-ink-50">
            ChimeCam
          </h1>
          <p className="mt-1.5 text-[14px] text-ink-500 dark:text-ink-400">
            每小时一张，仅在私密好友间同步
          </p>
        </div>

        {backend.mode === 'demo' && (
          <div className="mb-4 rounded-2xl ios-glass-subcard px-3.5 py-2.5 text-[12px] text-ink-600 dark:text-ink-300 leading-relaxed">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-500 mr-1.5 align-middle" />
            本地演示模式，输入任意邮箱即可体验完整流程
          </div>
        )}

        <div className="ios-glass-card rounded-[28px] p-6">
          {step === 'email' ? (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-[12px] font-medium text-ink-500 dark:text-ink-400 mb-2"
                >
                  邮箱地址
                </label>
                <input
                  id="auth-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="ios-input w-full rounded-2xl px-4 py-3 text-[15px] text-ink-900 dark:text-ink-50 placeholder:text-ink-400 focus:outline-none transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="ios-btn-primary w-full flex items-center justify-center gap-2 rounded-2xl font-medium py-3.5 text-[14px] active:scale-[0.98] transition-all disabled:opacity-45"
              >
                <span>{busy ? '发送中…' : '获取 6 位验证码'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-[11px] text-center text-ink-400 dark:text-ink-500">
                免密码登录，验证码直接在应用内输入
              </p>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="flex items-center justify-between gap-2 text-[12px] text-ink-500 dark:text-ink-400">
                <span className="min-w-0 truncate">已发至 {email.trim().toLowerCase()}</span>
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setOtp('');
                    setDemoHint(null);
                  }}
                  className="shrink-0 font-medium text-ink-800 dark:text-ink-200 hover:underline"
                >
                  更换
                </button>
              </div>

              {demoHint && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl ios-glass-subcard px-3.5 py-2.5 text-[12px] text-ink-700 dark:text-ink-200">
                  <span>
                    演示验证码：<strong className="font-mono text-sm tracking-widest">{demoHint}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOtp(demoHint)}
                    className="shrink-0 rounded-full bg-black/[0.06] dark:bg-white/[0.12] px-2.5 py-1 text-[11px] font-medium hover:bg-black/[0.1] dark:hover:bg-white/[0.18] transition-colors"
                  >
                    填入
                  </button>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-otp"
                  className="block text-[12px] font-medium text-ink-500 dark:text-ink-400 mb-2"
                >
                  6 位验证码
                </label>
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
                  className="ios-input w-full rounded-2xl px-4 py-3 text-center font-mono text-[22px] tracking-[0.42em] text-ink-900 dark:text-ink-50 placeholder:text-ink-300 dark:placeholder:text-ink-700 focus:outline-none transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={busy || otp.length !== 6}
                className="ios-btn-primary w-full flex items-center justify-center gap-2 rounded-2xl font-medium py-3.5 text-[14px] active:scale-[0.98] transition-all disabled:opacity-45"
              >
                {busy ? '验证中…' : '进入 ChimeCam'}
              </button>

              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={busy || resendCooldown > 0}
                  onClick={() => handleSendOtp()}
                  className="inline-flex items-center gap-1.5 text-[12px] text-ink-500 hover:text-ink-900 dark:hover:text-ink-200 disabled:opacity-45 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="tabular-nums">
                    {resendCooldown > 0 ? `${resendCooldown}s 后重发` : '重新发送'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>

        <p className="mt-7 text-center text-[11px] text-ink-400 dark:text-ink-500">
          本地抹除 EXIF 与位置信息 · 仅好友可见
        </p>
      </div>
    </div>
  );
}
