import { describe, expect, it, vi } from 'vitest';
import { DemoBackend } from '../lib/backend/demoBackend';
import type { UploadPhotoInput } from '../lib/backend/types';

function makeDummyUpload(caption = '测试此刻'): UploadPhotoInput {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  return {
    bytes,
    blob: new Blob([bytes], { type: 'image/jpeg' }),
    format: 'jpeg',
    mime: 'image/jpeg',
    sha256: 'a'.repeat(64),
    sizeBytes: bytes.length,
    caption,
  };
}

describe('DemoBackend full product & security flows', () => {
  it('enforces 6-digit OTP auth, nickname onboarding, and nickname post sync', async () => {
    const api = new DemoBackend({ persist: false });
    expect(await api.getCurrentUser()).toBeNull();

    const invalid = await api.sendEmailOtp('not-an-email');
    expect(invalid.ok).toBe(false);

    const sent = await api.sendEmailOtp('alice@example.com');
    expect(sent.ok).toBe(true);
    expect(sent.demoOtpHint).toMatch(/^\d{6}$/);

    await expect(api.verifyEmailOtp('alice@example.com', '000000')).rejects.toThrow();

    const user = await api.verifyEmailOtp('alice@example.com', sent.demoOtpHint!);
    expect(user.nicknameSet).toBe(false);

    const updated = await api.updateNickname('小爱');
    expect(updated.displayName).toBe('小爱');
    expect(updated.nicknameSet).toBe(true);
  });

  it('enforces 60-minute rolling cooldown and resets immediately when own photo is deleted', async () => {
    const api = new DemoBackend({ persist: false });
    const sent = await api.sendEmailOtp('bob@example.com');
    await api.verifyEmailOtp('bob@example.com', sent.demoOtpHint!);
    await api.updateNickname('阿博');

    expect((await api.getCooldown()).canUpload).toBe(true);

    const firstPost = await api.uploadPhoto(makeDummyUpload('第一张'));
    expect(firstPost.userName).toBe('阿博');
    expect((await api.getCooldown()).canUpload).toBe(false);

    // Second upload within 60 minutes must be rejected
    await expect(api.uploadPhoto(makeDummyUpload('第二张'))).rejects.toThrow(/60 分钟/);

    // Deleting own photo resets cooldown so retake is allowed immediately
    await api.deletePost(firstPost.id, firstPost.storagePath);
    expect((await api.getCooldown()).canUpload).toBe(true);

    const retaken = await api.uploadPhoto(makeDummyUpload('重拍一张'));
    expect(retaken.caption).toBe('重拍一张');
  });

  it('enforces single-use dynamic codes, manual revocation, and immediate mutual friendship', async () => {
    const api = new DemoBackend({ persist: false });
    const sent = await api.sendEmailOtp('carol@example.com');
    await api.verifyEmailOtp('carol@example.com', sent.demoOtpHint!);
    await api.updateNickname('小卡');

    // Generate & revoke own code
    const code1 = await api.createInviteCode();
    expect(code1.code).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/);
    const ownRedeem = await api.redeemInviteCode(code1.code);
    expect(ownRedeem.ok).toBe(false);
    expect(ownRedeem.code).toBe('CANNOT_REDEEM_OWN');

    await api.revokeInviteCodes();
    expect(await api.getActiveInviteCode()).toBeNull();

    // Before redeeming CHM8DEMO, 陈桉's photo is NOT visible
    const feedBefore = await api.fetchFeed();
    expect(feedBefore.some((p) => p.userName === '陈桉')).toBe(false);

    // Redeem sample friend code -> immediate friendship & photo visibility
    const okRedeem = await api.redeemInviteCode('CHM8DEMO');
    expect(okRedeem.ok).toBe(true);
    expect(okRedeem.friendName).toBe('陈桉');

    const feedAfter = await api.fetchFeed();
    expect(feedAfter.some((p) => p.userName === '陈桉')).toBe(true);

    // Second redemption of the same code must fail (single-use)
    const replay = await api.redeemInviteCode('CHM8DEMO');
    expect(replay.ok).toBe(false);
    expect(replay.code).toBe('CODE_UNAVAILABLE');
  });

  it('handles anti-enumeration email requests, approval, unfriending revocation, and realtime push', async () => {
    const api = new DemoBackend({ persist: false });
    const sent = await api.sendEmailOtp('dave@example.com');
    const user = await api.verifyEmailOtp('dave@example.com', sent.demoOtpHint!);
    await api.updateNickname('大卫');

    // Self email rejected
    const selfReq = await api.requestFriendByEmail('dave@example.com');
    expect(selfReq.ok).toBe(false);
    expect(selfReq.code).toBe('CANNOT_ADD_SELF');

    // Unknown email vs existing registered email produce identical anti-enumeration response
    const unknownRes = await api.requestFriendByEmail('ghost-nobody@example.com');
    const realRes = await api.requestFriendByEmail('suye@chime.demo');
    expect(unknownRes).toEqual(realRes);
    expect(realRes.ok).toBe(true);
    expect(realRes.code).toBe('SUBMITTED');

    // Outgoing request list MUST NOT act as an enumeration or nickname oracle before acceptance:
    // both ghost & real email produce masked outgoing entries with otherUserId === null.
    const outgoingReqs = (await api.getFriendRequests()).filter((r) => r.direction === 'outgoing');
    expect(outgoingReqs).toHaveLength(2);
    expect(outgoingReqs.every((r) => r.otherUserId === null)).toBe(true);
    expect(outgoingReqs.some((r) => r.otherDisplayName === '苏叶')).toBe(false);
    expect(outgoingReqs.map((r) => r.otherDisplayName).sort()).toEqual([
      'g***@example.com',
      's***@chime.demo',
    ]);

    // Pending email request does NOT grant photo access yet
    expect((await api.fetchFeed()).some((p) => p.userName === '苏叶')).toBe(false);

    // Approve outgoing request -> only real registered target (苏叶) becomes friend; ghost remains pending
    const approvedCount = await api.demoApproveOutgoingRequests();
    expect(approvedCount).toBe(1);
    expect((await api.fetchFeed()).some((p) => p.userName === '苏叶')).toBe(true);

    // Canceling remaining ghost outgoing request removes it cleanly
    const ghostReq = (await api.getFriendRequests()).find((r) => r.direction === 'outgoing');
    expect(ghostReq?.otherDisplayName).toBe('g***@example.com');
    await api.cancelOutgoingRequest(ghostReq!.id);
    expect((await api.getFriendRequests()).filter((r) => r.direction === 'outgoing')).toHaveLength(0);

    // Accept incoming request from 阿禾
    const reqs = await api.getFriendRequests();
    const aheReq = reqs.find((r) => r.direction === 'incoming' && r.otherDisplayName === '阿禾');
    expect(aheReq).toBeDefined();
    const acceptRes = await api.respondFriendRequest(aheReq!.id, true);
    expect(acceptRes.ok).toBe(true);
    expect((await api.fetchFeed()).some((p) => p.userName === '阿禾')).toBe(true);

    // Unfriend 林夏 -> 林夏's photo is immediately revoked from feed
    expect((await api.fetchFeed()).some((p) => p.userName === '林夏')).toBe(true);
    await api.unfriendUser('demo-friend-linxia');
    expect((await api.fetchFeed()).some((p) => p.userName === '林夏')).toBe(false);

    // Realtime live push callback fires on new friend post
    const onPostInserted = vi.fn();
    const unsub = api.subscribeRealtime(user.id, {
      onPostInserted,
      onPostDeleted: vi.fn(),
      onSocialChanged: vi.fn(),
    });
    await api.demoSimulateFriendPost();
    expect(onPostInserted).toHaveBeenCalledTimes(1);
    unsub();
  });

  it('enforces email search rate limit after 8 attempts within 15 minutes', async () => {
    const api = new DemoBackend({ persist: false });
    const sent = await api.sendEmailOtp('rate@example.com');
    await api.verifyEmailOtp('rate@example.com', sent.demoOtpHint!);
    await api.updateNickname('限流测试');

    for (let i = 0; i < 8; i++) {
      const res = await api.requestFriendByEmail(`probe${i}@example.com`);
      expect(res.ok).toBe(true);
    }

    const ninth = await api.requestFriendByEmail('probe9@example.com');
    expect(ninth.ok).toBe(false);
    expect(ninth.code).toBe('RATE_LIMITED');
  });

  it('supports adding, deleting, nickname-syncing, and enforcing friend-only comments', async () => {
    const api = new DemoBackend({ persist: false });
    const sent = await api.sendEmailOtp('commenter@example.com');
    const user = await api.verifyEmailOtp('commenter@example.com', sent.demoOtpHint!);
    await api.updateNickname('小评');

    const onCommentInserted = vi.fn();
    const onCommentDeleted = vi.fn();
    const unsub = api.subscribeRealtime(user.id, {
      onPostInserted: vi.fn(),
      onPostDeleted: vi.fn(),
      onSocialChanged: vi.fn(),
      onCommentInserted,
      onCommentDeleted,
    });

    // Cannot comment on a non-friend's photo
    await expect(api.addComment('demo-post-chenan', '你好')).rejects.toThrow(/无权评论/);

    // Cannot submit empty comment
    await expect(api.addComment('demo-post-1', '   ')).rejects.toThrow(/1 ~ 200/);

    // Add comment on friend's photo -> realtime callback fires
    const added = await api.addComment('demo-post-1', '拍得真好看！');
    expect(added.userName).toBe('小评');
    expect(added.body).toBe('拍得真好看！');
    expect(onCommentInserted).toHaveBeenCalledWith(added);

    // Nickname change updates comment author name
    await api.updateNickname('新小评');
    const feed = await api.fetchFeed();
    const targetPost = feed.find((p) => p.id === 'demo-post-1');
    expect(targetPost?.comments?.some((c) => c.id === added.id && c.userName === '新小评')).toBe(true);

    // Cannot delete another friend's comment on someone else's photo
    await expect(api.deleteComment('demo-comment-1')).rejects.toThrow(/只能删除/);

    // Delete own comment -> realtime delete callback fires
    await api.deleteComment(added.id);
    expect(onCommentDeleted).toHaveBeenCalledWith(added.id, 'demo-post-1');

    // Deleting own post cascades its comments
    const ownPost = await api.uploadPhoto(makeDummyUpload('自拍'));
    await api.addComment(ownPost.id, '给自己留个言');
    await api.deletePost(ownPost.id, ownPost.storagePath);
    const afterDelete = await api.fetchFeed();
    expect(afterDelete.some((p) => p.id === ownPost.id)).toBe(false);

    unsub();
  });

  it('hides non-friend comments under a mutual friend photo until mutual friendship exists', async () => {
    const api = new DemoBackend({ persist: false });
    const sent = await api.sendEmailOtp('privacy@example.com');
    await api.verifyEmailOtp('privacy@example.com', sent.demoOtpHint!);
    await api.updateNickname('隐私检查');

    // 林夏 (friend) posted demo-post-1, which has comments from 周屿 (friend) and 陈桉 (NOT friend yet)
    const feedBefore = await api.fetchFeed();
    const linxiaPostBefore = feedBefore.find((p) => p.id === 'demo-post-1');
    expect(linxiaPostBefore).toBeDefined();
    expect(linxiaPostBefore?.comments?.some((c) => c.userId === 'demo-friend-zhouyu')).toBe(true);
    expect(linxiaPostBefore?.comments?.some((c) => c.userId === 'demo-friend-chenan')).toBe(false);

    // After becoming friends with 陈桉, 陈桉's comment under 林夏's photo becomes visible
    const redeem = await api.redeemInviteCode('CHM8DEMO');
    expect(redeem.ok).toBe(true);
    const feedAfterAdd = await api.fetchFeed();
    const linxiaPostAfterAdd = feedAfterAdd.find((p) => p.id === 'demo-post-1');
    expect(linxiaPostAfterAdd?.comments?.some((c) => c.userId === 'demo-friend-chenan')).toBe(true);

    // After unfriending 陈桉, 陈桉's comment under 林夏's photo is immediately hidden again
    await api.unfriendUser('demo-friend-chenan');
    const feedAfterUnfriend = await api.fetchFeed();
    const linxiaPostAfterUnfriend = feedAfterUnfriend.find((p) => p.id === 'demo-post-1');
    expect(linxiaPostAfterUnfriend?.comments?.some((c) => c.userId === 'demo-friend-chenan')).toBe(false);
    expect(linxiaPostAfterUnfriend?.comments?.some((c) => c.userId === 'demo-friend-zhouyu')).toBe(true);
  });
});
