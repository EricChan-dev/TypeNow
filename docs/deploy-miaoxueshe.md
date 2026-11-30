# miaoxueshe.cn 部署：本地构建，服务器只跑产物

> ⚠️ **已弃用（2026-11-30 标注）**：本方案是第一代「rsync + /srv releases」思路，
> 2026-11-15 起实际发布走的是 `scripts/deploy-artifacts.sh`（应用目录内原子切换），
> 见 [deployment.md](deployment.md) 与 [deploy-artifacts.md](deploy-artifacts.md)。
> 本文仅供排障历史参考，不要再按它操作。
> 脚本本体已移至 `scripts/attic/deploy-miaoxueshe.sh`；下文命令仍按旧路径书写，仅作历史参考。

新主体服务器只有 **2 vCPU / 2 GiB**，直接在服务器上 `next build` 很容易 OOM，还会和
线上进程抢内存。所以这里沿用「构建 → 上传 → 原子切换」的思路，但把构建放在本机：

```
本机 pnpm build → .next-release → tar
        │ rsync
        ▼
服务器 /srv/miaoxueshe/
  releases/<时间戳>/   .next + public + package.json + next.config.ts
  current -> releases/<时间戳>
  shared/node_modules   Linux 上装一次的生产依赖（所有 release 共用）
  shared/.env.local     线上环境变量（所有 release 共用）
```

`current` 是符号链接，pm2 进程的 cwd 指向它；切换后 `pm2 restart` 就会读新目录，
失败时把 `current` 指回上一版即可回滚。

> 服务器上的 `node_modules` 必须在 Linux 上安装。不要把本机（macOS）的
> `node_modules` 传上去——里面可能带平台相关的二进制，运行时才炸。

## 服务器首次准备（root）

先确认这台机器上现有的站点是怎么起的，避免端口/目录冲突：

```bash
pm2 ls
ss -ltnp | grep -E ':3000|:80|:443'
```

安装运行时（Alibaba Cloud Linux 3）：

```bash
dnf install -y tar rsync curl
curl -fsSL https://rpm.nodesource.com/setup_22.x | bash -
dnf install -y nodejs
npm i -g pnpm@10 pm2
node -v && pnpm -v && pm2 -v

# 2 GiB 内存建议加 2G swap，避免 MySQL + Next 峰值时被 OOM killer 打掉
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

建目录并准备共享依赖：

```bash
mkdir -p /srv/miaoxueshe/{releases,incoming,shared}
cd /srv/miaoxueshe/shared
# 从仓库拷 package.json 和 pnpm-lock.yaml 上来（scp/rsync 均可）
pnpm install --prod --frozen-lockfile
```

`pnpm-lock.yaml` 变了（依赖变更）就要重新执行一次 `pnpm install --prod`，否则新代码
require 的包在服务器上不存在。

写 `shared/.env.local`（`chmod 600`）。与 typenow.cn 的差异至少包括：

```bash
DATABASE_URL="mysql://...@127.0.0.1:3306/miaoxueshe"
SITE_URL="https://miaoxueshe.cn"
# 新主体短信：北京喵学科技 + 新账号 key
ALIYUN_SMS_ACCESS_KEY_ID=...
ALIYUN_SMS_ACCESS_KEY_SECRET=...
ALIYUN_SMS_SIGN_NAME="北京喵学科技"
ALIYUN_SMS_TEMPLATE_CODE="SMS_339370190"
```

支付/微信/OSS 等未开通的变量先不配，代码会走「未配置」分支（见阶段计划）。

## 部署

```bash
DEPLOY_HOST=121.41.207.136 \
DEPLOY_USER=root \
DEPLOY_SSH_KEY=~/.ssh/miaoxueshe \
./scripts/deploy-miaoxueshe.sh
```

首次部署会自动 `pm2 start`（进程名 `miaoxueshe`，cwd 为 `current`）。之后每次：

1. 本机清理 `.next-release` 并重新构建；
2. 打包 `.next`（排除 `.next/cache`）+ `public` + `package.json` / `pnpm-lock.yaml` / `next.config.ts`；
3. rsync 到 `incoming/`，服务器解包到 `releases/<ts>/`，链上共享的 `node_modules` 与 `.env.local`；
4. `current` 原子切换 + `pm2 restart`；
5. 本机 SSH 到服务器 `curl 127.0.0.1:3000/login` 做健康检查，非 200/307/308 自动回滚。

调试用：

```bash
DRY_RUN=1 ./scripts/deploy-miaoxueshe.sh   # 只构建打包，产物留在 /tmp/miaoxueshe-*.tgz
SKIP_BUILD=1 ./scripts/deploy-miaoxueshe.sh
```

## 回滚

```bash
cd /srv/miaoxueshe
ln -sfn "$(cat releases/.previous)" current
pm2 restart miaoxueshe
```

`releases/.previous` 是每次部署前 `current` 指向的绝对路径。

## 注意

- **构建期会读本机 `.env.local`**。如果构建期间有页面查库，而本机到生产库的隧道没开，
  构建可能失败或把空数据静态化。目前整站基本是动态路由，实测不连库也能构建通过；
  以后新增构建期取数的页面时要留意。
- `.next/cache` 不打进包（本地 1GB+，运行时不需要）。
- `next.config.ts` 会被 `next start` 在运行时读取，所以随包上传；`distDir` 不设时用 `.next`。
- 服务器只装 `--prod` 依赖，`tsx`、`vitest` 等 devDependencies 不在服务器上。
- 备案通过前，80 端口会被阿里云 ICP 拦截，健康检查走 `127.0.0.1:3000`，不依赖域名。
