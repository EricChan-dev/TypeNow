# 每日错题任务 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在首页每日任务中增加一个以北京时间自然日为准、与真实复习队列一致的每日错题复习任务，并在数据失败时明确降级而不误报完成。

**Architecture:** 复用现有 `review_queue`、`sentences` 和 `practice_records`，不新增任务表或把任务完成写入 `task_logs`。服务端在 `/api/home/stats` 一次返回当天到期数量和当天真实复习记录数；到期条件必须复制 `/api/review/queue` 的 `pending + next_review_at <= now + usableSentence + alive sentence` 口径。真实复习行为仅由 `practice_records.is_review = 1` 判定，因为 `ReviewClient` 完成每题时先调用 `/api/review/complete` 再调用 `/api/practice/record`，普通练习与错题入队不能推断为复习。首页以独立的可测试纯函数判定 loading/error/待练/暂无/完成，并将任务行链接到 `/home/review`。

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Drizzle ORM/MySQL, Vitest, existing `toShanghaiDateStr` and `usableSentenceSql` helpers.

---

## 现状核查与必须遵守的口径

- `src/lib/db/schema.ts:527-570`：`practice_records.isReview` 是 `tinyint`，`review_queue.status` 是字符串枚举语义（实际值 `pending`/`done`），`nextReviewAt` 可空；`review_queue` 只有 `(user_id, sentence_id)` 唯一键，没有“每日任务完成”表。
- `src/app/api/review/queue/route.ts:35-45,94-104`：实际入口只返回 `status = 'pending'` 且 `next_review_at <= new Date()` 的记录，并联结可用句子；带课程范围时还要求有效课节/课程。每日任务无范围时至少复用 `usableSentenceSql` 与 `aliveSentence`，否则徽标可能显示有题但入口为空。
- `src/app/api/review/list/route.ts:24-33,56-84`：列表/计数也应过滤可用句子；不要直接使用现有 `/api/home/stats` 的 `pendingReviews`，它目前只按 `user_id + pending`，包含未来到期项、脏句和软删除句子。
- `src/components/home/ReviewClient.tsx:86-109,138-166` 与 `src/lib/review-submission.ts:30-56`：复习入口加载 `/api/review/queue`；每题成功复习后写 `practice_records.isReview=true`。因此“当天复习过”查询 `DATE(created_at) = 上海今天 AND is_review = 1`，不能用普通 `practice_records`、`review_queue.created_at` 或队列状态变化代替。
- `src/lib/practice-stats.ts:18-31` 与 `src/app/api/home/stats/route.ts:31-42`：DATETIME 按上海墙上时间存储，日期键必须来自 `toShanghaiDateStr()`；不要使用 UTC `toISOString().slice(0, 10)`，也不要再次 `CONVERT_TZ`。
- 实际 `/home` 路由 `src/app/home/page.tsx:1,18-23` 渲染的是 `HomeClientA`，不是旧版 `HomeClient`；旧版仅因源码断言测试保留，不参与首页渲染。真实首页数据流在 `src/components/home/HomeClientA.tsx:70-139`，共享 `StatsData` 在 `src/components/home/home-a-utils.ts:7-44`。失败时 `HomeClientA` 将 `stats=null` 并显示 `ha-error`（`HomeClientA.tsx:318-324`）；新任务不得在 `stats=null` 时回退到完成状态。真实每日任务区域在 `src/components/home/HomeClientA.tsx:276-304,519-535`，当前第三项“清理待复习错题”错误地使用 `pendingReviews === 0`，必须替换为新状态判定；不能只修改未挂载的 `HomeClient.tsx`。

## 文件清单

- Modify: `src/app/api/home/stats/route.ts` — 增加每日到期错题与当天真实复习计数，复用上海日期和可用句子 SQL。
- Modify: `src/components/home/home-a-utils.ts` — 扩展实际首页共享 `StatsData`，增加 `reviewDueCount` 与 `reviewedToday`。
- Modify: `src/components/home/HomeClientA.tsx` — 实际 `/home` 首页接入任务状态纯函数、替换现有错误的 `pendingReviews === 0` 任务项、提供 `/home/review` 跳转及安全降级。
- Do not modify for this feature: `src/components/home/HomeClient.tsx` — 旧版未被 `src/app/home/page.tsx` 渲染，仅因既有源码测试保留。
- Create: `src/lib/home-review-task.ts` — 纯函数定义任务状态和展示模型，避免把边界判定埋在 JSX；供 Vitest 覆盖跨日、未来到期、错误未知等规则。
- Create: `src/__tests__/home-review-task.test.ts` — 任务状态单测。
- Modify: `src/__tests__/admin-learning-route-isolation.test.ts` only if shared test fixtures/types are changed (otherwise do not touch).
- No migration: 现有字段已足够；不要新增 `task_logs` 类型或修改生产数据。

### Task 1: 先锁定每日任务的纯业务判定

**Files:**
- Create: `src/lib/home-review-task.ts`
- Test: `src/__tests__/home-review-task.test.ts`

- [ ] **Step 1: 定义可序列化输入和状态类型。** 使用以下稳定接口，输入只含已聚合的事实：

```ts
export interface HomeReviewTaskFacts {
  dueCount: number
  reviewedToday: number
}

export type HomeReviewTaskStatus = "loading" | "error" | "due" | "empty" | "completed"

export interface HomeReviewTaskView {
  status: HomeReviewTaskStatus
  count: number | null
  label: string
}
```

`loading`/`error` 输入不接受伪造的事实；成功事实中 `dueCount > 0` 优先显示待练数量，只有 `dueCount === 0 && reviewedToday > 0` 才是 `completed`，`dueCount === 0 && reviewedToday === 0` 是 `empty`。负数、NaN、Infinity 统一按 0 处理，避免坏响应显示负题数。

- [ ] **Step 2: 先写失败测试。** 在 `src/__tests__/home-review-task.test.ts` 覆盖以下精确用例：

```ts
import { describe, expect, it } from "vitest"
import { homeReviewTaskView } from "@/lib/home-review-task"

describe("homeReviewTaskView", () => {
  it("数据加载中不显示完成", () => expect(homeReviewTaskView({ phase: "loading" })).toEqual({ status: "loading", count: null, label: "加载中…" }))
  it("统计失败显示未知且不显示完成", () => expect(homeReviewTaskView({ phase: "error" })).toEqual({ status: "error", count: null, label: "数据暂不可用" }))
  it("有到期错题显示待练数量", () => expect(homeReviewTaskView({ phase: "ready", dueCount: 3, reviewedToday: 0 })).toEqual({ status: "due", count: 3, label: "待练 3 题" }))
  it("无到期且今天没有复习显示暂无错题，不算完成", () => expect(homeReviewTaskView({ phase: "ready", dueCount: 0, reviewedToday: 0 })).toEqual({ status: "empty", count: 0, label: "暂无错题" }))
  it("今天复习过且队列清空才显示完成", () => expect(homeReviewTaskView({ phase: "ready", dueCount: 0, reviewedToday: 2 })).toEqual({ status: "completed", count: 0, label: "已完成" }))
  it("仍有到期项时复习过也必须继续显示待练", () => expect(homeReviewTaskView({ phase: "ready", dueCount: 1, reviewedToday: 9 })).toMatchObject({ status: "due", count: 1 }))
  it("坏数字按零处理，不能制造已完成", () => expect(homeReviewTaskView({ phase: "ready", dueCount: Number.NaN, reviewedToday: Number.POSITIVE_INFINITY })).toEqual({ status: "empty", count: 0, label: "暂无错题" }))
})
```

- [ ] **Step 3: 运行测试确认先失败。** 运行 `pnpm vitest run src/__tests__/home-review-task.test.ts`；预期因 `@/lib/home-review-task` 不存在而 FAIL。

- [ ] **Step 4: 实现最小纯函数。** 导出 `homeReviewTaskView(input: { phase: "loading" | "error" | "ready"; dueCount?: number; reviewedToday?: number }): HomeReviewTaskView`；`phase !== "ready"` 先返回对应状态，再通过 `finiteNonNegative` 归一化数字，严格按上述优先级返回中文标签。不要在此文件读取时间、数据库或路由。

- [ ] **Step 5: 运行单测。** 运行 `pnpm vitest run src/__tests__/home-review-task.test.ts`；预期 7 个用例 PASS。

- [ ] **Step 6: 提交纯逻辑。** `git add src/lib/home-review-task.ts src/__tests__/home-review-task.test.ts && git commit -m "test: define home daily review task states"`

### Task 2: 在真实首页统计中增加准确的服务端事实

**Files:**
- Modify: `src/app/api/home/stats/route.ts:4-24,46-64,93-102,340-363`
- Test: `src/__tests__/home-review-task-route.test.ts` (create if route-level query construction is testable in existing conventions)

- [ ] **Step 1: 在统计查询旁写清楚两个独立口径。** `reviewDueToday` 使用与 `src/app/api/review/queue/route.ts` 相同的条件：`reviewQueue.userId = userId`、`status = 'pending'`、`nextReviewAt <= now`，并通过 `INNER JOIN sentences` 同时附加 `usableSentenceSql(sentences.chinese, sentences.english)` 与 `aliveSentence`。注意 `nextReviewAt` 为 NULL 时不应命中 `<= now`。

- [ ] **Step 2: 使用应用侧上海“现在”作为查询上界。** 在现有 `today`/`todayStart` 附近定义 `const now = new Date()`，复用同一个 `now` 给到期查询；`reviewedToday` 查询 `practiceRecords.userId = userId AND practiceRecords.isReview = 1 AND practiceRecords.createdAt >= todayStart AND practiceRecords.createdAt < tomorrowStart`。用 `shiftShanghaiDate(today, 1)` 构造 `tomorrowStart`，避免 `DATE()` 随连接时区漂移。

- [ ] **Step 3: 将两个查询放入既有 `Promise.all`，并把响应字段命名为 `reviewDueCount`、`reviewedToday`。** 保留原有 `pendingReviews`，因为词汇卡目前依赖它；不要把它悄悄改成到期口径而影响其他 UI。响应值统一 `Number(...)`，数据库故障仍让整个 route 返回 500，由客户端进入 error/unknown 状态。

- [ ] **Step 4: 确认 SQL 构造不会遗漏软删除/脏句过滤。** 若 Drizzle `aliveSentence` 与 `usableSentenceSql` 不能直接复用到新增查询，抽出一个只返回 `SQL` 的共享 helper，而不是复制一套略有差异的条件；该 helper 的条件必须与 `review/queue` 同步。不要用 `review_queue` 全表 count，因为那会把未来任务、下架句和空句算进去。

- [ ] **Step 5: 增加 route/SQL 回归验证。** 若仓库现有 route mock 能断言查询输入，覆盖：`pending + due + usable` 命中、未来 `next_review_at` 不命中、`done` 不命中、软删除/脏句不命中；`is_review=0` 的普通练习不计，`is_review=1` 跨上海午夜按 `todayStart/tomorrowStart` 正确归属。若无法稳定 mock Drizzle，至少在测试中读取真实 route 源码断言关键字段/谓词，并将 SQL 口径写入测试注释；不要声称已经连接生产库验证。

- [ ] **Step 6: 运行相关测试。** `pnpm vitest run src/__tests__/home-review-task.test.ts src/__tests__/home-review-task-route.test.ts`；预期 PASS。若 route 测试未创建，应运行现有 home stats/admin isolation 相关测试并记录原因。

- [ ] **Step 7: 提交服务端统计。** `git add src/app/api/home/stats/route.ts src/__tests__/home-review-task-route.test.ts && git commit -m "feat: expose due and completed review task facts"`

### Task 3: 在首页渲染每日错题任务和安全降级

**Files:**
- Modify: `src/components/home/home-a-utils.ts:7-44` — shared actual-home `StatsData` type.
- Modify: `src/components/home/HomeClientA.tsx:70-139,276-304,519-535` — actual rendered `/home` task UI and fetch/error behavior.
- Do not modify: `src/components/home/HomeClient.tsx` (legacy, not rendered by `src/app/home/page.tsx`).
- Test: `src/__tests__/home-review-task.test.ts` (extend pure view tests only; do not unit-test React in node Vitest)

- [ ] **Step 1: 扩展实际首页共享 `StatsData`（`src/components/home/home-a-utils.ts:7-44`）。** 增加必填字段 `reviewDueCount: number` 与 `reviewedToday: number`，并保持 `pendingReviews` 原语义。不要使用 `?? 0` 作为请求失败的替代；`stats === null` 必须走 `error`。

- [ ] **Step 2: 在实际渲染的 `HomeClientA`（`src/components/home/HomeClientA.tsx:70-139,276-304,519-535`）接入纯函数。** 引入 `homeReviewTaskView`，按 `stats === null ? (fetchError ? "error" : "loading") : "ready"` 生成 view。成功响应缺少两个新字段时应视为统计数据无效并抛错/进入 `fetchError`，而不是把缺失字段当 0；这样旧服务端产物不会误报“暂无/已完成”。

- [ ] **Step 3: 在“今日打卡 + 每日任务”并排区域加入任务行。** 任务行必须是可聚焦的 `<Link href="/home/review">`，标签至少包含“每日错题”与 view.label；`due` 状态展示 `count`，`empty` 显示“暂无错题”，`completed` 显示“已完成”，`loading/error` 显示对应未知态且不得显示完成图标。`empty` 不应使用绿色完成色，也不可标记 `aria-checked=true`。

- [ ] **Step 4: 处理点击和数据刷新。** 所有状态都可以进入 `/home/review`；有到期题时进入实际错题复习入口。复习返回首页后依赖已有 `fetchStats` 刷新事实，确保完成状态来自数据库而非本地乐观设置。不要新增 localStorage、task_logs 写入或客户端“点击即完成”。

- [ ] **Step 5: 保持分享卡和旧任务区域行为。** 现有 `ShareCard` 的“每日任务已精简”不是删除分享入口的授权；新增每日错题时不得重复渲染分享任务，也不要把任务状态塞进 `VocabCard.pendingReviews`，因为后者目前是全部 pending review 的词汇/通用统计展示。

- [ ] **Step 6: 浏览器验收（非 Node 单测）。** 启动已有开发服务并使用 `http://localhost:3000`（不要启动第二个 Next 实例），用真实开发会话或测试账号验证：有到期题、无题、复习后清空、未来到期、上海午夜前后；网络失败时显示“数据加载失败/数据暂不可用”且无完成标记。点击任务行 URL 必须为 `/home/review`。

- [ ] **Step 7: 运行静态检查并提交。** 运行 `pnpm vitest run src/__tests__/home-review-task.test.ts` 与目标文件增量 ESLint：`git show HEAD:src/components/home/HomeClient.tsx | npx eslint --stdin --stdin-filename src/components/home/HomeClient.tsx` 对照修改后 lint；然后 `git add src/components/home/HomeClient.tsx src/lib/home-review-task.ts src/__tests__/home-review-task.test.ts && git commit -m "feat: add daily wrong-question task to home"`。

### Task 4: 完整验收与风险记录

**Files:**
- Modify: `docs/superpowers/plans/2026-11-17-home-review-task.md` only for verified command results and unresolved concerns (do not modify business code in this task).

- [ ] **Step 1: 跑目标测试和类型检查。** 执行 `pnpm vitest run src/__tests__/home-review-task.test.ts src/__tests__/home-review-task-route.test.ts`（若 route 测试不存在，明确记录）；执行项目约定的类型检查命令（先检查 `package.json` 脚本，不能凭空宣称有 `typecheck`）；执行 `pnpm lint`，并按 AGENTS.md 记录 HEAD 既有错误与本改动增量。

- [ ] **Step 2: 检查 spec 覆盖。** 对照 `docs/superpowers/specs/2026-11-17-practice-home-oa-design.md:11-13,28-33`，确认每日任务覆盖北京时间自然日、到期 pending、三种展示态、数据错误、跳转、未来到期和跨日；公众号模板与练习设置属于同一 spec 的其他独立交付，不应在本计划中实现。

- [ ] **Step 3: 保留上线前检查清单。** 上线前用非生产破坏性数据确认：`review_queue` 到期条件和入口相同；复习提交的两步写入成功后 `reviewedToday` 增加；普通练习不会增加；跨上海日界归属正确；服务端失败不显示完成。明确不能通过 UI “看到绿色”推断生产送达，也不能用测试数据修改生产库。

## Exact concerns / blockers to report

1. **当前 `pendingReviews` 不能直接用于每日任务。** `src/app/api/home/stats/route.ts:93-102` 只过滤 `user_id + status='pending'`，包含未来到期项，并且没有 `next_review_at <= now`、可用句子和软删除条件；直接复用会违反 spec 的“和实际复习入口条件保持一致”。实际 `/home` 由 `src/app/home/page.tsx:1,21` 挂载 `HomeClientA`，其 `src/components/home/HomeClientA.tsx:300-303` 当前把该宽泛数量误当“清理待复习错题”完成条件；计划必须改 `HomeClientA`/`home-a-utils`，不是未挂载的 `HomeClient`。
2. **当前没有独立的复习完成日志。** 只能依赖 `practice_records.is_review=1`；该字段已存在且由 `ReviewClient` 写入，但“复习完成”并非原子单表事件：`review/complete` 成功后 `practice/record` 可能失败，计划必须明确这是“已记录复习行为”的口径，并通过既有重试机制补写，不能把 `/review/complete` 的队列更新单独当完成。
3. **队列状态可能被同日复习重新排到未来。** 任务状态要求“当天进行过错题复习且到期队列已清空”时完成，因此查询的是当前到期数 + 当天 `isReview` 记录，不是“当天是否存在任何队列行”。低评分复习会让该句继续 pending，但 `next_review_at` 未来，任务仍应显示剩余到期数为 0 后的“已完成”。
4. **软删除/脏内容必须同时过滤。** `/api/review/queue` 用 `usableSentenceSql` 和 `aliveSentence`；若任务只 count `review_queue`，首页会显示待练但入口为空。`review/list` 的三个 count 目前也有部分条件不一致，不能盲目复制其 SQL。
5. **“当天”不能用浏览器本地日期或 UTC。** `toShanghaiDateStr`/`todayStart`/`tomorrowStart` 是唯一可接受的日期口径；MySQL DATETIME 已按上海墙上时间存储，重复 `CONVERT_TZ` 会错一天/八小时。
6. **统计失败不能回退到 0。** `HomeClient` 当前失败时 `stats=null`；新字段缺失或 `/api/home/stats` 500 必须显示加载失败/未知，不得渲染“暂无错题”或“已完成”。
7. **没有新增迁移的理由。** 现有 `practice_records.is_review`、`review_queue.next_review_at/status` 已覆盖需求；新增 `task_logs` 会把“用户做过复习”和“任务领奖”混为一谈，并引入不必要的幂等/生产迁移风险。
8. **规格的 UI 插入位置需产品确认。** 当前首页注释称“每日任务”已被精简为分享动作；实现者应在现有“今日打卡 + 每日任务”布局中添加明确的每日错题行，不能删除或重命名 ShareCard，也不能与词汇待复习数字混淆。
9. **测试边界。** Vitest 为 Node 环境，不能可靠渲染 React；任务状态放纯函数单测，UI/跳转/刷新在浏览器验收。不得用真实微信发送、生产数据破坏性测试或把 route mock 通过误报成数据库实测。
