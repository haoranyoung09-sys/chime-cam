import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseBackend } from '../lib/backend/supabaseBackend';
import type { UploadPhotoInput } from '../lib/backend/types';

function makeUploadInput(): UploadPhotoInput {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  return {
    bytes,
    blob: new Blob([bytes], { type: 'image/jpeg' }),
    format: 'jpeg',
    mime: 'image/jpeg',
    sha256: 'a'.repeat(64),
    sizeBytes: bytes.length,
    caption: '日落晚霞',
  };
}

describe('SupabaseBackend integration contracts', () => {
  it('rolls back uploaded storage object and maps COOLDOWN_ACTIVE error on failed post insert', async () => {
    const removeMock = vi.fn().mockResolvedValue({ data: [], error: null });
    const uploadMock = vi.fn().mockResolvedValue({ data: { path: 'u1/x.jpg' }, error: null });

    const mockClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1', email: 'a@b.com' } }, error: null }),
      },
      rpc: vi.fn().mockResolvedValue({
        data: [{ can_upload: true, last_post_at: null, next_allowed_at: null, remaining_seconds: 0 }],
        error: null,
      }),
      storage: {
        from: vi.fn().mockReturnValue({
          upload: uploadMock,
          remove: removeMock,
        }),
      },
      from: vi.fn().mockReturnValue({
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: null,
              error: { message: 'COOLDOWN_ACTIVE:2500' },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const api = new SupabaseBackend(mockClient);
    await expect(api.uploadPhoto(makeUploadInput())).rejects.toThrow(/42 分钟/);

    expect(uploadMock).toHaveBeenCalledTimes(1);
    const uploadedPath = uploadMock.mock.calls[0][0] as string;
    expect(uploadedPath.startsWith('u1/')).toBe(true);
    expect(removeMock).toHaveBeenCalledWith([uploadedPath]);
  });

  it('cancels outgoing friend requests via cancel_friend_request RPC and maps null other_user_id', async () => {
    const rpcMock = vi.fn().mockImplementation((fn: string) => {
      if (fn === 'cancel_friend_request') {
        return Promise.resolve({ data: null, error: null });
      }
      if (fn === 'get_friend_requests') {
        return Promise.resolve({
          data: [
            {
              id: 'req-out-1',
              direction: 'outgoing',
              other_user_id: null,
              other_display_name: 's***@example.com',
              created_at: '2026-12-22T01:00:00Z',
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const mockClient = { rpc: rpcMock } as unknown as SupabaseClient;
    const api = new SupabaseBackend(mockClient);

    const reqs = await api.getFriendRequests();
    expect(reqs).toEqual([
      {
        id: 'req-out-1',
        direction: 'outgoing',
        otherUserId: null,
        otherDisplayName: 's***@example.com',
        createdAt: '2026-12-22T01:00:00Z',
      },
    ]);

    await api.cancelOutgoingRequest('req-out-1');
    expect(rpcMock).toHaveBeenCalledWith('cancel_friend_request', { p_request_id: 'req-out-1' });
  });

  it('ignores in-flight realtime INSERT signed-URL resolution after unsubscribe and forwards SIGNED_OUT', async () => {
    let insertHandler: ((payload: unknown) => Promise<void>) | undefined;
    let resolveSigned!: (value: { data: { signedUrl: string }; error: null }) => void;
    const signedPromise = new Promise<{ data: { signedUrl: string }; error: null }>((res) => {
      resolveSigned = res;
    });

    let authCb: ((event: string) => void) | undefined;
    const authUnsub = vi.fn();

    const channelObj = {
      on: vi.fn().mockImplementation((_type: string, filter: { event: string; table: string }, cb: (p: unknown) => Promise<void>) => {
        if (filter.table === 'posts' && filter.event === 'INSERT') {
          insertHandler = cb;
        }
        return channelObj;
      }),
      subscribe: vi.fn().mockReturnThis(),
    };

    const removeChannel = vi.fn();
    const mockClient = {
      channel: vi.fn().mockReturnValue(channelObj),
      removeChannel,
      storage: {
        from: vi.fn().mockReturnValue({
          createSignedUrl: vi.fn().mockReturnValue(signedPromise),
        }),
      },
      auth: {
        onAuthStateChange: vi.fn().mockImplementation((cb: (event: string) => void) => {
          authCb = cb;
          return { data: { subscription: { unsubscribe: authUnsub } } };
        }),
      },
    } as unknown as SupabaseClient;

    const api = new SupabaseBackend(mockClient);
    const onPostInserted = vi.fn();
    const unsubRealtime = api.subscribeRealtime('u1', {
      onPostInserted,
      onPostDeleted: vi.fn(),
      onSocialChanged: vi.fn(),
    });

    // Trigger INSERT while signed URL request is pending, then unsubscribe before it resolves
    const pendingTask = insertHandler!({
      new: {
        id: 'p1',
        user_id: 'u2',
        user_name: '林夏',
        storage_path: 'u2/p1.jpg',
        caption: '',
        sha256: 'b'.repeat(64),
        size_bytes: 1000,
        mime_type: 'image/jpeg',
        created_at: '2026-12-22T02:00:00Z',
      },
    });
    unsubRealtime();
    resolveSigned({ data: { signedUrl: 'https://signed.example/p1.jpg' }, error: null });
    await pendingTask;

    expect(onPostInserted).not.toHaveBeenCalled();
    expect(removeChannel).toHaveBeenCalledWith(channelObj);

    const onSignedOut = vi.fn();
    const unsubAuth = api.subscribeAuthState(onSignedOut);
    authCb!('TOKEN_REFRESHED');
    expect(onSignedOut).not.toHaveBeenCalled();
    authCb!('SIGNED_OUT');
    expect(onSignedOut).toHaveBeenCalledTimes(1);
    unsubAuth();
    expect(authUnsub).toHaveBeenCalledTimes(1);
  });

  it('supabase_schema.sql enforces friend-only SELECT RLS on post_comments (hides non-friend comments)', () => {
    const sql = readFileSync(resolve(process.cwd(), 'supabase_schema.sql'), 'utf8');
    const match = sql.match(
      /create policy "post_comments_select_viewable"[\s\S]*?using\s*\(([\s\S]*?)\);/,
    );
    expect(match).not.toBeNull();
    const usingClause = match![1];
    expect(usingClause).toContain('private.can_me_view_post(post_id)');
    expect(usingClause).toContain('auth.uid() = user_id');
    expect(usingClause).toContain('private.is_friend_of_me(user_id)');
  });
});
