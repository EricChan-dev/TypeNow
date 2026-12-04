#!/bin/bash
# 一键串行跑完 P0（68 张漏网词图）+ P1 极简版（253 张核心缺口句图，合计 321 张）并自动转正上线刷新 CDN。
# 用法：nohup bash scripts/image-pilot/start-p0-p1.sh > out/batch/run-p0-p1.log 2>&1 &
set -euo pipefail
cd /Users/opay-20260168/Documents/trae_projects/TypeNow

echo "=== [1/4] 启动 P0 词图补跑（68 词）$(date '+%F %T') ==="
bash scripts/image-pilot/run-with-retry.sh out/batch-words/queue-p0-words68.json --words

echo "=== [2/4] 转正 P0 词图并刷新 CDN $(date '+%F %T') ==="
npx tsx scripts/image-pilot/promote-batch.ts --words --apply
npx tsx scripts/cdn-purge.mts Directory "https://cdn.typenow.cn/words-v2/" || true

echo "=== [3/4] 启动 P1 极简版句图生成（253 句）$(date '+%F %T') ==="
bash scripts/image-pilot/run-with-retry.sh out/batch/queue-p1-clean.json

echo "=== [4/4] 转正 P1 句图、同步生产 manifest 并刷新 CDN $(date '+%F %T') ==="
npx tsx scripts/image-pilot/promote-batch.ts --apply
scp -q public/sentence-image-manifest.json root@121.41.207.136:/tmp/sentence-image-manifest.json
ssh -o ConnectTimeout=8 root@121.41.207.136 'chown admin:admin /tmp/sentence-image-manifest.json && chmod 644 /tmp/sentence-image-manifest.json && mv /tmp/sentence-image-manifest.json /home/admin/TypeNow/public/sentence-image-manifest.json'
npx tsx scripts/cdn-purge.mts Directory "https://cdn.typenow.cn/sentences-v2/" || true

echo "=== ✅ P0 + P1 全链路收官 $(date '+%F %T') ==="
