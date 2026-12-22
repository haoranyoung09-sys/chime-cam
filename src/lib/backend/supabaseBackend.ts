import type { SupabaseClient } from '@supabase/supabase-js';
import type { CooldownStatus } from '../time';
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

const SIGNED_URL_TTL_SECONDS = 300; // 5-minute short-lived signed URLs

interface DbCommentRow {
  id: string;
  post_id: string;
  user_id: string;
  user_name: string;
  body: string;
  created_at: string;
  profiles?: { display_name: string } | { display_name: string }[] | null;
}

interface DbPostRow {
  id: string;
  user_id: string;
  user_name: string;
  storage_path: string;
  caption: string;
  sha256: string;
  size_bytes: number;
  mime_type: string;
  created_at: string;
  profiles?: { display_name: string } | { display_name: string }[] | null;
  post_comments?: DbCommentRow[] | null;
}

function extractDisplayName(row: {
  user_name: string;
  profiles?: { display_name: string } | { display_name: string }[] | null;
}): string {
  if (Array.isArray(row.profiles) && row.profiles[0]?.display_name) {
    return row.profiles[0].display_name;
  }
  if (row.profiles && !Array.isArray(row.profiles) && row.profiles.display_name) {
    return row.profiles.display_name;
  }
  return row.user_name;
}

function mapCommentRow(row: DbCommentRow): PostComment {
  return {
    id: row.id,
    postId: row.post_id,
    userId: row.user_id,
    userName: extractDisplayName(row),
    body: row.body,
    createdAt: row.created_at,
  };
}

function parsePostInsertError(message: string): Error {
  const cooldownMatch = message.match(/COOLDOWN_ACTIVE:(\d+)/);
  if (cooldownMatch) {
    const secs = Number(cooldownMatch[1]);
    const mins = Math.max(1, Math.ceil(secs / 60));
    return new Error(`每 60 分钟仅可上传 1 张照片，距离下次可上传还有 ${mins} 分钟（可删除当前照片重拍）`);
  }
  return new Error(message || '发布照片失败，请检查网络后重试');
}

function extensionForFormat(format: UploadPhotoInput['format']): string {
  switch (format) {
    case 'jpeg':
      return 'jpg';
    case 'png':
      return 'png';
    case 'webp':
      return 'webp';
  }
}

export class SupabaseBackend implements BackendAdapter {
  readonly mode = 'supabase' as const;
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async getCurrentUser(): Promise<UserProfile | null> {
    const {
      data: { user },
      error,
    } = await this.client.auth.getUser();
    if (error || !user) {
      return null;
    }

    const { data: profile, error: profileErr } = await this.client
      .from('profiles')
      .select('id, display_name, nickname_set')
      .eq('id', user.id)
      .maybeSingle();

    if (profileErr) {
      throw new Error(`加载个人资料失败：${profileErr.message}`);
    }

    if (!profile) {
      return {
        id: user.id,
        displayName: '新朋友',
        nicknameSet: false,
        email: user.email ?? undefined,
      };
    }

    return {
      id: profile.id,
      displayName: profile.display_name,
      nicknameSet: Boolean(profile.nickname_set),
      email: user.email ?? undefined,
    };
  }

  async sendEmailOtp(
    email: string,
  ): Promise<{ ok: boolean; message: string }> {
    const normalized = email.trim().toLowerCase();
    const { error } = await this.client.auth.signInWithOtp({
      email: normalized,
      options: {
        shouldCreateUser: true,
      },
    });
    if (error) {
      return { ok: false, message: error.message };
    }
    return {
      ok: true,
      message: '6 位数字验证码已发送至你的邮箱，请在应用内直接输入',
    };
  }

  async verifyEmailOtp(email: string, token: string): Promise<UserProfile> {
    const normalizedEmail = email.trim().toLowerCase();
    const cleanToken = token.replace(/\D/g, '').slice(0, 6);
    const { error } = await this.client.auth.verifyOtp({
      email: normalizedEmail,
      token: cleanToken,
      type: 'email',
    });
    if (error) {
      throw new Error(error.message || '验证码无效或已过期，请重试');
    }

    const profile = await this.getCurrentUser();
    if (!profile) {
      throw new Error('登录状态初始化失败，请重新验证');
    }
    return profile;
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut();
  }

  async updateNickname(displayName: string): Promise<UserProfile> {
    const clean = displayName.trim();
    const { data, error } = await this.client.rpc('update_my_nickname', {
      p_display_name: clean,
    });
    if (error || !data) {
      throw new Error(error?.message || '更新昵称失败');
    }

    const {
      data: { user },
    } = await this.client.auth.getUser();

    return {
      id: data.id,
      displayName: data.display_name,
      nicknameSet: Boolean(data.nickname_set),
      email: user?.email ?? undefined,
    };
  }

  async fetchFeed(limit = 50): Promise<PostItem[]> {
    const { data, error } = await this.client
      .from('posts')
      .select(
        'id, user_id, user_name, storage_path, caption, sha256, size_bytes, mime_type, created_at, profiles(display_name), post_comments(id, post_id, user_id, user_name, body, created_at, profiles(display_name))',
      )
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw new Error(`拉取照片流失败：${error.message}`);
    }

    const rows = (data ?? []) as unknown as DbPostRow[];
    if (rows.length === 0) return [];

    const paths = rows.map((r) => r.storage_path);
    const { data: signedList, error: signErr } = await this.client.storage
      .from('photos')
      .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);

    if (signErr) {
      throw new Error(`生成私密照片访问链接失败：${signErr.message}`);
    }

    const signedMap = new Map<string, string>();
    for (const item of signedList ?? []) {
      if (item.path && item.signedUrl) {
        signedMap.set(item.path, item.signedUrl);
      }
    }

    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      userName: extractDisplayName(row),
      storagePath: row.storage_path,
      imageUrl: signedMap.get(row.storage_path) ?? '',
      caption: row.caption ?? '',
      sha256: row.sha256,
      sizeBytes: row.size_bytes,
      mimeType: row.mime_type,
      createdAt: row.created_at,
      comments: (row.post_comments ?? [])
        .map(mapCommentRow)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
    }));
  }

  async getCooldown(): Promise<CooldownStatus> {
    const { data, error } = await this.client.rpc('get_upload_cooldown');
    if (error) {
      throw new Error(`获取上传冷却时间失败：${error.message}`);
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      return {
        canUpload: true,
        lastPostAt: null,
        nextAllowedAt: null,
        remainingSeconds: 0,
      };
    }
    return {
      canUpload: Boolean(row.can_upload),
      lastPostAt: row.last_post_at ?? null,
      nextAllowedAt: row.next_allowed_at ?? null,
      remainingSeconds: Number(row.remaining_seconds ?? 0),
    };
  }

  async uploadPhoto(input: UploadPhotoInput): Promise<PostItem> {
    const {
      data: { user },
      error: authErr,
    } = await this.client.auth.getUser();
    if (authErr || !user) {
      throw new Error('请先登录后再上传照片');
    }

    const cooldown = await this.getCooldown();
    if (!cooldown.canUpload) {
      const mins = Math.max(1, Math.ceil(cooldown.remainingSeconds / 60));
      throw new Error(`距离下次可上传还有 ${mins} 分钟（可删除当前照片后重拍）`);
    }

    const fileId = crypto.randomUUID();
    const ext = extensionForFormat(input.format);
    const storagePath = `${user.id}/${fileId}.${ext}`;

    const { error: uploadErr } = await this.client.storage
      .from('photos')
      .upload(storagePath, input.blob, {
        contentType: input.mime,
        upsert: false,
        cacheControl: String(SIGNED_URL_TTL_SECONDS),
      });

    if (uploadErr) {
      throw new Error(`上传至私密存储失败：${uploadErr.message}`);
    }

    const { data: inserted, error: insertErr } = await this.client
      .from('posts')
      .insert({
        user_id: user.id,
        user_name: '', // Filled authoritatively from profiles by Postgres trigger
        storage_path: storagePath,
        caption: input.caption.trim().slice(0, 60),
        sha256: input.sha256,
        size_bytes: input.sizeBytes,
        mime_type: input.mime,
      })
      .select(
        'id, user_id, user_name, storage_path, caption, sha256, size_bytes, mime_type, created_at',
      )
      .single();

    if (insertErr || !inserted) {
      // Roll back uploaded storage object so no orphan photo remains
      await this.client.storage.from('photos').remove([storagePath]);
      throw parsePostInsertError(insertErr?.message ?? '');
    }

    const signedUrl = (await this.refreshSignedUrl(storagePath)) ?? '';

    return {
      id: inserted.id,
      userId: inserted.user_id,
      userName: inserted.user_name,
      storagePath: inserted.storage_path,
      imageUrl: signedUrl,
      caption: inserted.caption ?? '',
      sha256: inserted.sha256,
      sizeBytes: inserted.size_bytes,
      mimeType: inserted.mime_type,
      createdAt: inserted.created_at,
      isNew: true,
    };
  }

  async deletePost(postId: string, storagePath: string): Promise<void> {
    const { error } = await this.client
      .from('posts')
      .delete()
      .eq('id', postId);
    if (error) {
      throw new Error(`删除照片失败：${error.message}`);
    }
    // Best-effort removal from private Storage bucket
    await this.client.storage.from('photos').remove([storagePath]);
  }

  async refreshSignedUrl(storagePath: string): Promise<string | null> {
    const { data, error } = await this.client.storage
      .from('photos')
      .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) {
      return null;
    }
    return data.signedUrl;
  }

  async addComment(postId: string, body: string): Promise<PostComment> {
    const clean = body.trim();
    if (clean.length < 1 || clean.length > 200) {
      throw new Error('评论内容需在 1 ~ 200 字之间');
    }

    const { data, error } = await this.client
      .from('post_comments')
      .insert({
        post_id: postId,
        body: clean,
      })
      .select('id, post_id, user_id, user_name, body, created_at')
      .single();

    if (error || !data) {
      throw new Error(`发布评论失败：${error?.message ?? '未知错误'}`);
    }

    return mapCommentRow(data as unknown as DbCommentRow);
  }

  async deleteComment(commentId: string): Promise<void> {
    const { error } = await this.client
      .from('post_comments')
      .delete()
      .eq('id', commentId);
    if (error) {
      throw new Error(`删除评论失败：${error.message}`);
    }
  }

  async getFriends(): Promise<FriendItem[]> {
    const { data, error } = await this.client.rpc('get_my_friends');
    if (error) {
      throw new Error(`加载好友列表失败：${error.message}`);
    }
    return (data ?? []).map(
      (row: { friend_id: string; display_name: string; created_at: string }) => ({
        friendId: row.friend_id,
        displayName: row.display_name,
        createdAt: row.created_at,
      }),
    );
  }

  async getFriendRequests(): Promise<FriendRequestItem[]> {
    const { data, error } = await this.client.rpc('get_friend_requests');
    if (error) {
      throw new Error(`加载好友申请失败：${error.message}`);
    }
    return (data ?? []).map(
      (row: {
        id: string;
        direction: 'incoming' | 'outgoing';
        other_user_id: string | null;
        other_display_name: string;
        created_at: string;
      }) => ({
        id: row.id,
        direction: row.direction,
        otherUserId: row.other_user_id ?? null,
        otherDisplayName: row.other_display_name,
        createdAt: row.created_at,
      }),
    );
  }

  async getActiveInviteCode(): Promise<InviteCodeItem | null> {
    const { data, error } = await this.client
      .from('friend_invite_codes')
      .select('id, code, expires_at')
      .is('used_at', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: data.id,
      code: data.code,
      expiresAt: data.expires_at,
    };
  }

  async createInviteCode(): Promise<InviteCodeItem> {
    const { data, error } = await this.client.rpc('create_invite_code');
    if (error) {
      throw new Error(`生成动态码失败：${error.message}`);
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      throw new Error('未能生成动态码，请稍后重试');
    }
    return {
      id: row.id,
      code: row.code,
      expiresAt: row.expires_at,
    };
  }

  async revokeInviteCodes(): Promise<void> {
    const { error } = await this.client.rpc('revoke_invite_codes');
    if (error) {
      throw new Error(`作废动态码失败：${error.message}`);
    }
  }

  async redeemInviteCode(code: string): Promise<RpcActionResult> {
    const { data, error } = await this.client.rpc('redeem_invite_code', {
      p_code: code,
    });
    if (error) {
      return { ok: false, message: error.message || '兑换动态码失败' };
    }
    return {
      ok: Boolean(data?.ok),
      code: data?.code,
      message: String(data?.message ?? ''),
      friendName: data?.friendName,
    };
  }

  async requestFriendByEmail(email: string): Promise<RpcActionResult> {
    const { data, error } = await this.client.rpc('request_friend_by_email', {
      p_email: email,
    });
    if (error) {
      return { ok: false, message: error.message || '发送好友申请失败' };
    }
    return {
      ok: Boolean(data?.ok),
      code: data?.code,
      message: String(data?.message ?? ''),
    };
  }

  async respondFriendRequest(
    requestId: string,
    accept: boolean,
  ): Promise<RpcActionResult> {
    const { data, error } = await this.client.rpc('respond_friend_request', {
      p_request_id: requestId,
      p_accept: accept,
    });
    if (error) {
      return { ok: false, message: error.message || '处理好友申请失败' };
    }
    return {
      ok: Boolean(data?.ok),
      message: String(data?.message ?? ''),
    };
  }

  async cancelOutgoingRequest(requestId: string): Promise<void> {
    const { error } = await this.client.rpc('cancel_friend_request', {
      p_request_id: requestId,
    });
    if (error) {
      throw new Error(`撤回申请失败：${error.message}`);
    }
  }

  async unfriendUser(friendId: string): Promise<void> {
    const { error } = await this.client.rpc('unfriend_user', {
      p_friend_id: friendId,
    });
    if (error) {
      throw new Error(`解除好友失败：${error.message}`);
    }
  }

  subscribeRealtime(userId: string, callbacks: RealtimeCallbacks): () => void {
    let active = true;
    const channel = this.client
      .channel(`chimecam-live-${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'posts' },
        async (payload) => {
          const row = payload.new as DbPostRow | undefined;
          if (!active || !row?.id || !row.storage_path) return;
          const signedUrl = (await this.refreshSignedUrl(row.storage_path)) ?? '';
          if (!active) return;
          callbacks.onPostInserted({
            id: row.id,
            userId: row.user_id,
            userName: row.user_name,
            storagePath: row.storage_path,
            imageUrl: signedUrl,
            caption: row.caption ?? '',
            sha256: row.sha256,
            sizeBytes: row.size_bytes,
            mimeType: row.mime_type,
            createdAt: row.created_at,
            isNew: true,
          });
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'posts' },
        (payload) => {
          if (!active) return;
          const oldRow = payload.old as { id?: string } | undefined;
          if (oldRow?.id) {
            callbacks.onPostDeleted(oldRow.id);
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'post_comments' },
        (payload) => {
          if (!active || !callbacks.onCommentInserted) return;
          const row = payload.new as DbCommentRow | undefined;
          if (row?.id && row.post_id) {
            callbacks.onCommentInserted(mapCommentRow(row));
          }
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'post_comments' },
        (payload) => {
          if (!active || !callbacks.onCommentDeleted) return;
          const oldRow = payload.old as { id?: string; post_id?: string } | undefined;
          if (oldRow?.id) {
            callbacks.onCommentDeleted(oldRow.id, oldRow.post_id);
          }
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friendships' },
        () => {
          if (active) callbacks.onSocialChanged();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests' },
        () => {
          if (active) callbacks.onSocialChanged();
        },
      )
      .subscribe();

    return () => {
      active = false;
      void this.client.removeChannel(channel);
    };
  }

  subscribeAuthState(onSignedOut: () => void): () => void {
    const {
      data: { subscription },
    } = this.client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        onSignedOut();
      }
    });
    return () => {
      subscription.unsubscribe();
    };
  }
}
