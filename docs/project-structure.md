# 项目结构

> 建立于 2026-11-30。回答「这个目录是干什么的、哪些是资产、哪些是垃圾」。
> 代码级架构（模块关系、数据流）见 [architecture.md](architecture.md)。

## 顶层目录

### 核心代码（入库）

| 目录 | 说明 |
|---|---|
| `src/app/` | 路由：`(public)` 公开页、`(landing)`/`(landing-v2)` 落地页实验、`login`、`home` 主应用、`admin` 后台、`ai-talk`、`api/`、`actions/`、`bind-phone`、`design-lab`、`keyboard-lab`、`ref` |
| `src/components/` | 组件，按业务域分目录 |
| `src/lib/` | 纯逻辑与外部集成（`db/schema.ts`、`llm.ts`、`auth/`、`sfx.ts` 等） |
| `src/types/` | `index.ts`（运行时类型）+ `course.ts`（课程体系） |
| `src/data/` / `src/__tests__/` / `src/proxy.ts` | 静态数据 / 单测 / 代理配置 |
| `db/` | `migrations/*.sql`（增量 DDL，**手工执行**）+ `schema-snapshot.sql`（结构事实源）+ `seed/`；权威见 [../db/README.md](../db/README.md) |
| `tests/` | e2e（vitest）+ `deploy_artifacts_test.py` + README |
| `scripts/` | 见 [scripts-reference.md](scripts-reference.md) |
| `docs/` | 本目录，全量索引见 [README.md](README.md) |
| `specs/` | 练习页交付规格与设计稿（本地留存） |

### 资产与工作区（保留，多数不入库）

| 目录 | 说明 |
|---|---|
| `brand/` `marketing-html/` `marketing-motion/` `promo-video/` `promo-remotion/` `cat-video/` `photo-composite/` `design/` | 营销素材与视频工程 |
| `screenshots/` `artifacts/` | 截图与交付产物（脚本报错截图、审计输出建议也归这里） |
| `db-backup/` | **每次迁移执行前的备份，重要，别删** |
| `keys/` | `wechatpay-1004333961` 商户密钥材料（敏感，勿外传） |
| `.worktrees/` | 5 个 superpowers 计划的 git worktree |
| `v2/` | 落地页 v2 调研（COMPETITOR-UI-MAP / DEVELOPMENT-PLAN） |
| `out/` `.next` `.next-release` `.covers-build` `.word-images-build` | 构建产物，可随时再生成 |
| `课脉-机构课件资产化试点方案/` | 机构合作试点材料 |
| `docs/live-manual-2026/` `docs/sales/` `docs/ux-prototype/` `docs/image-plan/` | 未入库的新文档（直播手册 / 销售材料 / UX 原型 / 图像规划），去留待定（audit 问题 10） |

### 根目录垃圾（2026-11-30 已清理，去向如下）

- `.tmp-*` / `tmp-*`（96 个，含少量目录）— 一次性调试脚本 / 日志 / 截图 → **已删除**（`.tmp-alipay-prod.env` 例外，移入仓库外备份；4 个曾被 git 跟踪的 tmp 文件可从 git 历史找回）
- `.env.local.bak-*`（4 份，含 `.env.local.bak.cdn-*`）— **含真实密钥** → **已移出仓库**：`~/Documents/typenow-local-backup-2026-11-30/env-backups/`，确认无用后可删，长期应进密码管理器
- `content-audit.json` / `content-textbook-version.json` / `course-quality-by-course.json` / `content-deleted/`（5MB，**含回滚用 jsonl.gz**）→ **已移入 `artifacts/audit-outputs-2026-11-30/`**（回滚数据不能删）
- `alipayPublicKey_RSA2.txt` / `pic_api.txt` → **已移入 `keys/`**；`佣金转账场景证明-流程图.png` → **已移入 `docs/`**
- `tsconfig.tsbuildinfo` / `.DS_Store`（生成物）→ **已删除**
- `webhook-server.js`、`deploy.sh` — 名义上在根目录的部署件，**保留**（README / CLAUDE.md 有引用）

## 入库策略（重要背景）

`.gitignore` 里有一批 docs 被明确**本地留存、不入库**（`strategy`、`business-model`、`membership-*`、`pages/`、`superpowers/`、`archive/`、`TODO.md` 等，`.gitignore:138-185`）——商业敏感或过程性内容。

代价已经发生过一次：`docs/ops-server-notes.md`（老机运维知识）被忽略后又删了，知识失联（audit 问题 1）。
所以约定两条：

1. 新增「本地留存」文档时，必须在 [docs/README.md](README.md) 索引里留一行说明与路径；
2. 索引本身也是本地文件——定期把 docs 与关键本地文档另存到仓库外（网盘 / 笔记软件），否则机器一坏就是第二次失联。第一次全量备份：2026-11-30 → `~/Documents/typenow-local-backup-2026-11-30/TypeNow-docs/`（42,097 个文件，2.5GB，含全部本地留存文档）。
