#!/usr/bin/env bash
# 2C2G 服务器只解包和重启既有单进程：绝不 build/install。
# SKIP_BUILD=1 复用本地构建；DRY_RUN=1 本地打包验证，绝不连接远端。
# 完整事务和 public 归属约定见 docs/deploy-artifacts.md。
set -euo pipefail
DEPLOY_HOST="${DEPLOY_HOST:-121.41.207.136}"
DEPLOY_USER="${DEPLOY_USER:-root}"
DEPLOY_DIR="${DEPLOY_DIR:-/home/admin/TypeNow}"
PM2_APP="${PM2_APP:-typenow}"
KEEP_ROLLBACK="${KEEP_ROLLBACK:-2}"
# 解释器可切换：生产机默认 python3 是 3.6.8（EOL），而 helper 需要 3.8+ 的
# Path.unlink(missing_ok=True) 等 API。发布路径不允许在服务器上装软件，
# 所以由运维一次性装好 python3.11，再用 PYTHON_BIN 指过去 —— 不改变系统默认
# 解释器（dnf 走 /usr/libexec/platform-python，与本开关无关）。
PYTHON_BIN="${PYTHON_BIN:-python3}"
DRY_RUN="${DRY_RUN:-0}"
SKIP_BUILD="${SKIP_BUILD:-0}"
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
[[ "${ALLOW_DEPS_CHANGE:-0}" == 0 ]] || die 'ALLOW_DEPS_CHANGE is forbidden; provision dependencies separately, never on this release path'
[[ "$KEEP_ROLLBACK" =~ ^[1-9][0-9]*$ ]] || die 'KEEP_ROLLBACK must be >= 1'
[[ "$PM2_APP" =~ ^[A-Za-z0-9_-]+$ ]] || die 'invalid PM2_APP'
[[ "$DEPLOY_HOST" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ && "$DEPLOY_USER" =~ ^[A-Za-z_][A-Za-z0-9_-]*$ ]] || die 'invalid SSH target'
[[ "$DEPLOY_DIR" == /* && "$DEPLOY_DIR" != / && "$DEPLOY_DIR" != *$'\n'* ]] || die 'DEPLOY_DIR must be an absolute application path'
[[ "$DRY_RUN" =~ ^[01]$ && "$SKIP_BUILD" =~ ^[01]$ ]] || die 'flags must be 0 or 1'
# 只允许朴素的可执行名/绝对路径，避免把任意内容拼进远端命令。
[[ "$PYTHON_BIN" =~ ^[A-Za-z0-9_./-]+$ ]] || die 'invalid PYTHON_BIN'
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
# 在 build 前拒绝旧解释器，不能等 helper 导入时报错才发现版本不兼容。
PYTHON_VERSION_CHECK='import sys; sys.exit(0 if sys.version_info >= (3, 8) else "Python 3.8+ required (no automatic install)")'
command -v "$PYTHON_BIN" >/dev/null || die "$PYTHON_BIN: Python 3.8+ required locally (no automatic install)"
"$PYTHON_BIN" -c "$PYTHON_VERSION_CHECK" || die "$PYTHON_BIN: Python 3.8+ required locally (no automatic install)"
SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"
SSH_OPTS=(-o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new)
if [[ -n "${DEPLOY_SSH_OPTS:-}" ]]; then
  # 支持既有 -i 等选项，不使用 eval。
  read -r -a EXTRA_OPTS <<< "$DEPLOY_SSH_OPTS"
  SSH_OPTS+=("${EXTRA_OPTS[@]}")
fi
remote() { ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "$@"; }
WORK="$(mktemp -d "${TMPDIR:-/tmp}/typenow-release.XXXXXXXX")"
REMOTE_WORK=""
cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$REMOTE_WORK" ]]; then
    remote "rm -rf -- $(printf '%q' "$REMOTE_WORK")" || printf 'WARNING: remote staging cleanup failed: %s\n' "$REMOTE_WORK" >&2
  fi
  rm -rf -- "$WORK"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
# 生产构建期的内联常量，必须在这里钉死。
#
# `NEXT_PUBLIC_*` 是在 build 阶段就被内联进产物的（见 src/lib/cdn.ts）：构建机
# 是谁，谁就决定线上图片走哪个域名。而本机 .env.local 描述的是开发机，它的
# NEXT_PUBLIC_CDN_BASE 指向 cdn.miaoxueshe.cn —— 那个域名只有 /courses 与
# /phonetics，/words-v2 与 /sentences-v2 一律 404，照它构建就是上线即全站词图、
# 句图裂掉（2026-11-23 的实际事故）。
#
# `AI_TALK_PREVIEW` 不属此类：src/proxy.ts 那个闸读的是**运行时** env，服务端
# 产物保留 process.env 读取。它生效的位置是服务器的
# /home/admin/TypeNow/.env.production 加一次进程重启，重新 build 没用（同日实测：
# 只重建不配运行时 env，接口照旧 404）。这里一并 export 只是让构建环境与线上
# 口径一致，免得同名变量哪天被内联到别处又踩一次。
#
# process.env 的优先级高于任何 .env 文件，所以在 build 前 export 能挡住本机漂移；
# $SKIP_BUILD=1 时不需要，因为复用已有产物。
if [[ "$SKIP_BUILD" == 0 ]]; then
  export NEXT_PUBLIC_CDN_BASE="${NEXT_PUBLIC_CDN_BASE:-https://cdn.typenow.cn}"
  export AI_TALK_PREVIEW="${AI_TALK_PREVIEW:-1}"
  # 微信回调地址现在按**请求域名**生成（见 src/lib/request-origin.ts），下面两行
  # 只在解析不出可信 Host 时兜底。仍然显式 pin：本机 .env.local 写的是
  # localhost:3002，照它构建会把 localhost 内联进 SITE_URL 与兜底地址，
  # 微信报 10003（2026-11-29 实际事故：微信内登录必失败，服务器改 .env + 重启无效）。
  export NEXT_PUBLIC_SITE_URL="${NEXT_PUBLIC_SITE_URL:-https://typenow.cn}"
  export NEXT_PUBLIC_WECHAT_REDIRECT_URI="${NEXT_PUBLIC_WECHAT_REDIRECT_URI:-https://typenow.cn/api/auth/wechat/callback}"
  pnpm build
fi
# 仅用受管路径打包，不包含 .env、密钥、node_modules 或运行时上传。
"$PYTHON_BIN" scripts/deploy_artifacts.py pack "$REPO_ROOT" "$WORK/release.tgz"
SHA="$("$PYTHON_BIN" -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$WORK/release.tgz")"
HELPER_SHA="$("$PYTHON_BIN" -c 'import hashlib; print(hashlib.sha256(open("scripts/deploy_artifacts.py","rb").read()).hexdigest())')"
if [[ "$DRY_RUN" == 1 ]]; then
  printf 'DRY_RUN: package verified locally; sha256=%s; no remote connection; temporary package removed on exit\n' "$SHA"
  exit 0
fi
# python/sha256sum 必须已存在，不能自动安装。独立目录避免同 BUILD_ID 并发互踩。
# 独立只读检查先于任何远端临时目录和上传；失败时不能产生半套部署现场。
remote "command -v $PYTHON_BIN >/dev/null && $PYTHON_BIN -c '$PYTHON_VERSION_CHECK' && command -v sha256sum >/dev/null" || die "remote requires $PYTHON_BIN (Python 3.8+) and sha256sum (no automatic install)"
REMOTE_WORK="$(remote 'mktemp -d /tmp/typenow-release.XXXXXXXX')"
[[ "$REMOTE_WORK" =~ ^/tmp/typenow-release\.[A-Za-z0-9]+$ ]] || { REMOTE_WORK=""; die 'invalid remote staging path'; }
scp "${SSH_OPTS[@]}" -q "$WORK/release.tgz" scripts/deploy_artifacts.py "$SSH_TARGET:$REMOTE_WORK/"
# helper 本身也校验，且在运行前完成；应用包校验在互斥锁内执行。
remote "printf '%s  %s\n' '$HELPER_SHA' '$REMOTE_WORK/deploy_artifacts.py' | sha256sum -c - >/dev/null && $PYTHON_BIN '$REMOTE_WORK/deploy_artifacts.py' deploy $(printf '%q' "$DEPLOY_DIR") '$REMOTE_WORK/release.tgz' '$SHA' '$PM2_APP' '$KEEP_ROLLBACK'"
printf 'Deployment committed; previous complete release retained under .deploy-backups.\n'
