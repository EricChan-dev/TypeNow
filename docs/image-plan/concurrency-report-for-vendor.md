# 生图高并发对接现状报告（给 shyfai/magic·art 技术排查用）

日期：2026-12-01 ｜ 客户端：Node.js 24（undici 原生 fetch）｜ 账号 key 绑定 gpt 分组，模型 `gpt-image-2.6`
本报告描述我们**按官方文档完成的改造**、**实际请求结构**、**一整天的实测数据**，最后是请平台确认的问题清单。

---

## 一、我们的架构（逻辑并发 2000，本机 socket 闸门 300）

```
2000 个 worker（逻辑并发）
   ├─ 提交：POST /v1/images/generations  （带 callback_url → 平台异步模式，202 秒回，短连接）
   ├─ 收割：GET /v1/images/tasks/{id}    （5–8s 间隔 + 0–3s 抖动，单任务轮询预算 420s）
   ├─ 下载：GET data[].url → sharp 转 webp → 上传我们自己的 OSS
   └─ 三类请求统一过本机信号量闸门（最多 300 个并发 TLS socket），闸门外本地排队

容错：幂等键 Idempotency-Key（同键同内容重发复用任务）、网络错误同键重发、
      显式失败换新键、连续 10 失败熔断 → 2 分钟后自动续跑、队列断点续跑
回调：https://typenow.cn/img-hook/ack （nginx → 127.0.0.1:8899 常驻接收器，只回 200 记日志）
```

## 二、请求结构（逐字）

### 1. 提交（异步模式）

```http
POST https://agent3.shyfai.cn/v1/images/generations HTTP/2
Authorization: Bearer sk-****（已脱敏）
Content-Type: application/json
Idempotency-Key: qimg3-16rv3-<句子stem>            # 同键同内容 → 平台复用任务，不重复计费

{
  "model": "gpt-image-2.6",
  "prompt": "<3D 皮克斯风格提示词，60–100 字>",
  "n": 1,
  "size": "2048x1152",
  "response_format": "url",
  "client_reference": "<句子stem>",
  "callback_url": "https://typenow.cn/img-hook/ack"
}
```

### 2. 平台异步受理响应（HTTP 202，秒回）

```json
{
  "id": "4924eddd-…", "offline_task": true,
  "request_id": "4924eddd-a4be-4140-a548-3bf3cae12eae",
  "task_id": "imgbill_34397a8539794706bdfbd1d11e8e9671",
  "poll_url":   "/v1/images/tasks/imgbill_34397a8539794706bdfbd1d11e8e9671",
  "status_url": "/v1/images/tasks/imgbill_34397a8539794706bdfbd1d11e8e9671",
  "stage": "queued", "status": "processing"
}
```

### 3. 任务查询（收割）

```http
GET https://agent3.shyfai.cn/v1/images/tasks/imgbill_**** HTTP/2
Authorization: Bearer sk-****
```
- **文档写「无需鉴权」，实测不带 Authorization 返回**：`{"code":"API_KEY_REQUIRED","message":"API key is required in Authorization header (Bearer scheme), x-api-key header, or x-goog-api-key header"}` —— 我们已带上。
- 完成响应（`status` 必须看字段，HTTP 200 也可能 failed）：
```json
{ "created": 1796097759,
  "data": [ { "url": "https://v4-gateway-v3-2.fycsai.com/v1/images/assets/<uuid>",
              "revised_prompt": "…" } ],
  "delivery": { "callback": { "state": "pending", "error_code": null,
                "enqueued_at": "2026-12-01T04:02:57Z", "queue_wait_ms": 884,
                "failed_attempts": 0, "last_error_code": null } } }
```

### 4. 回调（我们能收到，但出现重试风暴）

平台 POST `https://typenow.cn/img-hook/ack`（接收器恒回 `200 {"ok":true}`，body 原样落盘 `/home/admin/img-hook.log`）。
**异常**：~100 张图的下午，回调日志已有 2,478 行 —— 同一任务被反复推送（`delivery.state=pending` 期间持续重试？），请确认回调重试策略与终态条件。

## 三、提交/轮询核心代码（TypeScript，逐字）

```ts
// 连接闸门：三类请求（提交/轮询/下载）统一过闸，最多 NET_CONC=300 个并发 socket
async function netGate<T>(fn: () => Promise<T>): Promise<T> {
  if (netUsed >= NET_CONC) await new Promise<void>((r) => netQueue.push(r))
  netUsed++
  try { return await fn() }
  finally { netUsed--; const next = netQueue.shift(); if (next) next() }
}

// 提交（受闸门约束）
const res = await netGate(() =>
  fetch(`${BASE}/v1/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `${IDEM_PREFIX}-${IDEM_BUCKET}-${stem}${idemSuffix}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(420_000),   // 官方 curl 示例同款 --max-time 420
  })
)

// 轮询（不占闸门；间隔 9s + 0–3s 抖动；单次挂起丢本轮重查；预算 420s）
let res: Response
try {
  res = await netGate(() =>
    fetch(statusUrl, { headers: { Authorization: `Bearer ${KEY}` }, signal: AbortSignal.timeout(30_000) })
  )
} catch { continue }                        // 单次查询超时/网络抖动 → 下一轮再查
// status === "completed" → data[].url；failed/cancelled → 换新键重试；其他 → 继续等
```

## 四、实测数据（全部来自今日生产 + 受控直连测试）

### 1. 并发阶梯直连测试（POST /v1/images/generations，prompt=红苹果，1024x576，同 key）

| 提交并发 | 受理成功 | 失败形态 | p50 |
|---|---|---|---|
| 96 | 92/96（96%） | 全部干净 HTTP 400 过载拒绝 | 20s |
| 150 | 116/150（77%） | 全部干净 HTTP 400 过载拒绝 | 20s |
| 200 | 159/200（80%） | 0 连接层失败 | 20s |
| 2000（同步模式） | 每轮 60–90 秒内连续 10+ `fetch failed`（连接被重置） | 熔断 | — |
| 2000（异步模式+无闸门） | 2 分钟内 24 条 `fetch failed` | 连接重置 | — |
| 2000（异步+socket 闸门 300） | 稳定，5 分钟失败 0–4 条 | — | — |

### 2. 对照组（排除本机问题）

- 本机 → baidu.com 300/500 并发 HTTP：**100% 成功**（ulimit 1048575，非本机瓶颈）
- 本机 → agent3 `/v1/models`（GET 轻量接口）：128→30%、300→30%、500→30% **恒定 ~30% TLS 建连超时**

### 3. 生成延迟（提交→拿到图）

| 时段 | p50 | p90 | p99 | 吞吐 |
|---|---|---|---|---|
| 平台正常时段（昨日） | 31–75s | — | — | 26–36 张/分 |
| 今日 11:48–11:52 短暂恢复窗 | ~90s | — | — | 23–25 张/分 |
| 今日过载窗口（大部分时间） | 183s | 382s | 596s | 2.6–3.8 张/分 |

### 4. 今日全量失败分布（7310 ok / 445 fail，失败率 5.7%）

| 错误 | 次数 | 备注 |
|---|---|---|
| `TypeError: fetch failed`（连接被重置/建连失败） | 190 | 集中在 2000 并发冲高阶段；闸门 300 后基本消失 |
| HTTP 403 insufficient balance（**两种报文格式**） | 67+10 | `{"error":{"message":"insufficient balance"}}` 与 `{"code":"INSUFFICIENT_BALANCE","message":"账户…"}` —— 疑似多上游账号池 |
| HTTP 400 `image_account_selection_timeout`「当前系统过载…」 | 64 | 平台过载拒绝，是否计费？ |
| `TimeoutError`（轮询/请求超时） | 47 | 过载窗口任务查询接口也卡顿 |
| 任务 failed `image_task_failed_or_requires_review` | 23+8 | 内容安全误判类 |
| HTTP 400 `upstream_text_reply` | 15+10 | 上游文案类失败 |
| HTTP 429 `gateway_queue_full` | 9 | 网关排队满 |
| HTTP 503 upstream | 少量 | |

## 五、请平台确认的问题清单

1. **连接层限制的官方数字**：同时建连的 TLS socket 上限 / 每秒新建连接上限 / 每账号并发任务上限各是多少？我们实测 200–400 socket 以上开始出现连接重置（`fetch failed`），文档未见此限制。
2. **推荐客户端配置**：贵方说「改配置」——请给出具体推荐值：建议并发数、超时、退避策略、是否有专用高并发接入点（如 `-accelerated` 通道、独立域名）。
3. **过载拒绝是否计费**：HTTP 400 `image_account_selection_timeout`、503 upstream——受理未出图，是否计费？上午冲高 2000 并发时的一批受理任务（结果丢失）是否已计费、能否退？
4. **403 两种报文**（`insufficient balance` 英文 vs `INSUFFICIENT_BALANCE` 中文）是否为多上游账号池？同一 key 是否会轮转上游账号？
5. **回调重试策略**：`delivery.state=pending` 期间是否无限重试？终态条件是什么？我们接收器恒回 200，仍收到 2,478 条回调（对应 ~100 任务）。
6. **任务查询是否免鉴权**：文档说免鉴权，实测 `API_KEY_REQUIRED`。以哪个为准？
7. **过载窗口的预期**：p99 生成 596 秒是否正常？-accelerated 通道在过载窗口是否更快（同价）？

## 七、补充证据（2026-12-01 13:30 追加）：幂等键不复用 × 连接重置 = 重复计费风暴

本报告初稿之后，我们完成了对当日回调日志（服务器本地记录，13,883 条 completed 回调）与任务查询接口的全量比对，结论如下：

1. **幂等键不会被复用**：同一 `Idempotency-Key`（`qimg3-idemtest-001`）+ 同请求内容提交两次，返回两个不同的 `request_id`（`2b414cb0-…` 与 `8672aa10-…`）。文档第 11 章「同键同内容重发平台复用原任务」在实测中不成立——每次提交都新建任务并计费。
2. **重复风暴量化**：13,883 个已计费任务只对应 **953 个不同句子**；其余 ~12,930 个任务全部是同句子的重复提交。成因：2000 并发提交时响应腿连接被重置（任务已在服务端创建并计费，客户端拿不到 request_id）→ 客户端按「网络错误」同键重试 → 平台新建第二个计费任务。样本抽查：24 个孤儿任务中 23 个的 `created` 时间集中在同一 2 秒窗口（12:02:15–17），即 2000 并发首轮提交风暴。
3. **回调与任务真实状态是健康的**：回调在 `completed_at` 后 0–1 分钟内送达、零重试（每任务恰好 1 次）；每分钟完成数 37–822 张——平台真实出图速度远高于客户端收割速度。瓶颈不在出图，在「提交响应丢失 → 客户端不知道任务已创建」。
4. **资金影响**：浪费 ≈ 12,900 张 × 0.006 元 ≈ **78 元**（当日）。其中已生成未收割的 744 个句子我们已通过任务查询接口找回资产 URL 并自行回收（`GET /v1/images/tasks/{rid}` 返回 `recovery.original_assets[].url`）。

据此对第五节问题清单追加两条：

8. **幂等键语义**：同键同内容提交返回不同 request_id，是设计如此还是 bug？若设计如此，请更正文档第 11 章——客户端将改为「提交即忘 + 回调收割」，不再依赖同键找回。
9. **连接重置时的计费**：提交请求连接被服务端/网关重置（客户端未收到响应体），但任务已创建并计费——这类「客户端无响应的任务」能否提供对账接口（按 client_reference 列出当日全部任务），或在连接重置时不创建任务？

## 六、我们侧已就绪、等平台侧确认即可

幂等键、异步 202、任务轮询、回调接收、断点续跑、熔断自愈全部按文档落地并已验证；只要平台给出明确的连接/并发/退避参数，我们把闸门从 300 提上去即可吃满承诺并发。
