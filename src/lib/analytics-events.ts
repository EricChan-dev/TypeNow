/**
 * 埋点事件清单与漏斗定义的**单一来源**。
 *
 * 为什么要有这个模块：事件名此前散在三处 —— 前端 helper（lib/analytics.ts）、
 * 后端白名单（api/analytics/track 里的 ALLOWED_EVENTS）、后台报表里的筛选条件。
 * 三处各写一遍，加一个事件就要改三处，漏掉任何一处都会静默丢数据
 * （前端发了、后端白名单拒绝，或者报表永远查不到）。收敛到这里之后，
 * 两端都 import 本模块，新增事件只改一个地方。
 *
 * 纯模块、无任何服务端依赖：客户端组件与 API 路由都要用它。
 */

/** 允许上报的事件名（后端白名单，防灌库）。 */
export const ALLOWED_EVENTS = [
  // 流量
  "page_view",
  "click",
  /**
   * 落地页/引导 CTA 的点击（2026-11 补）。
   *
   * 加它的直接原因：复盘近 14 天漏斗，`page_view` 492 UV、`course_open` 只有
   * 20 UV —— 中间这一段**一个数都没有**。落地页上四个 CTA 都是同一个
   * `AuthLink`，点没点、点了哪个、未登录还是已登录，全都看不见，
   * 于是「没人注册」到底是没兴趣还是按钮没被看见，无法回答。
   */
  "cta_click",
  /** 登录页曝光（2026-11 补）。CTA 点击与 login_success 之间的落点。 */
  "login_view",
  // 账号
  "login_success",
  "register_success",
  // 微信扫码登录链路（2026-10-26 补）。加这六个的直接原因：复盘「扫码后不登录」时
  // 发现整条链路一个数都没有 —— 二维码有没有展示、多少码在人扫之前就过期、
  // 公众号到底有没有收到扫码事件、登录成功一条都没写（trackLoginSuccess 只在
  // 手机号登录里调用）。没有这几个数，放宽时效和改绑定体验都说不清有没有变好。
  "qr_shown",
  "qr_expired",
  "qr_scan_received",
  "bind_prompt_shown",
  "bind_skipped",
  "bind_completed",
  // 学习
  "course_open",
  "lesson_start",
  /**
   * 离开练习页（2026-10 补）。
   *
   * 加它的直接原因：复盘 10-29 数据时发现 `lesson_start` 38 次、
   * `practice_complete` 0 次 —— 中间**没有任何中间态**，于是「点进课时就退」
   * 与「练到第 3 句退」在数据上完全一样，没法定位到底卡在哪一步。
   * 这条事件带上「练到第几句 / 共几句 / 是否练完」，把那段空白补上。
   *
   * 为什么不在 lesson_start 里带时长：页面关闭/切后台/路由跳转都可能结束
   * 一次练习，只有"卸载那一刻"才知道真实进度，而那时已无法修改之前的事件。
   */
  "lesson_exit",
  // 新用户首跳（2026-11 补，随首页 starter 卡上线）：lesson_start 老用户也发，
  // 混在一起就算不出「看到推荐卡的人有多少真的开始」。
  "starter_start",
  "practice_complete",
  // 功能使用（2026-10-24 补）。加这四个的直接原因：内容回填值不值得做
  // （语法结构只有 30% 覆盖、拆句重组依赖 chunks 只有 21%、词卡依赖词图与
  // 词典缓存），此前**一个数都没有**，只能靠拍脑袋决定要不要花几千块补数据。
  "structure_viewed",
  "fragment_used",
  "word_card_opened",
  "explain_requested",
  /**
   * 课程孵化间漏斗（2026-11 补，随批量修复上线）。
   *
   * 为什么只补这四条：设计稿 §11 的四个指标里，
   *   · 孵化成功率（发布/创建）= 库里的 status 分布，查表就有；
   *   · 单课 AI 成本 = ai_usage 里 feature=studio_* 的汇总，已有；
   *   · 发布后 7 日完课率 = practice_sessions 按课程算，已有；
   *   **只有"审校速度"拿不到** —— 那是人在页面上花的时间，数据库看不见。
   * 所以 `studio_review_exit` 带 durationMs / edits / submitted，
   * 用来算 §11 的「≤15 秒/句」这条线到底达不达标。
   */
  "studio_created",
  "studio_repair",
  "studio_submitted",
  "studio_review_exit",
  // 触屏设备上的练习页提示（练习页 PC 优先，见 lib/desktop-only）
  "touch_notice_shown",
  "touch_notice_dismissed",
  // 付费
  "paywall_shown",
  "trial_claimed",
  // 体验会员首屏弹窗（2026-11 补）：旧版 WelcomeTrialModal（每会话一次）在
  // 2026-10-21 被撤下改成常驻横幅，2026-11 用户要求恢复弹窗。没有 shown/dismissed
  // 这一对，就量不出弹窗是「触达了没转化」还是「压根没弹出来」。
  "trial_popup_shown",
  "trial_popup_dismissed",
  "pricing_view",
  "click_subscribe",
  "subscribe_pay_success",
] as const

export type AnalyticsEvent = (typeof ALLOWED_EVENTS)[number]

const ALLOWED = new Set<string>(ALLOWED_EVENTS)

/** 事件名是否被允许（后端上报接口用）。 */
export function isAllowedEvent(event: unknown): event is AnalyticsEvent {
  return typeof event === "string" && ALLOWED.has(event)
}

// ─── 事件字典 ────────────────────────────────────────────────────────────────

/**
 * 事件分类。决定埋点分析页里的分组展示顺序，也提示「这个数该去哪张报表看」。
 *   traffic  流量  —— 有多少人来、看了什么
 *   account  账号  —— 注册与登录
 *   learning 学习  —— 内容消费，漏斗中段
 *   payment  付费  —— 变现路径
 */
export const EVENT_CATEGORIES = ["traffic", "account", "learning", "payment"] as const
export type EventCategory = (typeof EVENT_CATEGORIES)[number]

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  traffic: "流量",
  account: "账号",
  learning: "学习",
  payment: "付费",
}

export interface EventMeta {
  /** 中文名，报表和图例里显示这个，不显示 event_type 原文。 */
  label: string
  category: EventCategory
  /** 这个事件回答什么问题。运营看字典时最需要的其实是这句话。 */
  description: string
  /** properties 里会出现哪些 key（自由 JSON，这里只做提示，不校验）。 */
  props: string[]
}

/**
 * 每个事件的中文说明。类型写成 `Record<AnalyticsEvent, EventMeta>` 而不是
 * `Partial<Record<...>>` 是刻意的：往 ALLOWED_EVENTS 里加一个事件却忘了补
 * 文档，tsc 会直接报错。字典与白名单脱节是这类系统最常见的腐化方式
 * （上线半年后没人知道 `trial_claimed` 和 `paywall_shown` 差在哪）。
 *
 * register_success 曾经在白名单里却没有任何调用点（注册以 users 表为准）。
 * 2026-09-27 补上了**服务端**上报：users 表答不了"在哪一天、从哪个渠道来的"
 * 这种时序问题，而这两件事一起看才有意义（见 lib/analytics-server.ts）。
 * 数量仍以 users 表为权威，两边不一致时报表会把差异显式暴露出来。
 */
export const EVENT_META: Record<AnalyticsEvent, EventMeta> = {
  page_view: {
    label: "页面浏览",
    category: "traffic",
    description: "每次进入一个路由页面上报一次。是「有多少人来过」的底数。",
    props: ["referrer"],
  },
  click: {
    label: "点击",
    category: "traffic",
    description: "关键按钮点击。properties.element 是被点元素的标识。",
    props: ["element"],
  },
  studio_created: {
    label: "孵化间·建项目",
    category: "learning",
    description:
      "会员在课程孵化间粘贴/上传素材并解析成功。是「孵化成功率 = 发布/创建」的分母，" +
      "cacheHit 为真说明这次解析 0 成本。",
    props: ["sentences", "cacheHit", "llmCalls", "rightsBasis"],
  },
  studio_repair: {
    label: "孵化间·批量修复",
    category: "learning",
    description:
      "审校台跑了一次批量修复。action：dictionary/查词库、split/拆长句、merge/合碎句（这三个免费），" +
      "ai/重跑翻译词析（花 LLM）；" +
      "cached / llmCalls 用来核对「先缓存后模型」有没有真的省下调用。",
    props: ["action", "scope", "changed", "cached", "llmCalls"],
  },
  studio_submitted: {
    label: "孵化间·提交审核",
    category: "learning",
    description:
      "草稿通过质量关卡并提交审核。与 studio_created 一起构成孵化漏斗的第二段" +
      "（建项目 → 提交 → 审核通过）。",
    props: ["sentences", "edits", "durationMs"],
  },
  studio_review_exit: {
    label: "孵化间·离开审校台",
    category: "learning",
    description:
      "离开审校台时上报一次（只在真正编辑过时）。durationMs / sentences 就是设计稿" +
      "§11 的「审校速度」，目标 ≤15 秒/句；submitted 区分「改完提交」与「改一半走了」。",
    props: ["sentences", "edits", "durationMs", "submitted"],
  },
  login_success: {
    label: "登录成功",
    category: "account",
    description: "手机号或微信登录成功。method 区分渠道。",
    props: ["method"],
  },
  register_success: {
    label: "注册成功",
    category: "account",
    description:
      "建号成功时由**服务端**上报（注册只有服务端知道渠道与来源）。" +
      "数量仍以 users 表为权威（见 FUNNEL_STEPS 的 registered 那步），" +
      "这条事件只用来把渠道与时间对起来看。",
    props: ["channel", "scene", "qrScene", "referred", "fallback"],
  },
  qr_shown: {
    label: "二维码展示",
    category: "account",
    description:
      "扫码登录面板拿到二维码并渲染出来。它是扫码链路的底数 —— 与 qr_scan_received 的比值就是「码有没有被扫」，与 login_success(method=wechat) 的比值就是「扫了有没有登上」。",
    props: ["expiresIn"],
  },
  qr_expired: {
    label: "二维码过期",
    category: "account",
    description:
      "二维码到期或服务端判定 scene 不存在（no_scene）。reason 区分这两种：expired 说明用户没在有效期内扫，no_scene 往往意味着扫码了但 scene 已被消费/丢失 —— 后者才是有故障嫌疑的那一半。",
    props: ["reason"],
  },
  qr_scan_received: {
    label: "收到扫码事件",
    category: "account",
    // 这一条是**服务端**上报的（公众号 webhook），不带 visitor_id：
    // 请求来自微信服务器，与浏览器侧的匿名访客身份对不上号。
    description:
      "服务端（公众号 webhook）收到带 scene 的扫码/关注事件。没有这条事件时，「用户扫了码但公众号没推事件」与「推了但浏览器错过了」在数据上完全无法区分。",
    props: ["kind", "isNewUser", "scene"],
  },
  bind_prompt_shown: {
    label: "出现绑定手机号提示",
    category: "account",
    description:
      "扫码或微信登录成功、账号还没有手机号，弹出绑定引导。source 区分是扫码后弹的（扫码链路）还是进站后弹的（OAuth 回调）。不绑定也能继续用，这条只量「引导触达了谁」。",
    props: ["source"],
  },
  bind_skipped: {
    label: "跳过绑定手机号",
    category: "account",
    description:
      "用户在绑定引导里点了「暂不绑定」。这是把绑定从强制改软引导后**最需要盯**的一个数：跳过率高，说明要么引导太吵，要么用户根本不想给手机号 —— 两者的处理完全不同。",
    props: ["source"],
  },
  bind_completed: {
    label: "完成绑定手机号",
    category: "account",
    description:
      "在绑定引导里成功绑上手机号（以服务端绑定接口成功为准）。与 bind_prompt_shown 的比值就是引导转化率；与 bind_skipped 一起看才能判断软引导值不值得保留。",
    props: ["source"],
  },
  cta_click: {
    label: "点击 CTA",
    category: "traffic",
    description: "落地页/引导页的行动按钮被点击。用来量「看到了但没点」这一层流失。",
    props: ["cta", "target", "authed"],
  },
  login_view: {
    label: "打开登录页",
    category: "account",
    description: "登录页曝光。与 cta_click、login_success 串起来看登录漏斗。",
    props: ["from"],
  },
  course_open: {
    label: "打开课程",
    category: "learning",
    description: "进入课程详情页。漏斗里「注册了但没开始学」的第一个分界点。",
    props: ["courseId"],
  },
  lesson_start: {
    label: "进入练习",
    category: "learning",
    description: "打开某个课时的练习页。与 course_open 的差值是「看了课但没点进去练」。",
    props: ["courseId", "lessonId"],
  },
  lesson_exit: {
    label: "离开练习",
    category: "learning",
    description:
      "离开练习页时上报一次，带「练到第几句 / 共几句 / 是否练完」。与 lesson_start 配对，" +
      "才能把「进了练习却没练完」拆成「一句没练就退了」和「练到第 3 句退了」——" +
      "没有这条事件时，两种情况的埋点完全一样（2026-10-29 复盘时 38 次进入、0 次练完，" +
      "却无法定位断点）。completed=true 且 progress=total 表示这节课练完了。",
    props: ["courseId", "lessonId", "mode", "progress", "total", "index", "completed", "durationMs"],
  },
  starter_start: {
    label: "开始第一课",
    category: "learning",
    description:
      "零练习新用户在首页点了「开始第一课」——新用户漏斗的第一跳。卡片没出现就不会有这个事件，" +
      "所以「卡片曝光 → 点击」的分母也能反推出来。",
    props: ["source", "courseId", "lessonId"],
  },
  practice_complete: {
    label: "练完一句",
    category: "learning",
    // 这两句原先写的是「score 是正确率，sentences_count 是本次句数」，**都是错的**，
    // 而错法很危险：真实 score 是游戏化得分（每句 500 分基准，按错字与用时扣分，
    // 下限 100），所以报表里会看到 936、5801 这种值 —— 按"正确率"去读就成了 936%。
    // 真实 sentences_count 是「刚练完的那句在本课内的 1 基序号」，不是本次句数。
    // 生产数据实测（2026-09-29）确认了这一解释：同一课内序号 1,2,3… 递增，
    // 而 score 随错字与用时下降。
    description:
      "每练完一句上报一次（不是「练完一课」）。score 是游戏化得分（每句基准 500，按错字与用时扣分，下限 100），**不是正确率百分比**；sentences_count 是刚练完那句在本课内的序号（1 起）。",
    props: ["score", "sentences_count", "scene"],
  },
  structure_viewed: {
    label: "查看语法结构",
    category: "learning",
    description:
      "复习屏点了「查看语法结构」。hasData 表示这一句本来就有 sentence_structure 数据（false = 走的是实时生成，用户要等 5–15 秒）。这张表回答「语法结构到底有没有人看」，决定要不要花钱把覆盖率从 30% 补上去。",
    props: ["hasData"],
  },
  fragment_used: {
    label: "用拆句重组",
    category: "learning",
    description:
      "进入拆句重组（原「分段练习」）模式并真正开始练。hasChunks 区分「这一句有分块数据」与「退化成整句听写」——后者占了约 78% 的句子，如果用户大量遇到 false，说明该补 chunks 了。",
    props: ["hasChunks"],
  },
  word_card_opened: {
    label: "点开单词卡",
    category: "learning",
    description:
      "练习页点单词弹出词卡/详情。hasImage 与 hasZh 用来判断「词图」「中文释义」这两个数据项的实际触达率，是内容运营优先级的依据。",
    props: ["hasImage", "hasZh"],
  },
  explain_requested: {
    label: "请求 AI 讲解",
    category: "learning",
    description:
      "复习屏点了「AI 讲解」并发出请求。ok 是请求是否成功（false 要结合失败码看是不是额度用尽），cached 表示是否命中 sentence_knowledge 缓存 —— 缓存命中率直接决定这项功能的成本与体感。",
    props: ["ok", "cached"],
  },
  touch_notice_shown: {
    label: "触屏提示出现",
    category: "learning",
    description:
      "在触屏设备上进入练习页，看到「建议横屏 / 外接键盘」提示。与同一 visitor 的 lesson_start / practice_complete 一起看，才能判断触屏用户是被这条提示劝退，还是本来就不会回来。",
    props: ["device"],
  },
  touch_notice_dismissed: {
    label: "关闭触屏提示",
    category: "learning",
    description:
      "用户主动关掉了触屏提示。关掉不等于开始练习 —— 它只说明这条提示打扰到了人，之后有没有 practice_complete 才是结果。",
    props: ["device"],
  },
  paywall_shown: {
    label: "出现付费墙",
    category: "payment",
    description: "非会员免费练习时长用完后弹付费引导。reason 区分是时长用尽还是可领试用。",
    props: ["reason"],
  },
  trial_claimed: {
    label: "领取体验会员",
    category: "payment",
    description: "按手机号一次性领取的注册试用。数据库有 trial_claims 记录，这里看的是行为时机。",
    props: ["days"],
  },
  trial_popup_shown: {
    label: "体验会员弹窗展示",
    category: "payment",
    description:
      "进站后首屏体验会员弹窗真正弹出（每会话一次；绑定引导、头像选择在场时会让位，不计入）。" +
      "与 trial_claimed 的比值就是这个弹窗的转化率。",
    props: ["surface"],
  },
  trial_popup_dismissed: {
    label: "体验会员弹窗关闭",
    category: "payment",
    description:
      "弹窗没领就关了。method 区分右上角 X、底部「暂不领取」与点遮罩 —— 都是拒绝，" +
      "但关得越快越说明文案没说服力；和 trial_popup_shown 一起看流失。",
    props: ["method"],
  },
  pricing_view: {
    label: "看过定价页",
    category: "payment",
    description: "进入定价页。比 click_subscribe 更早一步，用来量「看了价但没点买」。",
    props: [],
  },
  click_subscribe: {
    label: "点击购买",
    category: "payment",
    description: "点了某个套餐的购买按钮。plan 是套餐标识，from_page 是来源页。",
    props: ["plan", "from_page"],
  },
  subscribe_pay_success: {
    label: "支付成功",
    category: "payment",
    description:
      "支付回调成功后前端上报。**金额与订单以 payment_orders 为权威**，这里只用于看支付完成的时间点。",
    props: ["plan", "amount"],
  },
}

/** 按分类分组的事件清单，埋点分析页与字典页共用同一份顺序。 */
export function eventsByCategory(): { category: EventCategory; label: string; events: AnalyticsEvent[] }[] {
  return EVENT_CATEGORIES.map((category) => ({
    category,
    label: EVENT_CATEGORY_LABELS[category],
    events: ALLOWED_EVENTS.filter((e) => EVENT_META[e].category === category),
  }))
}

/** 事件的中文名，找不到就退回原文（历史脏数据里可能有已下线的事件名）。 */
export function eventLabel(event: string): string {
  return ALLOWED.has(event) ? EVENT_META[event as AnalyticsEvent].label : event
}

/**
 * 首启漏斗。顺序即用户真实路径，报表按这个顺序展示每一步。
 *
 * 每步标注 `source`，决定数字从哪来：
 *   "db"      —— 权威域数据。埋点会被广告拦截器挡掉或漏发，注册/练习/付费
 *                这三个最关键的数必须来自数据库，不能靠客户端上报。
 *   "events"  —— **某个具体事件**的次数/人数，key 必须同时是 ALLOWED_EVENTS 里的
 *                事件名（否则前端根本不上报，这一步会永远是 0）。只有行为埋点
 *                能回答的问题（比如「打开了课程但一句没练」）才用它。
 *   "traffic" —— 由埋点**推导**出来的量，不对应任何单个事件：目前只有首步
 *                「访问站点」，按 lib/visitor.ts 的匿名访客身份去重计数。
 *
 * 为什么要区分 "events" 与 "traffic"，而不是把 visited 硬塞成某个事件名：
 * 它们的失败模式完全不同 —— 前者数字为 0 意味着"事件没上报"，
 * 后者为 0 意味着"这段时间真没人来"。混在内一起会让人对着空漏斗查错方向。
 *
 * 这也意味着：即使埋点全丢，"traffic"/"events" 两类步骤之外的 db 数字依然准确；
 * 反过来若埋点数与 db 数差异巨大，说明埋点本身有问题，报表会把这个差异显式暴露出来。
 *
 * 「访问站点」放在最前面是为了补上此前**完全缺失的漏斗顶端**：
 * 2026-09-28 之前第一步就是「注册」，于是"来了多少人、注册转化率是多少"
 * 这两个获客环节的核心问题在后台没有任何地方能回答 —— 而匿名数据其实一直在库里。
 */
export interface FunnelStep {
  key: string
  label: string
  source: "db" | "events" | "traffic"
}

export const FUNNEL_STEPS: FunnelStep[] = [
  // 全站新访客（按 visitor_id 去重，见 lib/visitor.ts）。注意这一步是
  // 全站流量口径，不与后面各步共享同一个同期群 —— 见 funnel 路由的 cohortNote
  { key: "visited", label: "访问站点", source: "traffic" },
  { key: "registered", label: "注册", source: "db" },
  { key: "course_open", label: "打开课程", source: "events" },
  { key: "lesson_start", label: "进入练习", source: "events" },
  { key: "practiced", label: "练完至少一句", source: "db" },
  { key: "trial_claimed", label: "领取体验会员", source: "events" },
  { key: "pricing_view", label: "看过定价页", source: "events" },
  { key: "paid", label: "付费", source: "db" },
]
