# miaoxueshe.com 生产环境（2C2G ECS）运维手册

> 建立于 2026-11-06。老站 typenow.cn 继续跑在 3.6G 机器上，本机是新增的独立站点。

## 1. 机器与账号

| 项 | 值 |
| --- | --- |
| 实例 | `i-bp14a121gsl72wr4vimj`（launch-advisor-20261106） |
| 规格 | `ecs.e-c1m1.large` 2 vCPU / 2 GiB（经济型 e，不保证性能 SLA） |
| 地域 | cn-hangzhou |
| 系统盘 | ESSD Entry 40 GiB |
| 公网 IP | 121.41.207.136 |
| 系统 | Alibaba Cloud Linux 3.2104 LTS（Anolis，glibc 2.32） |
| 到期 | 2027-11-06 |
| 账号 | 阿里云 1338393862757328 / RAM 用户 power-application-user |
| 安全组 | `sg-bp12827z7ikg1kez8uje`：入方向仅 22、80、443（+ICMP），已删除未使用的 3389 |
| DNS | miaoxueshe.com 在账号 1022612789250166 的 alidns 中，`@`/`www` A → 121.41.207.136（TTL 600） |

## 2. 栈与进程

- nginx 1.24（`/etc/nginx/conf.d/miaoxueshe.conf`）：80 → 301 到 https；443 反代 `127.0.0.1:3000`；
  `/_next/static/`、`/images/`、`/phonetics/`、`/captcha/` 由 nginx 直出。
  注意 nginx 1.14.1（老机器）不支持 `http2 on;`，本机 1.24 用 `listen 443 ssl http2;` 仍然有效。
- Node 22.23.4（NodeSource）+ pnpm 10.34.9 + pm2（systemd 单元 `pm2-admin`，已 enable）。
- 应用跑在 **admin** 用户：`/home/admin/TypeNow`，进程名 `typenow`，
  `NODE_OPTIONS=--max-old-space-size=512`、`max_memory_restart=650M`（`ecosystem.config.cjs`）。
- MySQL 8.0.46（`/etc/my.cnf.d/typenow.cnf`）：`innodb_buffer_pool_size=512M`、`performance_schema=OFF`、
  `max_connections=50`、`skip-log-bin`、慢查询 2s。库 `typenow`，用户 `typenow@127.0.0.1`。
- swap 4G（`/swapfile`），`vm.swappiness=10`。

## 3. 发布链路

**服务器上不构建**：本机 `next build` 峰值 2.6GB，叠加 MySQL/Node 会触发 OOM killer（常先杀 MySQL）。

```bash
bash scripts/deploy-miaoxueshe.sh            # 本地构建 + rsync + 原子切换 + pm2 restart + 冒烟
bash scripts/deploy-miaoxueshe.sh --no-build # 复用已有 .next-staging
```

步骤：本地 `TYPENOW_DIST_DIR=.next-staging next build` → 校验 `BUILD_ID` + `server/` →
rsync 源码（排除 docs/marketing/node_modules/.next/media）→ rsync 产物到 `.next-new` →
服务器侧 `mv .next .next-prev && mv .next-new .next` → `pm2 restart typenow` → `curl` 200。

回滚：`mv .next .next-bad && mv .next-prev .next && pm2 restart typenow`。

**Gitee**：`git@gitee.com:chen_yshuai/type-now.git`（SSH 已验证可用）。因为构建必须在本机，
Gitee webhook 无法在本机触发构建，所以 webhook 不承担发布职责；发布靠上面这条命令，
推送到 Gitee 只做代码备份/协作。老机器用过的 9000 端口 webhook 方案在本机不适用（安全组未放行 9000）。

## 4. 环境变量

真实文件在 **`/home/admin/typenow.env`**（`admin:admin`，`600`），应用目录里只有一个软链：

```
/home/admin/TypeNow/.env.production -> ../typenow.env
```

放在应用目录外是因为 `rsync --delete-after` 会把应用目录里多出来的文件删掉——2026-11-06 已经实测删过一次
`.env.production`。发布脚本现在会重建软链并校验文件存在，删了会直接报错退出。

`DATABASE_URL` 指向本机：`mysql://typenow:<见 /root/.typenow-dbpass>@127.0.0.1:3306/typenow`。

## 5. 数据库现状

- 表结构由 `drizzle-kit push` 从 `src/lib/db/schema.ts` 推到本机（经 SSH 隧道 13306 → 3306）：
  `DATABASE_URL='mysql://typenow:<pw>@127.0.0.1:13306/typenow' pnpm exec drizzle-kit push --force`
- **数据尚未迁移**：目前是空库，首页/接口返回 200 但内容为空。
  老站 `typenow` 库 3.6GB（`sentences` 544,178 行占 3.4GB）。迁移时建议在老机 `mysqldump --single-transaction`
  压缩后直接 pipe 到本机 mysql，注意老机 3Mbps 出口约 1–3 小时。

## 6. HTTPS

- Let's Encrypt，certbot webroot（`/usr/share/nginx/html`），域名 `miaoxueshe.com` + `www.miaoxueshe.com`，
  证书 `/etc/letsencrypt/live/miaoxueshe.com/`，有效期至 2027-02-04，systemd timer 自动续期。
- 续期依赖 80 端口的 `/.well-known/acme-challenge/`，**改 nginx 时不要把它挪到 301 之后**。

## 7. 待办

- [ ] 内容数据迁移（空库上线中）
- [ ] 老机器上的 crontab 任务（lifecycle-scan 10:00/19:00、order-sweep 每小时 :17、payout-batch 每小时 :07）尚未搬到本机
- [ ] `WECHAT_PAY_NOTIFY_URL` 等与域名绑定的变量仍指向 typenow.cn，切流量前要改
- [ ] 按需把老站 typenow.cn 的流量切过来（DNS A 记录）
