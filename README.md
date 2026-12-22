# ChimeCam

一款面向 iOS 主屏幕体验（PWA）的私密好友每小时拍照同步应用。每 60 分钟定格一张此刻，客户端经 **Rust/WASM 隐私引擎** 抹除 EXIF/GPS/设备元数据并压缩至 500KB 以内，通过 **Supabase Private Storage + 严格好友 RLS + Realtime** 实时同步给彼此。

## 核心安全与隐私架构

- **客户端 Rust/WASM 脱敏引擎（`rust-privacy/`）**：
  - 严格魔数校验（仅允许 JPEG / PNG / WebP，拒绝 SVG、HTML、脚本及伪装文件）。
  - 结构化剥离 JPEG `APP1(EXIF/GPS/XMP)`/`APP2..15`/`COM`、PNG `eXIf`/`tEXt`/`zTXt`/`iTXt`/`tIME`（含 CRC-32 校验）、WebP `EXIF`/`XMP`/`ICCP`（同步清理 `VP8X` 标志位并重算 RIFF 长度）以及所有文件尾随多态数据。
  - 硬性强制 `≤ 500 KB` 大小上限，并计算 **FIPS 180-4 SHA-256** 完整性指纹写入数据库。
  - 仓库内附带预编译产物 `src/wasm/chime_privacy.wasm`，Vercel / Cloudflare Pages 无需安装 Rust 即可直接构建；本地也可随时通过 `npm run build:wasm` 重新编译。
- **零公开桶 & 严格好友隔离（`supabase_schema.sql`）**：
  - `photos` 存储桶设为 **Private (`public = false`)**，仅通过 5 分钟短效 Signed URL 访问。
  - `posts` 与 `storage.objects` 均启用严格好友 RLS；**解除好友后对方立刻失去所有照片的查看与签名链接签发权限**。
  - `public.profiles` 不存储任何邮箱字段；邮箱仅留在 `auth.users`，且搜索 RPC 带有频控与防账户枚举响应。
- **iOS Standalone PWA 安全登录**：
  - 采用 **邮箱 + 6 位数字 OTP 验证码**（登录注册合一），全程在主屏幕 App 内完成，不会跳出至 Safari。
- **双通道私密好友系统**：
  - **动态码**：8 位无歧义字符、10 分钟有效期、支持二维码与一键复制、随时刷新/作废、数据库行级锁保证严格一次性兑换，兑换后双方立刻互加好友。
  - **邮箱搜索**：精确匹配邮箱并受频控防枚举保护，仅发出待审批好友申请，需对方主动同意后才建立关系。
- **滚动 60 分钟冷却**：
  - PostgreSQL `BEFORE INSERT` 触发器配合事务咨询锁（`pg_advisory_xact_lock`）与前端实时倒计时双重约束；删除自己当小时的照片后可立即重拍。

## 项目目录结构

```text
chime-cam/
├── index.html                    # iOS PWA meta 标签、safe-area viewport 与标题
├── public/
│   ├── _headers                  # Cloudflare Pages 安全响应头与 PWA 缓存策略
│   ├── manifest.json             # ChimeCam standalone PWA 清单
│   ├── icon-192.png              # 192×192 应用图标
│   └── icon-512.png              # 512×512 应用图标
├── rust-privacy/                 # Rust/WASM 隐私脱敏引擎（零外部 crate 依赖）
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs                # WASM C-ABI 封装、格式校验与单元测试
│       ├── jpeg.rs               # JPEG 严格式段过滤（支持 Baseline / Progressive）
│       ├── png.rs                # PNG 白名单 Chunk 过滤 + CRC-32 校验
│       ├── webp.rs               # WebP RIFF/VP8X 过滤与标志位修正
│       ├── sha256.rs             # FIPS 180-4 SHA-256
│       └── crc32.rs              # IEEE 802.3 CRC-32
├── scripts/
│   ├── build-wasm.mjs            # 重新编译 Rust -> src/wasm/chime_privacy.wasm
│   └── generate-icons.mjs        # 重新生成 192×192 与 512×512 PNG 图标
├── src/
│   ├── wasm/chime_privacy.wasm   # 预编译 WASM 二进制（CI 免 Rust 构建）
│   ├── lib/
│   │   ├── privacyWasm.ts        # Rust/WASM 加载与内存安全桥接
│   │   ├── imagePipeline.ts      # Rust 预检 -> browser-image-compression -> Rust 脱敏
│   │   ├── supabase.ts           # Supabase 客户端与本地演示模式判定
│   │   ├── time.ts               # 中文相对时间与 60 分钟滚动冷却计算
│   │   ├── qr.ts                 # 动态码二维码与深链生成
│   │   └── backend/              # 生产 Supabase 适配器 + 本地演示适配器
│   ├── components/               # 移动端优先 UI（Auth、Feed、ShutterDock、FriendsDrawer 等）
│   ├── __tests__/                # Vitest 测试（直接运行编译后的真实 WASM 与全流程用例）
│   ├── App.tsx
│   └── main.tsx
├── supabase_schema.sql           # 一键初始化 SQL（表、触发器、RLS、Private Bucket、RPC、Realtime）
├── vercel.json                   # Vercel SPA 回退（不劫持 PWA/静态资源）与安全响应头
├── .env.example
└── vite.config.ts                # Vite + vite-plugin-pwa（自动生成 Service Worker 与 manifest）
```

## 快速开始与部署指南

### 1. 本地运行（支持开箱演示与生产模式）

```bash
npm install
npm run dev
```

- **未配置 `.env` 时**：自动进入 **本地演示模式**（界面明确标注），可直接体验真实的 Rust/WASM 图片脱敏、模拟 6 位验证码登录、动态码（示例 `CHM8DEMO`）、邮箱申请（示例 `suye@chime.demo`）、60 分钟冷却与实时好友推图。
- **配置真实 `.env` 后**：严格运行在 **生产 Supabase 模式**。

### 2. 初始化 Supabase 后端

1. 在 [Supabase](https://supabase.com/) 创建项目。
2. 打开 **SQL Editor**，粘贴并执行仓库根目录的 `supabase_schema.sql`（脚本会自动建表、创建私有 `photos` Bucket、配置好友隔离 RLS、防枚举 RPC、60 分钟冷却触发器，并开启 `posts`/`friendships`/`friend_requests` 的 Realtime）。
3. 打开 **Authentication → Email Templates → Magic Link**，在邮件正文中确保包含 `{{ .Token }}`（用于向 iOS Standalone PWA 用户展示 6 位数字验证码，无需跳出 App）。
4. 复制 `.env.example` 为 `.env.local` 并填入 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`。

### 3. 测试与重编 Rust/WASM（可选）

```bash
# 运行 Rust 原生单元测试
npm run test:rust

# 重新编译 Rust/WASM 二进制到 src/wasm/chime_privacy.wasm（需已安装 wasm32-unknown-unknown target）
npm run build:wasm

# 运行 TypeScript 类型检查、ESLint、Vitest 测试与生产构建
npm run typecheck
npm run lint
npm test
npm run build
```

### 4. 部署到 Vercel / Cloudflare Pages

1. 将仓库推送至 GitHub，在 Vercel 或 Cloudflare Pages 导入该项目。
2. 构建配置：
   - Build Command: `npm run build`
   - Output Directory: `dist`
3. 在平台环境变量中添加 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_ANON_KEY`，触发部署即可。
4. 在 iPhone Safari 中打开线上 HTTPS 域名 → 点击底部 **分享** → **添加到主屏幕**，即可像原生 App 一样使用 ChimeCam。
