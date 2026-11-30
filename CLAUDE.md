@AGENTS.md

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# TypeNow · 喵学社

AI 驱动的中译英打字练习平台。Next.js 16 + React 19 + Tailwind CSS v4 + **MySQL (Drizzle ORM)**。

## Commands

```bash
pnpm dev          # Start dev server（须用 http://localhost:3000，见下方「本地开发要点」）
pnpm build        # Production build
pnpm start        # Start production server
pnpm lint         # Run ESLint
pnpm test         # 单元测试（vitest，node 环境）
pnpm test:e2e     # 端到端测试（需 docker 起 MySQL：pnpm e2e:db:up）
pnpm test:all     # 单元 + e2e
pnpm audit:content
                  # 课程内容只读体检（含各字段覆盖率），加 --json 写出 content-audit.json
```

单元测试位于 `src/__tests__/*.test.ts`。**vitest 配置为 `environment: "node"` 且未启用 jsdom**，
因此只有 node 纯逻辑可被单测；React 组件与 hooks 无法单测，需要浏览器验证时用 `/tmp` 下的
puppeteer 脚本（见「本地开发要点」）。

## Architecture

### App Segments

| Route | Purpose | Auth |
|-------|---------|------|
| `(public)/` | Landing, pricing, terms, privacy | Public |
| `login/` | Phone SMS + WeChat OAuth login | Unauthenticated only |
| `home/` | Main app (dashboard, courses, learn) | Required |
| `admin/` | refine.dev + Ant Design back-office | Separate admin auth |

`home/layout.tsx` is the auth gate: it calls `getUser()` server-side and redirects unauthenticated visitors to `/login`. The profile row is fetched here and passed as props to avoid duplicate DB reads in children.

### Auth Pattern

项目使用自建认证（MySQL + Drizzle），**没有 Supabase 依赖**：

- **Server components / layouts / Server Actions**: `getUser()` / `isDbConfigured()` from `@/app/actions/auth`
- **API routes**: `getSession()` from `@/lib/auth/session` → `SessionInfo | null`，含 `{ sessionId, userId, expiresAt }`
- **统一守卫**：`if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })`
- **数据库未配置**：`if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })`

会话表为 `sessions`，验证码为 `verification_codes`。

登录表单的**开发态判断只由服务端负责**：`LoginForm.tsx` 不做任何本地旁路，
一律请求 `/api/auth/send-sms` 与 `/api/auth/verify-code`；这两个路由各自的
`isDevMode()`（`NODE_ENV === "development" && !DATABASE_URL`）会返回开发态响应。

> 这里曾经有个坑：客户端用 `NEXT_PUBLIC_SUPABASE_URL` 是否存在来判断开发态
> （变量名 `isSupabaseConfigured`）。生产环境恰好还留着那个变量，所以线上
> `isDevMode` 为 false 才没出事；一旦清理该变量，客户端会切到「跳过发送验证码」
> 的旁路 —— 用户永远收不到短信。已于 2026-09-26 移除该旁路。

### Data Model

Drizzle schema 在 `src/lib/db/schema.ts`；增量 DDL 在 `db/migrations/*.sql`，
线上结构快照在 `db/schema-snapshot.sql`。三者的权威顺序与同步约束见 **`db/README.md`**。

核心表：

- `users` — 账号主表（**不叫 `profiles`**）：`phone`、`name`、`level`、`totalScore`、`isPro`、`proExpires`、`diamonds`、`role`、`inviteCode`、`wechatOpenid` 等
- `sentences` — 内容单元：`chinese`、`english`、`words`（JSON 逐词 phonetic/pos/definition）、`chunks`、`dependency_analysis`、`sentence_structure`、`lesson_id`
- `courses` / `lessons` — Course → Lesson → Sentence 三级
- `practice_records` — 每句作答记录；`practice_sessions` — 「上次练到哪」的 lesson 级恢复槽位（`UNIQUE (user_id, lesson_id)`）
- `review_queue` — 间隔重复队列（SM-2 类）
- `user_course_progress` — course 级累计进度（`sentenceCount` 是单调累计值，**不能**当恢复下标用）
- `subscriptions` + `payment_orders` + `partner_commissions` — 微信支付与分销
- `sentence_knowledge` — AI 句子解析缓存（**不叫 `sentence_knowledge_cache`**），按 `sentenceHash` 唯一；路由内缓存查询**先于** AI key 检查，所以未配 key 时缓存命中的句子仍能返回真实内容
- `tts_cache` — 有道 TTS 音频（按 text+voice+speed+volume 的 SHA-256 缓存）
- `wordbook_items` / `word_dictionary_cache` / `user_notes`、`check_ins` / `diamond_logs` / `task_logs`、`posts` / `post_likes`、`analytics_events`

**迁移是手工执行的**：仓库没有迁移执行器（`drizzle.config.ts` 的 `out` 指向不存在的目录，
无 CI，部署脚本不含 SQL 步骤）。新增迁移后需在生产库手动执行 SQL 文件。

### External Integrations

| Service | Used For | Config Env Vars |
|---------|---------|-----------------|
| DeepSeek API | 句子解析、AI 对话/出题 | `DEEPSEEK_API_KEY`（**服务端**，非 `NEXT_PUBLIC_`） |
| Youdao TTS | 句子朗读 | `YOUDAO_APP_KEY`, `YOUDAO_APP_SECRET` |
| Aliyun SMS | 手机验证码 | Aliyun credentials |
| WeChat Open Platform | OAuth 登录 | WeChat app credentials |
| WeChat Pay | 订阅支付 | WeChat Pay credentials |
| Sentry | 错误监控 | `SENTRY_DSN`（`sentry.{client,server,edge}.config.ts` 已接入） |

LLM 调用统一走 `src/lib/llm.ts`（`llmCall()` + `analyzeSentence()`）。TTS 走 `/api/youdao/tts`，
先查 `tts_cache` 再请求有道，然后 upsert。**AI 能力必须设计降级**：未配 key 时应回 503 +
`code: "unconfigured"`（见 `src/lib/knowledge-failure.ts`），不要用占位文案冒充真实结果。

### Admin Panel

`src/app/admin/` is a self-contained refine.dev + Ant Design app. It has its own auth flow (`/admin/login`) independent of the main session. In dev mode (`isDevMode()`), auth is skipped entirely. The layout wraps everything in `<Refine>` + `<ConfigProvider>` for Ant Design theming.

## Code Conventions

### Components

- `"use client"` must be the literal first line of client components
- Named exports only; one component per domain folder (`src/components/<domain>/`)
- Props typed with `interface` defined inline in the same file
- 全局状态**不用 React Context**：跨组件共享的偏好用 `useSyncExternalStore` + 订阅式模块（参考
  `src/lib/sfx.ts`、`src/lib/desktop-only.ts`），数据取用直接 `fetch` 内部 API
- Class merging: always use `cn()` from `@/lib/utils`, never string interpolation
- 注释用中文，重点写**为什么**这样做（约束、踩过的坑），而不是复述代码在做什么

### Theming (Tailwind v4)

Tailwind v4 uses `@theme inline` in `globals.css` to map CSS variables to utility classes. `:root` is dark, `.light` is light. The actual dark-mode background is `#000000` (pure black), not `#0f172a` as older docs state.

Semantic color classes to use: `text-foreground`, `text-muted-foreground`, `bg-card`, `bg-muted`, `border-border`, `text-primary`, `bg-accent`.

**品牌强调色只有一个来源**：`globals.css` 里的 `--brand` / `--brand-strong` / `--brand-soft` /
`--brand-border`（`--primary`、`--accent` 都引用它们）。组件里用 Tailwind 的
`bg-brand` / `text-brand` / `border-brand` / `ring-brand`（可带 `/15` 这类透明度），
**不要再写 `#2563eb`、`#7c5cff`、`violet-*` 这类字面量或色板类** —— 之前就是这里分裂成
「落地页紫、应用内蓝」的。真正的语义色板（词性、时态分类、会员等级徽章、练习页霓虹）不在此列。

### Routing & Navigation

- In-page scrolling: `scrollIntoView({ behavior: "smooth" })` or `window.scrollTo({ top: 0 })`
- Clicking "Home" in nav: `window.scrollTo({ top: 0 })` — not `#hero` anchor
- Cross-page: Next.js `<Link>` or `router.push()`
- Auth-conditional CTAs: `<AuthLink>` component (redirects to `/login` if logged out, `/home` if logged in)
- Toast notifications: `sonner`
- Mobile breakpoint: `lg:` for primary, `sm:` for secondary

### Types

Two type files:
- `src/types/index.ts` — runtime types: `User`, `Sentence`, `Word`, `PracticeRecord`, `ReviewItem`, `PaymentOrder`, `Subscription`, `SCENES`
- `src/types/course.ts` — course system types: `Course`, `Lesson`, `CourseCategory`, `SentenceKnowledge`, `COURSE_CATEGORIES`

## 本地开发要点（踩过的坑）

1. **必须用 `http://localhost:3000`，不要用 `http://127.0.0.1:3000`。** Next 16 dev 会对
   127.0.0.1 源拦截 `/_next/webpack-hmr`，导致 hydration 永不完成——页面会永远停在加载画面，
   而接口其实全部返回 200。这个现象极易误判为后端故障。
2. **开发态登录旁路**：cookie `typenow_session=dev:<userId>` 在 `NODE_ENV === "development"`
   下直接生效，不需要真实登录。这让浏览器 e2e 能对着真实数据跑。
3. **生产库就是唯一的库**（`typenow.cn/typenow`）。没有 staging。任何写操作都要先想清楚。
4. **不要用 `next dev` 起第二个实例**：同一目录下 Next 16 会拒绝启动（检测到已有实例）。
   要换环境变量验证时，得先停掉当前实例。
5. 写 `/tmp` 下的临时脚本请用 shell heredoc；且从 `/tmp` 运行 node 脚本时，
   `node_modules` 解析会失败，需要 `node --input-type=module -e "$(cat /tmp/x.mjs)"` 或把脚本放进仓库目录。
6. `pnpm lint` 在 HEAD 上本就有大量既有报错。评估自己引入的增量时，用
   `git show HEAD:<file> | npx eslint --stdin --stdin-filename <file>` 对比同文件前后数量，
   不要看全局总数。

## 部署

**代码来源是 Gitee**（`gitee` remote → `git@gitee.com:chen_yshuai/type-now.git` 的 `master` 分支），
不再是 GitHub 的 `main`。服务端 `/home/admin/TypeNow` 上已经配好只读部署公钥。

```bash
# 本机：提交后推送到 Gitee
git push origin master

# 服务器：手动部署（必须以 admin 身份，root 的 pm2 空间是空的）
ssh typenow-prod "su - admin -c '/home/admin/TypeNow/deploy.sh'"
```

- `deploy.sh` 默认 `DEPLOY_REMOTE=gitee` / `DEPLOY_BRANCH=master`，需要临时换回 GitHub 时
  `DEPLOY_REMOTE=origin DEPLOY_BRANCH=main .../deploy.sh`；远端缺失会自动 `git remote add`
- 已配 Gitee WebHook（`webhook-server.js` 校验 `X-Gitee-Token`，密钥在服务器 `.env.webhook`），
  但**阿里云轻量防火墙需放行 TCP 9000** 才能让 Gitee 打到 `/webhook`；未放行时只能手动部署
- 部署是「构建到 `.next-staging` → 校验产物 → 两次 rename 换 `.next`」，失败不动线上；
  上一版留在 `.next-prev`，回退：`mv .next .next-broken && mv .next-prev .next && pm2 restart typenow`

### 新主体服务器（miaoxueshe.cn / 121.41.207.136）只能推产物

`miaoxueshe.cn` 跑在另一台 2C2G 的机器上（`121.41.207.136`），`/home/admin/TypeNow` 里
**没有 .git**，且 `next build` 的内存峰值会把这台机器打爆 —— 所以上面那条 `deploy.sh` 的
`git pull + build` 流程在这里走不通，只能用 `scripts/deploy-artifacts.sh`：

```bash
scripts/deploy-artifacts.sh                # 本机构建 → 上传 .next → 原子切换 → 健康检查
SKIP_BUILD=1 scripts/deploy-artifacts.sh   # 复用本机已有 .next
DRY_RUN=1 scripts/deploy-artifacts.sh      # 只打包，不碰服务器
```

- 上传 `.next`（排除 `dev`/`cache`）、运行时 config/package 与 Git 受管 public；本地受管工作区必须干净。远端需要既有 Python 3.8+，只校验、解包和重启，不构建、不安装依赖。
- 同一应用目录用文件锁串行发布；完整旧版本及受管文件备份在 `.deploy-backups/<唯一编号>`，默认保留 2 个成功发布的备份。
- 配置、静态资源在唯一一次正常重启前就位；切换/复制/重启/健康检查失败恢复 `.next`、config/package 和受管 public，并验证恢复后的健康。恢复失败保留 `.deploy-active` 并阻止下一次发布。
- `public/uploads/` 等运行时数据不上传、不删除；只删除旧部署清单中已退出管理的文件，首次无清单只增量覆盖、不猜测删除。未知远端文件保留。
- 锁文件或依赖声明不一致直接中止，`ALLOW_DEPS_CHANGE=1` 已禁止。单进程允许短暂重启窗口，不承诺零停机。详细限制、测试及人工恢复见 [产物发布手册](docs/deploy-artifacts.md)。
- 微信支付平台公钥在服务器 `/home/admin/keys/wechatpay_pub_key.pem`（v3 验签用），不要删

## 文档索引

| 想了解 | 看这里 |
|--------|--------|
| 产品全貌与规划 | [PRD_V3.md](PRD_V3.md) |
| 练习页优化差距、阶段规划、已拍板决策 | [docs/practice-page-alignment-matrix.md](docs/practice-page-alignment-matrix.md)（本地留存，不入库） |
| 页面级设计稿 | [docs/pages/](docs/pages/)、[specs/](specs/)（本地留存，不入库） |
| 技术架构 | [docs/architecture.md](docs/architecture.md) |
| 推广佣金：提现审核、兑换会员、额度与出款流程 | [docs/partner-payout-2026-10.md](docs/partner-payout-2026-10.md) |
| 部署 / 配置 / 脚本 / 目录结构参考 | [docs/deployment.md](docs/deployment.md) · [docs/configuration.md](docs/configuration.md) · [docs/scripts-reference.md](docs/scripts-reference.md) · [docs/project-structure.md](docs/project-structure.md) |
| 文档全量索引（166 个文件分类地图） | [docs/README.md](docs/README.md)（本地留存，不入库） |
| 项目审查结论（问题清单） | [docs/project-audit-2026-11-30.md](docs/project-audit-2026-11-30.md) |
| ~~生产服务器运维笔记~~ | ops-server-notes.md 已丢失（见审查记录 #1），老机知识暂存于本文 §部署，待重建 |
| 批量补 `sentence_structure`（并发/成本/断点续跑/已知坑） | [docs/backfill-sentence-structure.md](docs/backfill-sentence-structure.md) |
| 市场与定价策略 | [docs/strategy.md](docs/strategy.md)（本地留存，不入库） |
| 还没做的事 / 需要人工介入的事 | [docs/TODO.md](docs/TODO.md)（本地留存，不入库） |

## Available Skills

### gstack（工程团队角色）
- `/review` — 代码审查与 bug 查找
- `/qa` — 系统化 QA 测试
- `/ship` — 发布自动化与 PR 创建
- `/cso` — 安全审计（OWASP + STRIDE）
- `/investigate` — 问题排查与根因分析
- `/browse` — 浏览器 UI 交互测试

### superpowers（开发工作流）
- `superpowers:brainstorming` — 需求头脑风暴
- `superpowers:writing-plans` — 编写开发计划
- `superpowers:executing-plans` — 执行开发计划
- `superpowers:systematic-debugging` — 系统化调试
- `superpowers:verification-before-completion` — 完成前验证
