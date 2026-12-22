import { isDemoMode, supabase } from '../supabase';
import { DemoBackend } from './demoBackend';
import { SupabaseBackend } from './supabaseBackend';
import type { BackendAdapter } from './types';

export const backend: BackendAdapter =
  !isDemoMode && supabase ? new SupabaseBackend(supabase) : new DemoBackend();

export type {
  BackendAdapter,
  FriendItem,
  FriendRequestItem,
  InviteCodeItem,
  PostItem,
  RealtimeCallbacks,
  RpcActionResult,
  UploadPhotoInput,
  UserProfile,
} from './types';
