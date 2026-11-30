# 部署参考（两台服务器总览）

> 建立于 2026-11-30。这是部署的**总入口**：先在这里确定「哪台机器用哪条流程」，
> 细节再看对应专项文档。技术事实以脚本与代码为准；本文与专项文档冲突时以专项文档为准。

## 现状一览

| | 老主体 typenow.cn | 新主体 miaoxueshe.cn |
|---|---|---|
| 机器 | 阿里云 SWAS 轻量（约 3.6G 内存） | 杭州 ECS `i-bp14a121gsl72wr4vimj`，2C2G，公网 121.41.207.136 |
| 应用目录 | `/home/admin/TypeNow`（有 .git） | `/home/admin/TypeNow`（同路径，**无 .git**） |
| 进程 | pm2 `typenow`（admin 用户） | pm2 `typenow`（admin，堆上限 512M / 650M 重启） |
| 数据库 | 本机 MySQL，3.6GB（全量生产数据） | 本机 MySQL（courses≈1181 / sentences≈75.4 万，见 ops 手册 §14） |
| 代码来源 | **Gitee master**（服务器 `git pull`） | Gitee 仅作备份，**发布不依赖 git** |
| 发布方式 | `deploy.sh`（服务器构建） | `scripts/deploy-artifacts.sh`（本机构建 → 产物上传） |
| 运维手册 | ⚠️ 原文档已丢失，只剩 CLAUDE.md 零散记录 | [ops-miaoxueshe.md](ops-miaoxueshe.md) |

## 新主体发布（当前权威流程）

```bash
scripts/deploy-artifacts.sh                          # 本机构建 → 上传 → 原子切换 → 健康检查
SKIP_BUILD=1 scripts/deploy-artifacts.sh             # 复用本机已有 .next
DRY_RUN=1 SKIP_BUILD=1 scripts/deploy-artifacts.sh   # 只打包，不碰服务器
PYTHON_BIN=python3.11 scripts/deploy-artifacts.sh    # 远端 root python3 是 3.6.8，发布时必须指定 3.11
DEPLOY_SSH_OPTS="-i ~/.ssh/miaoxueshe" scripts/deploy-artifacts.sh   # 2026-11-15 实操用法
```

- 服务器**绝不构建、绝不自动装依赖**；锁文件/依赖声明不一致直接中止（`ALLOW_DEPS_CHANGE=1` 已被禁用）
- 事务、备份、失败恢复的完整语义见 [deploy-artifacts.md](deploy-artifacts.md)，**发布前必读其中的验收清单**
- 回滚素材在服务器 `.deploy-backups/<唯一编号>`；存在 `.deploy-active` 时发布会拒绝继续（说明上次发布未正常收尾，先人工诊断）
- 单进程，允许短暂重启窗口，**不承诺零停机**

已弃用，不要再用在新主体上：

- `scripts/attic/deploy-miaoxueshe.sh` + [deploy-miaoxueshe.md](deploy-miaoxueshe.md)——第一代「rsync + /srv releases」方案，2026-11-15 起实际走的是产物发布；脚本已于 2026-11-30 移入 attic 防误用
- [ops-miaoxueshe.md](ops-miaoxueshe.md) §3 写的发布命令是旧流程，以该文档 §14 与本文为准

## 老主体发布

```bash
git push origin master                                              # 本机推 Gitee
ssh typenow-prod "su - admin -c '/home/admin/TypeNow/deploy.sh'"    # 服务器手动部署（必须 admin，root 的 pm2 空间是空的）
```

- `deploy.sh`：git pull（默认 `gitee`/`master`，临时换源 `DEPLOY_REMOTE=origin DEPLOY_BRANCH=main`）→ 构建 `.next-staging` → 校验产物 → rename 换 `.next`；失败不动线上
- 回滚：`mv .next .next-broken && mv .next-prev .next && pm2 restart typenow`
- 已知坑：老服务器到 `github.com:443` 曾完全不通且是 shallow clone（TODO §0-A-0）——远端已切 Gitee，但换回 GitHub 源前先测连通性
- WebHook：Gitee → `:9000/webhook`（`webhook-server.js`，校验 `X-Gitee-Token`，密钥在服务器 `.env.webhook`）。**阿里云轻量防火墙需放行 TCP 9000**，未放行时只能手动部署
- 老机运维知识（SWAS 拓扑、防火墙 `/0` 陷阱、SSH 隧道、MySQL 账号、排查手册）原存于 `docs/ops-server-notes.md`，**该文件已丢失**（见 [project-audit-2026-11-30.md](project-audit-2026-11-30.md) 问题 1）

## 迁移与部署的顺序（发布前必查）

仓库**没有迁移执行器**（无 migrate 脚本、无 CI、部署脚本不含 SQL 步骤）——迁移永远手工执行：

1. 判断方向：新代码依赖新结构 → **先执行 DDL 再部署**（否则接口 500）；数据修复类 → **先部署代码再修数据**（否则旧进程把坏数据写回）
2. 执行前备份（惯例放 `db-backup/`），执行后重导 `schema-snapshot.sql`
3. 权威说明与迁移清单：[../db/README.md](../db/README.md)

## 发布相关的外部阻塞（2026-11-30 记录）

- 新站外部访问被阿里云 **ICP 备案拦截**（403 Non-compliance ICP Filing），服务器本机 curl 正常；备案迁到新主体前用户侧访问会断
- 公众号 `access_token` 在新机报 `invalid ip ... not in whitelist`（errcode 40164）——微信后台 IP 白名单没加 121.41.207.136
- 新机安全组仅开 22/80/443；老机那套 9000 webhook 方案在新机不适用
- 老机 crontab 三个定时任务（lifecycle-scan 10:00/19:00、order-sweep 每小时 :17、payout-batch 每小时 :07）尚未搬到新机

## 相关文档

- [deploy-artifacts.md](deploy-artifacts.md) — 产物发布事务细节与验收清单
- [ops-miaoxueshe.md](ops-miaoxueshe.md) — 新机运维手册（机器/进程/证书/数据库现状）
- [../CLAUDE.md](../CLAUDE.md) §部署 — 老机命令速查与踩坑
- [../db/README.md](../db/README.md) — 迁移权威（顺序、备份、快照）
- [configuration.md](configuration.md) — 线上环境变量在哪、怎么改
