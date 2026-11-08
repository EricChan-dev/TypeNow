#!/usr/bin/env bash
# 本地构建 → 上传产物 → 远端原子切换（miaoxueshe.cn / 新主体服务器）。
#
# 为什么不在服务器上构建：新主体 ECS 只有 2 vCPU / 2 GiB，跑 `next build`
# 容易 OOM，且会跟线上进程抢内存。这里沿用旧站的「构建产物 + 原子切换」思路，
# 但把构建放到本机，服务器只负责安装一次生产依赖和跑 `next start`。
#
# 前置（服务器上只需做一次，见 docs/deploy-miaoxueshe.md）：
#   $APP_ROOT/shared/node_modules   在 Linux 上 `pnpm install --prod` 装好
#   $APP_ROOT/shared/.env.local     线上环境变量
#   pm2 进程 miaoxueshe 的 cwd 指向 $APP_ROOT/current
#
# 用法：
#   DEPLOY_HOST=121.41.207.136 DEPLOY_USER=root ./scripts/deploy-miaoxueshe.sh
#   DRY_RUN=1 ... ./scripts/deploy-miaoxueshe.sh     # 只构建打包，不连服务器
#
# 可覆盖的变量：
#   DEPLOY_HOST / DEPLOY_USER / DEPLOY_PORT / DEPLOY_SSH_KEY
#   DEPLOY_APP_ROOT（默认 /srv/miaoxueshe）/ KEEP_RELEASES（默认 3）
#   SKIP_BUILD=1 复用已有 .next-release
set -euo pipefail

APP_ROOT="${DEPLOY_APP_ROOT:-/srv/miaoxueshe}"
HOST="${DEPLOY_HOST:-}"
USER_NAME="${DEPLOY_USER:-root}"
PORT="${DEPLOY_PORT:-22}"
KEY="${DEPLOY_SSH_KEY:-}"
KEEP_RELEASES="${KEEP_RELEASES:-3}"
DRY_RUN="${DRY_RUN:-0}"
SKIP_BUILD="${SKIP_BUILD:-0}"

TS="$(date +%Y%m%d-%H%M%S)"
DIST=".next-release"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

log() { printf '\033[36m[deploy]\033[0m %s\n' "$*"; }
die() { printf '\033[31m[deploy] %s\033[0m\n' "$*" >&2; exit 1; }

[ -f package.json ] || die "请在仓库根目录运行"
command -v pnpm >/dev/null || die "缺少 pnpm"

# Sentry 上传 source map 需要 token；本地没配就跳过，避免构建时卡住。
export NEXT_TELEMETRY_DISABLED=1

if [ "$SKIP_BUILD" != "1" ]; then
  log "清理旧产物并构建（distDir=${DIST}）"
  rm -rf "$DIST"
  TYPENOW_DIST_DIR="$DIST" pnpm build
else
  [ -f "$DIST/BUILD_ID" ] || die "SKIP_BUILD=1 但 $DIST/BUILD_ID 不存在"
  log "跳过构建，复用 $DIST"
fi

[ -f "$DIST/BUILD_ID" ] || die "构建产物缺少 BUILD_ID"

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/miaoxueshe-release.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

log "组装 release：.next + public + 本地启动所需文件"
cp -a "$DIST" "$STAGE/.next"
cp -a public "$STAGE/public"
# `next start` 运行时会读 next.config.ts 和 package.json；tsconfig 只影响构建期，
# 但一起带上没有坏处（体积可忽略）。
cp package.json pnpm-lock.yaml next.config.ts "$STAGE/"
[ -f tsconfig.json ] && cp tsconfig.json "$STAGE/"

# .next/cache 是构建缓存（本地 1GB+），运行时不需要；不排除的话每次上传都很慢。
# 压缩包放在 STAGE 之外，否则 tar 会把自己也读进去。
TARBALL="$(dirname "$STAGE")/miaoxueshe-$TS.tgz"
cleanup() { rm -rf "$STAGE"; if [ "$DRY_RUN" != "1" ]; then rm -f "${TARBALL:-}"; fi; }
trap cleanup EXIT
tar -C "$STAGE" --exclude='.next/cache' -czf "$TARBALL" .
SIZE="$(du -h "$TARBALL" | cut -f1)"
log "产物大小：$SIZE"

if [ "$DRY_RUN" = "1" ]; then
  log "DRY_RUN=1，跳过上传。产物在 $TARBALL"
  exit 0
fi

[ -n "$HOST" ] || die "缺少 DEPLOY_HOST（例如 DEPLOY_HOST=121.41.207.136）"

SSH_OPTS=(-p "$PORT" -o BatchMode=yes -o StrictHostKeyChecking=accept-new)
[ -n "$KEY" ] && SSH_OPTS+=(-i "$KEY")
SSH=(ssh "${SSH_OPTS[@]}" "$USER_NAME@$HOST")
RSYNC_SSH="ssh -p $PORT -o BatchMode=yes -o StrictHostKeyChecking=accept-new${KEY:+ -i $KEY}"

log "准备远端目录 $APP_ROOT"
"${SSH[@]}" "mkdir -p '$APP_ROOT/releases' '$APP_ROOT/incoming' '$APP_ROOT/shared'"

log "上传产物"
rsync -az --partial -e "$RSYNC_SSH" "$TARBALL" "$USER_NAME@$HOST:$APP_ROOT/incoming/$TS.tgz"

log "解包并原子切换 current → releases/$TS"
"${SSH[@]}" bash -s <<EOF
set -euo pipefail
cd '$APP_ROOT'
mkdir -p 'releases/$TS'
tar -xzf 'incoming/$TS.tgz' -C 'releases/$TS'
# 生产依赖由服务器上的 Linux 安装一次，所有 release 共用；避免把 macOS 二进制带上去。
ln -sfn '$APP_ROOT/shared/node_modules' 'releases/$TS/node_modules'
ln -sfn '$APP_ROOT/shared/.env.local' 'releases/$TS/.env.local'

prev="\$(readlink -f current 2>/dev/null || true)"
printf '%s\n' "\$prev" > 'releases/.previous'

ln -sfn 'releases/$TS' 'current.new'
mv -T 'current.new' 'current'

pm2 describe miaoxueshe >/dev/null 2>&1 \
  && pm2 restart miaoxueshe --update-env >/dev/null \
  || ( cd current && pm2 start npm --name miaoxueshe -- start >/dev/null )
EOF

log "健康检查（127.0.0.1:3000，允许 200/307/308）"
code="$("${SSH[@]}" "curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:3000/login" || true)"
if [ "$code" != "200" ] && [ "$code" != "307" ] && [ "$code" != "308" ]; then
  log "健康检查失败（HTTP ${code}），回滚"
  "${SSH[@]}" bash -s <<EOF
set -euo pipefail
cd '$APP_ROOT'
prev="\$(cat 'releases/.previous' || true)"
if [ -n "\$prev" ] && [ -d "\$prev" ]; then
  ln -sfn "\$prev" 'current.new'
  mv -T 'current.new' 'current'
  pm2 restart miaoxueshe --update-env >/dev/null
  echo "rolled back to \$prev"
else
  echo "没有可回滚的上一版" >&2
fi
EOF
  die "部署失败，已尝试回滚"
fi

log "清理旧 release（保留最近 $KEEP_RELEASES 个）"
"${SSH[@]}" bash -s <<EOF
set -euo pipefail
cd '$APP_ROOT/releases'
ls -1d 20* 2>/dev/null | sort | head -n -$KEEP_RELEASES | while read -r old; do
  if [ "\$old" = "$TS" ]; then continue; fi
  rm -rf -- "\$old"
done
rm -f '$APP_ROOT/incoming/$TS.tgz'
EOF

log "完成：$TS（HTTP ${code}）"
