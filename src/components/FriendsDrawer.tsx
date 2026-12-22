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

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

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
      onNotify('success', '已生成 8 位一次性动态码（10 分钟有效）');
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
      onNotify('info', '当前动态码已作废');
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
      // Fall through to legacy textarea copy fallback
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
      onNotify('info', `已解除与「${displayName}」的好友关系`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : '解除好友失败');
    } finally {
      setRespondingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-md sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="friends-drawer-title"
      onClick={onClose}
    >
      <div
        className="ios-glass-sheet animate-slide-up w-full max-w-md max-h-[88dvh] flex flex-col rounded-t-[30px] sm:rounded-[30px] pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grabber */}
        <div className="flex justify-center pt-2.5 sm:hidden">
          <span className="h-1 w-9 rounded-full bg-black/15 dark:bg-white/20" />
        </div>

        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3">
          <div className="min-w-0">
            <h2
              id="friends-drawer-title"
              className="text-[17px] font-semibold tracking-[-0.02em] text-ink-900 dark:text-ink-50 truncate"
            >
              好友
            </h2>
            <p className="text-[12px] text-ink-500 dark:text-ink-400">
              仅双向好友可见，解除后即刻失效
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-ink-600 dark:text-ink-300 hover:bg-black/[0.1] dark:hover:bg-white/[0.16] transition-colors"
            aria-label="关闭好友管理"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* iOS Segmented Control */}
        <div className="px-5 pb-3.5">
          <div className="grid grid-cols-3 gap-1 rounded-[14px] bg-black/[0.06] dark:bg-white/[0.08] p-1 text-[12px] font-medium">
            <button
              type="button"
              onClick={() => setTab('code')}
              className={`flex items-center justify-center gap-1 whitespace-nowrap overflow-hidden rounded-[10px] px-1.5 py-1.5 transition-all ${
                tab === 'code'
                  ? 'bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-50 shadow-sm'
                  : 'text-ink-500 dark:text-ink-400 hover:text-ink-800 dark:hover:text-ink-200'
              }`}
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span>动态码</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('email')}
              className={`relative flex items-center justify-center gap-1 whitespace-nowrap overflow-hidden rounded-[10px] px-1.5 py-1.5 transition-all ${
                tab === 'email'
                  ? 'bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-50 shadow-sm'
                  : 'text-ink-500 dark:text-ink-400 hover:text-ink-800 dark:hover:text-ink-200'
              }`}
            >
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span>邮箱申请</span>
              {incoming.length > 0 && (
                <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-chime-500 px-1 text-[10px] leading-none text-white tabular-nums">
                  {incoming.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('friends')}
              className={`flex items-center justify-center gap-1 whitespace-nowrap overflow-hidden rounded-[10px] px-1.5 py-1.5 transition-all ${
                tab === 'friends'
                  ? 'bg-white dark:bg-ink-800 text-ink-900 dark:text-ink-50 shadow-sm'
                  : 'text-ink-500 dark:text-ink-400 hover:text-ink-800 dark:hover:text-ink-200'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">列表 ({friends.length})</span>
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto px-5 pb-6 space-y-3.5">
          {tab === 'code' && (
            <>
              <div className="ios-glass-subcard rounded-[22px] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[14px] font-semibold text-ink-900 dark:text-ink-50">
                      一次性动态码
                    </h3>
                    <p className="text-[11px] text-ink-500 dark:text-ink-400">
                      10 分钟内有效，扫码或输入即互加好友
                    </p>
                  </div>
                  {activeValidCode && (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-chime-500/12 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-chime-600 dark:text-chime-400">
                      <Clock className="w-3 h-3 shrink-0" />
                      {ttl.text}
                    </span>
                  )}
                </div>

                {activeValidCode ? (
                  <div className="flex flex-col items-center space-y-3 pt-1">
                    {qrDataUrl && (
                      <div className="rounded-2xl bg-white p-2.5 shadow-sm ring-1 ring-black/[0.06]">
                        <img
                          src={qrDataUrl}
                          alt={`动态码 ${activeValidCode.code} 二维码`}
                          className="w-40 h-40 rounded-lg"
                        />
                      </div>
                    )}
                    <div className="font-mono text-[22px] font-semibold tracking-[0.22em] text-ink-900 dark:text-ink-50 select-all">
                      {activeValidCode.code.slice(0, 4)} · {activeValidCode.code.slice(4)}
                    </div>

                    <div className="grid grid-cols-2 gap-2 w-full">
                      <button
                        type="button"
                        onClick={() => handleCopy(activeValidCode.code, '动态码')}
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.09] hover:bg-black/[0.09] dark:hover:bg-white/[0.15] py-2.5 text-[12px] font-medium text-ink-800 dark:text-ink-100 transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        复制动态码
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(buildInviteDeepLink(activeValidCode.code), '邀请链接')
                        }
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.09] hover:bg-black/[0.09] dark:hover:bg-white/[0.15] py-2.5 text-[12px] font-medium text-ink-800 dark:text-ink-100 transition-colors"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        复制链接
                      </button>
                    </div>

                    <div className="flex items-center gap-3 pt-1 text-[12px]">
                      <button
                        type="button"
                        disabled={codeLoading}
                        onClick={handleGenerateCode}
                        className="inline-flex items-center gap-1 text-ink-500 dark:text-ink-400 hover:text-ink-900 dark:hover:text-ink-100 transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        换一个
                      </button>
                      <span className="text-ink-300 dark:text-ink-700">|</span>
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
                    className="ios-btn-primary w-full rounded-2xl py-3 text-[13.5px] font-medium active:scale-[0.98] transition-all disabled:opacity-45"
                  >
                    {codeLoading ? '生成中…' : '生成临时动态码'}
                  </button>
                )}
              </div>

              <form
                onSubmit={handleRedeem}
                className="ios-glass-subcard rounded-[22px] p-4 space-y-3"
              >
                <div>
                  <h3 className="text-[14px] font-semibold text-ink-900 dark:text-ink-50">
                    输入好友动态码
                  </h3>
                  <p className="text-[11px] text-ink-500 dark:text-ink-400">
                    粘贴 8 位动态码或邀请链接即可立即添加
                  </p>
                </div>

                {backend.mode === 'demo' && backend.demoSampleCode && (
                  <button
                    type="button"
                    onClick={() => setRedeemInput(backend.demoSampleCode ?? '')}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-3 py-1 text-left text-[11px] text-ink-600 dark:text-ink-300 hover:bg-black/[0.08] dark:hover:bg-white/[0.12] transition-colors"
                  >
                    <span className="truncate">
                      填入演示码：{backend.demoSampleCode}（陈桉）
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
                    className="ios-input flex-1 min-w-0 rounded-xl px-3.5 py-2.5 font-mono text-[13px] uppercase tracking-widest text-ink-900 dark:text-ink-50 placeholder:font-sans placeholder:tracking-normal placeholder:text-ink-400 focus:outline-none transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={redeemBusy || redeemInput.length < 8}
                    className="ios-btn-primary shrink-0 rounded-xl px-4 py-2.5 text-[12px] font-medium active:scale-[0.97] disabled:opacity-35 transition-all"
                  >
                    {redeemBusy ? '添加中' : '添加'}
                  </button>
                </div>
              </form>
            </>
          )}

          {tab === 'email' && (
            <>
              <form
                onSubmit={handleEmailRequest}
                className="ios-glass-subcard rounded-[22px] p-4 space-y-3"
              >
                <div>
                  <h3 className="text-[14px] font-semibold text-ink-900 dark:text-ink-50">
                    通过邮箱申请
                  </h3>
                  <p className="text-[11px] text-ink-500 dark:text-ink-400 leading-relaxed">
                    精确匹配邮箱，对方同意后开始互看照片
                  </p>
                </div>

                {backend.mode === 'demo' && backend.demoSampleEmail && (
                  <button
                    type="button"
                    onClick={() => setEmailInput(backend.demoSampleEmail ?? '')}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-3 py-1 text-left text-[11px] text-ink-600 dark:text-ink-300 hover:bg-black/[0.08] dark:hover:bg-white/[0.12] transition-colors"
                  >
                    <span className="truncate">
                      填入演示邮箱：{backend.demoSampleEmail}（苏叶）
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
                    className="ios-input flex-1 min-w-0 rounded-xl px-3.5 py-2.5 text-[13.5px] text-ink-900 dark:text-ink-50 placeholder:text-ink-400 focus:outline-none transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={emailBusy || !emailInput.trim()}
                    className="ios-btn-primary shrink-0 rounded-xl px-4 py-2.5 text-[12px] font-medium active:scale-[0.97] disabled:opacity-35 transition-all"
                  >
                    {emailBusy ? '发送中' : '发送'}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <h3 className="text-[12px] font-medium text-ink-500 dark:text-ink-400 px-1">
                  收到的申请 ({incoming.length})
                </h3>
                {incoming.length === 0 ? (
                  <p className="ios-glass-subcard rounded-[20px] px-4 py-5 text-center text-[12px] text-ink-400">
                    暂无待处理申请
                  </p>
                ) : (
                  incoming.map((req) => (
                    <div
                      key={req.id}
                      className="ios-glass-subcard flex items-center justify-between gap-3 rounded-[20px] px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-ink-900 dark:text-ink-50 truncate">
                          {req.otherDisplayName}
                        </p>
                        <p className="text-[11px] text-ink-400 dark:text-ink-500">
                          {formatRelativeTime(req.createdAt, nowMs)}请求加你为好友
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={respondingId === req.id}
                          onClick={() => handleRespond(req.id, true)}
                          className="ios-btn-primary whitespace-nowrap inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-medium disabled:opacity-45"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          同意
                        </button>
                        <button
                          type="button"
                          disabled={respondingId === req.id}
                          onClick={() => handleRespond(req.id, false)}
                          className="whitespace-nowrap rounded-full bg-black/[0.05] dark:bg-white/[0.09] px-3 py-1.5 text-[12px] text-ink-600 dark:text-ink-300 disabled:opacity-45"
                        >
                          拒绝
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {outgoing.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h3 className="min-w-0 truncate text-[12px] font-medium text-ink-500 dark:text-ink-400">
                      已发出 ({outgoing.length})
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
                        className="shrink-0 whitespace-nowrap text-[11px] text-ink-500 dark:text-ink-400 underline underline-offset-2"
                      >
                        模拟对方同意
                      </button>
                    )}
                  </div>
                  {outgoing.map((req) => (
                    <div
                      key={req.id}
                      className="ios-glass-subcard flex items-center justify-between gap-3 rounded-[20px] px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-ink-900 dark:text-ink-50 truncate">
                          {req.otherDisplayName}
                        </p>
                        <p className="text-[11px] text-ink-400 dark:text-ink-500">
                          等待对方同意 · {formatRelativeTime(req.createdAt, nowMs)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={respondingId === req.id}
                        onClick={() => handleCancelOutgoing(req.id)}
                        className="shrink-0 whitespace-nowrap rounded-full bg-black/[0.05] dark:bg-white/[0.09] px-3 py-1.5 text-[12px] text-ink-600 dark:text-ink-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.14] transition-colors"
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
                <div className="ios-glass-subcard rounded-[22px] px-4 py-10 text-center text-[12px] text-ink-400">
                  还没有好友，去动态码或邮箱申请添加吧
                </div>
              ) : (
                friends.map((friend) => (
                  <div
                    key={friend.friendId}
                    className="ios-glass-subcard rounded-[20px] px-4 py-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-900/[0.07] dark:bg-white/[0.1] text-[13px] font-semibold text-ink-800 dark:text-ink-100">
                          {friend.displayName.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[14px] font-medium text-ink-900 dark:text-ink-50 truncate">
                            {friend.displayName}
                          </p>
                          <p className="text-[11px] text-ink-400 dark:text-ink-500 truncate">
                            {formatRelativeTime(friend.createdAt, nowMs)}成为好友
                          </p>
                        </div>
                      </div>

                      {confirmUnfriendId !== friend.friendId && (
                        <button
                          type="button"
                          onClick={() => setConfirmUnfriendId(friend.friendId)}
                          className="shrink-0 p-2 rounded-full text-ink-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/[0.08] transition-colors"
                          aria-label={`解除好友 ${friend.displayName}`}
                          title="解除好友"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {confirmUnfriendId === friend.friendId && (
                      <div className="mt-2.5 pt-2.5 border-t border-rose-500/20 space-y-2">
                        <p className="text-[11.5px] leading-relaxed text-rose-600 dark:text-rose-400">
                          解除后对方将立即失去查看你所有照片的权限。
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmUnfriendId(null)}
                            className="whitespace-nowrap rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-3 py-1.5 text-[12px] text-ink-700 dark:text-ink-300"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={respondingId === friend.friendId}
                            onClick={() =>
                              handleUnfriend(friend.friendId, friend.displayName)
                            }
                            className="whitespace-nowrap rounded-full bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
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
