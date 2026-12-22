import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

function isPlaceholder(value: string): boolean {
  return (
    value.length === 0 ||
    value.includes('your-project-ref') ||
    value.includes('your-supabase-anon-public-key')
  );
}

const hasUrl = !isPlaceholder(rawUrl);
const hasKey = !isPlaceholder(rawAnonKey);

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const urlValid = hasUrl && isValidHttpUrl(rawUrl);

/**
 * Local Demo Mode activates ONLY when BOTH Supabase credentials are unconfigured.
 * If real credentials are provided, ChimeCam runs strictly in Production Supabase Mode.
 */
export const isDemoMode = !hasUrl && !hasKey;

/** Non-null if Supabase env vars are incomplete or malformed. */
export const supabaseConfigError: string | null =
  hasUrl !== hasKey
    ? 'Supabase 环境变量配置不完整：请同时设置 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY。'
    : hasUrl && !urlValid
      ? 'VITE_SUPABASE_URL 格式无效：请填写完整的 https://your-project-ref.supabase.co 地址。'
      : null;

export const supabase: SupabaseClient | null =
  urlValid && hasKey
    ? createClient(rawUrl, rawAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          // Keep iOS standalone PWA authentication strictly inside the app via 6-digit OTP
          detectSessionInUrl: false,
        },
        realtime: {
          params: {
            eventsPerSecond: 5,
          },
        },
      })
    : null;
