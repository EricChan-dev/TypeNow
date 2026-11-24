# 手机号密码登录与微信扫码优先 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在保留微信、短信、手机号绑定和开发旁路的前提下，新增安全的手机号密码登录、设置密码与短信重置密码，并把桌面端微信扫码登录做成首屏默认主入口。

**Architecture:** 认证逻辑分为密码策略/哈希库、验证码用途、密码 API 和现有会话库四层；路由只负责输入校验、限流和业务编排，不自行实现哈希。密码使用 Node 内置 `crypto.scrypt`（随机盐、固定参数、`timingSafeEqual`），数据库只存格式化哈希字符串。登录页保留现有微信二维码组件和手机号短信链路，新增手机号面板状态机：默认密码登录，短信登录和忘记密码为面板内次级路径。

**Tech Stack:** Next.js 16.2.4 App Router、React 19.2.4、Drizzle ORM 0.45.2、MySQL 8、Node `crypto.scrypt`、Vitest、现有 `SmsSlider`/微信 OA 二维码轮询。

---

## 文件边界与变更清单

- Create: `src/lib/auth/password.ts` — 密码规则、scrypt 哈希格式化、校验。
- Create: `src/app/api/auth/login-password/route.ts` — 手机号密码登录。
- Create: `src/app/api/auth/set-password/route.ts` — 已登录/短信验证后的首次设置密码。
- Create: `src/app/api/auth/reset-password/route.ts` — 重置验证码验证与密码重置。
- Create: `src/__tests__/password-auth.test.ts` — 密码规则、哈希、会话失效和 API 契约测试。
- Create: `db/migrations/00083_user_password_hash.sql` — 生产手工迁移。
- Modify: `src/lib/db/schema.ts:31-202` — `users.passwordHash` 可空字段。
- Modify: `db/schema-snapshot.sql` — 同步 `users.password_hash` 结构快照。
- Modify: `src/lib/auth/session.ts:82-113` — 增加删除用户全部数据库会话的集中函数。
- Modify: `src/app/api/auth/send-sms/route.ts` — 校验并保存 `login`/`reset_password`/`set_password` 用途。
- Modify: `src/app/api/auth/verify-code/route.ts` — 保持短信登录兼容，同时严格按用途消费验证码。
- Modify: `src/components/auth/LoginForm.tsx` — 微信扫码默认主面板、手机号密码面板、短信/重置切换。
- Modify: `src/app/login/page.tsx` — 桌面首屏副标题和 initial state 文案保持扫码优先；微信内 OAuth/触屏逻辑不变。
- Modify: `src/app/login/login.css` — 增加扫码主视觉、次级手机号入口和面板返回样式，仅增量修改既有作用域。
- Modify: `src/__tests__/login-page-redesign.test.ts` — 钉住扫码优先、密码自动填充和弱化短信入口。
- Modify: `package.json` — 不新增密码哈希依赖；仅在需要时不改 scripts。

与本需求无关的既有修改不得加入提交：`src/components/home/learn/SpeakingPractice.tsx`、`src/components/home/learn/InlineSpeakingBar.tsx`、`src/components/home/learn/practice-ui-tuning.css`、`src/components/home/learn/SpeakingScoreCardParts.tsx`。

---

### Task 1: 先建立密码策略与 scrypt 单元测试

**Files:**
- Create: `src/__tests__/password-auth.test.ts`
- Create: `src/lib/auth/password.ts`

- [ ] **Step 1: 写失败测试，锁定密码规则和哈希格式**

```ts
import { describe, expect, it } from "vitest"
import { hashPassword, verifyPassword, validatePassword } from "@/lib/auth/password"

describe("password policy", () => {
  it("accepts 8-32 chars containing letters and digits", () => {
    expect(validatePassword("abc12345")).toEqual({ ok: true })
    expect(validatePassword("Abc123!@")).toEqual({ ok: true })
    expect(validatePassword("a1".repeat(16))).toEqual({ ok: true })
  })
  it("rejects length, single-class, weak and whitespace-only values", () => {
    for (const value of ["a1", "a".repeat(8), "1".repeat(8), "password", "12345678", "        ", "a1".repeat(17)]) {
      expect(validatePassword(value).ok).toBe(false)
    }
  })
})

describe("scrypt password storage", () => {
  it("stores no plaintext and verifies the encoded hash", async () => {
    const hash = await hashPassword("Abc123!@");
    expect(hash).toMatch(/^scrypt\\$1\\$N=16384,r=8,p=1\\$[^$]+\\$[^$]+$/)
    expect(hash).not.toContain("Abc123!@")
    expect(await verifyPassword("Abc123!@", hash)).toBe(true)
    expect(await verifyPassword("Wrong123!", hash)).toBe(false)
  })
  it("uses a different random salt for repeated hashes", async () => {
    expect(await hashPassword("Abc123!@")).not.toBe(await hashPassword("Abc123!@"))
  })
})
```

- [ ] **Step 2: 运行失败测试**

Run: `pnpm vitest run src/__tests__/password-auth.test.ts`
Expected: FAIL because `src/lib/auth/password.ts` does not exist.

- [ ] **Step 3: 实现最小密码库**

`src/lib/auth/password.ts` 必须导出 `validatePassword(value: string): { ok: true } | { ok: false; code: string }`、`hashPassword(value: string): Promise<string>` 和 `verifyPassword(value: string, encoded: string): Promise<boolean>`。使用 `crypto.randomBytes(16)` 生成盐，`crypto.scrypt` 参数固定为 `{ N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 }`，派生 64 字节；编码为 `scrypt$1$N=16384,r=8,p=1$<base64url salt>$<base64url digest>`。规则按 Unicode 字符长度检查 8–32、至少一个 ASCII 字母和数字、拒绝全空白、纯字母、纯数字以及 `password`/`12345678`/`qwerty` 等明显弱值；比较时使用 `timingSafeEqual`，格式或参数不合法直接返回 false。

- [ ] **Step 4: 运行通过测试**

Run: `pnpm vitest run src/__tests__/password-auth.test.ts`
Expected: PASS。

- [ ] **Step 5: 只提交本任务文件**

```bash
git add src/lib/auth/password.ts src/__tests__/password-auth.test.ts
git commit -m "feat: add scrypt password policy"
```

---

### Task 2: 增加数据库字段和会话全部失效能力

**Files:**
- Modify: `src/lib/db/schema.ts:34-46`
- Create: `db/migrations/00083_user_password_hash.sql`
- Modify: `db/schema-snapshot.sql` 中 `CREATE TABLE users` 的字段区域
- Modify: `src/lib/auth/session.ts:82-113`

- [ ] **Step 1: 写字段与会话测试**

在 `src/__tests__/password-auth.test.ts` 增加源码契约断言：schema 包含 `passwordHash: varchar("password_hash", { length: 255 })`，迁移包含 `ADD COLUMN password_hash VARCHAR(255) NULL AFTER phone`，session 库导出 `deleteAllUserSessions(userId: string): Promise<void>`。

- [ ] **Step 2: 实现字段和迁移**

在 `users` 的 `phone` 后加入 `passwordHash: varchar("password_hash", { length: 255 })`。迁移内容必须包含可重复执行保护、回滚说明注释，并使用：

```sql
ALTER TABLE users ADD COLUMN password_hash VARCHAR(255) NULL AFTER phone;
```

若仓库生产 MySQL 不支持 `ADD COLUMN IF NOT EXISTS` 的目标版本，则执行前由发布人确认列不存在；迁移注释写明存量值保持 NULL、生产需先备份并手工执行。快照同步同名列。

- [ ] **Step 3: 实现集中会话删除**

在 `session.ts` 使用 `db.delete(sessions).where(eq(sessions.userId, userId))` 导出 `deleteAllUserSessions`；数据库未配置时安全返回，不能删除开发旁路 cookie 的语义。重置接口将先调用它，再调用现有 `createSession`。

- [ ] **Step 4: 运行类型与单元检查并提交**

Run: `pnpm vitest run src/__tests__/password-auth.test.ts && pnpm exec tsc --noEmit`
Expected: PASS。

```bash
git add src/lib/db/schema.ts db/migrations/00083_user_password_hash.sql db/schema-snapshot.sql src/lib/auth/session.ts src/__tests__/password-auth.test.ts
git commit -m "feat: persist password hashes and revoke sessions"
```

上线顺序：生产先备份并手工执行 `db/migrations/00083_user_password_hash.sql`，重新生成 `db/schema-snapshot.sql`，再发布依赖该列的应用代码。

---

### Task 3: 给验证码增加用途边界并保持短信登录兼容

**Files:**
- Modify: `src/app/api/auth/send-sms/route.ts`
- Modify: `src/app/api/auth/verify-code/route.ts`
- Modify: `src/__tests__/password-auth.test.ts`

- [ ] **Step 1: 写用途隔离测试**

覆盖：发送接口只接受 `login`、`reset_password`、`set_password`；验证码查询必须同时匹配 `phone`、`code`、`purpose`、未使用和未过期；`login` 验证码不能用于 reset，`reset_password` 不能创建登录会话；现有无 purpose 请求按 `login` 兼容。

- [ ] **Step 2: 扩展数据模型并更新路由**

在 `verification_codes` 增加用途字段（如 schema/migration 同步新增 `purpose VARCHAR(24) NOT NULL DEFAULT 'login'`），发送端对未知用途返回稳定 `invalid_purpose`，所有原有限流、滑块校验、测试账号路径保持不变。验证码消费必须在成功分支原子标记 used，不能让密码路由直接复用登录消费逻辑。

- [ ] **Step 3: 运行认证回归测试**

Run: `pnpm vitest run src/__tests__/password-auth.test.ts src/__tests__/login-page-redesign.test.ts`
Expected: PASS。

- [ ] **Step 4: 提交用途隔离**

```bash
git add src/app/api/auth/send-sms/route.ts src/app/api/auth/verify-code/route.ts src/lib/db/schema.ts db/schema-snapshot.sql src/__tests__/password-auth.test.ts
git commit -m "feat: scope sms codes by authentication purpose"
```

---

### Task 4: 实现手机号密码登录 API

**Files:**
- Create: `src/app/api/auth/login-password/route.ts`
- Modify: `src/__tests__/password-auth.test.ts`

- [ ] **Step 1: 写路由契约测试**

覆盖缺字段/手机号非法、账号不存在、密码错误、`password_hash IS NULL` 返回 `password_not_set`、成功创建现有 session、密码和完整手机号不写日志。不存在账号不得创建用户。错误凭证使用统一 `invalid_credentials`，避免账号枚举；按手机号/IP 复用或新增独立失败限流，响应统一 `429 rate_limited`。

- [ ] **Step 2: 实现 POST handler**

读取 JSON `{ phone, password, nextPath }`，复用现有手机号规范化和站内 `nextPath` 校验；查询 users，存在哈希时调用 `verifyPassword`，无账号或校验失败返回统一错误；无哈希返回 `password_not_set`。成功只调用现有 `createSession(user.id)`，返回 `{ ok: true, nextPath }`。开发旁路不被密码接口绕过生产认证。

- [ ] **Step 3: 运行测试和类型检查**

Run: `pnpm vitest run src/__tests__/password-auth.test.ts && pnpm exec tsc --noEmit`
Expected: PASS。

- [ ] **Step 4: 提交**

```bash
git add src/app/api/auth/login-password/route.ts src/__tests__/password-auth.test.ts
git commit -m "feat: add phone password login api"
```

---

### Task 5: 实现设置密码和短信重置密码 API

**Files:**
- Create: `src/app/api/auth/set-password/route.ts`
- Create: `src/app/api/auth/reset-password/route.ts`
- Modify: `src/__tests__/password-auth.test.ts`

- [ ] **Step 1: 写设置/重置测试**

覆盖当前 session 用户首次设置成功、已有密码不能被 set-password 覆盖、短信验证后设置成功、不存在账号不创建、reset 用途验证码成功、错误/过期/重复验证码失败、重置后旧 session 全部失效且当前新 session 有效。

- [ ] **Step 2: 实现首次设置密码**

`set-password` 接受 `{ password, confirmPassword }`，要求已登录 session 或本次短信登录产生的服务端验证结果；校验规则和确认值后仅在 `passwordHash IS NULL` 时写哈希，已有密码返回 `password_already_set`。不接受登录用途验证码冒充 reset；不返回哈希。

- [ ] **Step 3: 实现重置密码**

`reset-password` 接受 `{ phone, code, password, confirmPassword }`，只查询 `purpose='reset_password'` 的验证码，成功后在同一业务流程中写新哈希、删除用户全部 sessions、创建当前 session；用户不存在、验证码失败和手机号未注册使用不泄露账号的稳定错误语义。验证码成功消费后不可重复使用。

- [ ] **Step 4: 运行测试并提交**

Run: `pnpm vitest run src/__tests__/password-auth.test.ts && pnpm exec tsc --noEmit`
Expected: PASS。

```bash
git add src/app/api/auth/set-password/route.ts src/app/api/auth/reset-password/route.ts src/__tests__/password-auth.test.ts
git commit -m "feat: add password setup and reset flows"
```

---

### Task 6: 将登录页改为微信扫码首屏主入口

**Files:**
- Modify: `src/components/auth/LoginForm.tsx`
- Modify: `src/app/login/page.tsx`
- Modify: `src/app/login/login.css`
- Modify: `src/__tests__/login-page-redesign.test.ts`

- [ ] **Step 1: 写页面回归断言**

新增断言：桌面默认 tab 为 `wechat`；存在“使用微信扫码登录”和二维码状态文案；存在“手机号登录”次级入口；手机号面板含 `autocomplete="username"`、`autocomplete="current-password"`；短信入口只在手机号面板；存在返回微信扫码的按钮；微信面板继续传 `onLoginSuccess={handleWechatSuccess}`，并保留原文“请使用微信扫码关注公众号登录”和“关注公众号后自动登录，无需手动确认”。

- [ ] **Step 2: 实现状态机**

保留 `LoginTab = 'wechat' | 'phone'`，新增手机号子状态 `'password' | 'sms' | 'reset'`。桌面和非触屏默认微信；微信内置浏览器仍按现有自动 OAuth；非微信触屏仍默认手机号短信路径。桌面扫码面板使用 `WeChatQRCode active={loginTab === 'wechat'}`；手机号入口以低视觉权重按钮进入，手机号面板默认密码表单；短信和忘记密码仅在手机号面板内部；密码成功/短信成功统一走现有站内 next 校验；重置完成后显示服务端返回的 nextPath。手机号面板提供“返回微信扫码登录”。

- [ ] **Step 3: 增加表单安全属性和视觉层级**

密码登录表单使用 `autocomplete="username"` 和 `autocomplete="current-password"`；设置/重置使用 `autocomplete="new-password"`。不得将密码写入 URL、localStorage、埋点或日志。CSS 只新增扫码主卡、二维码状态、次级手机号入口和返回按钮样式，不能重新设计左侧舞台或修改无关学习页面。

- [ ] **Step 4: 运行页面回归测试**

Run: `pnpm vitest run src/__tests__/login-page-redesign.test.ts src/__tests__/qr-login-analytics.test.ts src/__tests__/login-motion.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交页面改版**

```bash
git add src/components/auth/LoginForm.tsx src/app/login/page.tsx src/app/login/login.css src/__tests__/login-page-redesign.test.ts
git commit -m "feat: make wechat qr login the primary entry"
```

---

### Task 7: 完成 API/数据库/浏览器验证

**Files:**
- Modify only failing files from Tasks 1–6; do not stage unrelated work.
- Test: `src/__tests__/password-auth.test.ts`, existing auth tests, browser login page.

- [ ] **Step 1: 运行完整单元测试**

Run: `pnpm test`
Expected: all Vitest unit tests pass; any failure must be fixed without touching the four unrelated SpeakingPractice files.

- [ ] **Step 2: 运行类型检查和生产构建**

Run: `pnpm exec tsc --noEmit && pnpm build`
Expected: type check and Next build succeed without数据库连接异常；构建期动态 cookies 信号仍由 `unstable_rethrow` 正确透传。

- [ ] **Step 3: 浏览器验证核心路径**

使用 `http://localhost:3000`（不要使用 `127.0.0.1`）验证：桌面打开即显示二维码主入口；二维码加载/刷新/过期/已扫码状态可见；手机号入口弱化且进入密码表单；浏览器可识别 username/current-password；短信入口、忘记密码、返回扫码可用；移动非微信仍进入短信路径；微信内仍自动 OAuth；`/bind-phone` 硬闸和开发旁路未回归。

- [ ] **Step 4: 检查生产迁移交付说明**

确认发布说明明确：先备份生产库，手工执行 `00083_user_password_hash.sql` 及验证码用途迁移，核对 `users.password_hash` 与 `verification_codes.purpose`，重新导出 `db/schema-snapshot.sql`，再部署应用。

- [ ] **Step 5: 最终只提交本需求文件并检查状态**

```bash
git diff --check
git status --short
git diff --name-only HEAD~7..HEAD
```

Expected: 本需求提交只包含认证/登录/数据库/测试/计划文件；`SpeakingPractice.tsx`、`InlineSpeakingBar.tsx`、`practice-ui-tuning.css` 和 `SpeakingScoreCardParts.tsx` 仍保持原有未提交状态，不得被加入认证提交。

---

## 计划自审

- **Spec coverage:** 已覆盖微信扫码默认主入口及状态反馈、手机号密码登录、短信备选、浏览器密码管理器自动填充、8–32 位密码规则、存量无密码 `password_not_set`、首次设置密码、短信用途隔离、忘记密码、旧会话全部失效、手机号/IP 限流、账号枚举防护、微信/短信/绑定/开发旁路回归、schema/迁移/快照同步和浏览器验证。
- **Placeholder scan:** 计划没有 TBD、TODO 或“稍后决定”；哈希方案、scrypt 参数、文件、API 输入输出和测试命令均已明确。
- **Type consistency:** 密码库导出 `validatePassword`、`hashPassword`、`verifyPassword`；会话库导出 `deleteAllUserSessions(userId: string): Promise<void>`；所有 API 任务均按这些签名引用；`passwordHash`/`password_hash` 命名在 Drizzle、SQL 和路由边界保持一致。
- **Scope safety:** 现有未提交学习页面文件明确排除；若迁移用途字段实际需要新编号，必须在执行前将计划中的 `00083_user_password_hash.sql` 合并为一个连续且唯一编号的认证迁移，并同步修改本计划中的交付说明，不得覆盖已有迁移。
