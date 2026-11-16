#!/usr/bin/env bash
# 部署到「新主体服务器」（miaoxueshe.cn / 121.41.207.136）。
#
# 为什么不在服务器上构建：那台机器是 2C2G，`next build` 的内存峰值会把它打爆（swap 抖动、
# pm2 被 OOM killer 干掉）。所以固定流程是：**本机构建 → 只推构建产物**。
#
# 和 scripts/deploy-miaoxueshe.sh 的区别：那个脚本假设服务器上能 `pnpm build`，且用
# /srv/miaoxueshe 的多版本 release 目录；这台机器上 /srv 从未落地，应用就跑在
# /home/admin/TypeNow，目录里也没有 .git（代码是拷过去的），所以 `git pull` 那套在这里
# 不成立，只能推产物。
#
# 用法：
#   scripts/deploy-artifacts.sh              # 本机构建 + 推送 + 原子切换 + 健康检查
#   SKIP_BUILD=1 scripts/deploy-artifacts.sh # 复用本机已有的 .next
#   DRY_RUN=1 scripts/deploy-artifacts.sh    # 只打包和打印计划，不碰服务器
#
# 可覆盖的环境变量：
#   DEPLOY_HOST   目标主机       （默认 121.41.207.136）
#   DEPLOY_USER   ssh 用户       （默认 root）
#   DEPLOY_DIR    服务器应用目录 （默认 /home/admin/TypeNow）
#   PM2_APP       pm2 应用名     （默认 typenow，跑在 admin 用户下，不是 root！）
#   KEEP_ROLLBACK 保留几个历史 .next（默认 2）
#   ALLOW_DEPS_CHANGE=1 锁文件变化时允许在服务器上 pnpm install（默认直接中止）
#
# 回滚：脚本失败会自动回滚；手工回滚命令在结尾会打印出来。
set -euo pipefail

DEPLOY_HOST="${DEPLOY_HOST:-121.41.207.136}"
DEPLOY_USER="${DEPLOY_USER:-root}"
DEPLOY_DIR="${DEPLOY_DIR:-/home/admin/TypeNow}"
PM2_APP="${PM2_APP:-typenow}"
KEEP_ROLLBACK="${KEEP_ROLLBACK:-2}"
DRY_RUN="${DRY_RUN:-0}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"
SSH_OPTS=(-o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new)
# 有些机器 ~/.ssh/known_hosts 不可写，host key 校验会随机失败，这里允许外部注入参数
if [[ -n "${DEPLOY_SSH_OPTS:-}" ]]; then
	# shellcheck disable=SC2206
	SSH_OPTS+=(${DEPLOY_SSH_OPTS})
fi
# 本机 known_hosts 不可写时退到临时文件，否则每次连接都会多一行 "Failed to add the host ..."
if [[ ! -w "${HOME}/.ssh/known_hosts" ]]; then
	SSH_OPTS+=(-o UserKnownHostsFile="${TMPDIR:-/tmp}/typenow-known_hosts")
fi

log() { printf '\033[36m›\033[0m %s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*" >&2; }
die() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

remote() { ssh "${SSH_OPTS[@]}" "${SSH_TARGET}" "$@"; }
remote_admin() { remote "su - admin -c $(printf '%q' "$1")"; }

cd "${REPO_ROOT}"

REV="$(git rev-parse --short HEAD)"
DIRTY="$(git status --porcelain | head -5)"
if [[ -n "${DIRTY}" ]]; then
	warn "工作区有未提交改动，部署的是当前磁盘上的代码（非 HEAD ${REV}）："
	printf '%s\n' "${DIRTY}"
fi

# ---------------------------------------------------------------- 1. 本机构建
if [[ "${SKIP_BUILD:-0}" == "1" ]]; then
	log "跳过构建，复用现有 .next"
	[[ -f .next/BUILD_ID ]] || die "没有 .next/BUILD_ID，无法复用"
else
	log "本机构建（pnpm build）"
	pnpm build
fi

BUILD_ID="$(cat .next/BUILD_ID)"
[[ -n "${BUILD_ID}" ]] || die "BUILD_ID 为空"
log "构建完成 BUILD_ID=${BUILD_ID} rev=${REV}"

# Next 的 .next/dev 与 .next/cache 是开发/缓存残留，生产不需要（能差出 500MB+）
TARBALL="/tmp/typenow-next-${BUILD_ID}.tgz"
log "打包 .next（排除 dev/cache）"
# macOS 的 bsdtar 会把 com.apple.provenance 等扩展属性写进包头，服务器的 GNU tar 解包时
# 会为每个文件刷一行 "Ignoring unknown extended header keyword"，几千行噪音能淹掉真正的报错。
# 注意：bsdtar 3.5 的 --help 里**不列** --no-xattrs，所以只能试一次看它认不认，别用 grep 判断。
tar_plain() { tar czf "${TARBALL}" -C .next --exclude=./dev --exclude=./cache --exclude='.DS_Store' .; }
if ! tar czf "${TARBALL}" --no-xattrs -C .next --exclude=./dev --exclude=./cache --exclude='.DS_Store' . 2>/dev/null; then
	warn "本机 tar 不支持 --no-xattrs，退化为普通打包（服务器解包会有 xattr 噪音）"
	tar_plain
fi
log "包大小：$(du -h "${TARBALL}" | cut -f1)"

# ------------------------------------------------- 2. 依赖检查（锁文件变了必须装）
LOCAL_LOCK="$(shasum -a 256 pnpm-lock.yaml | cut -d' ' -f1)"
REMOTE_LOCK="$(remote "cd ${DEPLOY_DIR} && sha256sum pnpm-lock.yaml | cut -d' ' -f1" || echo missing)"
if [[ "${LOCAL_LOCK}" != "${REMOTE_LOCK}" ]]; then
	if [[ "${ALLOW_DEPS_CHANGE:-0}" == "1" ]]; then
		warn "锁文件不一致，将在服务器上 pnpm install（较慢，请耐心）"
		[[ "${DRY_RUN}" == "1" ]] || remote_admin "cd ${DEPLOY_DIR} && pnpm install --frozen-lockfile"
	else
		die "pnpm-lock.yaml 与服务器不一致。依赖有变更时请显式确认：ALLOW_DEPS_CHANGE=1 $0"
	fi
fi

if [[ "${DRY_RUN}" == "1" ]]; then
	log "DRY_RUN：跳过上传与切换。包在 ${TARBALL}"
	exit 0
fi

# --------------------------------------------------- 3. 上传产物并原子切换
log "上传构建产物（约 $(du -h "${TARBALL}" | cut -f1)）"
scp "${SSH_OPTS[@]}" -q "${TARBALL}" "${SSH_TARGET}:/tmp/"

log "服务器解包 → 原子切换"
remote bash -s <<EOF
set -euo pipefail
cd ${DEPLOY_DIR}
rm -rf .next-incoming
mkdir .next-incoming
tar xzf /tmp/typenow-next-${BUILD_ID}.tgz -C .next-incoming
test -f .next-incoming/BUILD_ID || { echo "解包产物缺少 BUILD_ID"; exit 1; }
test -f .next-incoming/BUILD_ID && [ "\$(cat .next-incoming/BUILD_ID)" = "${BUILD_ID}" ] || { echo "BUILD_ID 不匹配"; exit 1; }
STAMP=\$(date +%Y%m%d-%H%M%S)
if [ -d .next ]; then mv .next .next-prev-rollback-\${STAMP}; fi
mv .next-incoming .next
chown -R admin:admin .next
echo "\${STAMP}" > .next-last-swap
EOF

# 保留最近 N 个历史版本，更早的清掉（每个 ~40MB，不清理会吃满小盘）
remote "cd ${DEPLOY_DIR} && ls -1dt .next-prev-rollback-* 2>/dev/null | tail -n +\$((KEEP_ROLLBACK + 1)) | xargs -r rm -rf; ls -1d .next* 2>/dev/null | tr '\n' ' '; echo"

# ------------------------------------------- 3.5 同步运行时配置文件
# `next start` 启动时会读 cwd 下的 next.config.ts，**优先于**构建产物里内联的那份。
# 只推 .next 不推配置，运行时行为就会停在服务器上那份旧文件的年代：2026-11-16 切 CDN
# 时踩过——.next/required-server-files.js 里已经有 cdn.miaoxueshe.cn，但服务器上的
# next.config.ts 还停在 11-04 版，`/_next/image` 对新域名一律回 400
# "url parameter is not allowed"。配置必须与产物同源。
log "同步 next.config.ts / package.json"
scp "${SSH_OPTS[@]}" -q next.config.ts package.json "${SSH_TARGET}:${DEPLOY_DIR}/"
remote "chown admin:admin ${DEPLOY_DIR}/next.config.ts ${DEPLOY_DIR}/package.json"

# ----------------------------------------------------- 4. 重启 + 健康检查
log "重启 pm2（admin 用户下的 ${PM2_APP}）"
remote_admin "pm2 restart ${PM2_APP} --update-env" >/dev/null

health() {
	local url="$1" expect="$2" tries=30 code=""
	for _ in $(seq 1 "$tries"); do
		code="$(remote "curl -s -o /dev/null -w '%{http_code}' --max-time 5 $url" || true)"
		[[ "$code" == "$expect" ]] && return 0
		sleep 2
	done
	warn "健康检查失败：$url 返回 $code（期望 $expect）"
	return 1
}

if ! health "http://127.0.0.1:3000/login" 200; then
	warn "自动回滚到上一个 .next"
	remote bash -s <<EOF
set -euo pipefail
cd ${DEPLOY_DIR}
PREV=\$(ls -1dt .next-prev-rollback-* | head -1)
rm -rf .next-broken
mv .next .next-broken
mv "\${PREV}" .next
chown -R admin:admin .next
EOF
	remote_admin "pm2 restart ${PM2_APP} --update-env" >/dev/null
	die "已回滚。日志：ssh ${SSH_TARGET} \"su - admin -c 'pm2 logs ${PM2_APP} --lines 80 --nostream'\""
fi
log "健康检查通过（/login 200）"

# ------------------------------------------- 5. 同步 public 静态资源（增量）
# Next 只在进程启动时索引 public/，所以新增文件必须在重启前就位；脚本把它放在重启之后
# 再补一次重启，代价只是几百毫秒，胜在逻辑简单。
PREV_REV="$(remote "cat ${DEPLOY_DIR}/.deploy-rev 2>/dev/null" || true)"
if [[ -z "${PREV_REV}" ]]; then
	warn "服务器没有 .deploy-rev 记录，public 走 rsync 增量（不删除远端文件）"
	rsync -az --info=stats1 public/ "${SSH_TARGET}:${DEPLOY_DIR}/public/" 2>/dev/null || {
		warn "rsync 不可用，跳过 public 同步（如需同步请手工 scp）"
	}
else
	CHANGED="$(git diff --name-status "${PREV_REV}"..HEAD -- public 2>/dev/null || true)"
	if [[ -n "${CHANGED}" ]]; then
		log "public 变更："
		printf '%s\n' "${CHANGED}" | sed 's/^/    /'
		ADDED="$(printf '%s\n' "${CHANGED}" | awk '$1 ~ /^[AM]$/ {print $2}' | tr '\n' ' ')"
		DELETED="$(printf '%s\n' "${CHANGED}" | awk '$1 == "D" {print $2}' | tr '\n' ' ')"
		if [[ -n "${ADDED}" ]]; then
			tar czf /tmp/typenow-public.tgz ${ADDED}
			scp "${SSH_OPTS[@]}" -q /tmp/typenow-public.tgz "${SSH_TARGET}:/tmp/"
			remote "cd ${DEPLOY_DIR} && tar xzf /tmp/typenow-public.tgz && chown -R admin:admin public && rm -f /tmp/typenow-public.tgz"
			rm -f /tmp/typenow-public.tgz
		fi
		if [[ -n "${DELETED}" ]]; then
			remote "cd ${DEPLOY_DIR} && rm -f ${DELETED}"
		fi
		remote_admin "pm2 restart ${PM2_APP} --update-env" >/dev/null
		log "public 已同步并重启（让 Next 重新索引 public/）"
	fi
fi
remote "echo ${REV} > ${DEPLOY_DIR}/.deploy-rev && chown admin:admin ${DEPLOY_DIR}/.deploy-rev"

# --------------------------------------------------------------- 6. 收尾
remote "rm -f /tmp/typenow-next-${BUILD_ID}.tgz"
rm -f "${TARBALL}"

LIVE_ID="$(remote "cat ${DEPLOY_DIR}/.next/BUILD_ID")"
log "线上 BUILD_ID=${LIVE_ID} rev=${REV}"
[[ "${LIVE_ID}" == "${BUILD_ID}" ]] || die "线上 BUILD_ID 与本次构建不一致"
log "部署完成 → https://miaoxueshe.cn"
log "回滚：ssh ${SSH_TARGET} \"cd ${DEPLOY_DIR} && rm -rf .next-broken && mv .next .next-broken && mv \$(ls -1dt .next-prev-rollback-* | head -1) .next && chown -R admin:admin .next && su - admin -c 'pm2 restart ${PM2_APP} --update-env'\""
