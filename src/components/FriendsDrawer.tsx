import { useEffect, useState, type FormEvent } from 'react';
import {
  X,
  QrCode,
  Mail,
  Users,
  Copy,
  RefreshCw,
  Ban,
  Check,
  UserMinus,
  Link2,
  Clock,
  Sparkles,
} from 'lucide-react';
import type {
  BackendAdapter,
  FriendItem,
  FriendRequestItem,
  InviteCodeItem,
} from '../lib/backend';
import {
  buildInviteDeepLink,
  extractInviteCodeFromText,
  generateInviteQrDataUrl,
} from '../lib/qr';
import { formatMinuteSecondCountdown, formatRelativeTime } from '../lib/time';

interface FriendsDrawerProps {
  backend: BackendAdapter;
  friends: FriendItem[];
  requests: FriendRequestItem[];
  initialInviteCode?: string;
  onSocialMutated: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onClose: () => void;
}

type TabKey = 'code' | 'email' | 'friends';

export function FriendsDrawer({
  backend,
  friends,
  requests,
  initialInviteCode = '',
  onSocialMutated,
  onNotify,
  onClose,
}: FriendsDrawerProps) {
  const incoming = requests.filter((r) => r.direction === 'incoming');
  const outgoing = requests.filter((r) => r.direction === 'outgoing');

  const [tab, setTab] = useState<TabKey>(
    initialInviteCode ? 'code' : incoming.length > 0 ? 'email' : 'code',
  );
  const [inviteCode, setInviteCode] = useState<InviteCodeItem | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [codeLoading, setCodeLoading] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [redeemInput, setRedeemInput] = useState(initialInviteCode);
  const [redeemBusy, setRedeemBusy] = useState(false);

  const [emailInput, setEmailInput] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [confirmUnfriendId, setConfirmUnfriendId] = useState<string | null>(null);

  // Load existing active invite code on mount
  useEffect(() => {
    let active = true;
    setCodeLoading(true);
    backend
      .getActiveInviteCode()
      .then((item) => {
        if (active) setInviteCode(item);
      })
      .catch(() => {
        // Ignore silent fetch error
      })
      .finally(() => {
        if (active) setCodeLoading(false);
      });
    return () => {
      active = false;
    };
  }, [backend]);

  // Regenerate QR code whenever active code changes
  useEffect(() => {
    let active = true;
    if (!inviteCode) {
      setQrDataUrl('');
      return;
    }
    generateInviteQrDataUrl(inviteCode.code)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [inviteCode]);

  // Live 1-second TTL ticker for 10-minute dynamic code
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Close drawer on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const ttl = inviteCode
    ? formatMinuteSecondCountdown(inviteCode.expiresAt, nowMs)
    : { expired: true, text: '00:00' };

  const activeValidCode = inviteCode && !ttl.expired ? inviteCode : null;

  const handleGenerateCode = async () => {
    setCodeLoading(true);
    try {
      const created = await backend.createInviteCode();
      setInviteCode(created);
      onNotify('success', '已生成新的 8 位一次性动态码（10 分钟有效）');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '生成动态码失败');
    } finally {
      setCodeLoading(false);
    }
  };

  const handleRevokeCode = async () => {
    setCodeLoading(true);
    try {
      await backend.revokeInviteCodes();
      setInviteCode(null);
      onNotify('info', '当前动态码已立即作废');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '作废动态码失败');
    } finally {
      setCodeLoading(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        onNotify('success', `已复制${label}`);
        return;
      }
    } catch {
      // Fall through to legacy textarea copy fallback (iOS WebView / HTTP LAN)
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(ta);
      if (copied) {
        onNotify('success', `已复制${label}`);
        return;
      }
    } catch {
      // Ignore fallback error
    }
    onNotify('error', '复制失败，请手动长按复制');
  };

  const handleRedeem = async (e: FormEvent) => {
    e.preventDefault();
    const clean = extractInviteCodeFromText(redeemInput);
    if (clean.length !== 8) {
      onNotify('error', '请输入 8 位动态码或粘贴邀请链接');
      return;
    }
    setRedeemBusy(true);
    try {
      const res = await backend.redeemInviteCode(clean);
      if (!res.ok) {
        onNotify('error', res.message);
        return;
      }
      setRedeemInput('');
      await onSocialMutated();
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '兑换动态码失败');
    } finally {
      setRedeemBusy(false);
    }
  };

  const handleEmailRequest = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = emailInput.trim();
    if (!trimmed) return;
    setEmailBusy(true);
    try {
      const res = await backend.requestFriendByEmail(trimmed);
      if (!res.ok) {
        onNotify('error', res.message);
        return;
      }
      setEmailInput('');
      await onSocialMutated();
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '发送申请失败');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRespond = async (requestId: string, accept: boolean) => {
    setRespondingId(requestId);
    try {
      const res = await backend.respondFriendRequest(requestId, accept);
      if (!res.ok) {
        onNotify('error', res.message);
        return;
      }
      await onSocialMutated();
      onNotify('success', res.message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '处理申请失败');
    } finally {
      setRespondingId(null);
    }
  };

  const handleCancelOutgoing = async (requestId: string) => {
    setRespondingId(requestId);
    try {
      await backend.cancelOutgoingRequest(requestId);
      await onSocialMutated();
      onNotify('info', '已撤回好友申请');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '撤回失败');
    } finally {
      setRespondingId(null);
    }
  };

  const handleUnfriend = async (friendId: string, displayName: string) => {
    setRespondingId(friendId);
    try {
      await backend.unfriendUser(friendId);
      setConfirmUnfriendId(null);
      await onSocialMutated();
      onNotify('info', `已解除与「${displayName}」的好友关系，对方已无法查看你的照片`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '解除好友失败');
    } finally {
      setRespondingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="friends-drawer-title"
      onClick={onClose}
    >
      <div
        className="animate-slide-up w-full max-w-md max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-warm-200/80 dark:border-warm-800 bg-warm-50 dark:bg-warm-900 shadow-2xl pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 pt-5 pb-3">
          <div className="min-w-0">
            <h2
              id="friends-drawer-title"
              className="text-base font-semibold text-warm-900 dark:text-warm-50 truncate"
            >
              私密好友圈
            </h2>
            <p className="text-xs text-warm-500 dark:text-warm-400">
              仅双向好友可互看照片 · 解除好友即刻失效
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 p-2 rounded-full text-warm-400 hover:text-warm-800 dark:hover:text-warm-100"
            aria-label="关闭好友管理"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="px-4 sm:px-5 pb-3">
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-warm-200/65 dark:bg-warm-800/80 p-1 text-[11px] min-[360px]:text-xs font-medium">
            <button
              type="button"
              onClick={() => setTab('code')}
              className={`flex items-center justify-center gap-0.5 min-[360px]:gap-1 whitespace-nowrap overflow-hidden rounded-xl px-1 py-2 transition-all ${
                tab === 'code'
                  ? 'bg-white dark:bg-warm-900 text-warm-900 dark:text-warm-50 shadow-sm'
                  : 'text-warm-600 dark:text-warm-400'
              }`}
            >
              <QrCode className="w-3 h-3 min-[360px]:w-3.5 min-[360px]:h-3.5 shrink-0" />
              <span>动态码</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('email')}
              className={`relative flex items-center justify-center gap-0.5 min-[360px]:gap-1 whitespace-nowrap overflow-hidden rounded-xl px-1 py-2 transition-all ${
                tab === 'email'
                  ? 'bg-white dark:bg-warm-900 text-warm-900 dark:text-warm-50 shadow-sm'
                  : 'text-warm-600 dark:text-warm-400'
              }`}
            >
              <Mail className="w-3 h-3 min-[360px]:w-3.5 min-[360px]:h-3.5 shrink-0" />
              <span>邮箱申请</span>
              {incoming.length > 0 && (
                <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-terracotta-500 px-1 text-[10px] leading-none text-white">
                  {incoming.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('friends')}
              className={`flex items-center justify-center gap-0.5 min-[360px]:gap-1 whitespace-nowrap overflow-hidden rounded-xl px-1 py-2 transition-all ${
                tab === 'friends'
                  ? 'bg-white dark:bg-warm-900 text-warm-900 dark:text-warm-50 shadow-sm'
                  : 'text-warm-600 dark:text-warm-400'
              }`}
            >
              <Users className="w-3 h-3 min-[360px]:w-3.5 min-[360px]:h-3.5 shrink-0" />
              <span>好友 ({friends.length})</span>
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-6 space-y-4">
          {tab === 'code' && (
            <>
              {/* Generate / Display My Dynamic Code */}
              <div className="rounded-2xl border border-warm-200/80 dark:border-warm-800 bg-white dark:bg-warm-950/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-warm-900 dark:text-warm-50">
                      我的 10 分钟一次性动态码
                    </h3>
                    <p className="text-[11px] text-warm-500 dark:text-warm-400">
                      对方输入或扫码后直接互加好友，用后即废
                    </p>
                  </div>
                  {activeValidCode && (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-terracotta-500/12 px-2.5 py-1 font-mono text-xs font-semibold text-terracotta-600 dark:text-terracotta-400">
                      <Clock className="w-3 h-3 shrink-0" />
                      {ttl.text}
                    </span>
                  )}
                </div>

                {activeValidCode ? (
                  <div className="flex flex-col items-center space-y-3 pt-1">
                    {qrDataUrl && (
                      <div className="rounded-2xl border border-warm-200 dark:border-warm-800 bg-warm-50 p-2.5">
                        <img
                          src={qrDataUrl}
                          alt={`动态码 ${activeValidCode.code} 二维码`}
                          className="w-40 h-40 rounded-lg"
                        />
                      </div>
                    )}
                    <div className="font-mono text-2xl font-bold tracking-[0.22em] text-warm-900 dark:text-warm-50 select-all">
                      {activeValidCode.code.slice(0, 4)} · {activeValidCode.code.slice(4)}
                    </div>

                    <div className="grid grid-cols-2 gap-2 w-full">
                      <button
                        type="button"
                        onClick={() => handleCopy(activeValidCode.code, '动态码')}
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-warm-100 dark:bg-warm-800 hover:bg-warm-200 dark:hover:bg-warm-700 py-2.5 text-xs font-medium text-warm-800 dark:text-warm-100 transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        复制动态码
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(buildInviteDeepLink(activeValidCode.code), '邀请链接')
                        }
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-warm-100 dark:bg-warm-800 hover:bg-warm-200 dark:hover:bg-warm-700 py-2.5 text-xs font-medium text-warm-800 dark:text-warm-100 transition-colors"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        复制链接
                      </button>
                    </div>

                    <div className="flex items-center gap-3 pt-1 text-xs">
                      <button
                        type="button"
                        disabled={codeLoading}
                        onClick={handleGenerateCode}
                        className="inline-flex items-center gap-1 text-warm-600 dark:text-warm-400 hover:text-warm-900 dark:hover:text-warm-100"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        刷新换码
                      </button>
                      <span className="text-warm-300 dark:text-warm-700">|</span>
                      <button
                        type="button"
                        disabled={codeLoading}
                        onClick={handleRevokeCode}
                        className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        立即作废
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={codeLoading}
                    onClick={handleGenerateCode}
                    className="w-full rounded-2xl bg-terracotta-500 hover:bg-terracotta-600 py-3 text-sm font-medium text-white transition-colors disabled:opacity-50"
                  >
                    {codeLoading ? '生成中...' : '生成 8 位临时动态码与二维码'}
                  </button>
                )}
              </div>

              {/* Redeem Friend's Dynamic Code */}
              <form
                onSubmit={handleRedeem}
                className="rounded-2xl border border-warm-200/80 dark:border-warm-800 bg-white dark:bg-warm-950/60 p-4 space-y-3"
              >
                <div>
                  <h3 className="text-sm font-semibold text-warm-900 dark:text-warm-50">
                    输入好友动态码
                  </h3>
                  <p className="text-[11px] text-warm-500 dark:text-warm-400">
                    兑换后双方立刻成为好友，无需二次确认
                  </p>
                </div>

                {backend.mode === 'demo' && backend.demoSampleCode && (
                  <button
                    type="button"
                    onClick={() => setRedeemInput(backend.demoSampleCode ?? '')}
                    className="inline-flex max-w-full items-start gap-1.5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-3 py-1.5 text-left text-[11px] leading-snug text-amber-800 dark:text-amber-300"
                  >
                    <Sparkles className="w-3 h-3 shrink-0 mt-0.5" />
                    <span className="min-w-0 break-words">
                      点击填入演示动态码：{backend.demoSampleCode}（好友「陈桉」）
                    </span>
                  </button>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={redeemInput}
                    onChange={(e) => setRedeemInput(extractInviteCodeFromText(e.target.value))}
                    placeholder="8 位动态码或邀请链接"
                    maxLength={512}
                    className="flex-1 min-w-0 rounded-xl border border-warm-200 dark:border-warm-700 bg-warm-50 dark:bg-warm-900 px-3.5 py-2.5 font-mono text-sm uppercase tracking-widest text-warm-900 dark:text-warm-50 placeholder:font-sans placeholder:tracking-normal placeholder:text-warm-400 focus:outline-none focus:ring-2 focus:ring-terracotta-500/40"
                  />
                  <button
                    type="submit"
                    disabled={redeemBusy || redeemInput.length < 8}
                    className="shrink-0 rounded-xl bg-warm-900 dark:bg-warm-100 text-warm-50 dark:text-warm-900 px-4 py-2.5 text-xs font-medium hover:opacity-90 disabled:opacity-40"
                  >
                    {redeemBusy ? '兑换中' : '立即添加'}
                  </button>
                </div>
              </form>
            </>
          )}

          {tab === 'email' && (
            <>
              {/* Exact Email Search (Pending Approval Required) */}
              <form
                onSubmit={handleEmailRequest}
                className="rounded-2xl border border-warm-200/80 dark:border-warm-800 bg-white dark:bg-warm-950/60 p-4 space-y-3"
              >
                <div>
                  <h3 className="text-sm font-semibold text-warm-900 dark:text-warm-50">
                    通过邮箱发送好友申请
                  </h3>
                  <p className="text-[11px] text-warm-500 dark:text-warm-400 leading-relaxed">
                    精确匹配邮箱且受频控防枚举保护；仅发送申请，对方同意后才可互看照片
                  </p>
                </div>

                {backend.mode === 'demo' && backend.demoSampleEmail && (
                  <button
                    type="button"
                    onClick={() => setEmailInput(backend.demoSampleEmail ?? '')}
                    className="inline-flex max-w-full items-start gap-1.5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-3 py-1.5 text-left text-[11px] leading-snug text-amber-800 dark:text-amber-300"
                  >
                    <Sparkles className="w-3 h-3 shrink-0 mt-0.5" />
                    <span className="min-w-0 break-words">
                      点击填入演示邮箱：{backend.demoSampleEmail}（苏叶）
                    </span>
                  </button>
                )}

                <div className="flex gap-2">
                  <input
                    type="email"
                    inputMode="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="friend@example.com"
                    className="flex-1 min-w-0 rounded-xl border border-warm-200 dark:border-warm-700 bg-warm-50 dark:bg-warm-900 px-3.5 py-2.5 text-sm text-warm-900 dark:text-warm-50 placeholder:text-warm-400 focus:outline-none focus:ring-2 focus:ring-terracotta-500/40"
                  />
                  <button
                    type="submit"
                    disabled={emailBusy || !emailInput.trim()}
                    className="shrink-0 rounded-xl bg-terracotta-500 hover:bg-terracotta-600 text-white px-4 py-2.5 text-xs font-medium disabled:opacity-40"
                  >
                    {emailBusy ? '发送中' : '发送申请'}
                  </button>
                </div>
              </form>

              {/* Incoming Requests */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-warm-600 dark:text-warm-400 px-1">
                  收到的好友申请 ({incoming.length})
                </h3>
                {incoming.length === 0 ? (
                  <p className="rounded-2xl border border-warm-200/70 dark:border-warm-800 bg-white/60 dark:bg-warm-950/40 px-4 py-5 text-center text-xs text-warm-400">
                    暂无待处理的收件申请
                  </p>
                ) : (
                  incoming.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-warm-200/80 dark:border-warm-800 bg-white dark:bg-warm-950/60 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-warm-900 dark:text-warm-50 truncate">
                          {req.otherDisplayName}
                        </p>
                        <p className="text-[11px] text-warm-500 dark:text-warm-400">
                          {formatRelativeTime(req.createdAt, nowMs)}请求加你为好友
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={respondingId === req.id}
                          onClick={() => handleRespond(req.id, true)}
                          className="whitespace-nowrap inline-flex items-center gap-1 rounded-full bg-terracotta-500 hover:bg-terracotta-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          同意
                        </button>
                        <button
                          type="button"
                          disabled={respondingId === req.id}
                          onClick={() => handleRespond(req.id, false)}
                          className="whitespace-nowrap rounded-full bg-warm-100 dark:bg-warm-800 px-3 py-1.5 text-xs text-warm-600 dark:text-warm-300 disabled:opacity-50"
                        >
                          拒绝
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Outgoing Requests */}
              {outgoing.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h3 className="min-w-0 truncate text-xs font-semibold text-warm-600 dark:text-warm-400">
                      已发出的申请 ({outgoing.length})
                    </h3>
                    {backend.mode === 'demo' && backend.demoApproveOutgoingRequests && (
                      <button
                        type="button"
                        onClick={async () => {
                          const count = await backend.demoApproveOutgoingRequests?.();
                          await onSocialMutated();
                          if (count) {
                            onNotify('success', `演示：对方已同意 ${count} 条好友申请`);
                          } else {
                            onNotify('info', '暂无已注册演示账号的待同意申请（可尝试 suye@chime.demo）');
                          }
                        }}
                        className="shrink-0 whitespace-nowrap text-[11px] text-amber-700 dark:text-amber-300 underline"
                      >
                        演示：模拟对方同意
                      </button>
                    )}
                  </div>
                  {outgoing.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-warm-200/80 dark:border-warm-800 bg-white dark:bg-warm-950/60 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-warm-900 dark:text-warm-50 truncate">
                          {req.otherDisplayName}
                        </p>
                        <p className="text-[11px] text-warm-500 dark:text-warm-400">
                          等待对方同意 · {formatRelativeTime(req.createdAt, nowMs)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={respondingId === req.id}
                        onClick={() => handleCancelOutgoing(req.id)}
                        className="shrink-0 whitespace-nowrap rounded-full border border-warm-200 dark:border-warm-700 px-3 py-1.5 text-xs text-warm-600 dark:text-warm-300 hover:bg-warm-100 dark:hover:bg-warm-800"
                      >
                        撤回
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'friends' && (
            <div className="space-y-2.5">
              {friends.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-warm-300 dark:border-warm-700 px-4 py-10 text-center text-xs text-warm-500 dark:text-warm-400">
                  还没有好友，去“动态码”或“邮箱申请”添加你的第一位朋友吧
                </div>
              ) : (
                friends.map((friend) => (
                  <div
                    key={friend.friendId}
                    className="rounded-2xl border border-warm-200/80 dark:border-warm-800 bg-white dark:bg-warm-950/60 px-4 py-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-warm-100 dark:bg-warm-800 text-sm font-semibold text-warm-700 dark:text-warm-200">
                          {friend.displayName.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-warm-900 dark:text-warm-50 truncate">
                            {friend.displayName}
                          </p>
                          <p className="text-[11px] text-warm-500 dark:text-warm-400 truncate">
                            {formatRelativeTime(friend.createdAt, nowMs)}成为好友
                          </p>
                        </div>
                      </div>

                      {confirmUnfriendId !== friend.friendId && (
                        <button
                          type="button"
                          onClick={() => setConfirmUnfriendId(friend.friendId)}
                          className="shrink-0 p-2 rounded-full text-warm-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                          aria-label={`解除好友 ${friend.displayName}`}
                          title="解除好友（立即撤销照片权限）"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {confirmUnfriendId === friend.friendId && (
                      <div className="mt-2.5 pt-2.5 border-t border-rose-200/70 dark:border-rose-900/50 space-y-2">
                        <p className="text-[11px] leading-relaxed text-rose-600 dark:text-rose-400">
                          解除后对方将立即失去查看你所有照片的权限，且不可恢复。
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmUnfriendId(null)}
                            className="whitespace-nowrap rounded-full bg-warm-100 dark:bg-warm-800 px-3 py-1.5 text-xs text-warm-700 dark:text-warm-300"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={respondingId === friend.friendId}
                            onClick={() =>
                              handleUnfriend(friend.friendId, friend.displayName)
                            }
                            className="whitespace-nowrap rounded-full bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                          >
                            确认解除
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
