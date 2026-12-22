<div align="center">

<img src="public/icon-192.png" alt="ChimeCam" width="64" height="64" />

# ChimeCam

**私密好友每小时定格一张此刻**

![React + Vite + TS](https://img.shields.io/badge/React%20%2B%20Vite-TS-3178C6?style=flat-square)
![Rust WASM](https://img.shields.io/badge/Rust%2FWASM-EXIF%20Strip-E07A5F?style=flat-square)
![Supabase](https://img.shields.io/badge/Supabase-Private%20RLS%20%2B%20Realtime-3ECF8E?style=flat-square)
![iOS PWA](https://img.shields.io/badge/iOS%20PWA-Standalone-141210?style=flat-square)

**简体中文** · [English](README.en.md)

</div>

![accent](docs/accent-line.svg)

> [!IMPORTANT]
> **隐私与核心机制**：面向 iOS 主屏幕原生体验的私密拍照 PWA。邮箱 6 位验证码免密登录（全程不跳出 App）；**Rust/WASM** 在设备本地校验魔数、抹除 EXIF/GPS 等元数据并压至 ≤500 KB；**Supabase 私有桶 + 仅好友 RLS + 5 分钟短效签名链接 + Realtime** 实时同步；支持 **10 分钟一次性动态码**（直连）与 **精确邮箱申请**（需同意），滚动 **60 分钟** 限发 1 张（删图可立即重拍）。

## 核心特性

- **iOS 主屏幕原生体验（Standalone PWA）**：支持安全区适配、浅色/深色主题自适应与离线外壳缓存（刻意不缓存任何私密照片链接与认证接口响应）。
- **应用内 6 位验证码登录**：邮箱免密登录/注册合一，验证码直接在 App 内输入，不会跳出 iOS 主屏幕 PWA。
- **客户端 Rust/WASM 隐私脱敏引擎（`rust-privacy/`）**：
  - 严格校验二进制魔数，仅放行 **JPEG / PNG / WebP**（拦截 SVG、HTML、脚本等伪装文件，原图上限 25 MB）。
  - 100% 本地压缩（不加载外部 CDN 脚本），结构化清除 EXIF、GPS、XMP、IPTC、注释及文件尾随数据。
  - 硬性强制压缩至 **≤ 500 KB** 并计算 **SHA-256** 完整性指纹。
  - 仓库已内置预编译产物 `src/wasm/chime_privacy.wasm`，部署至 Vercel / Cloudflare Pages 时无需安装 Rust 工具链。
- **零公开桶 & 严格好友隔离（`supabase_schema.sql`）**：
  - `photos` 存储桶设为私有（`public = false`），照片仅通过 **5 分钟短效签名链接** 访问，删除后无法再签发。
  - `posts` 与 `storage.objects` 均启用严格双向好友 RLS，**解除好友后对方立刻失去所有照片访问权限**。
  - `public.profiles` 不保存邮箱字段，邮箱搜索自带频控与防账户枚举保护。
- **双通道私密加好友**：支持 **8 位一次性动态码/二维码/邀请链接**（10 分钟有效，用后即废）与 **精确邮箱申请**（需对方同意）。
- **滚动 60 分钟冷却**：由 PostgreSQL 数据库触发器与前端倒计时双重约束；不满意可随时删除本小时照片并立即重拍。

---

## 使用教程

### 1. 安装到手机主屏幕（推荐 iOS Safari）

1. 在 iPhone **Safari** 中打开已部署的 ChimeCam HTTPS 网址。
2. 点击底部工具栏的 **分享** 按钮 → 选择 **添加到主屏幕** → 点击 **添加**。
3. 从桌面图标启动 ChimeCam，即可获得全屏、无浏览器地址栏的原生级体验（顶部安装提示条会自动隐藏）。

> [!TIP]
> Android Chrome / Edge 用户也可点击浏览器菜单中的 **安装应用** 或 **添加到主屏幕**。

### 2. 邮箱免密登录与设置昵称

1. 输入你的邮箱地址，点击 **获取 6 位验证码**。
2. 查看邮件中的 6 位数字验证码，**直接在 ChimeCam 内输入**并点击 **验证并进入 ChimeCam**（60 秒后可重新发送）。
3. 首次登录时设置展示昵称（1–24 个字符），点击 **进入 ChimeCam**。
4. 之后随时点击右上角 **头像 / 昵称按钮**，可以修改昵称或点击 **退出登录**。

### 3. 添加私密好友（两种方式）

点击顶部右侧的 **好友** 按钮打开 **私密好友圈** 抽屉：

#### 方式 A：10 分钟一次性动态码（适合面对面或聊天直接加好友）

- **邀请对方**：
  1. 切换到 **动态码** 标签页，点击 **生成 8 位临时动态码与二维码**。
  2. 可让好友直接扫描二维码，或点击 **复制动态码** / **复制链接** 发给好友。
  3. 动态码有效期为 **10 分钟** 且 **严格一次性（用后即废）**；期间可随时点击 **刷新换码** 或 **立即作废**。
- **接受邀请**：
  - 直接点开好友发来的邀请链接（`/?invite=XXXXXXXX`），登录后会自动弹出好友面板并填入动态码；或手动在 **输入好友动态码** 中粘贴 8 位动态码/邀请链接，点击 **立即添加**，双方即刻成为双向好友，无需二次确认。

#### 方式 B：精确邮箱申请（适合已知邮箱、需对方同意）

1. 切换到 **邮箱申请** 标签页，输入对方的完整邮箱地址并点击 **发送申请**。
   - 出于防枚举隐私保护，无论该邮箱是否已注册，发出后都会以脱敏形式显示在 **已发出的申请** 中，可随时点击 **撤回**。
2. 对方打开 **好友 → 邮箱申请**（有新申请时顶部 **好友** 按钮会显示红点数字），在 **收到的好友申请** 中点击 **同意** 或 **拒绝**。同意后双方才开始互看照片。

#### 解除好友

- 在 **好友 (N)** 标签页中点击对应好友右侧的移除图标 → **确认解除**。解除后对方将**立即失去**查看你全部历史与新照片的权限。

### 4. 每小时拍下此刻（拍照、本地脱敏与同步）

1. 使用屏幕底部的悬浮快门栏：
   - 点击 **拍下此刻** 直接调用手机摄像头拍摄。
   - 点击左侧 **相册图标** 从本地相册选取照片（支持 JPEG / PNG / WebP，原图最大 25 MB）。
2. 选择照片后，ChimeCam 会自动在**设备本地**完成压缩与 **Rust/WASM 脱敏**，随后弹出 **确认发布本小时照片** 预览窗：
   - 绿色审计卡片会展示最终文件体积（≤ 500 KB）、已清除的隐私元数据标签及大小、以及 **SHA-256** 完整性指纹。
   - 可选填写一句短配文（最多 60 字）。
3. 点击 **立即同步给好友**，照片将上传至私有存储桶并通过 Realtime 实时出现在好友的时间流中。

### 5. 60 分钟冷却与删图重拍

- 发布成功后，底部快门栏会进入 **60 分钟滚动倒计时**（由服务端数据库强制校验）。
- 如果对本小时拍的照片不满意，点击自己照片卡片右上角的 **删除图标** → **确认删除**，即可**立即解除冷却并重新拍摄**。

### 6. 浏览动态与全屏预览

- 首页时间流展示你与双向好友的**最近 50 张照片**，好友发图时会自动实时同步（也可随时点击右上角 **刷新** 手动同步）。
- 轻触任意照片进入 **全屏预览**，可查看完整配文、脱敏后的文件大小与 SHA-256 指纹；点击背景、关闭按钮或按 `Esc` 退出。
- 所有照片均采用 **5 分钟短效签名链接**；若停留较久导致链接过期，重新加载或轻触卡片即可自动刷新签名。

### 7. 本地演示模式体验（无需配置 Supabase）

未配置 `.env.local` 时，应用会自动进入 **本地演示模式**（数据保存在浏览器 `localStorage`，但 **Rust/WASM 脱敏引擎真实运行**），适合快速体验完整流程：

| 体验项目 | 操作方式 |
| :--- | :--- |
| **模拟 6 位验证码登录** | 输入任意邮箱 → 点击黄色提示条中的 **一键填入** 完成登录 |
| **实时好友推图** | 点击顶部演示横幅的 **模拟好友发图**，体验 Realtime 卡片流推送 |
| **动态码直连好友** | 打开 **好友 → 动态码**，点击填入示例码 `CHM8DEMO` 解锁好友「陈桉」及其照片 |
| **邮箱申请审批流** | 打开 **好友 → 邮箱申请**，可同意「阿禾」的来信申请，或向 `suye@chime.demo`（苏叶）发送申请后点击 **演示：模拟对方同意** |
| **真实 Rust/WASM 脱敏** | 拍一张或从相册选一张真实照片，在预览弹窗中查看真实的 EXIF/GPS 剥离报告与 SHA-256 指纹 |

---

## 快速开始与部署

### 第一步：本地启动（开箱演示）

```bash
npm install
npm run dev
```

打开终端输出的地址（默认 `http://localhost:5173`）。未配置环境变量时会自动进入**本地演示模式**。

### 第二步：初始化 Supabase 生产后端

1. 前往 [Supabase](https://supabase.com/) 创建新项目。
2. 打开 **SQL Editor**，复制并执行仓库根目录的 [`supabase_schema.sql`](supabase_schema.sql)（幂等脚本，会自动建表、创建私有 `photos` Bucket、配置好友隔离 RLS、防枚举 RPC、60 分钟限流触发器，并开启 `posts` / `friendships` / `friend_requests` 的 Realtime）。
3. 配置 6 位数字验证码邮件模板：
   - 打开 **Authentication → Email Templates**。
   - 在 **Magic Link** 与 **Confirm signup** 模板正文中，确保包含 `{{ .Token }}` 变量（例如：`Your ChimeCam login code is: {{ .Token }}`），让新老用户都能直接在 iOS PWA 内输入 6 位验证码登录。
4. 复制环境变量模板并填入项目凭据（可在 **Project Settings → API** 获取）：

```bash
cp .env.example .env.local
```

编辑 `.env.local`：

```dotenv
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-public-key
```

> [!NOTE]
> 当 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY` 均配置为真实值后，ChimeCam 将严格以**生产 Supabase 模式**运行；若仅配置其中一项，页面会提示配置不完整。

### 第三步：部署到 Vercel 或 Cloudflare Pages

1. 将仓库导入 **Vercel** 或 **Cloudflare Pages**（仓库已内置 [`vercel.json`](vercel.json) 与 [`public/_headers`](public/_headers) 安全响应头及 SPA 路由配置）。
2. 构建配置：
   - **Build Command**：`npm run build`
   - **Output Directory**：`dist`
3. 在平台环境变量中添加 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY` 并触发部署。
4. 在 iPhone Safari 打开线上 HTTPS 域名 → **分享 → 添加到主屏幕**。

---

## 开发、测试与重编 WASM

```bash
# 类型检查与代码规范检查
npm run typecheck
npm run lint

# 运行 Vitest 单元测试与真实 WASM 集成测试
npm test

# 生产构建与本地预览
npm run build
npm run preview

# 运行 Rust 原生单元测试（需本机安装 Rust）
npm run test:rust

# 重新编译 Rust/WASM 到 src/wasm/chime_privacy.wasm（需安装 wasm32-unknown-unknown target）
npm run build:wasm

# 重新生成 192×192 / 512×512 PWA 图标
npm run generate:icons
```

---

## 项目结构

```text
chime-cam/
├── README.md                  # 简体中文文档（当前文件）
├── README.en.md               # 英文文档
├── supabase_schema.sql        # Supabase 幂等初始化 SQL（建表、严格好友 RLS、私有桶、限流触发器、RPC、Realtime）
├── .env.example               # 环境变量模板（双项未配时自动启用本地演示模式）
├── vercel.json                # Vercel SPA 路由回退与安全响应头
├── index.html                 # Apple PWA meta、safe-area viewport 与明暗 theme-color
├── vite.config.ts             # Vite + vite-plugin-pwa（自动生成 Service Worker 与 manifest）
├── public/
│   ├── manifest.json          # ChimeCam standalone PWA 清单
│   ├── _headers               # Cloudflare Pages 安全与缓存响应头
│   └── icon-192.png / 512.png # 应用图标
├── rust-privacy/              # 客户端 Rust/WASM 隐私脱敏源码（JPEG/PNG/WebP 过滤 + SHA-256，零外部依赖）
├── scripts/                   # WASM 重编译（build-wasm.mjs）与图标生成脚本
└── src/
    ├── wasm/chime_privacy.wasm # 预编译 WASM 二进制（云端部署免装 Rust）
    ├── lib/                   # Rust/WASM 桥接、图片压缩管道、二维码工具、Supabase / 本地演示双后端
    ├── components/            # 认证页、卡片流、悬浮快门、脱敏预览弹窗、好友抽屉、全屏预览
    └── __tests__/             # Vitest 单元与真实 WASM 集成测试
```

## 开源协议

本项目基于 [GNU General Public License v2.0](LICENSE) 开源。
