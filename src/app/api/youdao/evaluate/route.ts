import { NextResponse } from "next/server"
import { createHash, randomUUID } from "crypto"
import { getSession } from "@/lib/auth/session"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { isProActive } from "@/lib/subscription"
import { toShanghaiDateStr } from "@/lib/practice-stats"
import {
  AI_OVERAGE_DIAMOND_COST,
  DAY_MS,
  membershipTier,
  pronunciationDailyLimit,
  pronunciationQuotaExhaustedMessage,
} from "@/lib/membership-benefits"
import { ensureDailyMemberGrant } from "@/lib/member-grant"
import { refundDiamonds, spendDiamonds } from "@/lib/diamond-ledger"
import {
  EVALUATE_UNCONFIGURED_CODE,
  describeYoudaoError,
  mapYoudaoEvaluate,
  youdaoErrorCode,
} from "@/lib/pronunciation"
import { buildComment } from "@/lib/pronunciation-comment"
import { getPreviousComment, savePronunciationScore } from "@/lib/pronunciation-store"
import { baseSentenceId, isChunkPracticeItemId } from "@/lib/sentence-id"

/** sentence_id 的列宽。与 db/migrations/00033 和 schema.ts 同值。 */
const SENTENCE_ID_MAX_LEN = 64

/**
 * 客户端传来的是不是一个合法的练习项 id。
 *
 * 练习项只有两种形态：原句 id，或分块句展开后的 `<原句 id>_c<数字>`。
 * 两者合起来就是「这个 id 不可能是别的什么东西」—— 空串、非字符串、
 * 以及带 `_c` 却不是纯数字后缀的 slug（`my_course_c1x`）都被挡在外面。
 */
function isPracticeItemId(id: unknown): id is string {
  if (typeof id !== "string" || id.length === 0) return false
  if (id.length > SENTENCE_ID_MAX_LEN) return false
  return baseSentenceId(id) === id || isChunkPracticeItemId(id)
}

/**
 * 跟读评分 / 有道语音评测代理。
 *
 * ── 这一版修的是一个「从未成功过」的接口 ────────────────────────────────────
 *
 * 旧实现打的是 `openapi.youdao.com/speechevaluateapi`，而该地址**不存在**：
 * 实测 POST 返回 HTTP 404 `{"status":404,"error":"Not Found"}`。于是那段 404 的
 * JSON 被当成业务响应解析，`errorCode` 为 undefined ≠ "0"，客户端最终看到的是
 * 「评分失败(undefined)」—— 也就是说这个功能上线以来一次都没成功过。
 *
 * 正确接口是 `openapi.youdao.com/iseapi`（文档：
 * https://ai.youdao.com/DOCSIRMA/html/tts/api/yypc/index.html）。与文档逐条对齐后
 * 的取值，已用一个伪造 appKey 的真实请求验证过：返回 errorCode=108
 * 「应用ID无效」—— 说明必填参数与音频格式都被接受，只差真实密钥。
 *
 * 同一组对照实验还确认了三件事（都是旧实现写错的地方）：
 *   · `type` 必须是 `1`（仅支持 base64 上传）；传 `2` 会得到 303「服务端异常」；
 *   · `format` 与 `channel` 会被**前置校验**（传 mp3 得 11001、channel=2 得 11003），
 *     所以上面那个 108 不是"还没校验到音频"，是真的通过了；
 *   · 文档要求的 `signType` 是 `v2`，且**没有** `audioType` 这个字段。
 *
 * 响应字段也读错了：文档的响应是**顶层** `integrity / fluency / pronunciation /
 * overall / speed / words[].{word,pronunciation}`，旧代码读的是
 * `result.integrity / result.accuracy / words[].{content,accuracy}`。
 * 映射与错误翻译收敛在 lib/pronunciation（纯函数、可单测）。
 *
 * ── 计费与额度 ──────────────────────────────────────────────────────────────
 *
 * 有道按调用计费，所以：每日额度按会员身份区分（数值与价格页文案同源，
 * 见 lib/membership-benefits），同一 IP 再兜一层 60 次/小时防止批量注册绕过。
 * key 检查放在额度之前 —— 没配置时根本没产生调用，不该扣掉用户当天的额度。
 *
 * 2026-10：会员超额后不再硬停 —— 每次扣 AI_OVERAGE_DIAMOND_COST 颗钻石继续
 * （记账与 chat 同源，见 lib/diamond-ledger.ts），调用失败退款；
 * 免费用户维持硬停（他们没有钻石）。扣钻放在调有道**之前**：
 * 原子扣费挡并发超额，失败退款 —— 与 chat 路由「先扣费再调 LLM」同一取舍。
 */

/**
 * 同一 IP 每小时的评测上限（免费档）。
 *
 * **2026-11 从 60 提到 300，理由有两条：**
 *
 * 1. 会员额度改成「不限次」之后，这个闸就是真正的天花板 —— 60 次/小时会让一个
 *    正常用户在半小时内撞墙，而他买的是「不限次」，于是直接骂「说好的不限次呢」。
 * 2. NAT：学校、公司、运营商级 NAT 下几十上百人共用一个出口 IP，60 次/小时会被
 *    同一栋楼里的其他人白白吃掉。300 仍然挡得住单机刷量（脚本一分钟就能跑上百次），
 *    但不再误伤共享带宽的正常用户。
 *
 * 免费档抬到 300 之后，会员档仍然单列一个更宽的值（见
 * MAX_EVALUATE_PER_IP_HOUR_MEMBER）—— 产品额度上会员/合伙人不限次数，但技术层
 * 总要有个上限：有道按调用计费，脚本刷起来是真金白银。两个数只是同一条曲线的
 * 两段，不是两套额度模型。
 */
const MAX_EVALUATE_PER_IP_HOUR = 300
/**
 * 会员／合伙人的 IP 闸（2026-11-19）。
 *
 * 1200 次/小时 ≈ 20 次/分钟 —— 正常朗读（每句要录、要等评测返回）碰不到，
 * 只有脚本才碰得到。这不是产品额度，用户看不到，也不会写进任何文案。
 */
const MAX_EVALUATE_PER_IP_HOUR_MEMBER = 1200
// 评测对象是句子，500 字符足够。
const MAX_TEXT_LENGTH = 500
// 音频体积上限：16k/16bit/单声道 120 秒 ≈ 3.8MB 原始数据、base64 后约 5.1MB。
// 客户端只录 10 秒，2MB 已是宽裕的闸门（挡掉异常大的请求体）。
const MAX_AUDIO_LENGTH = 2_000_000
/** 有道侧超时。评测是同步接口，超过这个时间让用户重试比一直转圈更好。 */
const YOUDAO_TIMEOUT_MS = 20_000

function truncateInput(q: string): string {
  if (q.length <= 20) return q
  return q.substring(0, 10) + q.length + q.substring(q.length - 10)
}

export async function POST(request: Request) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 })
  }

  let body: { audio?: string; text?: string; sentenceId?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  const { audio, text, sentenceId } = body
  if (!audio || !text) {
    return NextResponse.json({ error: "audio 和 text 不能为空" }, { status: 400 })
  }
  if (typeof text !== "string" || text.length > MAX_TEXT_LENGTH) {
    return NextResponse.json({ error: `text 不能超过${MAX_TEXT_LENGTH}字符` }, { status: 400 })
  }
  if (typeof audio !== "string" || audio.length > MAX_AUDIO_LENGTH) {
    return NextResponse.json({ error: "audio 数据过大" }, { status: 413 })
  }

  // 先查 key：未配置时根本没产生调用，不该先扣掉用户当天的额度
  // （顺序与 tts 路由一致）。回 503 + code 而不是笼统的 500：
  // 客户端据此区分「服务未配置（重试无意义）」与「临时故障（值得重试）」。
  const appKey = process.env.YOUDAO_APP_KEY
  const appSecret = process.env.YOUDAO_APP_SECRET
  if (!appKey || !appSecret) {
    return NextResponse.json(
      { error: "语音评测服务尚未配置", code: EVALUATE_UNCONFIGURED_CODE },
      { status: 503 },
    )
  }

  // 每日额度按会员身份区分。key 里带上海日历日 —— 跨天即换新桶，额度自然重置；
  // 窗口取一天，且必须配合 rate-limit 的「按桶窗口清理」才不会被截短成 1 小时。
  const [viewer] = db
    ? await db
        .select({
          isPro: users.isPro,
          proExpires: users.proExpires,
          isPartner: users.isPartner,
        })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1)
    : []
  const isPro = isProActive(viewer)
  // 档位判定收敛在 lib/membership-benefits（免费 / 会员 / 合伙人三档），
  // 但**额度口径是本项目自己的**：会员与合伙人真正不限次数
  // （pronunciationDailyLimit 返回 null）。所以档位在这里只用来算出 isMember，
  // 不会再引出 500/1000 那种内部软上限。
  // 合伙人版（终身档）同样不限次数 —— 用户 2026-11-19 明确要求
  // 「会员卡和合伙人都不限使用次数」。isPartner 是 tinyint，用 === 1 判，
  // 不要写成真值判断（"0" 这种字符串会变成 truthy，比 0 更坑）。
  const tier = membershipTier(isPro, viewer?.isPartner === 1)
  const isMember = tier !== "free"

  // null = 不限次数：**整段跳过**按用户计数的桶。跳过而不是传一个巨大的上限，
  // 是为了连"计数"都不发生 —— 用户刷新页面、重录都不会在桶里留下痕迹。
  const dailyLimit = pronunciationDailyLimit(isMember)
  const userLimit =
    dailyLimit === null
      ? null
      : checkRateLimit(
          "youdao-evaluate-user-daily",
          `${session.userId}:${toShanghaiDateStr()}`,
          dailyLimit,
          DAY_MS,
        )

  // IP 闸放在扣钻**之前**：被 IP 限流的请求根本到不了有道，不该扣钻石
  // （否则会出现「扣了 5 颗、结果被 IP 拦下」的荒唐账）。
  const ipLimit = checkRateLimit(
    "youdao-evaluate-ip",
    getClientIP(request),
    isMember ? MAX_EVALUATE_PER_IP_HOUR_MEMBER : MAX_EVALUATE_PER_IP_HOUR,
    3600_000,
  )
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: `评测次数已达上限，请${ipLimit.retryAfter}秒后重试` },
      { status: 429 },
    )
  }

  // ── 额度用尽 → 会员钻石兜底（2026-10）────────────────────────────────────
  //
  // 免费用户硬停（钻石恒为 0，没有可扣的东西）。会员超额时每次扣
  // AI_OVERAGE_DIAMOND_COST 颗继续评；余额不足才真正 429。
  // 扣费必须在调有道之前：原子扣费（余额判断与扣减同一条 UPDATE）挡并发，
  // 调用失败再退款（下面的 refundIfSpent）—— 与 chat「先扣费后调 LLM」同一取舍。
  //
  // 2026-11-19 起会员不限次数（dailyLimit === null / userLimit === null），
  // 所以下面的超额分支对会员**不会再进入**；保留它是为了「额度若改回有限值」
  // 时兜底能直接接上，不必重新设计一条扣费路径。
  let diamondsSpent = 0
  if (userLimit !== null && !userLimit.allowed) {
    if (!isPro) {
      return NextResponse.json(
        { error: pronunciationQuotaExhaustedMessage(false), code: "quota_exhausted" },
        { status: 429 },
      )
    }
    // 会员每日赠钻的兜底触发（照抄 chat 路由）：用户可能挂一整天不刷新页面，
    // 跨过零点后会出现「明明有赠钻却扣不了」的假性不足。
    await ensureDailyMemberGrant(session.userId).catch((e) => {
      console.error("[youdao/evaluate] 会员每日赠钻失败（不影响本次扣费判定）:", e)
    })
    const spent = await spendDiamonds(session.userId, AI_OVERAGE_DIAMOND_COST, "evaluate")
    if (!spent) {
      return NextResponse.json(
        {
          error: pronunciationQuotaExhaustedMessage(true),
          code: "quota_exhausted",
        },
        { status: 429 },
      )
    }
    diamondsSpent = AI_OVERAGE_DIAMOND_COST
  }

  // 以下所有失败路径都要先把超额扣的钻石退掉（免费额度退不回来，也不退 ——
  // 与 chat 的 usedFreeQuota 路径同一取舍）。refundDiamonds 内部吞错只留日志。
  // 先清零 diamondsSpent：即便退费本身出错也绝不会被二次退款。
  const refundIfSpent = async () => {
    if (diamondsSpent === 0) return
    diamondsSpent = 0
    console.error("[youdao/evaluate] 评测调用失败，退还超额钻石")
    await refundDiamonds(session.userId, AI_OVERAGE_DIAMOND_COST, "evaluate")
  }

  const salt = randomUUID()
  const curtime = Math.floor(Date.now() / 1000).toString()
  const sign = createHash("sha256")
    .update(appKey + truncateInput(audio) + salt + curtime + appSecret)
    .digest("hex")

  // 参数严格按官方文档：signType=v2、type=1（base64 上传）、channel=1、
  // rate=16000、format=wav。**不要**加回 audioType —— 文档里没有这个字段。
  const formData = new URLSearchParams({
    q: audio,
    text,
    langType: "en",
    appKey,
    salt,
    curtime,
    sign,
    signType: "v2",
    type: "1",
    format: "wav",
    rate: "16000",
    channel: "1",
  })

  let youdaoData: unknown
  try {
    const res = await fetch("https://openapi.youdao.com/iseapi", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
      signal: AbortSignal.timeout(YOUDAO_TIMEOUT_MS),
    })
    // 有道在异常时可能返回非 JSON（例如网关 HTML）。先取文本再尝试解析，
    // 避免 res.json() 直接抛错后只剩一句无信息的"评分失败"。
    const raw = await res.text()
    try {
      youdaoData = JSON.parse(raw)
    } catch {
      console.error("[youdao/evaluate] 响应不是 JSON:", res.status, raw.slice(0, 300))
      await refundIfSpent()
      return NextResponse.json({ error: "语音评测服务返回异常" }, { status: 502 })
    }
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError"
    console.error("[youdao/evaluate] 调用失败:", timedOut ? "超时" : err)
    await refundIfSpent()
    return NextResponse.json(
      { error: timedOut ? "语音评测超时，请重试" : "语音评测服务不可达" },
      { status: 504 },
    )
  }

  const errorCode = youdaoErrorCode(youdaoData)
  if (errorCode !== "0") {
    const view = describeYoudaoError(errorCode)
    console.error("[youdao/evaluate] 有道返回错误:", errorCode, view.reason)
    await refundIfSpent()
    return NextResponse.json(
      view.code ? { error: view.reason, code: view.code } : { error: view.reason },
      { status: view.status },
    )
  }

  const result = mapYoudaoEvaluate(youdaoData)
  if (!result) {
    // errorCode 为 "0" 却映射不出结果 —— 响应结构变了。必须留痕，
    // 否则又会退化成"用户看到 0 分、我们不知道发生了什么"。
    console.error("[youdao/evaluate] 成功响应无法映射:", JSON.stringify(youdaoData).slice(0, 500))
    await refundIfSpent()
    return NextResponse.json({ error: "评分结果解析失败" }, { status: 502 })
  }

  // ── 落库（覆盖式）────────────────────────────────────────────────────────
  //
  // 写在这里而不是让客户端再发一次请求：额度校验已经在这个路由里，评分结果
  // 也已经在这里组装好，多一次往返没有任何收益。
  //
  // ⚠️ 写库失败**不影响返回**：分数已经算出来了（而且配额已经扣了），
  // 因为存不上就不给用户看，是拿我们的故障惩罚用户。失败记日志。
  // ⚠️ 只在客户端给了 sentenceId 时才写：没有句子就没有归属。
  //    `text` 是本路由发给有道的**英文字符串**（body 类型是 `{ audio?: string; text?: string; sentenceId?: string }`），
  //    它不含句子 id —— 所以 sentenceId 必须由前端单独传上来。
  //    老客户端不传时静默跳过落库，不影响评分返回。
  // ⚠️ 这里收到的必须是**练习项 id**：原句 id，或分块句展开后的 `<原句 id>_c<order>`。
  //    分块是各自独立朗读与评分的（一句 3 个分块就是 3 段各自要读的文字），
  //    所以每个分块有自己的分数行 —— 这才不会出现"后录的分块覆盖先录的"。
  // ⚠️ 校验放在这一层，而不是只靠 store 的列宽：
  //    · 类型要查 —— `sentenceId` 来自客户端 JSON，可能是数字或对象；只判真值的话
  //      store 里那句 `sentenceId.length > 64` 对它们永远为 false（NaN 比较不成立），
  //      于是会被 MySQL 隐式转成字符串，落一行挂在并不存在的 id 上；
  //    · 形状要查 —— 必须是 `baseSentenceId(id)` 本身、或它的 `_c<数字>` 派生形式。
  //      别的字符串（含带 `_c` 却非纯数字的 slug）不是练习项 id，落库只会污染这张表。
  if (isPracticeItemId(sentenceId)) {
    const previousComment = await getPreviousComment(session.userId, sentenceId)
    const comment = buildComment({
      score: result.score,
      accuracy: result.accuracy,
      fluency: result.fluency,
      integrity: result.integrity,
      words: result.words,
      previousComment,
    })
    const saved = await savePronunciationScore({
      userId: session.userId,
      sentenceId,
      result,
      comment,
      now: new Date(),
    })
    // 落库失败时仍然把评语回给用户（这一次的体验不该变差），只是下次进来会没有历史分
    // diamondsSpent：0 = 走的是每日额度；>0 = 超额钻石兜底（客户端据此 toast 提醒）
    return NextResponse.json({ ...result, comment, saved, diamondsSpent })
  }

  return NextResponse.json({ ...result, diamondsSpent })
}
