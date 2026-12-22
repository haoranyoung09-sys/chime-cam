export const ROLLING_COOLDOWN_MS = 60 * 60 * 1000; // 60 minutes

export interface CooldownStatus {
  canUpload: boolean;
  lastPostAt: string | null;
  nextAllowedAt: string | null;
  remainingSeconds: number;
}

export function computeCooldownFromLastPost(
  lastPostIso: string | null,
  nowMs: number = Date.now(),
): CooldownStatus {
  if (!lastPostIso) {
    return {
      canUpload: true,
      lastPostAt: null,
      nextAllowedAt: null,
      remainingSeconds: 0,
    };
  }

  const lastMs = Date.parse(lastPostIso);
  if (Number.isNaN(lastMs)) {
    return {
      canUpload: true,
      lastPostAt: null,
      nextAllowedAt: null,
      remainingSeconds: 0,
    };
  }

  const nextMs = lastMs + ROLLING_COOLDOWN_MS;
  const diffMs = nextMs - nowMs;

  if (diffMs <= 0) {
    return {
      canUpload: true,
      lastPostAt: lastPostIso,
      nextAllowedAt: null,
      remainingSeconds: 0,
    };
  }

  return {
    canUpload: false,
    lastPostAt: lastPostIso,
    nextAllowedAt: new Date(nextMs).toISOString(),
    remainingSeconds: Math.ceil(diffMs / 1000),
  };
}

export function formatCooldownLabel(remainingSeconds: number): string {
  if (remainingSeconds <= 0) {
    return '现在可以拍摄这一小时的照片';
  }
  if (remainingSeconds < 60) {
    return `距离下次可上传还有 ${remainingSeconds} 秒`;
  }
  const minutes = Math.ceil(remainingSeconds / 60);
  return `距离下次可上传还有 ${minutes} 分钟`;
}

export function formatRelativeTime(
  isoString: string,
  nowMs: number = Date.now(),
): string {
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return '';

  const diffSec = Math.floor((nowMs - ts) / 1000);
  if (diffSec < 30) return '刚刚';
  if (diffSec < 60) return `${diffSec} 秒前`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;

  const date = new Date(ts);
  const nowDate = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;

  const yesterday = new Date(nowDate);
  yesterday.setDate(nowDate.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return `昨天 ${hhmm}`;
  }

  if (date.getFullYear() === nowDate.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${hhmm}`;
  }

  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

export function formatMinuteSecondCountdown(
  expiresAtIso: string,
  nowMs: number = Date.now(),
): { expired: boolean; text: string } {
  const expMs = Date.parse(expiresAtIso);
  if (Number.isNaN(expMs)) return { expired: true, text: '00:00' };
  const remainingSec = Math.max(0, Math.ceil((expMs - nowMs) / 1000));
  if (remainingSec <= 0) return { expired: true, text: '00:00' };
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  return { expired: false, text: `${mm}:${ss}` };
}
