#!/usr/bin/env bash
# 素材库增量同步：隔一段时间扫一次源目录，把新增 / 改动过的文件补传 OSS。
#
# 用法：
#   bash scripts/qimeng-library-sync.sh              # 每 10 分钟一轮，前台跑
#   SYNC_INTERVAL=300 bash scripts/qimeng-library-sync.sh
#
# 为什么可以直接循环调上传脚本：上传脚本是幂等的（HEAD 比对大小，一致就跳过），
# 所以每轮的开销只有 700 次 HEAD 请求，几秒钟的事，不会重复传 55GB。
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1
INTERVAL="${SYNC_INTERVAL:-600}"
LOG=".tmp-qm/sync.log"
LOCK=".tmp-qm/sync.lock"

# 简单的单实例锁：真跑起来就别再起第二个，否则两个进程抢带宽
if [ -f "$LOCK" ] && kill -0 "$(cat "$LOCK" 2>/dev/null)" 2>/dev/null; then
  echo "已有一个同步进程在跑（pid $(cat "$LOCK")），退出"
  exit 0
fi
echo $$ > "$LOCK"
trap 'rm -f "$LOCK"' EXIT

mkdir -p .tmp-qm
echo "=== sync 启动 $(date '+%F %T')，间隔 ${INTERVAL}s，pid $$ ===" >> "$LOG"

while true; do
  echo "--- 轮次 $(date '+%F %T') ---" >> "$LOG"
  npx tsx scripts/upload-qimeng-library.ts --apply >> "$LOG" 2>&1
  rc=$?
  if [ "${rc}" -ne 0 ]; then
    echo "[warn] 本轮有失败项（exit ${rc}），已传的不会重传，下一轮会再试" >> "$LOG"
  fi
  echo "--- 本轮结束 $(date '+%F %T')，休眠 ${INTERVAL}s ---" >> "$LOG"
  sleep "$INTERVAL"
done
