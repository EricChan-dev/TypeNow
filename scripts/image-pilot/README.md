# 生图请求参数与用法（交接给其他会话）

> 这份文件是「配图重建」这条流水线的完整请求契约。其他会话只需要读这一份，就能原样复现。

## 1. 连接信息

| 项 | 值 |
|---|---|
| Base URL | `https://agent3.shyfai.cn`（OpenAI 兼容时用 `https://agent3.shyfai.cn/v1`） |
| API Key | `keys/pic_api.txt`（2026-11-30 从仓库根目录 `pic_api.txt` 移入 `keys/`，该目录已在 .gitignore） |
| 取 Key 的命令 | `grep -o 'sk-[a-f0-9]*' keys/pic_api.txt \| head -1` |
| 可用模型 | `gpt-image-2`（文生图 + 编辑） |
| 不可用模型 | `gemini-3.1-flash-image` / `gemini-nano-banana-2.1` / `gemini-3-pro-image` —— 这把 Key 的分组报 `{"code":400,"message":"API key group platform is not gemini"}` |
| 出图尺寸 | 请求 `2048x1152`（16:9），落盘统一压成 `1248x702` webp，与现有 `sentences-v2` 池同规格 |

## 2. 请求体（实测可用）

```json
POST https://agent3.shyfai.cn/v1/images/generations
Authorization: Bearer <KEY>
Content-Type: application/json

{
  "model": "gpt-image-2",
  "prompt": "<见下方提示词模板>",
  "n": 1,
  "size": "2048x1152",
  "response_format": "url"
}
```

返回：`{"data":[{"url":"https://v4-gateway-v1.shyfai.cn/..."}]}`。拿到 url 后自己下载再处理（链接有时效）。

## 3. 提示词模板（v2/v3，已用 20 张验证）

风格串（与现有句图池对齐）：

```
3D 皮克斯风格动画，温暖明亮，柔和自然光，浅色干净背景，圆润可爱的角色，单一视觉中心，画面干净，无文字、无水印，16:9 横幅
```

句图（v2，手写画面描述时）：

```
{风格串}。画面内容：{中文场景描述}。硬性要求：①画面中只出现上面提到的人物和物品，不得自行添加其他人物或宠物；②人物的动作、朝向、数量必须与描述一致；③描述里出现的形容词或状态（胖、短、干净、乱、累、冷、热、断、湿、暗、挤、生气等）必须用画面明确表达；④画面里不要出现任何文字、字幕、标签。
```

句图（v3，万张级自动跑，直接把英文句子喂进去）：

```
{风格串}。画面内容：这句话描述的日常场景 —— “{English sentence}”。硬性要求：同上 ①②③④
```

词图（单体、无场景）：

```
{风格串}。主体：{中文描述}。要求：只画一个主体，居中，占画面 60%~70%，纯浅色背景，不要场景、不要文字、不要多个物体。
```

## 4. 并发：96 是实测最优，不要照文档的 200

| 并发 | 实测吞吐（真实出图 + 上传，180s 窗口） |
|---|---|
| **96** | **36.0 张/分** ← 用这个 |
| 128 | 26.6 张/分 |
| 160 | 23.6 张/分 |
| 200 | 7.0 张/分 |

平台超过 96 就开始排队，单张延迟被拉长，吞吐反降。**200 是接口允许的上限，不是吞吐最优值。**

## 5. 两个脚本

### 5.1 `scripts/image-pilot/run.ts` — 小批量试产（存本地）

```bash
KEY=$(grep -o 'sk-[a-f0-9]*' keys/pic_api.txt | head -1)
PIXEL_BASE=https://agent3.shyfai.cn PIXEL_KEY=$KEY \
PIXEL_MODEL=gpt-image-2 PIXEL_SIZE=2048x1152 PIXEL_CONC=8 \
npx tsx scripts/image-pilot/run.ts \
  --prompts=scripts/image-pilot/prompts-v2.json --template=v2
```

参数：`--only=1-10` 只跑区间、`--force` 覆盖已存在、`--template=v1|v2`、`PIXEL_OUT` 改输出目录。

### 5.2 `scripts/image-pilot/run-batch.ts` — 万张级（生成即上传 OSS、删本地）

```bash
KEY=$(grep -o 'sk-[a-f0-9]*' keys/pic_api.txt | head -1)
PIXEL_BASE=https://agent3.shyfai.cn PIXEL_KEY=$KEY \
PIXEL_MODEL=gpt-image-2 PIXEL_SIZE=2048x1152 PIXEL_CONC=96 \
npx tsx scripts/image-pilot/run-batch.ts \
  --prompts=/tmp/clean10k.json --offset=0 --limit=10000 \
  > out/batch/run.log 2>&1
```

- **必须重定向到文件**，不要 `| tail`（管道会缓冲，看不到实时进度）。
- 断点续跑：`out/batch/results.jsonl` 里 `"ok":true` 的 stem 会被跳过；`--force` 忽略。
- 熔断：连续 10 条失败自动退出（exit 3）。
- 本地预览（不上传）：`LOCAL_ONLY=1`，图落在 `out/batch/preview/`。

## 6. OSS 落盘约定（运行时能直接命中）

| 项 | 值 |
|---|---|
| Bucket | `typenow-covers`（`OSS_BUCKET` 可覆盖） |
| 前缀 | `sentences-v3/`（`OSS_PREFIX` 可覆盖） |
| 文件名 | `<sentenceImageStem>.webp`，stem 算法与 `src/lib/sentence-images.ts` 的 `sentenceImageStem` **逐字节一致**（双种子 FNV-1a 拼 16 位十六进制取前 12 位） |
| 公开地址 | `https://cdn.typenow.cn/sentences-v3/<stem>.webp` |
| 格式 | 1248×702 webp quality 82，约 60–200 KB |
| 凭证 | `.env.local` 的 `ALIYUN_ACCESS_KEY_ID` / `ALIYUN_ACCESS_KEY_SECRET` |

## 7. 已知坑

1. **内容安全误判**：`{"code":"upstream_text_reply","message":"...违反了关于与第三方内容相似性的防护限制..."}`。实测 `fish` 这类单词描述会误判，换成“橙白小热带鱼在水草间游动”即通过。批量里失败会重试 2 次，仍失败的下轮重跑会自动补。
2. **Gemini 分组不可用**：见上表，别浪费时间试 `gemini-*`。
3. **磁盘**：本机只剩约 13 GB，单张 PNG 约 3.2 MB，**必须走 run-batch.ts 的上传后删除**，或 `LOCAL_ONLY` 只跑几十张。
4. **被 kill 的进程不会退款**：已发出的生成请求在平台侧仍会完成并计费，所以短测尽量用完整窗口、一次跑完。
5. **计费口径**：平台按美元余额扣（`/v1/dashboard/billing/subscription` 看 `hard_limit_usd`），价目表是 0.01 元/张，两者折算比例未确认。

## 8. 查余额 / 查进度

```bash
# 余额
curl -s https://agent3.shyfai.cn/v1/dashboard/billing/subscription \
  -H "Authorization: Bearer $KEY"

# 进度（以 results.jsonl 为准）
wc -l out/batch/results.jsonl
grep -c '"ok":false' out/batch/results.jsonl
tail -3 out/batch/run.log
```
