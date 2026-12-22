import { computeCooldownFromLastPost, type CooldownStatus } from '../time';
import type {
  BackendAdapter,
  FriendItem,
  FriendRequestItem,
  InviteCodeItem,
  PostComment,
  PostItem,
  RealtimeCallbacks,
  RpcActionResult,
  UploadPhotoInput,
  UserProfile,
} from './types';

const STORAGE_KEY = 'chimecam_demo_state_v1';
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const TEN_MINUTES_MS = 10 * 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

interface DemoUserRecord {
  id: string;
  email: string;
  displayName: string;
  nicknameSet: boolean;
}

interface DemoStoredInvite {
  id: string;
  creatorId: string;
  code: string;
  expiresAt: string;
  usedBy: string | null;
  revokedAt: string | null;
}

interface DemoStoredRequest {
  id: string;
  requesterId: string;
  recipientId: string | null;
  targetEmailMask?: string;
  targetEmailKey?: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
}

function maskEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return '待确认邮箱';
  return `${clean[0]}***@${clean.slice(at + 1)}`;
}

interface DemoState {
  currentUserId: string | null;
  pendingOtp: {
    email: string;
    code: string;
    expiresAt: number;
    attempts: number;
  } | null;
  users: DemoUserRecord[];
  friendships: { userA: string; userB: string; createdAt: string }[];
  friendRequests: DemoStoredRequest[];
  inviteCodes: DemoStoredInvite[];
  posts: PostItem[];
  comments: PostComment[];
  emailSearchAttempts: number[];
  livePushIndex: number;
}

function makeWarmArtDataUrl(
  topColor: string,
  bottomColor: string,
  accentColor: string,
  title: string,
  subtitle: string,
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${topColor}"/>
        <stop offset="100%" stop-color="${bottomColor}"/>
      </linearGradient>
      <radialGradient id="glow" cx="70%" cy="28%" r="48%">
        <stop offset="0%" stop-color="${accentColor}" stop-opacity="0.52"/>
        <stop offset="100%" stop-color="${accentColor}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="960" height="720" fill="url(#bg)"/>
    <rect width="960" height="720" fill="url(#glow)"/>
    <circle cx="670" cy="210" r="108" fill="${accentColor}" fill-opacity="0.28"/>
    <path d="M0 540 Q240 430 490 510 T960 465 L960 720 L0 720 Z" fill="#1D1916" fill-opacity="0.16"/>
    <path d="M0 605 Q320 535 610 590 T960 560 L960 720 L0 720 Z" fill="#1D1916" fill-opacity="0.24"/>
    <text x="58" y="620" fill="#FAF7F2" fill-opacity="0.92" font-family="-apple-system,BlinkMacSystemFont,PingFang SC,sans-serif" font-size="34" font-weight="600">${title}</text>
    <text x="58" y="662" fill="#FAF7F2" fill-opacity="0.72" font-family="-apple-system,BlinkMacSystemFont,PingFang SC,sans-serif" font-size="20">${subtitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function createInitialState(nowMs: number = Date.now()): DemoState {
  const minsAgo = (m: number) => new Date(nowMs - m * 60_000).toISOString();

  return {
    currentUserId: null,
    pendingOtp: null,
    users: [
      { id: 'demo-friend-linxia', email: 'linxia@chime.demo', displayName: '林夏', nicknameSet: true },
      { id: 'demo-friend-zhouyu', email: 'zhouyu@chime.demo', displayName: '周屿', nicknameSet: true },
      { id: 'demo-friend-chenan', email: 'chenan@chime.demo', displayName: '陈桉', nicknameSet: true },
      { id: 'demo-friend-suye', email: 'suye@chime.demo', displayName: '苏叶', nicknameSet: true },
      { id: 'demo-friend-ahe', email: 'ahe@chime.demo', displayName: '阿禾', nicknameSet: true },
    ],
    friendships: [
      { userA: 'demo-self', userB: 'demo-friend-linxia', createdAt: minsAgo(480) },
      { userA: 'demo-self', userB: 'demo-friend-zhouyu', createdAt: minsAgo(360) },
    ],
    friendRequests: [
      {
        id: 'demo-req-ahe',
        requesterId: 'demo-friend-ahe',
        recipientId: 'demo-self',
        status: 'pending',
        createdAt: minsAgo(18),
      },
    ],
    inviteCodes: [
      {
        id: 'demo-code-chenan',
        creatorId: 'demo-friend-chenan',
        code: 'CHM8DEMO',
        expiresAt: new Date(nowMs + 24 * 60 * 60 * 1000).toISOString(),
        usedBy: null,
        revokedAt: null,
      },
    ],
    posts: [
      {
        id: 'demo-post-1',
        userId: 'demo-friend-linxia',
        userName: '林夏',
        storagePath: 'demo-friend-linxia/morning-coffee.jpg',
        imageUrl: makeWarmArtDataUrl('#D88C6A', '#6E473B', '#F7D8B6', '午后手冲与暖光', 'Demo 示例照片 · 仅好友可见'),
        caption: '楼下咖啡馆刚出炉的肉桂卷，阳光刚好落在杯沿',
        sha256: '4a7b2c9e10f8a4d2c7e3b6f1a904d2e8c1b5f7a3e6d9c0b2a4f8e1d7c3b5a901',
        sizeBytes: 186420,
        mimeType: 'image/jpeg',
        createdAt: minsAgo(7),
      },
      {
        id: 'demo-post-2',
        userId: 'demo-friend-zhouyu',
        userName: '周屿',
        storagePath: 'demo-friend-zhouyu/dusk-walk.jpg',
        imageUrl: makeWarmArtDataUrl('#3D5A6C', '#242936', '#E07A5F', '河岸微风散步', 'Demo 示例照片 · EXIF 已抹除'),
        caption: '下班沿着江边走了二十分钟，云层颜色超温柔',
        sha256: '9c1d4f6a82b5e7c3a1d9f0b4e2c6a8f3d1b7e9a5c2f4d8b0a6e3c7f1b9d2a405',
        sizeBytes: 214890,
        mimeType: 'image/jpeg',
        createdAt: minsAgo(34),
      },
      {
        id: 'demo-post-chenan',
        userId: 'demo-friend-chenan',
        userName: '陈桉',
        storagePath: 'demo-friend-chenan/studio.jpg',
        imageUrl: makeWarmArtDataUrl('#7D8F69', '#394632', '#F2E5C6', '阳台绿植一角', '通过动态码 CHM8DEMO 解锁可见'),
        caption: '龟背竹终于冒出新叶子啦',
        sha256: '1f2e3d4c5b6a79887766554433221100ffeeddccbbaa99887766554433221100',
        sizeBytes: 162300,
        mimeType: 'image/jpeg',
        createdAt: minsAgo(22),
      },
      {
        id: 'demo-post-ahe',
        userId: 'demo-friend-ahe',
        userName: '阿禾',
        storagePath: 'demo-friend-ahe/bookstore.jpg',
        imageUrl: makeWarmArtDataUrl('#9A6B5C', '#3E2D29', '#F4C98E', '旧书店木桌', '同意阿禾好友申请后即可实时看到'),
        caption: '淘到一本绝版胶片摄影集',
        sha256: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
        sizeBytes: 194120,
        mimeType: 'image/jpeg',
        createdAt: minsAgo(15),
      },
      {
        id: 'demo-post-suye',
        userId: 'demo-friend-suye',
        userName: '苏叶',
        storagePath: 'demo-friend-suye/late-tea.jpg',
        imageUrl: makeWarmArtDataUrl('#5E5343', '#231F1B', '#E5A971', '深夜乌龙茶', '邮箱好友苏叶同意申请后可见'),
        caption: '加班前泡一壶焙火乌龙续命',
        sha256: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
        sizeBytes: 171200,
        mimeType: 'image/jpeg',
        createdAt: minsAgo(29),
      },
    ],
    comments: [
      {
        id: 'demo-comment-1',
        postId: 'demo-post-1',
        userId: 'demo-friend-zhouyu',
        userName: '周屿',
        body: '这家肉桂卷看着好香，周末也去尝尝',
        createdAt: minsAgo(4),
      },
      {
        id: 'demo-comment-nonfriend',
        postId: 'demo-post-1',
        userId: 'demo-friend-chenan',
        userName: '陈桉',
        body: '下次顺路帮我也带一个！（仅好友可见）',
        createdAt: minsAgo(3),
      },
    ],
    emailSearchAttempts: [],
    livePushIndex: 0,
  };
}

function generateRandomCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

export class DemoBackend implements BackendAdapter {
  readonly mode = 'demo' as const;
  readonly demoSampleCode = 'CHM8DEMO';
  readonly demoSampleEmail = 'suye@chime.demo';

  private state: DemoState;
  private readonly persistToStorage: boolean;
  private listeners = new Set<RealtimeCallbacks>();

  constructor(options?: { persist?: boolean; nowMs?: number }) {
    this.persistToStorage =
      options?.persist ?? (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined');
    this.state = this.loadState(options?.nowMs);
  }

  private loadState(nowMs?: number): DemoState {
    if (this.persistToStorage) {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as DemoState;
          if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.posts)) {
            if (!Array.isArray(parsed.comments)) {
              parsed.comments = [];
            }
            // Keep unused sample invite code fresh across multi-day local demo revisits
            const sample = parsed.inviteCodes?.find((c) => c.id === 'demo-code-chenan');
            if (sample && !sample.usedBy && !sample.revokedAt && Date.parse(sample.expiresAt) <= Date.now()) {
              sample.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
            }
            return parsed;
          }
        }
      } catch {
        // Ignore corrupted demo localStorage and re-seed cleanly
      }
    }
    return createInitialState(nowMs);
  }

  private saveState(): void {
    if (!this.persistToStorage) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore quota exceeded in private browsing
    }
  }

  private getSelfUser(): DemoUserRecord {
    const user = this.state.users.find((u) => u.id === this.state.currentUserId);
    if (!user) {
      throw new Error('请先通过邮箱验证码登录');
    }
    return user;
  }

  private areFriends(a: string, b: string): boolean {
    return this.state.friendships.some(
      (f) => (f.userA === a && f.userB === b) || (f.userA === b && f.userB === a),
    );
  }

  private addFriendship(a: string, b: string): void {
    if (a === b || this.areFriends(a, b)) return;
    this.state.friendships.push({
      userA: a < b ? a : b,
      userB: a < b ? b : a,
      createdAt: new Date().toISOString(),
    });
  }

  private emitSocialChanged(): void {
    for (const cb of this.listeners) {
      cb.onSocialChanged();
    }
  }

  async getCurrentUser(): Promise<UserProfile | null> {
    if (!this.state.currentUserId) return null;
    const u = this.state.users.find((item) => item.id === this.state.currentUserId);
    if (!u) return null;
    return {
      id: u.id,
      displayName: u.displayName,
      nicknameSet: u.nicknameSet,
      email: u.email,
    };
  }

  async sendEmailOtp(
    email: string,
  ): Promise<{ ok: boolean; message: string; demoOtpHint?: string }> {
    const normalized = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) {
      return { ok: false, message: '请输入有效的邮箱地址' };
    }

    const code = generateSixDigitOtp();
    this.state.pendingOtp = {
      email: normalized,
      code,
      expiresAt: Date.now() + TEN_MINUTES_MS,
      attempts: 0,
    };
    this.saveState();

    return {
      ok: true,
      message: `本地演示模式：6 位验证码为 ${code}（10 分钟内有效）`,
      demoOtpHint: code,
    };
  }

  async verifyEmailOtp(email: string, token: string): Promise<UserProfile> {
    const normalized = email.trim().toLowerCase();
    const clean = token.replace(/\D/g, '').slice(0, 6);
    const pending = this.state.pendingOtp;

    if (!pending || pending.email !== normalized) {
      throw new Error('请先获取该邮箱的 6 位验证码');
    }
    if (Date.now() > pending.expiresAt) {
      this.state.pendingOtp = null;
      this.saveState();
      throw new Error('验证码已过期，请重新发送');
    }
    if (pending.attempts >= 5) {
      throw new Error('验证失败次数过多，请重新获取验证码');
    }
    if (pending.code !== clean) {
      pending.attempts += 1;
      this.saveState();
      throw new Error('6 位验证码不正确，请核对后重试');
    }

    this.state.pendingOtp = null;

    let self = this.state.users.find((u) => u.id === 'demo-self');
    if (!self) {
      self = {
        id: 'demo-self',
        email: normalized,
        displayName: '新朋友',
        nicknameSet: false,
      };
      this.state.users.push(self);
    } else {
      self.email = normalized;
    }

    this.state.currentUserId = self.id;
    this.saveState();

    return {
      id: self.id,
      displayName: self.displayName,
      nicknameSet: self.nicknameSet,
      email: self.email,
    };
  }

  async signOut(): Promise<void> {
    this.state.currentUserId = null;
    this.state.pendingOtp = null;
    this.saveState();
  }

  async updateNickname(displayName: string): Promise<UserProfile> {
    const self = this.getSelfUser();
    const clean = displayName.trim();
    if (clean.length < 1 || clean.length > 24) {
      throw new Error('昵称长度需在 1 ~ 24 个字符之间');
    }

    self.displayName = clean;
    self.nicknameSet = true;
    for (const post of this.state.posts) {
      if (post.userId === self.id) {
        post.userName = clean;
      }
    }
    for (const comment of this.state.comments) {
      if (comment.userId === self.id) {
        comment.userName = clean;
      }
    }
    this.saveState();

    return {
      id: self.id,
      displayName: self.displayName,
      nicknameSet: self.nicknameSet,
      email: self.email,
    };
  }

  async fetchFeed(limit = 50): Promise<PostItem[]> {
    const self = this.getSelfUser();
    return this.state.posts
      .filter((p) => p.userId === self.id || this.areFriends(self.id, p.userId))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit)
      .map((p) => ({
        ...p,
        comments: this.state.comments
          .filter(
            (c) =>
              c.postId === p.id &&
              (c.userId === self.id || this.areFriends(self.id, c.userId)),
          )
          .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
        isNew: false,
      }));
  }

  async getCooldown(nowMs: number = Date.now()): Promise<CooldownStatus> {
    const self = this.getSelfUser();
    const latestOwn = this.state.posts
      .filter((p) => p.userId === self.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    return computeCooldownFromLastPost(latestOwn?.createdAt ?? null, nowMs);
  }

  async uploadPhoto(input: UploadPhotoInput): Promise<PostItem> {
    const self = this.getSelfUser();
    const cooldown = await this.getCooldown();
    if (!cooldown.canUpload) {
      const mins = Math.max(1, Math.ceil(cooldown.remainingSeconds / 60));
      throw new Error(`每 60 分钟仅可上传 1 张照片，距离下次可上传还有 ${mins} 分钟（可删除当前照片后重拍）`);
    }

    const id = `demo-post-${crypto.randomUUID()}`;
    const ext = input.format === 'jpeg' ? 'jpg' : input.format;
    const storagePath = `${self.id}/${id}.${ext}`;
    const imageUrl = bytesToDataUrl(input.bytes, input.mime);

    const newPost: PostItem = {
      id,
      userId: self.id,
      userName: self.displayName,
      storagePath,
      imageUrl,
      caption: input.caption.trim().slice(0, 60),
      sha256: input.sha256,
      sizeBytes: input.sizeBytes,
      mimeType: input.mime,
      createdAt: new Date().toISOString(),
      isNew: true,
    };

    this.state.posts.unshift(newPost);
    this.saveState();
    return newPost;
  }

  async deletePost(postId: string, _storagePath: string): Promise<void> {
    const self = this.getSelfUser();
    const before = this.state.posts.length;
    this.state.posts = this.state.posts.filter(
      (p) => !(p.id === postId && p.userId === self.id),
    );
    if (this.state.posts.length === before) {
      throw new Error('只能删除自己发布的照片');
    }
    this.state.comments = this.state.comments.filter((c) => c.postId !== postId);
    this.saveState();
    for (const cb of this.listeners) {
      cb.onPostDeleted(postId);
    }
  }

  async refreshSignedUrl(storagePath: string): Promise<string | null> {
    const found = this.state.posts.find((p) => p.storagePath === storagePath);
    return found?.imageUrl ?? null;
  }

  async addComment(postId: string, body: string): Promise<PostComment> {
    const self = this.getSelfUser();
    const clean = body.trim();
    if (clean.length < 1 || clean.length > 200) {
      throw new Error('评论内容需在 1 ~ 200 字之间');
    }
    const post = this.state.posts.find((p) => p.id === postId);
    if (!post || (post.userId !== self.id && !this.areFriends(self.id, post.userId))) {
      throw new Error('照片不存在或无权评论');
    }

    const comment: PostComment = {
      id: `demo-comment-${crypto.randomUUID()}`,
      postId,
      userId: self.id,
      userName: self.displayName,
      body: clean,
      createdAt: new Date().toISOString(),
    };
    this.state.comments.push(comment);
    this.saveState();
    for (const cb of this.listeners) {
      cb.onCommentInserted?.(comment);
    }
    return comment;
  }

  async deleteComment(commentId: string): Promise<void> {
    const self = this.getSelfUser();
    const comment = this.state.comments.find((c) => c.id === commentId);
    if (!comment) return;
    const post = this.state.posts.find((p) => p.id === comment.postId);
    if (comment.userId !== self.id && post?.userId !== self.id) {
      throw new Error('只能删除自己的评论或自己照片下的评论');
    }
    this.state.comments = this.state.comments.filter((c) => c.id !== commentId);
    this.saveState();
    for (const cb of this.listeners) {
      cb.onCommentDeleted?.(commentId, comment.postId);
    }
  }

  async getFriends(): Promise<FriendItem[]> {
    const self = this.getSelfUser();
    const items: FriendItem[] = [];
    for (const f of this.state.friendships) {
      if (f.userA !== self.id && f.userB !== self.id) continue;
      const otherId = f.userA === self.id ? f.userB : f.userA;
      const other = this.state.users.find((u) => u.id === otherId);
      if (other) {
        items.push({
          friendId: other.id,
          displayName: other.displayName,
          createdAt: f.createdAt,
        });
      }
    }
    return items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async getFriendRequests(): Promise<FriendRequestItem[]> {
    const self = this.getSelfUser();
    const items: FriendRequestItem[] = [];
    for (const r of this.state.friendRequests) {
      if (r.status !== 'pending') continue;
      if (r.recipientId === self.id) {
        const other = this.state.users.find((u) => u.id === r.requesterId);
        if (other) {
          items.push({
            id: r.id,
            direction: 'incoming',
            otherUserId: other.id,
            otherDisplayName: other.displayName,
            createdAt: r.createdAt,
          });
        }
      } else if (r.requesterId === self.id) {
        // Mirror production anti-enumeration: never reveal recipient userId or profile nickname before acceptance
        items.push({
          id: r.id,
          direction: 'outgoing',
          otherUserId: null,
          otherDisplayName: r.targetEmailMask || '待确认好友',
          createdAt: r.createdAt,
        });
      }
    }
    return items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async getActiveInviteCode(): Promise<InviteCodeItem | null> {
    const self = this.getSelfUser();
    const now = Date.now();
    const active = this.state.inviteCodes
      .filter(
        (c) =>
          c.creatorId === self.id &&
          !c.usedBy &&
          !c.revokedAt &&
          Date.parse(c.expiresAt) > now,
      )
      .sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt))[0];

    if (!active) return null;
    return {
      id: active.id,
      code: active.code,
      expiresAt: active.expiresAt,
    };
  }

  async createInviteCode(): Promise<InviteCodeItem> {
    const self = this.getSelfUser();
    const nowIso = new Date().toISOString();
    for (const c of this.state.inviteCodes) {
      if (c.creatorId === self.id && !c.usedBy && !c.revokedAt) {
        c.revokedAt = nowIso;
      }
    }

    const item: DemoStoredInvite = {
      id: `demo-code-${crypto.randomUUID()}`,
      creatorId: self.id,
      code: generateRandomCode(),
      expiresAt: new Date(Date.now() + TEN_MINUTES_MS).toISOString(),
      usedBy: null,
      revokedAt: null,
    };
    this.state.inviteCodes.push(item);
    this.saveState();

    return {
      id: item.id,
      code: item.code,
      expiresAt: item.expiresAt,
    };
  }

  async revokeInviteCodes(): Promise<void> {
    const self = this.getSelfUser();
    const nowIso = new Date().toISOString();
    for (const c of this.state.inviteCodes) {
      if (c.creatorId === self.id && !c.usedBy && !c.revokedAt) {
        c.revokedAt = nowIso;
      }
    }
    this.saveState();
  }

  async redeemInviteCode(code: string): Promise<RpcActionResult> {
    const self = this.getSelfUser();
    const norm = code.trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (norm.length !== 8) {
      return { ok: false, code: 'INVALID_CODE', message: '请输入有效的 8 位动态码' };
    }

    const found = this.state.inviteCodes.find((c) => c.code === norm);
    if (
      !found ||
      found.usedBy ||
      found.revokedAt ||
      Date.parse(found.expiresAt) <= Date.now()
    ) {
      return {
        ok: false,
        code: 'CODE_UNAVAILABLE',
        message: '动态码无效、已被使用或已过期',
      };
    }

    if (found.creatorId === self.id) {
      return {
        ok: false,
        code: 'CANNOT_REDEEM_OWN',
        message: '不能使用自己生成的动态码',
      };
    }

    if (this.areFriends(self.id, found.creatorId)) {
      return {
        ok: false,
        code: 'ALREADY_FRIENDS',
        message: '你们已经是好友了',
      };
    }

    // Atomic single-use consumption
    found.usedBy = self.id;
    this.addFriendship(self.id, found.creatorId);

    for (const req of this.state.friendRequests) {
      if (
        req.status === 'pending' &&
        ((req.requesterId === self.id && req.recipientId === found.creatorId) ||
          (req.requesterId === found.creatorId && req.recipientId === self.id))
      ) {
        req.status = 'accepted';
      }
    }

    const creator = this.state.users.find((u) => u.id === found.creatorId);
    this.saveState();
    this.emitSocialChanged();

    return {
      ok: true,
      friendName: creator?.displayName ?? '好友',
      message: `已与「${creator?.displayName ?? '好友'}」互加好友，照片流已同步解锁`,
    };
  }

  async requestFriendByEmail(email: string): Promise<RpcActionResult> {
    const self = this.getSelfUser();
    const normalized = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) {
      return { ok: false, code: 'INVALID_EMAIL', message: '请输入有效的邮箱地址' };
    }

    const now = Date.now();
    this.state.emailSearchAttempts = this.state.emailSearchAttempts.filter(
      (ts) => now - ts < FIFTEEN_MINUTES_MS,
    );
    if (this.state.emailSearchAttempts.length >= 8) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: '邮箱搜索频率过高，请 15 分钟后再试',
      };
    }
    this.state.emailSearchAttempts.push(now);

    if (normalized === self.email.toLowerCase()) {
      this.saveState();
      return {
        ok: false,
        code: 'CANNOT_ADD_SELF',
        message: '不能向自己的邮箱发送好友申请',
      };
    }

    const target = this.state.users.find(
      (u) => u.id !== self.id && u.email.toLowerCase() === normalized,
    );

    if (target && this.areFriends(self.id, target.id)) {
      this.saveState();
      return { ok: false, code: 'ALREADY_FRIENDS', message: '你们已经是好友了' };
    }

    if (target) {
      const incoming = this.state.friendRequests.find(
        (r) =>
          r.requesterId === target.id &&
          r.recipientId === self.id &&
          r.status === 'pending',
      );
      if (incoming) {
        this.saveState();
        return {
          ok: false,
          code: 'INCOMING_EXISTS',
          message: '对方已向你发送好友申请，请在下方收件箱中直接同意',
        };
      }
    }

    // Create an identical masked pending outgoing record whether or not the target email exists
    const existingOutgoing = this.state.friendRequests.find(
      (r) =>
        r.requesterId === self.id &&
        r.status === 'pending' &&
        ((target && r.recipientId === target.id) || r.targetEmailKey === normalized),
    );
    if (!existingOutgoing) {
      this.state.friendRequests.push({
        id: `demo-req-${crypto.randomUUID()}`,
        requesterId: self.id,
        recipientId: target?.id ?? null,
        targetEmailMask: maskEmail(normalized),
        targetEmailKey: normalized,
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
    }

    this.saveState();
    this.emitSocialChanged();

    return {
      ok: true,
      code: 'SUBMITTED',
      message: '若该邮箱已注册 ChimeCam，好友申请已发出，请等待对方同意',
    };
  }

  async respondFriendRequest(
    requestId: string,
    accept: boolean,
  ): Promise<RpcActionResult> {
    const self = this.getSelfUser();
    const req = this.state.friendRequests.find(
      (r) => r.id === requestId && r.recipientId === self.id && r.status === 'pending',
    );
    if (!req) {
      return { ok: false, code: 'NOT_FOUND', message: '好友申请不存在或已处理' };
    }

    req.status = accept ? 'accepted' : 'rejected';
    if (accept && req.recipientId) {
      this.addFriendship(req.requesterId, req.recipientId);
    }
    this.saveState();
    this.emitSocialChanged();

    return {
      ok: true,
      message: accept ? '已同意好友申请，照片流已同步更新' : '已拒绝该好友申请',
    };
  }

  async cancelOutgoingRequest(requestId: string): Promise<void> {
    const self = this.getSelfUser();
    this.state.friendRequests = this.state.friendRequests.filter(
      (r) => !(r.id === requestId && r.requesterId === self.id && r.status === 'pending'),
    );
    this.saveState();
    this.emitSocialChanged();
  }

  async unfriendUser(friendId: string): Promise<void> {
    const self = this.getSelfUser();
    this.state.friendships = this.state.friendships.filter(
      (f) =>
        !(
          (f.userA === self.id && f.userB === friendId) ||
          (f.userA === friendId && f.userB === self.id)
        ),
    );
    this.saveState();
    this.emitSocialChanged();
  }

  subscribeRealtime(_userId: string, callbacks: RealtimeCallbacks): () => void {
    this.listeners.add(callbacks);
    return () => {
      this.listeners.delete(callbacks);
    };
  }

  async demoSimulateFriendPost(): Promise<void> {
    const self = this.getSelfUser();
    const friends = await this.getFriends();
    if (friends.length === 0) {
      throw new Error('当前没有好友，请先通过动态码或收件箱添加好友');
    }

    const scenes = [
      {
        top: '#E07A5F',
        bottom: '#5C3D2E',
        accent: '#FFE5B4',
        title: '傍晚橘子海晚霞',
        caption: '刚抬头发现天空变成橘子汽水色，立刻拍给你们看',
      },
      {
        top: '#4F6D7A',
        bottom: '#1E2D36',
        accent: '#C0D6DF',
        title: '雨后街角路灯',
        caption: '雨刚停，柏油路倒影特别干净',
      },
      {
        top: '#8C6E58',
        bottom: '#2C241E',
        accent: '#F5D0A9',
        title: '深夜桌面一隅',
        caption: '这一小时的进度打卡，听着黑胶继续写代码',
      },
    ];

    const idx = this.state.livePushIndex % scenes.length;
    const friend = friends[this.state.livePushIndex % friends.length];
    const scene = scenes[idx];
    this.state.livePushIndex += 1;

    const post: PostItem = {
      id: `demo-live-${crypto.randomUUID()}`,
      userId: friend.friendId,
      userName: friend.displayName,
      storagePath: `${friend.friendId}/live-${Date.now()}.jpg`,
      imageUrl: makeWarmArtDataUrl(
        scene.top,
        scene.bottom,
        scene.accent,
        scene.title,
        `来自 ${friend.displayName} 的实时同步照片`,
      ),
      caption: scene.caption,
      sha256: 'c0ffee0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
      sizeBytes: 148200 + idx * 9120,
      mimeType: 'image/jpeg',
      createdAt: new Date().toISOString(),
      isNew: true,
    };

    this.state.posts.unshift(post);
    this.saveState();

    // Ensure self is still friends before delivering live event
    if (this.areFriends(self.id, friend.friendId)) {
      for (const cb of this.listeners) {
        cb.onPostInserted(post);
      }
    }
  }

  async demoApproveOutgoingRequests(): Promise<number> {
    const self = this.getSelfUser();
    let count = 0;
    for (const req of this.state.friendRequests) {
      if (req.requesterId === self.id && req.recipientId && req.status === 'pending') {
        req.status = 'accepted';
        this.addFriendship(req.requesterId, req.recipientId);
        count += 1;
      }
    }
    if (count > 0) {
      this.saveState();
      this.emitSocialChanged();
    }
    return count;
  }
}
