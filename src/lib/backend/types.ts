import type { CooldownStatus } from '../time';
import type { ImageFormat, ImageMime } from '../privacyWasm';

export interface UserProfile {
  id: string;
  displayName: string;
  nicknameSet: boolean;
  email?: string;
}

export interface PostComment {
  id: string;
  postId: string;
  userId: string;
  userName: string;
  body: string;
  createdAt: string;
}

export interface PostItem {
  id: string;
  userId: string;
  userName: string;
  storagePath: string;
  imageUrl: string;
  caption: string;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
  createdAt: string;
  comments?: PostComment[];
  isNew?: boolean;
}

export interface FriendItem {
  friendId: string;
  displayName: string;
  createdAt: string;
}

export interface FriendRequestItem {
  id: string;
  direction: 'incoming' | 'outgoing';
  /** Null for outgoing requests to prevent email enumeration / user-id leakage before acceptance. */
  otherUserId: string | null;
  otherDisplayName: string;
  createdAt: string;
}

export interface InviteCodeItem {
  id: string;
  code: string;
  expiresAt: string;
}

export interface RpcActionResult {
  ok: boolean;
  code?: string;
  message: string;
  friendName?: string;
}

export interface UploadPhotoInput {
  bytes: Uint8Array;
  blob: Blob;
  format: ImageFormat;
  mime: ImageMime;
  sha256: string;
  sizeBytes: number;
  caption: string;
}

export interface RealtimeCallbacks {
  onPostInserted: (post: PostItem) => void;
  onPostDeleted: (postId: string) => void;
  onSocialChanged: () => void;
  onCommentInserted?: (comment: PostComment) => void;
  onCommentDeleted?: (commentId: string, postId?: string) => void;
}

export interface BackendAdapter {
  readonly mode: 'supabase' | 'demo';

  getCurrentUser(): Promise<UserProfile | null>;
  sendEmailOtp(email: string): Promise<{ ok: boolean; message: string; demoOtpHint?: string }>;
  verifyEmailOtp(email: string, token: string): Promise<UserProfile>;
  signOut(): Promise<void>;
  updateNickname(displayName: string): Promise<UserProfile>;

  fetchFeed(limit?: number): Promise<PostItem[]>;
  getCooldown(): Promise<CooldownStatus>;
  uploadPhoto(input: UploadPhotoInput): Promise<PostItem>;
  deletePost(postId: string, storagePath: string): Promise<void>;
  refreshSignedUrl(storagePath: string): Promise<string | null>;

  addComment(postId: string, body: string): Promise<PostComment>;
  deleteComment(commentId: string): Promise<void>;

  getFriends(): Promise<FriendItem[]>;
  getFriendRequests(): Promise<FriendRequestItem[]>;
  getActiveInviteCode(): Promise<InviteCodeItem | null>;
  createInviteCode(): Promise<InviteCodeItem>;
  revokeInviteCodes(): Promise<void>;
  redeemInviteCode(code: string): Promise<RpcActionResult>;
  requestFriendByEmail(email: string): Promise<RpcActionResult>;
  respondFriendRequest(requestId: string, accept: boolean): Promise<RpcActionResult>;
  cancelOutgoingRequest(requestId: string): Promise<void>;
  unfriendUser(friendId: string): Promise<void>;

  subscribeRealtime(userId: string, callbacks: RealtimeCallbacks): () => void;
  subscribeAuthState?(onSignedOut: () => void): () => void;

  // Demo-only simulation triggers (undefined in production Supabase mode)
  demoSimulateFriendPost?: () => Promise<void>;
  demoApproveOutgoingRequests?: () => Promise<number>;
  demoSampleCode?: string;
  demoSampleEmail?: string;
}
