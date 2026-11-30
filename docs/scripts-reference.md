# 脚本参考

> 建立于 2026-11-30。`package.json` 的 41 个 npm 脚本 + `scripts/` 下 160+ 文件的分类地图。
> 跑任何写库脚本前重读 CLAUDE.md「生产库就是唯一的库」——现在是两套生产库（老机 + 新机），想清楚连的是哪个。

## package.json 脚本（按用途分组）

**开发 / 构建 / 测试**

- `dev` / `build` / `start` / `lint` / `test` / `test:watch` / `test:e2e` / `test:all`
- `e2e:db:up` / `e2e:db:down` — e2e 专用 docker MySQL

**内容体检与修复**（多数是「先只读跑一遍 → 确认 → 加 `--apply` 落库」的模式）

- `audit:content` / `audit:ai-expanded` — 课程内容只读体检（`--json` 输出 audit 报告）
- `repair:content` / `repair:duplicates` — 修复体检发现的问题
- `cleanup:residual(:apply)` / `rescue:orphans(:apply)` / `dedupe:sentences` — 清理脏数据

**内容生成 / 导入管线**

- `seed` / `normalize:lessons` / `unsplit:lessons` / `split-sentences` / `analyze-words` / `expand-courses`
- `kb:generate(:apply)` — 知识库文章生成（`scripts/generate-knowledge-lessons.ts`）
- `preburn:knowledge(:apply)` — AI 句子解析预热
- `images:sentence-name` / `realign:timelines`

**账号 / 调试 / 探针**

- `switch-role` / `selfcheck:new-user` / `notify:test` / `oa:menu` / `probe:touch-analytics`

## scripts/ 分类地图

**部署与运维**

- `deploy-artifacts.sh` + `deploy_artifacts.py`（+ `../tests/deploy_artifacts_test.py`）— 新主体产物发布，当前权威，见 [deployment.md](deployment.md)
- `attic/deploy-miaoxueshe.sh` — ⚠️ 已弃（第一代 rsync 方案，2026-11-30 移入 attic，保留仅作参考）
- `dev-db-tunnel.sh` — SSH 隧道（本地 13306 → 远端 3306），配合 `DATABASE_URL` 安全操作生产库
- `../webhook-server.js` — 老机 Gitee webhook（:9000，需 `.env.webhook`）
- `../deploy.sh` — 老机「git pull + 服务器构建」部署

**数据迁移（TS 一次性脚本，与 `db/migrations/*.sql` 是两回事）**

- `migrate-partner.ts` / `migrate-practice-mode.ts` / `migrate-sentence-favorites.ts` / `migrate-sms-bizid.ts` / `migrate-word-details.ts`
- `scripts/migrations/2026-09-23-datetime-tz-align.ts` — 时区对齐专项

**内容导入 / 构建管线（挑常用的）**

- `import-*.mts` — 各来源内容导入
- `build-course-from-video.ts` / `build-textbook-drafts.mts` / `expand-lessons.ts` / `merge-lessons.ts` / `normalize-course-versions.mjs` / `unsplit-lessons.ts`
- `course-reclassification.ts` / `course-visibility-tool.ts` / `find-similar-courses.ts` — 课程归组与可见性
- `generate-knowledge-lessons.ts`（见 `kb:generate`）

**封面 / 图片生成**

- `gen-*`（covers / sentence-images / word-images 等约 20 个）、`assign-course-covers.ts`、`gen-cover-style-samples.ts`
- `ingest-phoneme-*.ts` — 音素资产入库

**审计与探针**

- `audit-*`（course-covers / covers-vision / ecdict-seed / practice-images / prefilled …）
- `probe-*`（admin-table / mobile-layout / token-cost / touch-analytics）
- `course-quality-*.ts` / `course-longest-sentence-audit.ts` / `orphan-courses.ts`

**共享库**

- `lib/` — 脚本共享代码
- `llm-provider.ts` — 多家 LLM（DeepSeek / 智谱 / DashScope / 自定义）统一路由与计费统计

**临时 / 未入库（待清理，audit 问题 10）**

- `scripts/tmp-*.mts`（约 10 个）— 一次性分析脚本，git 未跟踪，用完可删
- `scripts/image-pilot/`、`scripts/qimeng-*` — 未跟踪的工作区，需决定去留

## 约定与注意

- 写库脚本默认 dry-run，`--apply` 才真正落库（`cleanup:residual`、`rescue:orphans`、`preburn:knowledge`、`kb:generate` 等）
- 直连生产库的脚本一律显式 `DATABASE_URL`；本地经 `dev-db-tunnel.sh` 隧道，不要把生产口令写进脚本
- 未挂进 package.json 的一次性脚本，跑完要么归档要么删除，不要让 `scripts/` 持续堆 `tmp-*`
- 脚本输出的大 JSON（audit 报告等）不要落在仓库根目录，放 `artifacts/` 或加进 `.gitignore`
