# 2C2G 单进程产物发布

适用 `scripts/deploy-artifacts.sh`，不是旧服务器的 `deploy.sh` 或 `/srv` release 脚本。服务器绝不构建、绝不自动装依赖；失败也不创建第二个 PM2 应用。允许短暂重启窗口，多文件换版并非全局原子/零停机（nginx 直出静态文件期间也有混合窗口）。

## 使用与前提

```bash
scripts/deploy-artifacts.sh
SKIP_BUILD=1 scripts/deploy-artifacts.sh
DRY_RUN=1 SKIP_BUILD=1 scripts/deploy-artifacts.sh
python3 -m unittest discover -s tests -p 'deploy_artifacts_test.py' -v
```

- 本地 Bash、Python 3.8+、Git、pnpm（非跳过构建时）、SSH/SCP；远端既有 Python 3.8+（stdlib fcntl）、sha256sum、su、node、curl 和 admin 用户的 PM2。缺失直接失败，不自动安装。Python flock 不依赖额外 flock 可执行程序。
- 解释器用 `PYTHON_BIN` 指定（默认 `python3`，只接受朴素可执行名或绝对路径）。生产机默认 `python3` 是 3.6.8，触发发布时用 `PYTHON_BIN=python3.11`，不改系统默认解释器。
- 本地 Git **受管文件必须干净**；public 只收录 Git 受管普通文件。不收录未跟踪 public；新增发布素材先提交。`SKIP_BUILD=1` 只校验构建结构和 BUILD_ID，不能证明旧构建来自当前提交，操作者必须确认本地产物来源。
- 默认目标、目录、应用名沿用原脚本；支持 DEPLOY_HOST、DEPLOY_USER、DEPLOY_DIR、PM2_APP、KEEP_ROLLBACK（>=1）、DEPLOY_SSH_OPTS。正常使用 root SSH，再通过 su 调 admin PM2；不自动调整用户权限。
- 远端锁文件及 package 的 dependencies/devDependencies/optionalDependencies/packageManager 必须相同；`ALLOW_DEPS_CHANGE=1` 显式拒绝。单独安排依赖变更和离线/Linux 环境验证，不借部署脚本装依赖。
- 关键 Next/React/react-dom/Sentry 包可解析；精确版本要求匹配，范围声明只验证存在。此检查**不是整个 node_modules 完整性证明**，也不替代 Linux native 依赖、Node 版本/启动环境验证。
- PM2 必须已有且只有一个同名 fork 进程，cwd 匹配部署目录。脚本不更改 PM2 配置、环境文件、密钥、数据库。

`DRY_RUN=1` 在本地打包后返回，不运行 SSH/SCP；临时包自动删除。默认仍会本地构建，若只想打包用 `SKIP_BUILD=1`。

## 上线前只读验收记录

执行发布命令前，单独完成以下验收；本地单元测试通过不能代替服务器验收。若当前工具没有配置 SSH 主机，只能说明该工具没有 SSH 目标，不能据此断言没有服务器访问方式。先核查已授权的本地配置或云 API，验证账号、区域、实例 ID 与公网 IP，再选择访问方式；不要输出凭据或凭历史地址自动认定目标。

本次已通过阿里云只读 API 确认：新主体 `121.41.207.136` 是杭州 ECS 实例（不是 SWAS 轻量应用服务器），2 CPU / 2048 MiB，云助手在线。云 API 身份和实例核验不等于应用健康或发布兼容性验收。云助手执行命令会创建执行记录，使用前必须限定实际命令为必要的只读检查；禁止借机开放端口、重置密码、安装工具或重启应用。现有产物发布脚本仍依赖 SSH/SCP，云助手在线不代表该脚本已可直接运行。

| 检查项 | 需要记录的证据 | 未满足时 |
| --- | --- | --- |
| 目标身份 | 经确认的主机、应用目录、当前 BUILD_ID | 停止，不猜测服务器 |
| 运行工具 | Python >=3.8（`PYTHON_BIN` 指定）、Node 版本、sha256sum/curl/su 是否已有 | 停止，不在线安装 |
| 应用拓扑 | admin 的指定应用仅一个 fork 实例，online，cwd 正确 | 停止，不创建第二个应用 |
| 依赖兼容 | 锁文件、依赖声明、关键包版本及 Linux 原生依赖核验 | 停止，不远端安装或构建 |
| 磁盘容量 | 可用空间、当前构建大小、既有备份占用 | 先审查清理范围，不自动删未知文件 |
| 文件与权限 | 运行时上传目录、受管清单、属主及读写权限 | 停止，不递归改整个应用属主 |
| 恢复现场 | 是否存在 `.deploy-active`、对应 journal、是否有进行中的发布 | 先诊断，不删除锁或恢复记录 |
| 服务基线 | 当前登录页响应、静态资源响应与磁盘文件是否一致 | 先查明原有异常，不把异常当作新版本成功 |

只读检查不得输出 `.env`、支付密钥、完整 PM2 环境变量或其他凭据。对 PM2 只摘取应用名、PID、状态、模式、cwd 等必要字段，不直接分享完整进程配置。没有完成这些证据前，交付状态应写“本地验证完成，服务器兼容性及上线未验证”。

### 生产机 Python 供给（2026-11-19 已解决）

原文记录的阻塞：root 环境 `/usr/bin/python3` 为 **3.6.8**，而 helper 使用了 `Path.unlink(missing_ok=True)`（3.8+）与 `time.time_ns()`（3.7+），因此在旧解释器上必然失败。当时的结论是「停止发布、不降级兼容要求」，这个结论仍然正确 —— **降级 helper 去迁就 EOL 解释器才是错的**。

解决方式是一次性供给解释器，而不是每次发布在线安装：

- `dnf install -y python3.11` → **Python 3.11.13**（`alinux3-updates`），由系统包管理器安装，不覆盖、不切换系统默认 `python3`；`dnf`/`yum` 本身走 `/usr/libexec/platform-python`，与本变更无关。
- 入口脚本增加 `PYTHON_BIN`（默认 `python3`），本地与远端两道版本检查都作用在同一个 `PYTHON_BIN` 上；取值用 `^[A-Za-z0-9_./-]+$` 校验后才拼进远端命令，避免注入。
- 发布时：`PYTHON_BIN=python3.11 ./scripts/deploy-artifacts.sh`。

其余运行基线（同一次云助手只读检查）：Node **v22.23.4**，`sha256sum` 已存在；应用目录、node_modules 与 `.next/BUILD_ID` 存在，未发现 `.git` 或 `.deploy-active`，本机 `/login` HTTP 200；PM2 中 `typenow` 为唯一 fork 实例、cwd 为应用目录。这仍是运行基线，不是完整兼容性验收。

### 无 SSH 入口时的替代通道

该实例没有 TCP 22 入方向规则、也没有密钥对，SCP/SSH 通道不可用。此时可用已授权的**云助手**执行同一套事务：本地构建打包 → 产物上传到同区域 OSS（内网 Endpoint 取回，免公网流量）→ 云助手 `curl` 取回并按 sha256 校验 → 用 `python3.11` 运行同一个 `deploy_artifacts.py deploy`。事务、锁、原子替换、回滚与健康检查都由 helper 本体完成，通道只替代了文件搬运与命令投递，不改变发布语义。`DRY_RUN=1` 仍不连接远端。

## 发布事务

1. 本地独立临时目录打包 `.next`（排除 cache/dev）、next.config.ts、package.json、锁文件和 Git 受管 public；生成完整 commit、BUILD_ID、public 清单。
2. 上传到远端独立 mktemp 目录；先核验 helper SHA256，再运行 helper。helper 获得应用目录 `.deploy.lock` 的非阻塞 flock，直到提交/恢复完成。**不要删除这个锁文件**；FD 锁会随进程退出释放。
3. 校验产物 SHA、tar 路径/类型（拒绝链接/穿越）、空间、构建结构、依赖及进程拓扑。暂存解包不改变当前版本。空间检查是保守估算，不保证其他进程不会耗尽磁盘。
4. 保存完整旧 `.next` 和 config/package、受管 public、版本标记的前像/缺失状态及 uid/gid。写 `.deploy-active` 和备份 journal 后才触碰线上文件。备份位于 `.deploy-backups/<唯一编号>`。
5. `.next` rename，复制 config/package 和 public，删除仅旧清单中退出管理的路径；正常发布只重启一次既有 PM2 应用。检查 `/login` 200、PM2 新 PID/online/fork/cwd、实际返回的静态文件 SHA 及磁盘 BUILD_ID；再提交版本和受管资源清单。
6. 完成后保留最近 KEEP_ROLLBACK 个成功事务备份。清理失败只告警，不反向撤销健康版本。失败自动恢复后保留失败事务前像以供诊断，需人工按容量清理；不会把它们算进成功版本保留数。

## public 归属

运行时 `src/lib/cover-upload.ts` 写入 `public/uploads/covers`。整个 `public/uploads`、`public/images/courses`、`public/media/phonetics` 禁止进入受管清单，不覆盖、不删除。其他未列在清单且不与本次受管路径重合的远端文件也保持原样。

清单为 `.deploy-public-manifest.json`。首次没有清单时只写入本次明确受管路径，不猜测旧目录中的其他文件是否应该删除。后续只允许删除上次清单与本次清单的差集；路径含空格无需特殊转义。目录/符号链接冲突拒绝部署。新建 public 父目录可归 SSH 用户所有；受管文件归 admin，权限来自本地；未知目录 owner 不被递归修改。

`public/sentence-image-manifest.json` 是受管运行时清单；句图本体现在来自 OSS。旧 `docs/sentence-images.md` 的目录扫描描述不是当前 API 行为。

## 失败与人工恢复

切换/复制/删除/重启/健康/标记写入失败，统一恢复旧构建、旧配置、public 前像和标记（原先不存在则恢复不存在），重启同一应用并重新做健康/进程/静态验证。失败部署始终非零退出，只有验证恢复成功才输出 restored and healthy。恢复步骤失败输出 `RECOVERY FAILED` 并保留 `.deploy-active`，下一次发布拒绝继续。首次没有旧构建无法声称回滚成功。

SIGINT/TERM/HUP 尽力触发恢复；SIGKILL、主机掉电、磁盘损坏不能保证自动恢复或 journal 持久性（不是数据库级 fsync 事务）。这时必须先人工检查 `.deploy-active` 指向的确切备份和 journal：

- 确认没有发布进程持锁，停止故障的既有 PM2 进程；不要起第二个实例。
- 根据 journal 的 `had_build` 和备份 `.next` 是否存在决定恢复目录；不要选择“最新目录”猜测，备份可能已被移动回线上。
- `files/` 中恢复 `present` 路径；原本不存在的 `paths` 删除文件；按 `owners` 恢复 uid/gid。只处理 journal 指定受管文件，不替换整个 public；环境/密钥保持不动。
- 重启同一应用，验证 `/login`、PID/cwd、静态资源和旧 BUILD_ID。确认一致且健康后才移除 `.deploy-active`；保留 journal 供审计。

备份不是独立完整 public 镜像，而是该次事务受管路径的前像；因此不提供危险的一行 `.next` 手工回退命令。历史版本跨多次回退需逐次还原受管 journal，而非只换构建。

## 本地验证与上线前未知项

测试真实执行 tar/hash/rename/copy/清单和 macOS fcntl 互斥锁，注入 copy/rename/重启/健康/元数据/清理故障；检查旧文件字节、模式、缺失状态及 owner 恢复调用。SSH/SCP 是离线替身；PM2/HTTP 在事务测试中隔离，另有结构化输出的运行时预检及静态证明测试。未连接生产，未运行真实 PM2/Linux/nginx 链路，也没有借测试进行部署。

上线前仍须独立核实：远端 Python 版本和工具、实际 admin PM2 cwd/fork/进程数、Node 与完整 Linux 依赖、现有 public 文件归属及权限、可用磁盘/备份容量、nginx 直出行为、SSH 中断及真实 PM2 子进程 PID 语义。当前检查针对 PM2 管理的 PID，不证明每个 wrapper 的内部进程身份；静态文件校验补充但不是完整应用语义冒烟。
