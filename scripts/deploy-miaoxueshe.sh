#!/bin/bash
# ─────────────────────────────────────────────────────────────
# 把本机构建的生产产物发布到 miaoxueshe.cn（2C2G ECS）。
#
# 为什么是「本地构建 + 推送」而不是「服务器构建」：
#   2C2G 机器上 `next build` 峰值 2.6GB，叠加 MySQL(≈500MB)+Node(≈250MB)
#   必然触发 OOM killer，且它常先杀 MySQL（表现为部署失败 + 全站 500）。
#   所以构建只在本机/CI 做，服务器只接收 .next 与源码，然后 pm2 重启。
#
# 用法：
#   bash scripts/deploy-miaoxueshe.sh            # 构建并发布
#   bash scripts/deploy-miaoxueshe.sh --no-build # 复用已有 .next-staging
#
# 依赖：本机 pnpm、rsync；服务器 admin 用户的 SSH key 已就位。
# ─────────────────────────────────────────────────────────────
set -euo pipefail

HOST="${TYPENOW_DEPLOY_HOST:-admin@121.41.207.136}"
APP_DIR="${TYPENOW_APP_DIR:-/home/admin/TypeNow}"
SITE="${TYPENOW_SITE:-https://miaoxueshe.cn}"
STAGING=".next-staging"

cd "$(dirname "$0")/.."

say() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }

if [ "${1:-}" != "--no-build" ]; then
  say "本地构建（TYPENOW_DIST_DIR=${STAGING}）"
  TYPENOW_DIST_DIR="$STAGING" pnpm exec next build
fi

say "校验构建产物"
[ -s "$STAGING/BUILD_ID" ] || { echo "缺少 $STAGING/BUILD_ID，构建不完整" >&2; exit 1; }
[ -d "$STAGING/server" ] || { echo "缺少 $STAGING/server，构建不完整" >&2; exit 1; }
du -sh "$STAGING"

say "同步源码到 $HOST:$APP_DIR"
rsync -az --delete-after \
  --exclude='.git' --exclude='node_modules' --exclude='.next' \
  --exclude='.next-staging' --exclude='.next-*' \
  --exclude='/docs' --exclude='/marketing-*' --exclude='/.tmp-*' \
  --exclude='/brand' --exclude='.covers-build' --exclude='db-backup' \
  --exclude='.codegraph' --exclude='public/media' \
  --exclude='.env.local' --exclude='.env.*.local' --exclude='.env.production' \
  -e "ssh -o StrictHostKeyChecking=no" \
  ./ "$HOST:$APP_DIR/"

say "上传 .next（先落到 .next-new，服务器侧原子切换）"
rsync -az --delete-after -e "ssh -o StrictHostKeyChecking=no" \
  "$STAGING/" "$HOST:$APP_DIR/.next-new/"

say "服务器侧切换 + 重启 pm2"
ssh -o StrictHostKeyChecking=no "$HOST" bash -s <<REMOTE
set -euo pipefail
cd "$APP_DIR"
# 环境变量真实文件放在应用目录之外（$APP_DIR 会被 rsync --delete 扫过，
# 2026-11-06 就把 .env.production 删掉过一次），这里只维护软链并校验。
[ -r /home/admin/typenow.env ] || { echo "缺少 /home/admin/typenow.env（生产环境变量）" >&2; exit 1; }
ln -sfn ../typenow.env .env.production
# 保留上一版，便于回滚：mv .next .next-prev
rm -rf .next-prev && [ -d .next ] && mv .next .next-prev || true
mv .next-new .next
[ -s .next/BUILD_ID ] || { echo "切换后 BUILD_ID 丢失，回滚" >&2; rm -rf .next; mv .next-prev .next; pm2 restart typenow >/dev/null; exit 1; }
pm2 restart typenow --update-env >/dev/null
sleep 3
pm2 list --no-color | grep typenow || true
REMOTE

say "线上冒烟检查"
host=$(printf '%s' "$SITE" | sed -E 's#https?://([^/]+).*#\1#')

# 1) 服务器侧自检（权威判定）：验证 nginx vhost + 应用进程真的在对外服务
remote_code=$(ssh -o StrictHostKeyChecking=no "$HOST" \
  "curl -sk -o /dev/null -w '%{http_code}' --max-time 10 --resolve $host:443:127.0.0.1 $SITE/" 2>/dev/null) || true
remote_code=${remote_code:-000}
echo "  服务器本机 $SITE/ -> $remote_code"
[ "$remote_code" = "200" ] || {
  echo "服务器本机访问未返回 200：检查 nginx -t、静态资源权限、pm2 logs typenow" >&2
  exit 1
}

# 2) 本机公网侧检查（尽力而为）：本机 DNS 负缓存、公司网络策略都可能让这里假失败，
#    所以只报告，不作为发布失败依据。
public_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$SITE/" 2>/dev/null) || true
public_code=${public_code:-000}
if [ "$public_code" = "200" ]; then
  echo "  本机公网 $SITE/ -> 200"
else
  echo "  本机公网 $SITE/ -> ${public_code}（本机网络不通不代表线上故障，已由服务器侧判定）"
fi

say "发布完成（回滚：服务器上 mv .next .next-bad && mv .next-prev .next && pm2 restart typenow）"
