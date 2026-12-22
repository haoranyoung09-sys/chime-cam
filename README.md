<div align="center">

<img src="public/icon-192.png" alt="ChimeCam" width="64" height="64" />

# ChimeCam

**私密好友每小时定格一张此刻 · Private Hourly Photo Sync for Close Friends**

![React + Vite + TS](https://img.shields.io/badge/React%20%2B%20Vite-TS-3178C6?style=flat-square)
![Rust WASM](https://img.shields.io/badge/Rust%2FWASM-EXIF%20Strip-E07A5F?style=flat-square)
![Supabase](https://img.shields.io/badge/Supabase-Private%20RLS%20%2B%20Realtime-3ECF8E?style=flat-square)
![iOS PWA](https://img.shields.io/badge/iOS%20PWA-Standalone-141210?style=flat-square)

[简体中文](#简体中文) · [English](#english)

</div>

![accent](docs/accent-line.svg)

## 简体中文

> [!IMPORTANT]
> **隐私与核心机制**：iOS 主屏幕原生体验 PWA，邮箱 6 位验证码免密登录（不跳出 App）；**Rust/WASM** 本地校验魔数并抹除 EXIF/GPS 且压至 ≤500KB；**Supabase 私有桶 + 仅好友 RLS + 5 分钟签名链接 + Realtime** 实时同步；支持 **10 分钟一次性动态码**（直连）与 **精确邮箱申请**（需同意），滚动 **60 分钟** 限发 1 张（删图可重拍）。

### 项目结构

```text
chime-cam/
├── supabase_schema.sql        # Supabase 初始化 SQL（建表、严格好友 RLS、私有桶、限流触发器、RPC、Realtime）
├── .env.example               # 环境变量模板（双项未配时自动启用本地演示模式）
├── vercel.json                # Vercel SPA 路由与安全响应头
├── index.html                 # Apple PWA meta、safe-area viewport 与明暗 theme-color
├── vite.config.ts             # Vite + vite-plugin-pwa（自动生成 Service Worker 与 manifest）
├── public/
│   ├── manifest.json          # ChimeCam standalone PWA 清单
│   ├── _headers               # Cloudflare Pages 安全与缓存响应头
│   └── icon-192.png / 512.png # 应用图标
├── rust-privacy/              # 客户端 Rust/WASM 隐私脱敏源码（JPEG/PNG/WebP 过滤 + SHA-256）
├── scripts/                   # WASM 重编译（build-wasm.mjs）与图标生成脚本
└── src/
    ├── wasm/chime_privacy.wasm # 预编译 WASM（云端部署免装 Rust）
    ├── lib/                   # Rust 桥接、压缩管道、Supabase / 本地演示双后端适配器
    ├── components/            # 移动端卡片流、悬浮快门、发图预览、好友抽屉、全屏预览
    └── __tests__/             # Vitest 单元与真实 WASM 集成测试
```

> [!TIP]
> **3 步上手与部署**
> 1. **本地演示**：`npm install && npm run dev`（未填 `.env` 自动进入演示模式，可直接试动态码 `CHM8DEMO` 与真实 WASM 洗图）。
> 2. **配置 Supabase**：在 SQL Editor 执行 `supabase_schema.sql`；确认 Auth 的 Magic Link 邮件模板包含 `{{ .Token }}`；复制 `.env.example` 为 `.env.local` 并填入 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`。
> 3. **一键部署**：导入 Vercel / Cloudflare Pages（`npm run build`，输出 `dist`），配置上述两个环境变量；iPhone Safari 点击 **分享 → 添加到主屏幕**。

![accent](docs/accent-line.svg)

## English

> [!NOTE]
> **Privacy & Core Design**: iOS-first standalone PWA with in-app 6-digit email OTP login; client-side **Rust/WASM** magic-byte check, EXIF/GPS stripping & ≤500KB enforcement; **Supabase Private Storage + friend-only RLS + 5-min Signed URLs + Realtime**; dual-channel friends via **10-min single-use dynamic codes** (instant) or **exact email requests** (approval required); server-enforced **rolling 60-min** upload limit (delete to retake).

### Project Structure

```text
chime-cam/
├── supabase_schema.sql        # Idempotent Supabase SQL (tables, friend-only RLS, private bucket, RPCs, Realtime)
├── .env.example               # Env template (unconfigured falls back to Local Demo Mode)
├── vercel.json                # Vercel SPA rewrites & PWA security headers
├── index.html                 # Apple PWA meta tags, viewport-fit=cover & adaptive theme-color
├── vite.config.ts             # Vite + vite-plugin-pwa (Service Worker & manifest)
├── public/
│   ├── manifest.json          # ChimeCam standalone PWA manifest
│   ├── _headers               # Cloudflare Pages security & cache headers
│   └── icon-192.png / 512.png # App icons
├── rust-privacy/              # Client-side Rust/WASM sanitizer (JPEG/PNG/WebP stripping + SHA-256)
├── scripts/                   # WASM rebuild (build-wasm.mjs) & icon generation scripts
└── src/
    ├── wasm/chime_privacy.wasm # Prebuilt WASM binary (no Rust toolchain required in CI)
    ├── lib/                   # WASM bridge, image compression pipeline, Supabase & Demo adapters
    ├── components/            # Mobile feed, floating shutter dock, upload preview, friends drawer, lightbox
    └── __tests__/             # Vitest unit & real-WASM integration tests
```

> [!TIP]
> **3-Step Quick Start & Deploy**
> 1. **Local Demo**: Run `npm install && npm run dev` (starts in Local Demo Mode when `.env` is unset — try invite code `CHM8DEMO` and live Rust/WASM sanitization).
> 2. **Supabase Setup**: Run `supabase_schema.sql` in Supabase SQL Editor, include `{{ .Token }}` in Auth's Magic Link email template, then copy `.env.example` to `.env.local` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
> 3. **Deploy**: Import to Vercel or Cloudflare Pages (`npm run build`, output `dist`) with the two env vars, then open in iOS Safari → **Share → Add to Home Screen**.
