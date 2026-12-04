# AI 模型与服务总览（TypeNow / 码上英语）

> 整理时间：2026-12-03。从代码里扫出来的（`src/`、`scripts/`、`video-gen/`、`brand/`、`docs/waxueshe-compare/`）。
> 这里**不写任何密钥明文**，只写环境变量名和 Key 文件位置。密钥统一放在 `.env.local` 和 `keys/`（两者都不进 git）。

## 0. 速查表

| 用途 | 供应商 | 模型 | 接口 | 密钥 |
|---|---|---|---|---|
| **线上 LLM**（学习助手/句子讲解/AI 对话等） | DeepSeek 官方 | `deepseek-flash`（V4.1-Flash） | `https://api.deepseek.com/v1/chat/completions` | `DEEPSEEK_API_KEY` |
| 本地开发 / 脚本 LLM（优先） | 自建路由 opays | `deepseek-v4.1-flash`（`CUSTOM_LLM_MODEL`） | `https://routers.opays.ai/api/v0/llm/chat/completions` | `CUSTOM_LLM_API_KEY` |
| 脚本 LLM 兜底 | 智谱 | `glm-4.5-flash`（免费）/ `glm-4-flash` | `https://open.bigmodel.cn/api/paas/v4/chat/completions` | `ZHIPU_API_KEY` |
| 视觉理解（看图质检） | 智谱 | `glm-4v-flash`（免费）、`glm-4.6v-flash` | 同上 chat/completions | `ZHIPU_API_KEY` |
| 文生图（封面/词图/句图/海报） | 智谱 | `glm-image`、`cogview-3-flash`（免费） | `https://open.bigmodel.cn/api/paas/v4/images/generations` | `ZHIPU_API_KEY` |
| 文生图（课程封面） | 阿里云百炼 · 通义万相 | `wan2.2-t2i-flash` | `dashscope …/services/aigc/text2image/image-synthesis`（异步） | `DASHSCOPE_API_KEY` |
| 文生图（免费课封面） | 阿里云百炼 | `qwen-image-3.0`、`qwen-image-3.0-pro` | `dashscope …/services/aigc/multimodal-generation/generation` | `DASHSCOPE_API_KEY` |
| **大批量生图**（万张级句图/词图、视频关键帧） | shyfai 网关 | `gpt-image-2`、`gpt-image-2.6` | `https://agent3.shyfai.cn/v1/images/generations` | `keys/pic_api.txt`（`PIXEL_KEY`） |
| 图生视频 | shagentai 网关（NewAPI） | `muse-video` | `https://yy.shagentai.com/v1/videos` | `VIDEO_KEY` / `VIDEO_URL` |
| 图生视频 | 阿里云 · 通义万相 | `wan2.5-i2v-preview`、`wan2.2-i2v-plus` | `dashscope …/services/aigc/video-generation/video-synthesis`（异步） | `DS_KEY`（=DashScope Key） |
| 语音转写（云） | 阿里云 | `paraformer-v2` | `dashscope …/api/v1`（异步） | `DASHSCOPE_API_KEY` |
| 文本清洗/翻译（云） | 阿里云 | `qwen-plus` | DashScope compatible-mode | `DASHSCOPE_API_KEY` |
| 语音转写（本地） | Whisper | `mlx-community/whisper-large-v3-turbo`、faster-whisper `small.en` | 本机 Python | 无 |
| 线上 TTS / ASR / 发音测评 / 词典 | 有道智云 | TTS 默认音色 `youyating` | `openapi.youdao.com/ttsapi`、`/asrapi`、`/iseapi`、`/v2/dict` | `YOUDAO_APP_KEY` / `YOUDAO_APP_SECRET` |

`DASHSCOPE_API_KEY`、`BAILIAN_KEY` 都是阿里云百炼的 Key，主要给 `scripts/` 内容管线用。

---

## 1. 文本大模型（LLM）

### 1.1 线上运行时：`src/lib/llm.ts`

- 统一入口：`llmCall()`、`resolveLlmEndpoint()`、`analyzeSentence()`
- 端点怎么选：
  - **生产**（`NODE_ENV=production`）：固定走 DeepSeek 官方 + `DEEPSEEK_API_KEY`，模型 `deepseek-flash`
  - **本地 dev**：`CUSTOM_LLM_BASE_URL` / `CUSTOM_LLM_API_KEY` / `CUSTOM_LLM_MODEL` 三个都配了就走自建路由，否则也回落官方
- 必须带 `thinking: { type: "disabled" }`：开思考时 token 多约 20 倍、慢 2.4 倍，而且 `temperature` 会被悄悄忽略
- 别再用 `deepseek-chat` / `deepseek-reasoner` 这两个别名，官方已宣布下线
- 成本埋点：调用时传 `feature`，写进 `ai_usage_log`，在后台 `/admin/ai-cost` 看。价目表在 `src/lib/ai-cost.ts`：

| 模型 | 输入（缓存未命中） | 输入（缓存命中） | 输出 |
|---|---|---|---|
| `deepseek-flash` | 2 元/百万 tok | 0.04 | 8 |
| `deepseek-v4-pro` | 9 | 0.3 | 27 |

线上用到 LLM 的功能（按 `feature` 分）：

| feature | 位置 |
|---|---|
| `ai-chat` | `src/app/api/chat/route.ts`（右下角学习助手） |
| `sentence-analyze` / `sentence-analyze-admin` | `api/knowledge/analyze`、`api/admin/sentences/[id]/analyze` |
| `ai-talk-turn` / `ai-talk-summary` | `api/ai-talk/turn`、`api/ai-talk/summary`（AI 口语对话） |
| `course-intro` | `api/courses/[id]/ai-intro` |
| `lesson-insight` / `lesson-words-fill` | `api/lessons/[id]/ai`、`api/lessons/[id]/insight` |
| `lesson-structure-fill` / `structure-translations` | `api/sentences/[id]/structure*` |
| `preburn-knowledge` | `src/lib/knowledge-preburn.ts` |

### 1.2 脚本侧：`scripts/llm-provider.ts`

- 默认顺序：custom → deepseek → glm（只有 `ready()` 为真的才参与）
- 遇到 401/402（鉴权失败或欠费）会切到下一个，并在本进程里把这个 provider 标记为不可用；429/5xx 只做指数退避重试 3 次，不切换
- 相关环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `LLM_PROVIDER` | `auto` | `custom` / `deepseek` / `glm` 只用其中一个 |
| `DEEPSEEK_MODEL` | `deepseek-flash` | |
| `GLM_MODEL` | `glm-4.5-flash` | `glm-5.x` 一定会思考，代码里自动改用 `effort: low` |
| `CUSTOM_LLM_CONCURRENCY` / `_MIN_INTERVAL_MS` / `_MAX_TOKENS` | 4 / 200 / – | |
| `GLM_CONCURRENCY` / `GLM_MIN_INTERVAL_MS` | 2 / 1000 | 免费档并发到 6 就大面积 429 |
| `LLM_CONCURRENCY` / `LLM_MIN_INTERVAL_MS` | 8 / 0 | DeepSeek |

- 自建路由（vLLM）关闭思考要同时传两个参数：`reasoning_effort: "none"` 和 `chat_template_kwargs: { enable_thinking: false }`
- GLM 的 `temperature` 最大只能是 1.0，代码里已经做了截断
- 有些老脚本还在直接调 DeepSeek（如 `gen-*-covers.ts`、`build-textbook-drafts.mts`、`gen-practical-batch.ts`），用来写生图提示词

### 1.3 智谱视觉模型（看图质检）

| 模型 | 用在哪 |
|---|---|
| `glm-4v-flash`（免费） | `scripts/audit-covers-vision.ts`、`brand/posters/tools/*.mjs`（海报质检、裁切定位） |
| `glm-4.6v-flash` | `scripts/gen-graded-covers.ts`、`gen-remaining-covers.ts`（出图后自动审图） |
| `glm-4v-plus` | 付费，更准，目前没用 |

---

## 2. 生图模型

### 2.1 shyfai 网关（大批量首选）

- Base：`https://agent3.shyfai.cn`（走 OpenAI 兼容协议时加 `/v1`）
- Key：`keys/pic_api.txt`，读取方式 `grep -o 'sk-[a-f0-9]*' keys/pic_api.txt | head -1`
- 能用的模型：`gpt-image-2`、`gpt-image-2.6`（文生图 + 编辑）
- **不能用**：`gemini-3.1-flash-image` / `gemini-nano-banana-2.1` / `gemini-3-pro-image`，会报 “API key group platform is not gemini”
- 请求：

```json
POST https://agent3.shyfai.cn/v1/images/generations
Authorization: Bearer <KEY>
{ "model": "gpt-image-2", "prompt": "...", "n": 1, "size": "2048x1152", "response_format": "url" }
```

- 返回的 url 有时效，要尽快下载
- 并发：**96 是实测最优**（36 张/分）。接口上限是 200，但开到 200 只有 7 张/分
- 查余额：`GET /v1/dashboard/billing/subscription`
- 已知问题：内容安全会误判（比如 `fish` 这个词），换种描述就能过；进程被 kill 后，已发出的请求照样计费
- 脚本：`scripts/image-pilot/run.ts`（小批量）、`run-batch.ts`（万张级，生成后直接上传 OSS）、`run-with-retry.sh`、`recover-orphans.mts`；另外 `gen-textbook-title-covers.mts` 设 `COVER_IMAGE_PROVIDER=pixel` 时也走这里；视频关键帧脚本是 `video-gen/zuzu-flamingo/gen_keyframes*.py`
- 完整说明见 [scripts/image-pilot/README.md](../scripts/image-pilot/README.md)

### 2.2 智谱生图

- 接口：`POST https://open.bigmodel.cn/api/paas/v4/images/generations`，参数 `{ model, prompt, size, watermark_enabled: false }`

| 模型 | 尺寸 | 用在哪 |
|---|---|---|
| `glm-image` | `1280x704`、`1440x960`、`1024x1024` | `gen-word-images.ts`、`gen-exam-covers.ts`、`gen-graded-covers.ts`、`gen-practical-batch.ts`、`gen-textbook-title-covers.mts`、`gen-cover-style-samples.ts`、`brand/posters/tools/gen-*.mjs` |
| `cogview-3-flash`（免费） | `1248x832` | `gen-sentence-images.ts`（默认）、`gen-remaining-covers.ts` |

- 节流：`GEN_IMAGE_INTERVAL_MS`，默认 8000ms

### 2.3 阿里云百炼生图

| 模型 | 接口 | 用在哪 |
|---|---|---|
| `wan2.2-t2i-flash`（通义万相） | `/api/v1/services/aigc/text2image/image-synthesis`（加 `X-DashScope-Async: enable` 头）+ `/api/v1/tasks/{id}` 轮询 | `gen-course-covers.ts`、`gen-textbook-covers.ts` |
| `qwen-image-3.0` / `-pro` | `/api/v1/services/aigc/multimodal-generation/generation` | `gen-free-covers.ts`（免费额度各 10 张） |

> `qwen-mt-image-2.0` 是图片翻译模型，不能用来生成画面。

---

## 3. 视频生成

### 3.1 shagentai 网关 · `muse-video`

- Base：`VIDEO_URL=https://yy.shagentai.com/v1`，Key：`VIDEO_KEY`
- 流程：`POST /videos` → 轮询 `GET /videos/{id}`，等 `status` 变成 `completed` → `GET /videos/{id}/content` 下载 mp4
- 提交参数（两种写法都试过能用）：
  - multipart：`model=muse-video`、`prompt`、`seconds=5|6`、`size=1920x1080`、`input_reference=@关键帧.png`
  - JSON：`{ model, seconds: "5", prompt, image: "data:image/jpeg;base64,..." }`
- 脚本：`video-gen/zuzu-flamingo/gen_clips_newapi.py`（`MUSE_MODEL`、`VIDEO_CONC`）、`gen_clips_muse.py`、`gen_clips_tiger*.py`、`poll_muse_test.py`
- 常用流水线：先用 shyfai `gpt-image-2.6` 出关键帧，再用 muse-video 做图生视频，最后 `assemble*.py` 拼接

### 3.2 阿里云 · 通义万相图生视频

- 接口：`/api/v1/services/aigc/video-generation/video-synthesis`（异步）+ `/api/v1/tasks/{id}`
- 模型：`wan2.5-i2v-preview`（可传 `audio: false`）、`wan2.2-i2v-plus`
- 脚本：`video-gen/zuzu-flamingo/gen_clips.py`（环境变量 `DS_KEY`）

### 3.3 非 AI 的视频产出（备忘）

- `cat-video/`：用 Canvas 程序化渲染加手写 DSP 音效，没调用任何模型
- `promo-video/`：旁白用 macOS `say` 合成。README 建议正式投放前换成云 TTS（Edge TTS / MiniMax / 火山 / Fish Audio）

---

## 4. 语音

| 能力 | 供应商 / 模型 | 位置 |
|---|---|---|
| TTS（线上朗读） | 有道 `ttsapi`，默认音色 `youyating`，服务端有 `tts_cache` 缓存 | `src/app/api/youdao/tts/route.ts`、`src/lib/tts-client.ts`、`tts-defaults.ts` |
| ASR（线上短语音） | 有道 `asrapi`，参数 `langType=en`、16k wav | `src/lib/youdao-asr.ts`、`api/youdao/asr` |
| 发音测评 | 有道 `iseapi` | `api/youdao/evaluate`、`src/lib/pronunciation.ts` |
| 词典 | 有道 `v2/dict` | `src/lib/dict-youdao.ts` |
| 视频字幕转写（云） | 阿里云 `paraformer-v2`（英文词级时间戳是均匀分配的，不准） | `scripts/lib/media-pipeline.ts` |
| 视频字幕转写（本地） | `mlx-community/whisper-large-v3-turbo`（`ASR_WHISPER_MODEL`） | `scripts/asr-whisper.py`、`tools/sync/align.py` |
| 时间轴重对齐 | faster-whisper `small.en`（`ASR_MODEL`） | `scripts/realign-video-timelines.ts` |

---

## 5. 环境变量清单

| 变量 | 供应商 | 用途 |
|---|---|---|
| `DEEPSEEK_API_KEY` | DeepSeek | 线上 LLM（生产必需） |
| `CUSTOM_LLM_BASE_URL` / `_API_KEY` / `_MODEL` | opays 路由 | 本地 dev / 脚本 LLM |
| `ZHIPU_API_KEY` | 智谱 | GLM 文本、视觉、生图 |
| `DASHSCOPE_API_KEY` / `BAILIAN_KEY` | 阿里云百炼 | 万相、qwen-image、paraformer、qwen-plus |
| `VIDEO_KEY` / `VIDEO_URL` | shagentai | muse-video 视频 |
| `keys/pic_api.txt` → `PIXEL_KEY`，`PIXEL_BASE` / `PIXEL_MODEL` / `PIXEL_SIZE` / `PIXEL_CONC` | shyfai | gpt-image 生图 |
| `YOUDAO_APP_KEY` / `YOUDAO_APP_SECRET` | 有道智云 | TTS / ASR / 测评 / 词典 |
| `ALIYUN_ACCESS_KEY_ID` / `_SECRET` | 阿里云 | OSS 上传（不是模型 Key） |

## 6. 选型建议

- **线上功能**：只用 `src/lib/llm.ts`，不要在路由里自己写死 URL（之前官方账户 402 欠费时，全站 LLM 功能一起挂过）
- **批量文本回填**：用 `scripts/llm-provider.ts`，顺序 custom → DeepSeek → GLM，会自动降级
- **批量生图**：shyfai `gpt-image-2`，并发 96；免费试稿用 `cogview-3-flash`；风格统一的封面用 `glm-image` 或 `wan2.2-t2i-flash`
- **看图质检**：`glm-4v-flash`，免费
- **图生视频**：`muse-video` 为主，`wan2.5-i2v-preview` 备用
- **字幕转写**：优先本地 Whisper（免费，词级时间准），云端 paraformer 作兜底
