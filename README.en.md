<div align="center">

<img src="public/icon-192.png" alt="ChimeCam" width="64" height="64" />

# ChimeCam

**Private Hourly Photo Sync for Close Friends**

![React + Vite + TS](https://img.shields.io/badge/React%20%2B%20Vite-TS-3178C6?style=flat-square)
![Rust WASM](https://img.shields.io/badge/Rust%2FWASM-EXIF%20Strip-E07A5F?style=flat-square)
![Supabase](https://img.shields.io/badge/Supabase-Private%20RLS%20%2B%20Realtime-3ECF8E?style=flat-square)
![iOS PWA](https://img.shields.io/badge/iOS%20PWA-Standalone-141210?style=flat-square)

[简体中文](README.md) · **English**

</div>

![accent](docs/accent-line.svg)

> [!NOTE]
> **Privacy & Core Design**: An iOS-first standalone PWA for sharing one moment every hour with close friends. Features in-app 6-digit email OTP sign-in (never leaves the Home Screen app), client-side **Rust/WASM** magic-byte validation, EXIF/GPS metadata stripping & ≤500 KB enforcement, **Supabase Private Storage + strict friend-only RLS + 5-min Signed URLs + Realtime**, dual-channel friends via **10-min single-use dynamic codes** (instant) or **exact email requests** (approval required), and a server-enforced **rolling 60-minute** upload cooldown (delete to retake).

## Core Features

- **iOS-First Standalone PWA**: Full-screen Home Screen experience with safe-area insets, adaptive light/dark `theme-color`, and offline app-shell caching (deliberately excluding private signed image URLs and authenticated API responses).
- **In-App 6-Digit Email OTP Login**: Passwordless sign-in and sign-up handled entirely inside the app via a 6-digit numeric code so iOS standalone users are never bounced out to Safari.
- **Client-Side Rust/WASM Privacy Engine (`rust-privacy/`)**:
  - Strict binary magic-byte inspection — accepts only **JPEG, PNG, and WebP** (blocks spoofed SVG, HTML, scripts, etc.; 25 MB raw input guard).
  - 100% local image compression (zero third-party CDN script fetches) followed by structured stripping of EXIF, GPS, XMP, IPTC, comments, and trailing polyglot bytes.
  - Enforces a hard **≤ 500 KB** output limit and computes a **FIPS 180-4 SHA-256** integrity hash before upload.
  - Ships with a prebuilt `src/wasm/chime_privacy.wasm` binary so Vercel and Cloudflare Pages require **no Rust toolchain**.
- **Zero Public Bucket & Strict Friend Isolation (`supabase_schema.sql`)**:
  - Private `photos` bucket (`public = false`) served exclusively through **5-minute short-lived signed URLs**; deleted photos cannot be re-signed.
  - Strict bidirectional friend-only RLS on both `posts` and `storage.objects` — **unfriending immediately revokes access to all your photos**.
  - `public.profiles` stores no email column; email lookup RPCs are rate-limited with true anti-enumeration behavior.
- **Dual-Channel Private Friends**: Add friends instantly via **8-char single-use dynamic codes / QR / deep links** (10-minute TTL) or send **exact email friend requests** requiring approval.
- **Rolling 60-Minute Cooldown**: Enforced by both a PostgreSQL trigger (with per-user advisory transaction lock) and a live frontend countdown; deleting your photo from the current hour immediately lets you retake.

---

## Usage Guide

> [!NOTE]
> The current application UI is written in Simplified Chinese. Below, exact on-screen Chinese labels are included alongside their English meanings so you can navigate effortlessly.

### 1. Install to Your Home Screen (iOS Safari Recommended)

1. Open your deployed ChimeCam HTTPS URL in **Safari** on iPhone.
2. Tap the **Share** button in the bottom toolbar → **Add to Home Screen** (`添加到主屏幕`) → **Add**.
3. Launch ChimeCam from the Home Screen icon for a native-like full-screen standalone experience (the install prompt banner automatically hides in standalone mode).

> [!TIP]
> On Android Chrome / Edge, open the browser menu and select **Install app** or **Add to Home screen**.

### 2. Passwordless Sign-In & Nickname Setup

1. Enter your email address and tap **Get 6-digit code** (`获取 6 位验证码`).
2. Check your inbox for the 6-digit numeric code, enter it **directly inside ChimeCam**, and tap **Verify & Enter** (`验证并进入 ChimeCam`). You can request a new code after 60 seconds.
3. On your first login, choose a display nickname (1–24 characters) and tap **Enter ChimeCam** (`进入 ChimeCam`).
4. Anytime later, tap your **avatar / nickname pill** in the top-right header to update your nickname or **Sign out** (`退出登录`).

### 3. Add & Manage Close Friends

Tap **Friends** (`好友`) in the top-right header to open the **Private Friends Circle** (`私密好友圈`) drawer:

#### Option A: 10-Minute Single-Use Dynamic Code (Instant — Best In-Person or Over Chat)

- **Share your code**:
  1. Open the **Dynamic Code** (`动态码`) tab and tap **Generate 8-char code & QR** (`生成 8 位临时动态码与二维码`).
  2. Let your friend scan the QR code, or tap **Copy Code** (`复制动态码`) / **Copy Link** (`复制链接`) to send it over chat.
  3. Each code expires in **10 minutes** and is strictly **single-use**. You can tap **Refresh** (`刷新换码`) or **Revoke** (`立即作废`) at any time.
- **Redeem a friend's code**:
  - Opening a friend's invite link (`/?invite=XXXXXXXX`) automatically opens the Friends drawer with the code prefilled once signed in; or paste an 8-character code / invite link into **Enter friend's code** (`输入好友动态码`) and tap **Add Now** (`立即添加`). Both users become mutual friends immediately with no second approval step.

#### Option B: Exact Email Request (Requires Approval)

1. Open the **Email Request** (`邮箱申请`) tab, enter your friend's exact email address, and tap **Send Request** (`发送申请`).
   - For anti-enumeration privacy, outgoing requests always appear with a masked email regardless of whether the address is registered, and can be cancelled anytime via **Withdraw** (`撤回`).
2. Your friend opens **Friends → Email Request** (a badge count appears on the **好友** button) and taps **Accept** (`同意`) or **Decline** (`拒绝`) under incoming requests. Photos are only shared once accepted.

#### Unfriending

- Open the **Friends (`好友 (N)`)** tab, tap the remove-friend icon next to a friend, and confirm (**确认解除**). Their access to all your photos and signed URLs is revoked immediately.

### 4. Capture, Sanitize & Share Your Hourly Photo

1. Use the floating shutter dock at the bottom of the screen:
   - Tap **Capture** (`拍下此刻`) to shoot directly with your rear camera.
   - Tap the **Album icon** on the left to choose an existing photo (JPEG, PNG, or WebP up to 25 MB raw input).
2. ChimeCam automatically compresses the photo and runs the **Rust/WASM privacy engine on-device**, then opens the confirmation modal (`确认发布本小时照片`):
   - Inspect the green **Rust/WASM Privacy Audit** card showing the final size (≤ 500 KB), stripped metadata tags/bytes, and **SHA-256** hash.
   - Optionally add a short caption (up to 60 characters).
3. Tap **Sync to Friends** (`立即同步给好友`) to upload to private storage and push live to friends.

### 5. Rolling 60-Minute Cooldown & Delete-to-Retake

- After posting, the bottom dock switches to a live **60-minute rolling countdown** (enforced server-side by PostgreSQL).
- Want to redo this hour's photo? Tap the **trash icon** in the top-right corner of your photo card → **Confirm Delete** (`确认删除`). Deleting your current-hour photo immediately lifts the cooldown so you can shoot again.

### 6. Viewing the Timeline & Fullscreen Lightbox

- The main feed shows the **latest 50 photos** from you and your mutual friends, updating automatically via Supabase Realtime (you can also tap **Refresh** (`刷新`) anytime).
- Tap any photo to open the **Fullscreen Lightbox**, displaying the full caption, sanitized file size, and SHA-256 fingerprint. Tap outside, press `Esc`, or tap close to exit.
- Photos are loaded via **5-minute short-lived signed URLs**; if a URL expires while the app stays open, ChimeCam refreshes it automatically (or tap the card to reload).

### 7. Exploring Local Demo Mode (No Supabase Required)

When neither Supabase environment variable is set, ChimeCam automatically boots in **Local Demo Mode** (persisted in `localStorage`, while running the **real Rust/WASM sanitizer**):

| Flow to Try | How to Test It |
| :--- | :--- |
| **Simulated 6-Digit OTP** | Enter any email → tap **Auto-fill** (`一键填入`) on the demo code banner to sign in |
| **Live Friend Push** | Tap **Simulate Friend Post** (`模拟好友发图`) on the top amber banner to see Realtime cards appear |
| **Dynamic Invite Code** | Open **Friends → Dynamic Code**, tap the hint pill to fill `CHM8DEMO` and unlock friend "陈桉" and their photo |
| **Email Friend Request** | Open **Friends → Email Request**, accept the incoming request from "阿禾", or send a request to `suye@chime.demo` and tap **Simulate Accept** (`演示：模拟对方同意`) |
| **Real Rust/WASM Stripping** | Capture or pick any real photo on your device to inspect live EXIF/GPS stripping and SHA-256 auditing |

---

## Quick Start & Deployment

### Step 1: Run Locally (Instant Demo Mode)

```bash
npm install
npm run dev
```

Open the local URL shown in your terminal (default `http://localhost:5173`). Without `.env.local`, ChimeCam starts in **Local Demo Mode**.

### Step 2: Provision Supabase (Production Mode)

1. Create a project on [Supabase](https://supabase.com/).
2. Open **SQL Editor**, paste and run [`supabase_schema.sql`](supabase_schema.sql) (idempotent — creates tables, the private `photos` bucket, friend-only RLS, anti-enumeration RPCs, the 60-minute cooldown trigger, and Realtime publications for `posts`, `friendships`, and `friend_requests`).
3. Configure 6-digit OTP email templates:
   - Go to **Authentication → Email Templates**.
   - Ensure both **Magic Link** and **Confirm signup** templates include `{{ .Token }}` (for example: `Your ChimeCam login code is: {{ .Token }}`) so both new and returning users receive a 6-digit code they can type inside the iOS PWA.
4. Copy `.env.example` to `.env.local` and fill in your credentials from **Project Settings → API**:

```bash
cp .env.example .env.local
```

Edit `.env.local`:

```dotenv
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-public-key
```

> [!NOTE]
> Once both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set, ChimeCam runs strictly in **Production Supabase Mode**. Setting only one of the two will display a configuration error screen.

### Step 3: Deploy to Vercel or Cloudflare Pages

1. Import this repository into **Vercel** or **Cloudflare Pages** (hardened headers and SPA rewrites are preconfigured in [`vercel.json`](vercel.json) and [`public/_headers`](public/_headers)).
2. Configure build settings:
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as environment variables and deploy.
4. Open the live HTTPS URL in iOS Safari → **Share → Add to Home Screen**.

---

## Development, Testing & Rebuilding WASM

```bash
# TypeScript typecheck & ESLint
npm run typecheck
npm run lint

# Run Vitest unit tests & real-WASM integration tests
npm test

# Production build & local preview
npm run build
npm run preview

# Run native Rust unit tests (requires local Rust toolchain)
npm run test:rust

# Rebuild Rust/WASM into src/wasm/chime_privacy.wasm (requires wasm32-unknown-unknown target)
npm run build:wasm

# Regenerate 192×192 and 512×512 PWA app icons
npm run generate:icons
```

---

## Project Structure

```text
chime-cam/
├── README.md                  # Simplified Chinese documentation
├── README.en.md               # English documentation (this file)
├── supabase_schema.sql        # Idempotent Supabase SQL (tables, friend-only RLS, private bucket, triggers, RPCs, Realtime)
├── .env.example               # Env template (falls back to Local Demo Mode when both vars are unset)
├── vercel.json                # Vercel SPA rewrites & PWA security headers
├── index.html                 # Apple PWA meta tags, viewport-fit=cover & adaptive theme-color
├── vite.config.ts             # Vite + vite-plugin-pwa (Service Worker & manifest)
├── public/
│   ├── manifest.json          # ChimeCam standalone PWA manifest
│   ├── _headers               # Cloudflare Pages security & cache headers
│   └── icon-192.png / 512.png # App icons
├── rust-privacy/              # Client-side Rust/WASM sanitizer (JPEG/PNG/WebP stripping + SHA-256, zero external crates)
├── scripts/                   # WASM rebuild (build-wasm.mjs) & icon generation scripts
└── src/
    ├── wasm/chime_privacy.wasm # Prebuilt WASM binary (no Rust toolchain required in CI)
    ├── lib/                   # WASM bridge, image compression pipeline, QR helper, Supabase & Demo adapters
    ├── components/            # Auth screen, mobile feed, floating shutter dock, upload preview, friends drawer, lightbox
    └── __tests__/             # Vitest unit & real-WASM integration tests
```

## License

Released under the [GNU General Public License v2.0](LICENSE).
