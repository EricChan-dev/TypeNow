#!/bin/bash
# 过载自愈包装器：批次熔断（exit 3）后等 2 分钟自动续跑，直到队列清零
# 用法：run-with-retry.sh <queue.json> [--words]（--words 走词图模式）
cd /Users/opay-20260168/Documents/trae_projects/TypeNow
export PIXEL_BASE="https://agent3.shyfai.cn"
export PIXEL_KEY=$(grep -o 'sk-[a-f0-9]*' keys/pic_api.txt | head -1)
export PIXEL_CONC="${PIXEL_CONC:-300}"
export PIXEL_NET_CONC="${PIXEL_NET_CONC:-64}"
export PIXEL_POLL_MS="${PIXEL_POLL_MS:-9000}"
export PIXEL_SIZE="${PIXEL_SIZE:-1248x702}"
export PIXEL_CALLBACK="${PIXEL_CALLBACK:-https://typenow.cn/img-hook/ack}"
export PIXEL_MODEL="${PIXEL_MODEL:-gpt-image-2.6}"
# cdn_key 交付（七牛）：有 keys/cdn_key.txt 就带上，平台生成完直接传我们的七牛，下载走国内 CDN
export PIXEL_CDN_KEY="${PIXEL_CDN_KEY:-$(cat keys/cdn_key.txt 2>/dev/null)}"
QUEUE="$1"
MODE_FLAG="$2"
MODE_LABEL=$([ "$MODE_FLAG" = "--words" ] && echo 词图 || echo 句图)
for i in $(seq 1 40); do
  # 每轮重启前先收割孤儿：上一轮的 submittedUnknown 任务已在平台完成，收割进 results.jsonl 的 done 集，
  # 否则下轮会重发同词造成重复计费（增量探查只查新 rid，秒级；cb.tsv 由看护任务/手动刷新）
  if [ -f /tmp/cb.tsv ]; then
    echo "--- 第 $i 轮前孤儿收割（增量）---"
    npx tsx scripts/image-pilot/recover-orphans.mts $([ "$MODE_FLAG" = "--words" ] && echo "--words" || true) 2>&1 | grep -E "回收|新探|无新 rid|完成" | tail -5 || true
  fi
  echo "=== 第 $i 轮启动 $(date '+%H:%M:%S') 并发=$PIXEL_CONC（$MODE_LABEL）==="
  npx tsx scripts/image-pilot/run-batch.ts $([ "$MODE_FLAG" = "--words" ] && echo "--words" || echo "--prompts")="$QUEUE"
  code=$?
  if [ "$code" -eq 0 ]; then
    echo "=== 队列已全部完成 $(date '+%H:%M:%S') ==="
    exit 0
  fi
  echo "=== 退出码 $code（熔断/异常），2 分钟后自动续跑 ==="
  sleep 120
done
echo "=== 40 轮重试用尽仍未完成 $(date '+%H:%M:%S') ==="
exit 1
