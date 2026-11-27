#!/usr/bin/env bash
#
# 本地开发连库隧道。
#
# 背景：typenow.cn 的 DNS 已指向新主体服务器 121.41.207.136，而那台机器的 3306
# 只对内网/本机开放，从本机直连会 ETIMEDOUT；旧服务器的 root 口令在新库上也不成立。
# 于是 `.env.local` 的 DATABASE_URL 指向本隧道（127.0.0.1:13306），由这里转发到
# 服务器本机的 MySQL。开发态一键登录（/api/auth/dev-login）要连库，隧道不通就是 500。
#
# 用法：
#   ./scripts/dev-db-tunnel.sh            # 前台占用，Ctrl-C 关闭
#   ./scripts/dev-db-tunnel.sh --check    # 只检查隧道是否已就绪
#
# 可用环境变量覆盖：DEV_DB_TUNNEL_HOST / DEV_DB_TUNNEL_KEY / DEV_DB_TUNNEL_PORT /
# DEV_DB_TUNNEL_TARGET。

set -euo pipefail

HOST="${DEV_DB_TUNNEL_HOST:-root@121.41.207.136}"
KEY="${DEV_DB_TUNNEL_KEY:-$HOME/.ssh/id_ed25519}"
LOCAL_PORT="${DEV_DB_TUNNEL_PORT:-13306}"
TARGET="${DEV_DB_TUNNEL_TARGET:-127.0.0.1:3306}"

port_open() {
  # 优先 nc，没有 nc 就退回 bash 的 /dev/tcp
  if command -v nc >/dev/null 2>&1; then
    nc -z 127.0.0.1 "$LOCAL_PORT" >/dev/null 2>&1
  else
    (exec 3<>"/dev/tcp/127.0.0.1/$LOCAL_PORT") >/dev/null 2>&1
  fi
}

if port_open; then
  echo "隧道已就绪：127.0.0.1:$LOCAL_PORT -> $TARGET"
  exit 0
fi

if [ "${1:-}" = "--check" ]; then
  echo "隧道未就绪：127.0.0.1:$LOCAL_PORT 无监听。先运行 ./scripts/dev-db-tunnel.sh" >&2
  exit 1
fi

echo "打开隧道：127.0.0.1:$LOCAL_PORT -> $TARGET (via $HOST)"
echo "保持本进程运行；关闭后本地开发会连不上库。"
exec ssh -i "$KEY" \
  -o StrictHostKeyChecking=no \
  -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=30 \
  -N -L "$LOCAL_PORT:$TARGET" "$HOST"
