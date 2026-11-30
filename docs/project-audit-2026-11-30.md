# 项目审查记录（2026-11-30）

> 触发：用户要求「分析项目情况、整理文档、指出问题」。本文记录发现的问题与本次已做的整理，供日后回溯。
> 上一次同类审查：[project-audit-2026-10-24.md](project-audit-2026-10-24.md)。

## P0 — 正在误导操作或已造成损失

1. **`docs/ops-server-notes.md` 已丢失，但 CLAUDE.md 文档索引还在引用它**。该文件属于 `.gitignore:163` 的「本地留存」策略，如今本地也不存在——老机 typenow.cn 的运维知识（SWAS 拓扑、防火墙陷阱、SSH 隧道、MySQL 账号、排查手册）失联。恢复途径：git 历史（若曾入库）、系统快照、或按 CLAUDE.md §部署 与 TODO.md 的零散记录重写。**教训：本地留存的文档必须有一份仓库外备份。**
2. **阿里云短信 AK 在本机找不到**：ops-miaoxueshe.md §1 记载「现存副本在 `.env.local.bak-before-sms-revert` / `-sms-migration`」，这两个文件已不存在；现存 4 份 `.env.local.bak-*` 与当前 `.env.local` 均无 `ALIYUN_SMS_*`（2026-11-30 逐文件核实）。若老服务器 `.env` 里也没有，只能回阿里云控制台重建密钥。同时暴露问题：密钥的「本地留存副本」不可靠，密钥应放密码管理器，不放工作目录。
3. **部署流程三套并存、文档互相矛盾**：
   - `deploy.sh`（老机，git pull + 服务器构建）— 仍有效
   - `scripts/deploy-miaoxueshe.sh` + `docs/deploy-miaoxueshe.md`（第一代 rsync + /srv releases 方案）— 已被取代，文件与文档此前未标废弃
   - `scripts/deploy-artifacts.sh`（本机构建 → 产物上传，2026-11-15 起的实际流程）— 权威
   
   ops-miaoxueshe.md §3 此前仍把旧流程写成现行（§14 才是现状）。已在 [deployment.md](deployment.md) 梳理清楚，并给 deploy-miaoxueshe.md 加废弃横幅；**2026-11-30 已把脚本移入 `scripts/attic/`**。
4. **迁移编号撞号**：`db/migrations/` 79 个 SQL 中，00069（user_partner_tier / wecom_kf）与 00083（strategic_partner_tier / user_password_hash）各出现两次；00050 文件头还留有「与远端撞号改 00050」的先例，说明撞号是反复发生的问题。撞号让执行顺序无法从编号推断。已在 db/README.md 加操作警告；建议：新建迁移前先 `ls` 看尾号，已撞号的两组在文件头互相标注执行顺序。
5. **README.md 部署段与现状相反**（写的是 GitHub main + webhook 自动部署；现实是 Gitee master + 新机完全不依赖 webhook）。已修。

## P1 — 一致性 / 可维护性

6. `docs/README.md` 索引停在 2026-10-01（当时约 15 篇，现在 166 个文件）；且索引本身被 gitignore——文档一多就没法靠索引找。已重写为全量分类索引（含本地留存文件的路径标注）；建议索引定期另存仓库外。
7. `db/README.md` 迁移明细表只记到 00061 + 00078/00079 + 「待上线」散记，00062–00087 大段无表——理解每张表只能翻 SQL 文件头。建议按批次补齐（00062–00071 内容管线上线、00072–00077 资金/结算、00078+ 邀请码/密码登录）。
8. `package.json` 41 个脚本只有少数被文档化，`scripts/` 160+ 文件无地图。已建 [scripts-reference.md](scripts-reference.md)。
9. 根目录堆积：96 个 `.tmp-*`/`tmp-*`、4 份 `.env.local.bak-*`、3 个审计 JSON、5MB `content-deleted/`、1.3MB tsbuildinfo。**2026-11-30 已清理**（明细与去向见 [project-structure.md](project-structure.md)「根目录垃圾」一节）：tmp 调试文件已删（其中 4 个曾被 git 跟踪，可从历史找回），审计输出移入 `artifacts/audit-outputs-2026-11-30/`，含密钥的 env 备份移出仓库至 `~/Documents/typenow-local-backup-2026-11-30/env-backups/`。
10. 新目录游离于索引外：`docs/sales/`、`docs/live-manual-2026/`、`docs/ux-prototype/`、`docs/image-plan/`、`scripts/image-pilot/`、`scripts/qimeng-*` 均未 git add。已纳入新索引；是否入库待定。
11. [architecture.md](architecture.md) §二 只描述老机 `deploy.sh` 流程，未提新主体产物发布与「服务器不构建」约束。建议下次动该文档时补一节「双机部署拓扑」；在此之前以 [deployment.md](deployment.md) 为准。
12. 新机上线阻塞未闭环（ops 手册 §8/§14）：ICP 备案拦截 403、微信 IP 白名单缺 121.41.207.136、老机 crontab 三任务未迁移、老机 ¥11.60 卡单未处理。

## P2 — 卫生

13. docs 内技术运维 / 市场增长 / 过程记录三类内容混放，新索引已按类分区；后续新文档请归入对应分区。
14. `.DS_Store`、`*.tsbuildinfo` 建议核对是否已进 `.gitignore`。
15. lint 既有债、vitest 无 jsdom 的限制等老问题——见 CLAUDE.md，不重复展开。

## 本次已完成的整理

- **新增**：`docs/deployment.md`、`docs/configuration.md`、`docs/scripts-reference.md`、`docs/project-structure.md`、本文
- **重写**：`docs/README.md`（166 个文件的全量分类索引，标注入库/本地留存）
- **修订**：`README.md`（部署段 + 文档表）、`CLAUDE.md`（文档索引死链）、`db/README.md`（撞号警告）、`docs/deploy-miaoxueshe.md`（废弃横幅）、`docs/ops-miaoxueshe.md`（§3/§5 加现状更正标注）
- 2026-11-30 补充：执行了根目录清理与脚本归档（#3、#9），并把 docs/ 全量（42,097 个文件，含本地留存文档）备份到仓库外 `~/Documents/typenow-local-backup-2026-11-30/`
- 除 tmp 调试文件与生成物外未删除任何内容；未动业务代码
