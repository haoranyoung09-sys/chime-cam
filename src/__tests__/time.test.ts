import { describe, expect, it } from 'vitest';
import {
  computeCooldownFromLastPost,
  formatCooldownLabel,
  formatMinuteSecondCountdown,
  formatRelativeTime,
  ROLLING_COOLDOWN_MS,
} from '../lib/time';

describe('Rolling 60-minute cooldown & time formatting', () => {
  const baseNow = Date.parse('2026-12-22T12:00:00.000Z');

  it('allows upload when no post exists or timestamp is invalid', () => {
    expect(computeCooldownFromLastPost(null, baseNow).canUpload).toBe(true);
    expect(computeCooldownFromLastPost('not-a-date', baseNow).canUpload).toBe(true);
  });

  it('enforces exact rolling 60-minute boundary', () => {
    const justNow = new Date(baseNow).toISOString();
    const cd0 = computeCooldownFromLastPost(justNow, baseNow);
    expect(cd0.canUpload).toBe(false);
    expect(cd0.remainingSeconds).toBe(3600);

    const fiftyNineMin59SecAgo = new Date(baseNow - (ROLLING_COOLDOWN_MS - 1000)).toISOString();
    const cd1 = computeCooldownFromLastPost(fiftyNineMin59SecAgo, baseNow);
    expect(cd1.canUpload).toBe(false);
    expect(cd1.remainingSeconds).toBe(1);

    const exact60MinAgo = new Date(baseNow - ROLLING_COOLDOWN_MS).toISOString();
    const cd2 = computeCooldownFromLastPost(exact60MinAgo, baseNow);
    expect(cd2.canUpload).toBe(true);
    expect(cd2.remainingSeconds).toBe(0);
  });

  it('formats Chinese cooldown & relative time labels cleanly', () => {
    expect(formatCooldownLabel(42 * 60)).toBe('距离下次可上传还有 42 分钟');
    expect(formatCooldownLabel(45)).toBe('距离下次可上传还有 45 秒');
    expect(formatCooldownLabel(0)).toContain('现在可以拍摄');

    expect(formatRelativeTime(new Date(baseNow - 10_000).toISOString(), baseNow)).toBe('刚刚');
    expect(formatRelativeTime(new Date(baseNow - 5 * 60_000).toISOString(), baseNow)).toBe('5 分钟前');
    expect(formatRelativeTime(new Date(baseNow - 3 * 3600_000).toISOString(), baseNow)).toBe('3 小时前');
  });

  it('formats 10-minute dynamic code MM:SS countdown accurately', () => {
    const inNineMin = new Date(baseNow + 9 * 60_000 + 5_000).toISOString();
    expect(formatMinuteSecondCountdown(inNineMin, baseNow)).toEqual({
      expired: false,
      text: '09:05',
    });

    const past = new Date(baseNow - 1000).toISOString();
    expect(formatMinuteSecondCountdown(past, baseNow)).toEqual({
      expired: true,
      text: '00:00',
    });
  });
});
