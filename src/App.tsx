import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  backend,
  type FriendItem,
  type FriendRequestItem,
  type PostItem,
  type UserProfile,
} from './lib/backend';
import { processPhotoForUpload, type ProcessedPhoto } from './lib/imagePipeline';
import { getPrivacyWasm } from './lib/privacyWasm';
import { extractInviteCodeFromText } from './lib/qr';
import { supabaseConfigError } from './lib/supabase';
import { computeCooldownFromLastPost, type CooldownStatus } from './lib/time';
import { AuthScreen } from './components/AuthScreen';
import { BrandMark } from './components/BrandMark';
import { DemoBanner } from './components/DemoBanner';
import { EmptyFeed, FeedError, FeedSkeleton } from './components/FeedSkeleton';
import { FriendsDrawer } from './components/FriendsDrawer';
import { Header } from './components/Header';
import { InstallBanner } from './components/InstallBanner';
import { LightboxModal } from './components/LightboxModal';
import { NicknameModal } from './components/NicknameModal';
import { PhotoCard } from './components/PhotoCard';
import { ShutterDock } from './components/ShutterDock';
import { ToastStack, type ToastMessage } from './components/Toast';
import { UploadPreviewModal } from './components/UploadPreviewModal';

const EMPTY_COOLDOWN: CooldownStatus = {
  canUpload: true,
  lastPostAt: null,
  nextAllowedAt: null,
  remainingSeconds: 0,
};

function readInitialInviteCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('invite') ?? params.get('code');
  if (!raw) return '';
  const code = extractInviteCodeFromText(raw);
  if (code.length === 8) {
    params.delete('invite');
    params.delete('code');
    const cleanSearch = params.toString();
    const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
    return code;
  }
  return '';
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);

  const [posts, setPosts] = useState<PostItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState<CooldownStatus>(EMPTY_COOLDOWN);

  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [requests, setRequests] = useState<FriendRequestItem[]>([]);
  const [socialLoaded, setSocialLoaded] = useState(false);

  const [showFriends, setShowFriends] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [pendingInviteCode, setPendingInviteCode] = useState<string>(() =>
    readInitialInviteCodeFromUrl(),
  );

  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<ProcessedPhoto | null>(null);
  const [uploading, setUploading] = useState(false);
  const [simulatingPush, setSimulatingPush] = useState(false);
  const [lightboxPost, setLightboxPost] = useState<PostItem | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const feedSeqRef = useRef(0);
  const socialSeqRef = useRef(0);
  const pendingPreviewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    pendingPreviewUrlRef.current = pendingPhoto?.previewUrl ?? null;
  }, [pendingPhoto]);

  useEffect(() => {
    return () => {
      if (pendingPreviewUrlRef.current) {
        URL.revokeObjectURL(pendingPreviewUrlRef.current);
      }
    };
  }, []);

  const notify = useCallback(
    (type: ToastMessage['type'], text: string) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-2), { id, type, text }]);
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        toastTimersRef.current.delete(id);
      }, 4200);
      toastTimersRef.current.set(id, timer);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const resetClientSession = useCallback(() => {
    feedSeqRef.current += 1;
    socialSeqRef.current += 1;
    setUser(null);
    setPosts([]);
    setFriends([]);
    setRequests([]);
    setSocialLoaded(false);
    setCooldown(EMPTY_COOLDOWN);
    setShowProfile(false);
    setShowFriends(false);
    setLightboxPost(null);
    setPendingPhoto((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  // Boot session + prewarm Rust/WASM privacy module + listen for external sign-out
  useEffect(() => {
    if (supabaseConfigError) {
      setBooting(false);
      return;
    }

    let mounted = true;
    void getPrivacyWasm().catch(() => {
      // Will surface cleanly when user selects a photo
    });

    backend
      .getCurrentUser()
      .then((profile) => {
        if (mounted) setUser(profile);
      })
      .catch((err) => {
        if (mounted) {
          notify('error', err instanceof Error ? err.message : '恢复登录状态失败');
        }
      })
      .finally(() => {
        if (mounted) setBooting(false);
      });

    const unsubAuth = backend.subscribeAuthState?.(() => {
      if (mounted) {
        resetClientSession();
      }
    });

    return () => {
      mounted = false;
      unsubAuth?.();
    };
  }, [notify, resetClientSession]);

  const loadFeedAndCooldown = useCallback(async () => {
    const seq = ++feedSeqRef.current;
    setFeedLoading(true);
    setFeedError(null);
    try {
      const [feedItems, cd] = await Promise.all([
        backend.fetchFeed(50),
        backend.getCooldown(),
      ]);
      if (seq !== feedSeqRef.current) return;
      setPosts(feedItems);
      setCooldown(cd);
      // Close lightbox if the currently previewed photo was deleted or its author was unfriended
      setLightboxPost((current) => {
        if (!current) return null;
        return feedItems.find((p) => p.id === current.id) ?? null;
      });
    } catch (err) {
      if (seq !== feedSeqRef.current) return;
      setFeedError(err instanceof Error ? err.message : '网络请求失败');
    } finally {
      if (seq === feedSeqRef.current) {
        setFeedLoading(false);
      }
    }
  }, []);

  const loadSocial = useCallback(async () => {
    const seq = ++socialSeqRef.current;
    try {
      const [friendList, reqList] = await Promise.all([
        backend.getFriends(),
        backend.getFriendRequests(),
      ]);
      if (seq !== socialSeqRef.current) return;
      setFriends(friendList);
      setRequests(reqList);
      setSocialLoaded(true);
    } catch (err) {
      if (seq !== socialSeqRef.current) return;
      notify('error', err instanceof Error ? err.message : '加载好友信息失败');
    }
  }, [notify]);

  const handleUrlRefreshed = useCallback((postId: string, freshUrl: string) => {
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, imageUrl: freshUrl } : p)),
    );
    setLightboxPost((prev) =>
      prev && prev.id === postId ? { ...prev, imageUrl: freshUrl } : prev,
    );
  }, []);

  const handleSocialMutated = useCallback(async () => {
    await Promise.all([loadSocial(), loadFeedAndCooldown()]);
  }, [loadSocial, loadFeedAndCooldown]);

  const userId = user?.id ?? null;
  const userNicknameSet = Boolean(user?.nicknameSet);

  // Defense-in-depth: strictly display comments authored by self or accepted friends only,
  // preventing non-friends' comments under a mutual friend's photo from ever appearing.
  const visibleCommentAuthorIds = useMemo(() => {
    const ids = new Set<string>();
    if (userId) ids.add(userId);
    for (const f of friends) {
      ids.add(f.friendId);
    }
    return ids;
  }, [userId, friends]);

  // Auto-open Friends drawer when arriving via ?invite=XXXXXXXX deep link
  useEffect(() => {
    if (userId && userNicknameSet && pendingInviteCode) {
      setShowFriends(true);
    }
  }, [userId, userNicknameSet, pendingInviteCode]);

  // Load initial feed & subscribe to Realtime once signed in with nickname
  useEffect(() => {
    if (!userId || !userNicknameSet) return;

    void loadFeedAndCooldown();
    void loadSocial();

    const unsubscribe = backend.subscribeRealtime(userId, {
      onPostInserted: (incomingPost) => {
        setPosts((prev) => {
          if (prev.some((p) => p.id === incomingPost.id)) {
            return prev;
          }
          return [incomingPost, ...prev].slice(0, 50);
        });
        if (incomingPost.userId !== userId) {
          notify('info', `${incomingPost.userName} 刚刚同步了一张新照片`);
        } else {
          void backend.getCooldown().then(setCooldown).catch(() => {});
        }
      },
      onPostDeleted: (deletedId) => {
        setPosts((prev) => prev.filter((p) => p.id !== deletedId));
        setLightboxPost((current) => (current?.id === deletedId ? null : current));
        void backend.getCooldown().then(setCooldown).catch(() => {});
      },
      onCommentInserted: (comment) => {
        setPosts((prev) =>
          prev.map((p) => {
            if (p.id !== comment.postId) return p;
            const existing = p.comments ?? [];
            if (existing.some((c) => c.id === comment.id)) return p;
            return { ...p, comments: [...existing, comment] };
          }),
        );
      },
      onCommentDeleted: (commentId, postId) => {
        setPosts((prev) =>
          prev.map((p) => {
            if (postId && p.id !== postId) return p;
            const existing = p.comments;
            if (!existing || !existing.some((c) => c.id === commentId)) return p;
            return { ...p, comments: existing.filter((c) => c.id !== commentId) };
          }),
        );
      },
      onSocialChanged: () => {
        void loadSocial();
        void loadFeedAndCooldown();
      },
    });

    return () => {
      unsubscribe();
    };
  }, [userId, userNicknameSet, loadFeedAndCooldown, loadSocial, notify]);

  // Keep relative timestamps fresh every 15s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Live 1-second ticker while 60-minute cooldown is active
  useEffect(() => {
    if (cooldown.canUpload || !cooldown.lastPostAt) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => {
        if (!prev.lastPostAt) return EMPTY_COOLDOWN;
        return computeCooldownFromLastPost(prev.lastPostAt, Date.now());
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown.canUpload, cooldown.lastPostAt]);

  const handleFileSelected = async (file: File) => {
    if (!cooldown.canUpload) {
      notify('info', '当前处于 60 分钟冷却期内，可删除本小时照片后重拍');
      return;
    }

    setProcessingPhoto(true);
    try {
      const processed = await processPhotoForUpload(file);
      setPendingPhoto((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return processed;
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : '图片处理失败');
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleCancelPreview = () => {
    if (pendingPhoto) {
      URL.revokeObjectURL(pendingPhoto.previewUrl);
      setPendingPhoto(null);
    }
  };

  const handleConfirmUpload = async (caption: string) => {
    if (!pendingPhoto) return;
    setUploading(true);
    try {
      const created = await backend.uploadPhoto({
        bytes: pendingPhoto.bytes,
        blob: pendingPhoto.blob,
        format: pendingPhoto.format,
        mime: pendingPhoto.mime,
        sha256: pendingPhoto.sha256,
        sizeBytes: pendingPhoto.finalSize,
        caption,
      });

      setPosts((prev) => {
        if (prev.some((p) => p.id === created.id)) return prev;
        return [created, ...prev].slice(0, 50);
      });

      const freshCooldown = await backend.getCooldown();
      setCooldown(freshCooldown);

      URL.revokeObjectURL(pendingPhoto.previewUrl);
      setPendingPhoto(null);
      notify('success', '照片已脱敏并实时同步给好友');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : '上传失败，请稍后重试');
    } finally {
      setUploading(false);
    }
  };

  const handleDeletePost = async (post: PostItem) => {
    try {
      await backend.deletePost(post.id, post.storagePath);
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      setLightboxPost((current) => (current?.id === post.id ? null : current));
      const freshCooldown = await backend.getCooldown();
      setCooldown(freshCooldown);
      notify(
        'success',
        freshCooldown.canUpload
          ? '照片已删除，现在可以重新拍摄本小时照片'
          : '照片已删除',
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : '删除照片失败');
    }
  };

  const handleAddComment = async (postId: string, body: string) => {
    try {
      const created = await backend.addComment(postId, body);
      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== postId) return p;
          const existing = p.comments ?? [];
          if (existing.some((c) => c.id === created.id)) return p;
          return { ...p, comments: [...existing, created] };
        }),
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : '发送评论失败');
      throw err;
    }
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    try {
      await backend.deleteComment(commentId);
      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== postId) return p;
          return {
            ...p,
            comments: (p.comments ?? []).filter((c) => c.id !== commentId),
          };
        }),
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : '删除评论失败');
    }
  };

  const handleSaveNickname = async (nickname: string) => {
    try {
      const updated = await backend.updateNickname(nickname);
      setUser(updated);
      setShowProfile(false);
      setPosts((prev) =>
        prev.map((p) => ({
          ...p,
          userName: p.userId === updated.id ? updated.displayName : p.userName,
          comments: p.comments?.map((c) =>
            c.userId === updated.id ? { ...c, userName: updated.displayName } : c,
          ),
        })),
      );
      notify('success', `昵称已更新为「${updated.displayName}」`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : '更新昵称失败');
    }
  };

  const handleSignOut = async () => {
    await backend.signOut();
    resetClientSession();
    notify('info', '已安全退出登录');
  };

  const handleSimulateFriendPost = async () => {
    if (!backend.demoSimulateFriendPost) return;
    setSimulatingPush(true);
    try {
      await backend.demoSimulateFriendPost();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : '模拟推送失败');
    } finally {
      setSimulatingPush(false);
    }
  };

  if (supabaseConfigError) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-6">
        <div className="ios-glass-card w-full max-w-sm rounded-[28px] p-6 text-center">
          <AlertTriangle className="w-7 h-7 text-rose-500 mx-auto mb-3" />
          <h1 className="text-[15px] font-semibold text-ink-900 dark:text-ink-50">
            环境配置不完整
          </h1>
          <p className="mt-2 text-[12px] text-ink-500 dark:text-ink-400 leading-relaxed break-words">
            {supabaseConfigError}
          </p>
        </div>
      </div>
    );
  }

  if (booting) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3.5">
        <BrandMark className="w-14 h-14 rounded-[15px] shadow-lg shadow-black/15 animate-pulse" />
        <p className="text-[12px] text-ink-400 dark:text-ink-500">ChimeCam</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-[100dvh] flex flex-col pt-safe pb-safe">
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <InstallBanner />
        <AuthScreen
          backend={backend}
          onAuthenticated={(profile) => setUser(profile)}
          onNotify={notify}
        />
      </div>
    );
  }

  const incomingRequestCount = requests.filter((r) => r.direction === 'incoming').length;

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      <Header
        user={user}
        friendCount={friends.length}
        incomingRequestCount={incomingRequestCount}
        onOpenFriends={() => setShowFriends(true)}
        onOpenProfile={() => setShowProfile(true)}
      />

      <InstallBanner />

      {backend.mode === 'demo' && (
        <DemoBanner
          onSimulateFriendPost={handleSimulateFriendPost}
          simulating={simulatingPush}
        />
      )}

      {/* Main Photo Timeline */}
      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-36">
        <div className="flex items-center justify-between gap-2 mb-3.5 px-1">
          <p className="min-w-0 text-[12px] font-medium text-ink-400 dark:text-ink-500">
            最近动态
          </p>
          <button
            type="button"
            disabled={feedLoading}
            onClick={() => void loadFeedAndCooldown()}
            className="shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] text-ink-500 hover:text-ink-900 dark:hover:text-ink-100 hover:bg-black/[0.04] dark:hover:bg-white/[0.07] disabled:opacity-40 transition-colors"
            aria-label="刷新动态"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${feedLoading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>

        {feedLoading && posts.length === 0 ? (
          <FeedSkeleton />
        ) : feedError ? (
          <FeedError message={feedError} onRetry={() => void loadFeedAndCooldown()} />
        ) : posts.length === 0 ? (
          <EmptyFeed
            friendCount={friends.length}
            onOpenFriends={() => setShowFriends(true)}
          />
        ) : (
          <div className="space-y-4">
            {posts.map((post) => {
              const filteredPost: PostItem = {
                ...post,
                comments: (post.comments ?? []).filter((c) =>
                  socialLoaded
                    ? visibleCommentAuthorIds.has(c.userId)
                    : c.userId === user.id,
                ),
              };
              return (
                <PhotoCard
                  key={post.id}
                  post={filteredPost}
                  currentUserId={user.id}
                  isOwn={post.userId === user.id}
                  nowMs={nowMs}
                  onPreview={setLightboxPost}
                  onDelete={handleDeletePost}
                  onAddComment={handleAddComment}
                  onDeleteComment={handleDeleteComment}
                  onRefreshUrl={(path) => backend.refreshSignedUrl(path)}
                  onUrlRefreshed={handleUrlRefreshed}
                />
              );
            })}
          </div>
        )}
      </main>

      {/* Bottom Floating Shutter Dock */}
      <ShutterDock
        cooldown={cooldown}
        processing={processingPhoto}
        onFileSelected={handleFileSelected}
      />

      {/* First-time Nickname Onboarding */}
      {!user.nicknameSet && (
        <NicknameModal user={user} required onSave={handleSaveNickname} />
      )}

      {/* Profile Editor & Sign-out */}
      {showProfile && user.nicknameSet && (
        <NicknameModal
          user={user}
          onSave={handleSaveNickname}
          onSignOut={handleSignOut}
          onClose={() => setShowProfile(false)}
        />
      )}

      {/* Pre-upload Privacy Review & Caption Modal */}
      {pendingPhoto && (
        <UploadPreviewModal
          photo={pendingPhoto}
          uploading={uploading}
          onConfirm={handleConfirmUpload}
          onCancel={handleCancelPreview}
        />
      )}

      {/* Dual-Channel Friends Management Sheet */}
      {showFriends && (
        <FriendsDrawer
          backend={backend}
          friends={friends}
          requests={requests}
          initialInviteCode={pendingInviteCode}
          onSocialMutated={handleSocialMutated}
          onNotify={notify}
          onClose={() => {
            setShowFriends(false);
            setPendingInviteCode('');
          }}
        />
      )}

      {/* Fullscreen Photo Lightbox */}
      {lightboxPost && (
        <LightboxModal
          post={lightboxPost}
          onRefreshUrl={(path) => backend.refreshSignedUrl(path)}
          onUrlRefreshed={handleUrlRefreshed}
          onClose={() => setLightboxPost(null)}
        />
      )}
    </div>
  );
}
