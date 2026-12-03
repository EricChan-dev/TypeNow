import {
  mysqlTable,
  varchar,
  text,
  mediumtext,
  int,
  tinyint,
  datetime,
  bigint,
  json,
  mysqlEnum,
  decimal,
  char,
  index,
  uniqueIndex,
} from "drizzle-orm/mysql-core"
import { sql, type SQL } from "drizzle-orm"
// 只为了给 pronunciation_scores.words 标 $type。用 import type 是刻意的：
// 编译后不留运行时 import，不会让 schema 与 pronunciation 之间产生循环依赖
// （pronunciation.ts 也不 import schema，两边都是纯类型关系）。
import type { EvaluateWordScore } from "@/lib/pronunciation"
// 同上：知识库正文的结构类型，编译后不留运行时 import
import type { KnowledgeSection } from "@/lib/knowledge-content"
// 同样只为 $type（lesson_ai_insights.grammar/complexity）。course-ai 是纯函数模块
// （不 import schema），import type 编译后不留运行时 import，不会成环。
import type { GrammarPoint, LessonComplexity } from "@/lib/course-ai"
// 孵化间的课时分组是纯逻辑模块（不 import schema），这里只为 lessons_json 标 $type
import type { StudioLessonDraft } from "@/lib/studio-lessons"

// ─── Users (replaces Supabase auth.users + profiles) ─────────────────────────
export const users = mysqlTable(
  "users",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    phone: varchar("phone", { length: 20 }).unique(),
    passwordHash: varchar("password_hash", { length: 255 }),
    email: varchar("email", { length: 255 }).unique(),
    name: varchar("name", { length: 100 }),
    avatar: text("avatar"),
    wechatOpenid: varchar("wechat_openid", { length: 100 }).unique(),
    /** 记录 openid 所属微信应用，JSAPI 必须与支付 appid 一致。 */
    wechatOpenidAppId: varchar("wechat_openid_appid", { length: 64 }),
    wechatUnionid: varchar("wechat_unionid", { length: 100 }),
    wechatAccessToken: text("wechat_access_token"),
    wechatRefreshToken: text("wechat_refresh_token"),
    wechatTokenExpiresAt: datetime("wechat_token_expires_at"),
    level: int("level").notNull().default(1),
    totalScore: int("total_score").notNull().default(0),
    isPro: tinyint("is_pro").notNull().default(0),
    proExpires: datetime("pro_expires"),
    /**
     * 体验会员（注册试用）的领取时间。NULL = 尚未领取。
     *
     * 领取走条件更新 `WHERE trial_claimed_at IS NULL` + affectedRows 判定，
     * 保证并发/重复请求只成功一次。
     *
     * 「按手机号一次性」的依据见 db/migrations/00012_trial_claim.sql：
     * phone 与 wechat_openid 都是 UNIQUE，且注册是 find-or-create，
     * 所以「每账号一次」天然等于「每手机号一次」。
     */
    trialClaimedAt: datetime("trial_claimed_at"),
    role: mysqlEnum("role", ["user", "admin"]).notNull().default("user"),
    /**
     * 邀请码：2026-11 起统一为 **5 位数字**（见 `lib/subscription` 的
     * `INVITE_CODE_LENGTH`）。
     *
     * 列宽仍留 12：① 线上库里还可能有迁移前发的 8 位字母数字老码，收窄会让
     * `drizzle-kit push` 出来的 e2e 库与生产不一致；② 唯一索引已经建在 12 上，
     * 为了省几个字节去重建索引不划算。
     */
    inviteCode: varchar("invite_code", { length: 12 }).unique(),
    referredBy: varchar("referred_by", { length: 36 }),
    /**
     * 邀请关系**正式绑定**的时刻（null = 从未绑定）。
     *
     * 为什么不能只看 `created_at`：2026-11-02 起支持「注册后补绑」——
     * 没有上级的用户可以在设置里填一次邀请码。补绑时注册时间可能是半年前，
     * 若仍按注册时间算 90 天窗口，这个功能对老用户等于没做（绑完立刻判过期）。
     * 所以窗口起点 = `referred_at ?? created_at`（见 lib/partner-rules）。
     *
     * 存量数据全是 NULL：它们都是「注册时自动归因」的关系，窗口按 created_at 算，
     * 与新增列之前的行为完全一致，不需要回填。
     *
     * ⚠️ 迁移 00067 必须**先于代码部署**执行：本列一进 schema，
     * `triggerCommission`、注册链路、`/api/auth/me` 都会 select 它，
     * 列不存在会直接报错（注册与佣金是全站最不能坏的两条路）。
     */
    referredAt: datetime("referred_at"),
    /**
     * ⚠️ 历史遗留列：**没有任何功能读写它**（全仓只有注销流程把它置 null、
     * 以及一条测试断言它是 null）。语义从未定义，不要拿它当"绑定锁"用 ——
     * 绑定时间请看上面的 `referredAt`。留着是为了避免一次无收益的删列迁移。
     */
    referralLockedUntil: datetime("referral_locked_until"),
    isPartner: tinyint("is_partner").notNull().default(0),
    /**
     * 合伙人等级：standard（普通）/ senior（高级）/ expert（资深）/ strategic（战略）。
     *
     * 只影响**分佣比例**，不改变「有没有推广资格」（那是 is_partner）：
     *   · standard：会员卡首单 60% / 续签 50%，合伙人版 60%（lib/partner-rules 的基准值）；
     *   · senior：会员卡同上，合伙人版 60%（历史兼容档）；
     *   · expert：会员卡同上，合伙人版 70%；
     *   · strategic：会员卡同上，合伙人版 80%。
     *
     * 高级在用户端**不展示**（推广中心、协议、素材都只写普通比例），
     * 只在后台审批/升级与 triggerCommission 里读取。见 db/migrations/00069、
     * db/migrations/00084（新增 expert）。
     */
    partnerTier: mysqlEnum("partner_tier", ["standard", "senior", "expert", "strategic"]).notNull().default("standard"),
    partnerAgreedAt: datetime("partner_agreed_at"),
    /**
     * 合伙人的支付宝收款账户（分账用）。
     *
     * 2026-11 起佣金改「支付当场分账」，钱直接进合伙人支付宝，所以开户前必须
     * 先绑账户：`alipay_account` 是账号（手机号/邮箱），`alipay_real_name` 是
     * 实名姓名（支付宝分账要求与收款账户实名一致，否则 settle 会被拒）。
     *
     * `alipay_relation_bound` 记录**分账关系**是否已在支付宝侧绑定成功
     * （alipay.trade.royalty.relation.bind）。只填了账号不等于能收款 ——
     * 关系没绑定时 settle 会报错，所以要把两者分开，后台能看出卡在哪一步。
     */
    alipayAccount: varchar("alipay_account", { length: 100 }),
    alipayRealName: varchar("alipay_real_name", { length: 32 }),
    alipayBoundAt: datetime("alipay_bound_at"),
    alipayRelationBound: tinyint("alipay_relation_bound").notNull().default(0),
    /**
     * 退订主动触达的时间；**非 NULL = 已退订**。
     *
     * 用时间戳而不是 tinyint 标志位：合规场景下「何时退订的」比「是否退订」更有用
     * （客服问询、投诉举证都要这个时间点）。
     *
     * ⚠️ 所有发送路径的入口都必须检查它，不允许被任何逻辑绕过 —— 见 lib/notify.ts。
     * 用时间戳而不是布尔还能顺带回答「退订之后有没有再发过」，那是投诉时的第一个问题。
     */
    notifyOptOutAt: datetime("notify_opt_out_at"),
    /**
     * 上一次会员到期时刻。
     *
     * ⚠️ **这一列存在的原因是另一个函数会丢信息**：`lib/subscription.ts` 的
     * `checkAndExpirePro()` 在会员过期时把 `proExpires` 置为 NULL。于是
     * 「用户过期后回过站」和「从未有过会员」在 users 表里长得一模一样，
     * 而「已到期挽回」消息恰恰要找前者 —— 那批人正是最该被挽回的。
     *
     * 因此 `checkAndExpirePro` 在清空 proExpires 的同一处记下它。
     * 判断「会员何时到期」用 `COALESCE(proExpires, lastExpiryAt)`：
     * 有效会员取前者（未来时间），已过期取后者。
     */
    lastExpiryAt: datetime("last_expiry_at"),
    /**
     * 钻石余额。**付费货币**。
     *
     * 只能由会员每日赠送（`diamond_logs.type = 'member_grant'`）或未来充值获得，
     * 只用于**消耗型能力**（AI 助手、语音评测超出每日免费额度之后）—— 那是
     * 真金白银的外部调用，所以必须严格限量。数值见 lib/membership-benefits.ts。
     */
    diamonds: int("diamonds").notNull().default(0),
    /**
     * 金币余额。**免费货币**。
     *
     * 只能靠学习行为获得（练习 / 课时 / 课程 / 打卡 / 分享），用于兑换会员天数与道具，
     * **永远不能换 AI 调用**。产出与兑换数值见 lib/coins.ts（唯一事实源）。
     *
 * 两种货币用途严格不交叉是刻意设计：金币之所以可以敞开
     * 发放，正因为它不触碰任何按量计费的服务。一旦让金币能买 AI 调用，
     * 免费用户就重新获得了无上限的成本敞口。
     */
    coins: int("coins").notNull().default(0),
    /**
     * 每日打卡目标 —— **当日练习句数**（默认 50，最低 20，**无上限**）。
     *
     * ⚠️ 语义在 2026-09-29 变更过：此前它被当成「当日获得的钻石数」，
     * 于是练习奖励改发金币后当日钻石恒为 0、**打卡永久失败且不报错**。
     *
     * 用**学习量**而不是货币量做门槛有两个好处：既避免「打卡奖励依赖打卡是否成立」
     * 的循环，也无法用登录之类的零成本动作绕过。
     * 下限、默认值与夹取逻辑见 lib/coins.ts 的 `CHECK_IN_GOAL_MIN` / `clampCheckInGoal`。
     * 2026-11 取消上限（用户口径「最高不设限」），所以这里只有 DEFAULT，没有 MAX。
     */
    checkInGoal: int("check_in_goal").notNull().default(50),
    /**
     * 注册渠道（可筛可 GROUP BY 的那根主轴）。取值见 lib/signup-source.ts 的
     * SIGNUP_CHANNELS。存量行为 NULL —— 那时的来源无法从数据库还原。
     */
    signupChannel: varchar("signup_channel", { length: 30 }),
    /**
     * 注册来源明细（JSON）。键集合固定，写入必须走 buildSignupSource 白名单清洗：
     * 微信侧的 scene / qrScene / subscribedAt，首触的 referrer / landing / utm，
     * 以及注册那次请求的 requestReferrer / userAgent / ip。
     *
     * 为什么是 JSON 而不是再加七列：这批字段是「微信给了什么 + 这次请求带了什么」，
     * 天生开放（以后加 UTM、设备、小程序场景号都不必再迁表）。理由与
     * db/migrations/00023 的说明一致。
     */
    signupSource: json("signup_source"),
    /**
     * 后台内部备注（运营 / 客服给这个人写的便签）。
     *
     * 2026-11 用户要求：「用户管理增加一个备注，这样我可以对这些用户进行备注」——
     * 场景是「这人是 XX 渠道谈下来的」「上次投诉过，回复客气点」「试用到期要回访」
     * 这类只对内部有意义的信息，此前只能记在别处，人一多就对不上号。
     *
     * ⚠️ **只给管理端看**：用户端接口一律不 select 它（`/api/auth/me` 只取余额，
     * 登录链路只回 id/phone），也不参与任何业务判定或自动流程 —— 它纯粹是展示用的
     * 文本。不要把它当成风控标记或状态机，改它不该引起任何权限/计费变化。
     *
     * 为什么不复用 `name`：昵称是用户自己的，改一次就会把备注冲掉；两者语义相反。
     */
    adminNote: text("admin_note"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("idx_users_wechat_openid").on(t.wechatOpenid),
    uniqueIndex("idx_users_wechat_unionid").on(t.wechatUnionid),
    index("idx_users_created_at").on(t.createdAt),
    // 后台按"领取体验会员"的时间范围筛（仪表盘指标 + 用户列表的 trial=1 钻取）
    index("idx_users_trial_claimed_at").on(t.trialClaimedAt),
    // 「按来源统计/筛选」用的轴
    index("idx_users_signup_channel").on(t.signupChannel),
  ]
)

// ─── Sessions (replaces Supabase JWT) ────────────────────────────────────────
export const sessions = mysqlTable(
  "sessions",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    expiresAt: datetime("expires_at").notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_sessions_user_id").on(t.userId),
    index("idx_sessions_expires").on(t.expiresAt),
  ]
)

// ─── Verification Codes ───────────────────────────────────────────────────────
export const verificationCodes = mysqlTable(
  "verification_codes",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    phone: varchar("phone", { length: 20 }).notNull(),
    code: varchar("code", { length: 10 }).notNull(),
    // 用途隔离：旧记录/旧客户端默认 login，重置和绑定验证码不可跨场景使用。
    purpose: varchar("purpose", { length: 32 }).notNull().default("login"),
    ip: varchar("ip", { length: 50 }).notNull().default(""),
    // 阿里云返回的 bizId：这条短信在服务商侧的唯一标识。
    // 用于事后查投递回执（见 lib/aliyun-sms 的 querySendDetails）；
    // 老数据没有，所以可空。
    bizId: varchar("biz_id", { length: 64 }),
    expiresAt: datetime("expires_at").notNull(),
    used: tinyint("used").notNull().default(0),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_verification_codes_phone").on(t.phone),
    index("idx_verification_codes_expires").on(t.expiresAt),
  ]
)

// ─── 图形滑块验证码（发短信防刷） ────────────────────────────────────────────
// 服务端出题：背景/拼图由 /api/auth/captcha 生成并返回，答案（拼图 x 坐标）只存
// 在这里，不落客户端 —— 客户端自出题自校验等于没有验证码。语义对齐
// verification_codes：一次性（used）、有过期；而且无论成败，验一次就作废，
// 防止拿同一题反复试 x 坐标。
export const captchaChallenges = mysqlTable(
  "captcha_challenges",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    // 拼图缺口的正确 x（像素，背景坐标系）。容差判断在 lib/slider-captcha。
    answerX: int("answer_x").notNull(),
    // 申请方 IP，便于排查盗刷来源
    ip: varchar("ip", { length: 50 }).notNull().default(""),
    expiresAt: datetime("expires_at").notNull(),
    used: tinyint("used").notNull().default(0),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_captcha_challenges_expires").on(t.expiresAt)]
)

// ─── Courses ─────────────────────────────────────────────────────────────────
export const courses = mysqlTable("courses", {
  id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  coverUrl: mediumtext("cover_url"),
  source: mysqlEnum("source", ["official", "user"]).notNull().default("official"),
  sourceName: varchar("source_name", { length: 100 }).notNull().default("官方"),
  /**
   * 课程的内容载体：文本（默认可达既有全部课程）/ 视频。
   *
   * 为什么只区分到「视频」这一个值，而不是再加 audio：
   *   音频课在数据层与视频课**完全同构**（都是一个媒体文件 + 逐句时间轴），
   *   差异只在播放器 UI 与文件 MIME。等真的做音频时，把它并进来改一个枚举值
   *   即可，现在先加一个用不上的值只会让本列语义变虚。
   *
   * 视频课的课程本体（tab 里的「动画跟练」）由 `categoryKey = 'animation'`
   * 与普通课程隔离，见 lib/animation-course.ts。已有的 49 门分级阅读课
   * 默认落到 'text'，行为不变 —— 这也是本列能安全加到线上表的原因：
   * 全部是带默认值的 ADD COLUMN，不重写任何既有行。
   */
  contentType: mysqlEnum("content_type", ["text", "video"]).notNull().default("text"),
  sourceAvatar: text("source_avatar"),
  categoryKey: varchar("category_key", { length: 100 }),
  subCategoryKey: varchar("sub_category_key", { length: 100 }),
  /**
   * 教材版本（人教版 / 译林版 / 外研版 …）。
   *
   * 与 `subCategoryKey` 是**两个正交维度**：后者在「中小学同步」下表达**年级**
   * （grade_1 … grade_9 / high_school），这里表达**教材版本**。
   * 用户要的「学段 → 年级 → 版本」三级筛选，就是这两个字段的组合，
   * 所以刻意**不**新增冗余的 `textbook_stage` 列 —— 学段可由 subCategoryKey 派生，
   * 而冗余列迟早会与它漂移（本仓库已经因为「同一事实存两处」栽过，
   * 见 practice_sessions 的恢复下标注释）。
   *
   * 取值与「学段/年级」的映射见 lib/textbook-taxonomy.ts。
   * 认不出版本的课程写 `other`，**不做猜测** —— 猜错会让用户在错误的版本下练习，
   * 那比筛不出来更糟。
   */
  textbookVersion: varchar("textbook_version", { length: 50 }),
  learnerCount: int("learner_count").notNull().default(0),
  usageCount: int("usage_count").notNull().default(0),
  isPublished: tinyint("is_published").notNull().default(0),
  createdBy: varchar("created_by", { length: 36 }),
  createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  /**
   * 软删除标记，见 db/migrations/00016_soft_delete.sql。
   *
   * 为什么是两列：
   *   deletedAt    —— 什么时候删的（展示用）
   *   deletedBatch —— 哪一次删除操作（**恢复时的唯一依据**）
   *
   * 批次**不能**用 deletedAt 的时间戳代替：本仓库 drizzle 的 datetime 映射
   * （src/lib/db/index.ts 的 toDbDateTime）只取到「秒」，同一秒内两次删除会
   * 得到相同的值、恢复时互相串台（这是上线前被测试证伪的方案）。
   * 显式 UUID 批次不依赖时间精度。NULL = 正常。
   */
  deletedAt: datetime("deleted_at", { fsp: 3 }),
  deletedBatch: varchar("deleted_batch", { length: 36 }),
  /**
   * 教材版本年份标签：`2026` / `2025` / `older` / NULL（见 db/migrations/00080）。
   *
   * 用来把**同名的新旧教材课**区分开（人教版七上 2026 版 vs 旧版），
   * 也是「等 2026 课全部上线后默认选中 2026」这个交互的依据。
   *
   * ── 为什么早先刻意不声明、现在补上 ────────────────────────────────────────
   *
   * 2026-11-23 加这一列时，本地 dev 库账号没有 ALTER 权限，列只存在于线上；
   * 一旦在 schema 里声明，本地任何 `select * courses` 都会报 Unknown column。
   * 现在迁移已随发版落到所有环境（生产库实测存在，varchar(16)），
   * 这个顾虑不存在了 —— 而且不声明就没法做年份筛选，两害相权只能声明。
   *
   * 判定口径见 scripts/backfill-edition-tag.mjs：标题含 2026 或 source_name='教材库'
   * → 2026；含 2025 → 2025；其余 → older。**只做筛选，不在卡片上显示年份**。
   */
  editionTag: varchar("edition_tag", { length: 16 }),
})

// ─── Lessons ─────────────────────────────────────────────────────────────────
export const lessons = mysqlTable(
  "lessons",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    courseId: varchar("course_id", { length: 36 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    /**
     * 课时中文标题（00064）。
     *
     * 视频课的 `title` 是英文剧集名（`Muddy Puddles`），详情页要「中英文标题」
     * 就得有第二行；源站没有中文名，由 `scripts/backfill-lesson-title-zh.ts`
     * 翻译后落库。文本课的 title 本来就是中文，这里是 NULL（页面据此只渲染一行）。
     */
    titleZh: varchar("title_zh", { length: 255 }),
    summary: text("summary"),
    sortOrder: int("sort_order").notNull().default(0),
    /**
     * ─── 视频课专有（contentType = 'video' 时才有值）──────────────────────
     *
     * 媒体挂在 **lesson** 而不是 course 上：一门视频课 = 一门课多集，
     * 每集一个独立视频文件（《西游记》108 集各一个 mp4）。挂在 course 上
     * 就只能一集一个课程，课程列表会被 108 个条目刷屏，且「课程进度」
     * 这种以 course 为单位的统计会失去意义。
     *
     * `mediaUrl` 允许相对路径（/media/xxx.mp4，同域静态）或绝对 URL
     * （CDN）。**不做格式校验**：编解码兼容性（只收 H.264+AAC）在导入
     * 脚本里用 ffprobe 前置拦截，不该在每次读页面时校验一遍。
     */
    mediaUrl: mediumtext("media_url"),
    /** 竖屏/未开始播放时的封面帧；为空则播放器黑底。 */
    posterUrl: mediumtext("poster_url"),
    /** 视频总时长（毫秒）。用于进度条与「断点续看」的上界校验。 */
    durationMs: int("duration_ms"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    /** 软删除标记，语义见 courses.deletedAt / deletedBatch。NULL = 正常。 */
    deletedAt: datetime("deleted_at", { fsp: 3 }),
    deletedBatch: varchar("deleted_batch", { length: 36 }),
  },
  (t) => [index("idx_lessons_course_id").on(t.courseId)]
)

// ─── Material Imports ─────────────────────────────────────────────────────────
export const materialImports = mysqlTable("material_imports", {
  id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
  lessonId: varchar("lesson_id", { length: 36 }),
  filename: varchar("filename", { length: 255 }).notNull(),
  fileType: mysqlEnum("file_type", ["pdf", "txt"]).notNull(),
  rawText: text("raw_text"),
  status: mysqlEnum("status", ["pending", "processing", "done", "error"])
    .notNull()
    .default("pending"),
  errorMsg: text("error_msg"),
  sentenceCount: int("sentence_count"),
  createdBy: varchar("created_by", { length: 36 }),
  createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
})

// ─── Sentences ────────────────────────────────────────────────────────────────
export const sentences = mysqlTable(
  "sentences",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    chinese: text("chinese").notNull(),
    english: text("english").notNull(),
    wordsCount: int("words_count"),
    category: varchar("category", { length: 100 }),
    difficulty: int("difficulty").default(1),
    tags: json("tags").$type<string[]>(),
    lessonId: varchar("lesson_id", { length: 36 }),
    words: json("words").$type<Array<{
      english: string
      chinese: string | null
      /**
 * 历史遗留两种形态：早期批量导入的是 { uk, us } 对象，AI 解析产出的是字符串。
       * 不要收窄成 string —— 曾因 String(对象) 把 17 万行写成 "[object Object]"。
       */
      phonetic: string | { uk: string; us: string } | null
      pos: string
    }>>(),
    chunks: json("chunks").$type<Array<{
      order: number
      text: string
      chinese: string
    }>>(),
    sortOrder: int("sort_order").notNull().default(0),
    dependencyAnalysis: json("dependency_analysis").$type<{
      root: number
      sentence: string
      edges: Array<{ label: string; source: number; target: number }>
      nodes: Array<{
        id: number
        dep: string
        pos: string
        tag: string
        head: string
        word: string
        lemma: string
        phrase: string
        children: number[]
        left_edge: number
        right_edge: number
        start_idx: number
        end_idx: number
        head_id: number
      }>
    }>(),
    sentenceStructure: json("sentence_structure").$type<Array<{
      start: number
      end: number
      role: string
      text: string
      type: string
      explanation: string
    }>>(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    /** 软删除标记，语义见 courses.deletedAt / deletedBatch。NULL = 正常。 */
    deletedAt: datetime("deleted_at", { fsp: 3 }),
    deletedBatch: varchar("deleted_batch", { length: 36 }),

    /**
     * 全库模糊搜索用的拼接列（STORED）：`chinese + ' ' + english`。
     *
     * ── 为什么要有这一列 ────────────────────────────────────────────────────
     *
     * 后台「句子管理」要支持不带课时范围的全库搜索。`chinese LIKE '%词%'` 是
     * 前导通配符，B-tree 索引用不上 —— 2026-09-29 在生产库实测 5.67~12.41 秒
     * （461,933 行 / 数据 2.9GB）。所以必须走全文索引。
     *
     * ── 为什么是「一列」而不是「两列各一个索引」────────────────────────────
     *
     * 给 chinese / english 各建一个 FULLTEXT 再 `MATCH(a) OR MATCH(b)` 会让索引
     * **完全失效**（实测 possible_keys=NULL、rows=148451 全表扫）；把 UNION 塞进
     * `IN (...)` 也会退化成 DEPENDENT SUBQUERY + 全索引扫。合成一列后查询里永远
     * 只有一个 MATCH，优化器能正常用索引。
     *
     * 它还保证覆盖面：生产库有 **435 条句子的 `english` 里含中文**，
     * 索引只建在 `chinese` 上就搜不到它们。
     *
     * ⚠️ **ngram 全文索引只对纯中文可靠**。实测对英文既多匹配也少匹配
     * （James 4414 vs 94、与Allen 1331 vs 0、jam 0 vs 4），所以
     * src/lib/sentence-search.ts 只允许纯中文关键词走这条路，
     * 纯英文与中英混合都要求先选课时。证据见该模块的注释与 00031 的实测表。
     *
     * ⚠️ 不能用 VIRTUAL：MySQL 不允许在虚拟生成列上建 FULLTEXT
     * （`ERROR 3106: 'Fulltext index on virtual generated column' is not supported`）。
     * ⚠️ 类型必须是 TEXT 而不是 VARCHAR(N)：拼接后最长实测 3641 字符，
     * 有 3 条超过 1000 —— 用 VARCHAR(1001) 会在这几行上报错。
     *
     * 查询构造见 src/lib/sentence-search.ts；索引见
     * db/migrations/00031_sentence_search.sql（**drizzle 的索引 API 表达不了
     * FULLTEXT + ngram 解析器**，所以索引只存在于迁移里，schema.ts 只有列）。
     */
    searchText: text("search_text").generatedAlwaysAs(
      (): SQL => sql`CONCAT(${sentences.chinese}, ' ', ${sentences.english})`,
      { mode: "stored" },
    ),
  },
  (t) => [
    index("idx_sentences_lesson_id").on(t.lessonId),
    // 句子列表的两条索引，见 db/migrations/00015_sentences_indexes.sql。
    // sort_order 是**课内顺序**（全表只有 0..960，不是全局序号），所以正确的
    // 访问路径是"先定位课时，再按课内顺序读"，索引也必须按这个顺序建 ——
    // 全局按 sort_order 排序会把 16,891 个课时的"第 0 句"混在一起。
    index("idx_sentences_lesson_sort").on(t.lessonId, t.sortOrder),
    // 不选课时时按"最近添加"浏览用的顺序（唯一在全局意义上有效的顺序）
    index("idx_sentences_created_at").on(t.createdAt),
    // 覆盖索引：数"一个课时里有多少句"时不再回表。见
    // db/migrations/00078_sentences_lesson_deleted_index.sql —— 没有它，
    // `deleted_at is null` 要把 2 万行逐条回表，生产冷缓存实测 10.9 秒。
    index("idx_sentences_lesson_deleted").on(t.lessonId, t.deletedAt),
  ]
)

// ─── Sentence Timelines（动画跟练用的句级时间轴）────────────────────────────────
/**
 * 一句话在所属 lesson 媒体里的时间轴（毫秒，左闭右开）。
 *
 * ── 为什么单独一张表，而不是给 sentences 加 start_ms/end_ms ──────────────────
 *
 * 这是被生产环境逼出来的决定，不是设计偏好。最初就是往 `sentences` 上
 * ADD COLUMN，结果：
 *   · `sentences` 上有 FULLTEXT 索引（`search_text` 生成列），InnoDB 因此
 *     **不支持** ALGORITHM=INSTANT（报 `InnoDB presently supports one FULLTEXT
 *     index creation at a time`），也不支持 ALGORITHM=INPLACE，只能 COPY；
 *   · COPY 是「拷进临时表再换名」，期间**整表锁写**。`sentences` 当时
 *     54 万行 / 2.6 GB，拷了 9 分钟没完，把整条写链路堵在 metadata lock 上，
 *     最后只能 KILL。
 * 单独建一张新表就是 CREATE TABLE：秒级完成、零锁风险，而且时间轴本来
 * 只有视频课的句子才有（文本课一行都不占）。
 *
 * ── 为什么不在 sentence_id 上建外键 ──────────────────────────────────────────
 * 句子的删除是**整课硬删再灌**（见 scripts/import-animation-course.ts），
 * 有外键时删句子会连带删时间轴、顺序稍错就撞约束失败；而且线上历史数据的
 * `sentences.lesson_id` 存在指向已软删课时的脏行，加外键会直接建不上。
 * 所以两边靠导入脚本保证一致 —— 删句子时同批删时间轴。
 *
 * 本表**只**给视频课的行；读句子的接口用 LEFT JOIN，文本课拿到的
 * startMs/endMs 为 null（不是 0：0 是合法时间点，会让第一句在文本课上
 * 被判成「从 0 开始播」）。
 */
export const sentenceTimelines = mysqlTable(
  "sentence_timelines",
  {
    /** 与 sentences.id 一一对应。主键即约束：一句只能有一条时间轴。 */
    sentenceId: varchar("sentence_id", { length: 36 }).primaryKey(),
    /** 冗余 lesson_id：按课取整条时间轴是最常见的查询（播放器一次要整课），
        没有它就退化成「先查句子再回查时间轴」的两段式。 */
    lessonId: varchar("lesson_id", { length: 36 }).notNull(),
    startMs: int("start_ms").notNull(),
    endMs: int("end_ms").notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_sentence_timelines_lesson").on(t.lessonId, t.startMs)]
)

// ─── Practice Records ─────────────────────────────────────────────────────────
export const practiceRecords = mysqlTable(
  "practice_records",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    sentenceId: varchar("sentence_id", { length: 36 }).notNull(),
    userInput: text("user_input"),
    score: int("score"),
    mistakes: int("mistakes").notNull().default(0),
    isReview: tinyint("is_review").notNull().default(0),
    // 幂等凭证：客户端每次尝试生成；(user_id, attempt_id) 唯一挡「响应丢失后的
    // 重放」把练习量记成双份。NULL（老客户端/练习流）不受唯一键约束。
    attemptId: varchar("attempt_id", { length: 36 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_practice_records_user_id").on(t.userId),
    // 时间范围统计（后台「近一周/一月/一季」）要按 created_at 过滤
    index("idx_practice_records_created_at").on(t.createdAt),
    uniqueIndex("uq_practice_records_user_attempt").on(t.userId, t.attemptId)]
)

// ─── Review Queue ─────────────────────────────────────────────────────────────
export const reviewQueue = mysqlTable(
  "review_queue",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    sentenceId: varchar("sentence_id", { length: 36 }).notNull(),
    userWrong: text("user_wrong"),
    reviewCount: int("review_count").notNull().default(0),
    consecutiveOk: int("consecutive_ok").notNull().default(0),
    intervalDays: int("interval_days").notNull().default(1),
    easeFactor: decimal("ease_factor", { precision: 4, scale: 2 }).notNull().default("2.50"),
    nextReviewAt: datetime("next_review_at"),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    // 幂等凭证：记录「最近一次已应用的尝试」。/api/review/complete 用
    // (last_attempt_id IS NULL OR <> attemptId) 条件更新挡 SM2 重放推进。
    lastAttemptId: varchar("last_attempt_id", { length: 36 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_review_queue_user_id").on(t.userId),
    uniqueIndex("uk_review_user_sentence").on(t.userId, t.sentenceId),
  ]
)

// ─── 跟读评分（有道语音评测）───────────────────────────────────────────────────
//
// **一个练习项一行**：UNIQUE(user_id, sentence_id)，重录覆盖（产品决定只留最新一次）。
// 「练习项」而不是「原句」：带 chunks 的句子会被练习页展开成多个分块练习项，
// 每个分块独立朗读、独立评分，所以各有各的一行 —— 见下面 sentenceId 列上的说明。
// 与练习进度**完全无关** —— 不写 practice_records / review_queue / 课程进度。
export const pronunciationScores = mysqlTable(
  "pronunciation_scores",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    // 存的是**练习项 id**，不是 sentences.id：带 chunks 的句子会被练习页展开成
    // `<原句 id>_c<order>` 的多个分块练习项，每个分块独立朗读、独立评分，各自落一行。
    // 按原句 id 存的话，一句 3 个分块只会有一个分数格 —— 后录的分块覆盖先录的，
    // 而且大纲里三个分块都会显示同一个分（包括没录过的那个）。
    // 宽度 64 而不是 36：UUID 36 字符 + `_c0` = 39，写小了分块根本存不进来。
    // 因此这张表**不能**对 sentences 建外键（`_c0` 在 sentences 里不存在这一行）。
    sentenceId: varchar("sentence_id", { length: 64 }).notNull(),
    // 总分有 overall → pronunciation → integrity → 0 的兜底链，必定有值，
    // 所以它**是**非空的。下面三个维度没有这条链，必须可空 —— 见维度列上的注释。
    score: int("score").notNull(),
    // 三个维度**可空**：有道没给这个字段时存 NULL，绝不写 0。
    // 这是**与 words[].score 完全相同的一套空值策略**，理由也一样：用 0 兜底会把
    // 「没给分」变成一个看起来真实的分数，而维度还多一层危害 —— 评语规则是
    // 「该维度 < 75 就出短板建议」，0 会命中它，于是给一个字段缺失的用户生成
    // 「流利度偏低，试着连贯一些、少停顿。」并一起落库，历史回看时仍是这句
    // 误导性评语。总分不可空，是因为它有 overall → pronunciation → integrity → 0
    // 的兜底链且必定非空；维度没有这条链，所以只能可空。
    accuracy: int("accuracy"),
    fluency: int("fluency"),
    integrity: int("integrity"),
    // 有道可能不给语速
    speed: decimal("speed", { precision: 6, scale: 2 }),
    // 形状固定为 Array<{ word: string; score: number | null }>。
    // score 必须允许 null —— 有道的字段可能缺失，用 0 兜底会把「没给分」显示成「0 分」。
    // 上一行注释原本只写了形状，没有把类型钉进 schema，读出来是 unknown；用 $type
    // 与仓库其它形状已知的 JSON 列（sentences.words 等）保持一致。
    words: json("words").$type<EvaluateWordScore[]>(),
    comment: varchar("comment", { length: 500 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    // 本文件里**唯一**一处带 ON UPDATE 的列，别为了跟邻居对齐而"简化"掉它 ——
    // 它们**不是等价写法**：
    //   · `DEFAULT CURRENT_TIMESTAMP` 只在 INSERT 时填一次，之后 UPDATE 不动它；
    //   · 加上 `ON UPDATE CURRENT_TIMESTAMP` 后，每次 UPDATE 都会把它刷新成当前时间。
    // 这里必须要后者：一句话只有一行，重录走的是 upsert(UPDATE)，界面上的
    // 「3 天前」要显示**最近一次评分**的时间，而不是第一次录这句的时间。
    // 历史教训：notifications 表就是因为这个差别与生产库漂移了（见 db/README.md）。
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_pronunciation_user_sentence").on(t.userId, t.sentenceId),
    // 这里**故意没有** (user_id, updated_at) 索引：本次全部访问路径（upsert、
    // 取上一句评语、LEFT JOIN）都是两列等值，上面唯一键的最左前缀已覆盖；
    // 唯一用得上它的「按 updated_at 排序的历史列表」在设计里是非目标。
    // 详见 db/migrations/00033_pronunciation_scores.sql 文件头。
  ]
)

// ─── Strengthen Sessions ──────────────────────────────────────────────────────
export const strengthenSessions = mysqlTable("strengthen_sessions", {
  id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
  userId: varchar("user_id", { length: 36 }).notNull(),
  type: varchar("type", { length: 20 }),
  analysis: json("analysis"),
  content: json("content"),
  result: json("result"),
  createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
})

// ─── Writing Entries ──────────────────────────────────────────────────────────
export const writingEntries = mysqlTable("writing_entries", {
  id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
  userId: varchar("user_id", { length: 36 }).notNull(),
  topic: text("topic"),
  originalText: text("original_text"),
  aiReport: json("ai_report"),
  createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
})

// ─── Payment Orders ───────────────────────────────────────────────────────────
export const paymentOrders = mysqlTable(
  "payment_orders",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    plan: mysqlEnum("plan", ["monthly", "yearly", "partner", "quarterly"]).notNull(),
    amount: int("amount").notNull(),
    outTradeNo: varchar("out_trade_no", { length: 64 }).notNull().unique(),
    transactionId: varchar("transaction_id", { length: 64 }),
    codeUrl: text("code_url"),
    /**
     * 支付渠道细分：微信的 native/jsapi/h5，以及支付宝的 qr(当面付扫码)/wap(手机网站)/page(电脑网站)。
     *
     * 为什么不复用 `provider` 一列：微信内部还要区分「扫码/JSAPI/H5」，这些差异
     * 直接影响前端怎么把付款界面交出去（二维码 / 调起 / 跳转），合成一个值会让
     * 每个读取点都得再判断一次。
     *
     * `alipay_qr` 是 2026-11 收银台改版加的（见 db/migrations/00073）：
     * PC 端支付宝不再跳转，改成当面付预下单、本站自己画二维码。
     */
    paymentChannel: mysqlEnum("payment_channel", [
      "native",
      "jsapi",
      "h5",
      "alipay_qr",
      "alipay_wap",
      "alipay_page",
    ])
      .notNull()
      .default("native"),
    /** 支付服务商：wechat / alipay。回调路由按它分派，历史数据默认 wechat。 */
    provider: varchar("provider", { length: 16 }).notNull().default("wechat"),
    /** 支付宝返回的跳转地址（wap/page 都是 GET 网关 URL，前端 location.href 即可）。 */
    payUrl: text("pay_url"),
    h5Url: text("h5_url"),
    payerOpenid: varchar("payer_openid", { length: 100 }),
    status: mysqlEnum("status", ["pending", "paid", "expired", "cancelled"])
      .notNull()
      .default("pending"),
    paidAt: datetime("paid_at"),
    expiresAt: datetime("expires_at"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_payment_orders_user_id").on(t.userId),
    uniqueIndex("idx_payment_orders_out_trade_no").on(t.outTradeNo),
    index("idx_payment_orders_status").on(t.status),
    index("idx_payment_orders_status_paid_at").on(t.status, t.paidAt),
  ]
)

// ─── Subscriptions ────────────────────────────────────────────────────────────
export const subscriptions = mysqlTable(
  "subscriptions",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    plan: mysqlEnum("plan", ["monthly", "yearly", "partner", "quarterly"]).notNull(),
    status: mysqlEnum("status", ["active", "cancelled", "expired"])
      .notNull()
      .default("active"),
    paymentOrderId: varchar("payment_order_id", { length: 36 }),
    startsAt: datetime("starts_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    expiresAt: datetime("expires_at").notNull(),
    cancelledAt: datetime("cancelled_at"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_subscriptions_user_id").on(t.userId),
    index("idx_subscriptions_expires").on(t.expiresAt),
    index("idx_subscriptions_created_at").on(t.createdAt),
    // 仪表盘「活跃订阅」= COUNT(*) WHERE status='active'，钻取也按它筛
    index("idx_subscriptions_status").on(t.status),
    // 一笔支付订单最多开通一条订阅（activateSubscription 的事务 + for update
    // 只是把并发窗口收窄，这里才是兜底）。NULL（管理员手动赠送）不受约束。
    uniqueIndex("uq_subscriptions_payment_order").on(t.paymentOrderId),
  ]
)

// ─── Site Config ──────────────────────────────────────────────────────────────
export const siteConfig = mysqlTable("site_config", {
  key: varchar("key", { length: 100 }).primaryKey(),
  value: json("value").notNull(),
  updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
})

// ─── Analytics Events ─────────────────────────────────────────────────────────
export const analyticsEvents = mysqlTable(
  "analytics_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    eventType: varchar("event_type", { length: 100 }).notNull(),
    userId: varchar("user_id", { length: 36 }),
    properties: json("properties").default({}),
    pageUrl: text("page_url"),
    sessionId: varchar("session_id", { length: 64 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    // 匿名访客的长期身份（见 lib/visitor.ts）。session_id 存在 sessionStorage，
    // 关标签页即失效，数不出"人"；visitor_id 才能算匿名 UV 并把匿名流量与
    // 之后的注册串起来。历史数据与拦截器场景下为 NULL，报表用
    // COALESCE(visitor_id, session_id) 兜底降级。
    //
    // **位置必须在 created_at 之后**：00024 是用 ALTER TABLE ADD COLUMN 加的这一列，
    // MySQL 只能把它追加到末尾。schema.ts 若写成中间位置，`drizzle-kit push`
    // （e2e 测试库由它生成）会认为列序不一致而生成多余的调整 ——
    // 列序在这里没有语义，跟线上一致比"读起来顺眼"重要。
    visitorId: varchar("visitor_id", { length: 64 }),
  },
  (t) => [
    index("idx_ae_type_time").on(t.eventType, t.createdAt),
    index("idx_ae_user").on(t.userId),
    // 全局时间范围（不带 event_type）用不上上面的复合索引，单独补一个
    index("idx_ae_created_at").on(t.createdAt),
    // 独立访客数与"首访时间"都是按 visitor_id 分组，没它只能全表扫
    index("idx_ae_visitor").on(t.visitorId),
  ]
)

// ─── Sentence Knowledge Cache ─────────────────────────────────────────────────
/**
 * 课程孵化间（AI 创课坊）：会员自助建课的草稿 + 审核流。
 *
 * 与 `courses/lessons/sentences` 的关系是「草稿 → 正式」：本表只在审核通过后
 * 往正式表写一次（见 api/admin/studio/[id]/review）。为什么草稿不直接进正式表：
 *   ① 草稿质量不可控，混进主表后所有 `is_published=1` 的查询都不再安全；
 *   ② 驳回不该在正式表留垃圾；
 *   ③ 素材版权未确认前，库里就不该有它。
 *
 * `textHash` 是素材指纹，同一份素材二次提交可复用 `sentencesJson`（省整轮 LLM 调用）。
 * 迁移：db/migrations/00065_incubator_projects.sql。
 */
export const incubatorProjects = mysqlTable(
  "incubator_projects",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    ownerId: varchar("owner_id", { length: 36 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    sourceType: mysqlEnum("source_type", ["text", "file"]).notNull().default("text"),
    sourceName: varchar("source_name", { length: 255 }),
    /**
     * 建项目时声明的版权依据（设计稿 §9.1，2026-11）。
     *
     * `self` 自制 / `licensed` 已获授权 / `public-domain` 公版。
     * 与 `rightsClaimedAt` 成对存在：只记"选了哪种"而不记"什么时候选的"，
     * 事后追责时说不清是谁、在哪一刻认的账。迁移见 00066。
     */
    rightsBasis: mysqlEnum("rights_basis", ["self", "licensed", "public-domain"]),
    rightsClaimedAt: datetime("rights_claimed_at"),
    textHash: char("text_hash", { length: 64 }),
    rawText: mediumtext("raw_text"),
    sentencesJson: json("sentences_json").$type<StudioSentenceDraft[]>(),
    sentenceCount: int("sentence_count").notNull().default(0),
    /**
     * 课程封面（2026-11，用户要求「没有封面按默认封面处理」）。
     *
     * 存的是 `/uploads/covers/<sha256>.<ext>` 这种**内容寻址路径**，不存 base64 ——
     * 与后台课程封面同口径（见 api/admin/upload/image 里那段 base64 → 文件的改造注释）。
     * 为 NULL 表示用户没上传：落库时保持 NULL，首页课卡由 `resolveCourseCover`
     * 退回渐变色卡，所以"默认封面"不需要在这张表里占一行。
     */
    coverUrl: mediumtext("cover_url"),
    /**
     * 课时分组（2026-11，用户要求「默认 20 条拆分、可手动拖拽拆分」）。
     *
     * 只存**边界**：`[{ title, start }]`，课时 i 覆盖 `[start_i, start_{i+1})`。
     * 为什么不用"句 → 课时"映射：那样拖一句要同时改两个数组；边界模型下
     * 拖拽只是改一个整数，且天然不重叠、不缺句。详见 lib/studio-lessons 顶部。
     *
     * 缺省/为空时按 `STUDIO_DEFAULT_LESSON_SIZE`（20 句）默认切分。
     * 迁移：db/migrations/00072_incubator_cover_lessons.sql。
     */
    lessonsJson: json("lessons_json").$type<StudioLessonDraft[]>(),
    /**
     * `archived` = 已下架（2026-11，设计稿 §9.3）。
     *
     * 下架**不删行**：当初是谁、按什么版权依据过审的，必须留在库里可查。
     */
    status: mysqlEnum("status", ["draft", "review", "approved", "rejected", "failed", "archived"])
      .notNull()
      .default("draft"),
    cacheHit: tinyint("cache_hit").notNull().default(0),
    llmCalls: int("llm_calls").notNull().default(0),
    errorMsg: text("error_msg"),
    reviewNote: text("review_note"),
    reviewerId: varchar("reviewer_id", { length: 36 }),
    reviewedAt: datetime("reviewed_at"),
    courseId: varchar("course_id", { length: 36 }),
    /** 下架时间与原因（审计用；`status='archived'` 时才有值）。 */
    takenDownAt: datetime("taken_down_at"),
    takedownReason: varchar("takedown_reason", { length: 255 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    // `ON UPDATE CURRENT_TIMESTAMP` 在 drizzle 里用 $onUpdateFn 表达（onUpdateNow 是 PG 侧 API）
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .$onUpdateFn(() => new Date()),
  },
  (t) => [
    index("idx_incubator_owner").on(t.ownerId, t.createdAt),
    index("idx_incubator_status").on(t.status, t.createdAt),
    index("idx_incubator_hash").on(t.textHash),
  ],
)

/**
 * 孵化间的按步记账（2026-11，设计稿 §5/§6）。
 *
 * 每行 = 一次"步骤执行"。与 `incubatorProjects.llmCalls` 的分工：
 * 那一列是项目级的展示计数，本表是审计流水（哪一步、几次调用、多少 token、
 * 失败原因、重试了几次）。预算闸（超预算需人工确认）就是按本表求和算的。
 *
 * 迁移：db/migrations/00068_incubator_jobs.sql。
 */
export const incubatorJobs = mysqlTable(
  "incubator_jobs",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    projectId: varchar("project_id", { length: 36 }).notNull(),
    step: mysqlEnum("step", ["parse", "repair", "transcribe", "align", "publish"]).notNull(),
    status: mysqlEnum("status", ["running", "ok", "failed"]).notNull().default("running"),
    llmCalls: int("llm_calls").notNull().default(0),
    tokensIn: int("tokens_in").notNull().default(0),
    tokensOut: int("tokens_out").notNull().default(0),
    /** 提示词缓存命中的 token（DeepSeek 计价更低，单独记才看得出"缓存有没有起作用"）。 */
    cachedTokens: int("cached_tokens").notNull().default(0),
    error: varchar("error", { length: 500 }),
    startedAt: datetime("started_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    finishedAt: datetime("finished_at"),
  },
  (t) => [
    index("idx_job_project").on(t.projectId, t.startedAt),
    index("idx_job_step").on(t.step, t.startedAt),
    index("idx_job_status").on(t.projectId, t.status),
  ],
)

/** 草稿句的形状（与 lib/studio.ts 的 StudioSentence 一致，两处改要同步）。 */
export interface StudioSentenceDraft {
  english: string
  chinese: string
  difficulty: number
  words: Array<{ english: string; chinese: string; phonetic: string; pos: string }>
}

export const sentenceKnowledge = mysqlTable(
  "sentence_knowledge",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    sentenceHash: varchar("sentence_hash", { length: 64 }).notNull().unique(),
    sentenceText: text("sentence_text").notNull(),
    data: json("data").notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [uniqueIndex("idx_sentence_knowledge_hash").on(t.sentenceHash)]
)

// ─── TTS Cache ────────────────────────────────────────────────────────────────
export const ttsCache = mysqlTable(
  "tts_cache",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    cacheKey: varchar("cache_key", { length: 64 }).notNull().unique(),
    text: text("text").notNull(),
    voiceName: varchar("voice_name", { length: 50 }).notNull(),
    // MEDIUMTEXT（16MB）而非 TEXT：base64 会把音频放大 4/3，TEXT 的 65,535
    // 字节上限对应的原始音频只有约 48KB，稍长的句子就会写入失败
    // （ER_DATA_TOO_LONG 1406）。2026-10-24 事故详见 migrations/00055。
    audioData: mediumtext("audio_data").notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [uniqueIndex("idx_tts_cache_key").on(t.cacheKey)]
)

// ─── Partner Commissions ──────────────────────────────────────────────────────
export const partnerCommissions = mysqlTable(
  "partner_commissions",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    partnerId: varchar("partner_id", { length: 36 }).notNull(),
    orderId: varchar("order_id", { length: 36 }).notNull(),
    referredUserId: varchar("referred_user_id", { length: 36 }).notNull(),
    grossAmount: int("gross_amount").notNull(),
    commissionAmount: int("commission_amount").notNull(),
    rate: decimal("rate", { precision: 4, scale: 2 }).notNull(),
    commissionType: mysqlEnum("commission_type", ["first", "renewal"]).notNull(),
    // 2026-11 取消佣金冷静期：新行默认即可提现。`cooling` 仅保留给历史数据，
    // 迁移 00054 会把存量 cooling 行转成 available 并改掉列默认值。
    status: mysqlEnum("status", [
      "cooling",
      "available",
      "withdrawn",
      "clawed_back",
      "redeemed",
      /**
       * settled = 支付当场已通过支付宝分账打给合伙人。
       *
       * 与 `withdrawn` 区分开：withdrawn 是「走提现审核后由平台转账」，
       * settled 是「钱根本没进平台账户，支付宝直接拆走」。对账、退款、
       * 后台统计都要能区分这两条路径，所以不能复用同一个状态。
       */
      "settled",
    ])
      .notNull()
      .default("available"),
    availableAt: datetime("available_at").notNull(),
    /** 支付宝分账单号（alipay.trade.order.settle 的 out_request_no，幂等键）。 */
    settleNo: varchar("settle_no", { length: 64 }),
    settledAt: datetime("settled_at"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_pc_partner_id").on(t.partnerId),
    index("idx_pc_referred_user").on(t.referredUserId),
    index("idx_pc_status").on(t.status),
    uniqueIndex("idx_pc_order_id").on(t.orderId),
  ]
)

/**
 * 佣金兑换会员时长的流水（见 db/migrations/00051）。
 *
 * 为什么不复用 `withdrawal_requests`：那张表记的是"现金出款"，有 openid、
 * 微信批次号、失败原因这些只对转账有意义的字段；兑换是"不发钱、只加会员天数"，
 * 硬塞进去会让两套语义互相污染（比如后台按提现流水统计出款金额时把兑换也算进去）。
 *
 * `commission_ids` 记录本次消耗的佣金行，用于审计"这些天是哪几笔佣金换的"。
 */
export const partnerRedeems = mysqlTable(
  "partner_redeems",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    partnerId: varchar("partner_id", { length: 36 }).notNull(),
    /** 本次消耗的佣金总额（分） */
    amountFen: int("amount_fen").notNull(),
    /** 兑换到的会员天数 */
    days: int("days").notNull(),
    /** 本次消耗的佣金行 id JSON 数组 */
    commissionIds: text("commission_ids"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_pred_partner_id").on(t.partnerId)]
)

// ─── Invite Rewards (legacy: 仅生产库残留，当前代码无读写) ──────────────────────
// 这张表由早期 Supabase 迁移带过来，src/ 内已无任何引用。这里补上定义不是要启用它，
// 而是让 schema.ts 与生产库完全一致：否则 `drizzle-kit push` 会把它当成本地多出的表
// 并在 --force 下 DROP 掉。真要清理请单独评估，不要依赖 push 的默认行为。
export const inviteRewards = mysqlTable(
  "invite_rewards",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    inviterId: varchar("inviter_id", { length: 36 }).notNull(),
    inviteeId: varchar("invitee_id", { length: 36 }).notNull(),
    rewardType: mysqlEnum("reward_type", ["register", "activate", "first_purchase"]).notNull(),
    rewardDays: int("reward_days").notNull(),
    purchasePlan: mysqlEnum("purchase_plan", ["monthly", "yearly"]),
    createdAt: datetime("created_at").default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_ir_invitee_type").on(t.inviteeId, t.rewardType),
    index("idx_ir_inviter").on(t.inviterId),
  ]
)

// ─── Withdrawal Requests ──────────────────────────────────────────────────────
export const withdrawalRequests = mysqlTable(
  "withdrawal_requests",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    partnerId: varchar("partner_id", { length: 36 }).notNull(),
    amount: int("amount").notNull(),
    /** 出款渠道快照；旧数据默认按微信兼容处理。 */
    payoutProvider: mysqlEnum("payout_provider", ["wechat", "alipay"]).notNull().default("wechat"),
    payoutAccountSnapshot: varchar("payout_account_snapshot", { length: 191 }),
    payoutRealNameSnapshot: varchar("payout_real_name_snapshot", { length: 100 }),
    payoutBatchDate: varchar("payout_batch_date", { length: 10 }),
    payoutBatchId: varchar("payout_batch_id", { length: 36 }),
    scheduledAt: datetime("scheduled_at"),
    submittedAt: datetime("submitted_at"),
    wechatOpenid: varchar("wechat_openid", { length: 100 }),
    partnerTradeNo: varchar("partner_trade_no", { length: 64 }).unique(),
    /** 新版商家转账 API 的 out_bill_no（仅数字/字母，≤32）。 */
    outBillNo: varchar("out_bill_no", { length: 32 }).unique(),
    /** 微信转账单最新状态：WAIT_USER_CONFIRM / SUCCESS / ... */
    wxTransferState: varchar("wx_transfer_state", { length: 32 }),
    /** WAIT_USER_CONFIRM 创建应答中的 package_info，供微信内确认收款使用。 */
    wxPackageInfo: text("wx_package_info"),
    /** 通道流水号（微信 transfer_bill_no / 支付宝 pay_fund_order_id）；列名保留历史名 */
    wxTransferId: varchar("wx_transfer_id", { length: 64 }),
    status: mysqlEnum("status", ["pending", "processing", "completed", "failed"])
      .notNull()
      .default("pending"),
    failReason: text("fail_reason"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    completedAt: datetime("completed_at"),
    /**
     * 人工核对 / 资金处置审计列（见 db/migrations/00037、00045）。
     *
     * `processing` 是"转账结果未知"的状态，必须有人去微信商户平台核对。
     * 00037 的核对标记只记录"核对过、结论是什么"，不动 status；
     * 00045 起增加**资金处置动作**（POST /api/admin/withdrawals/[id]/dispose）：
     *   · confirm_paid   → status='completed'，completed_at/handled_* 全部落值；
     *   · confirm_unpaid → 精确回滚 claimed_commission_ids 占用的佣金行、
     *     撤销欠款抵扣，status='failed'，fail_reason 记处置依据。
     * status 只能经 dispose 接口在事务 + FOR UPDATE + 条件更新保护下流转，
     * 其它任何后台写路径仍然禁止改 status。
     */
    handledAt: datetime("handled_at"),
    handledNote: varchar("handled_note", { length: 255 }),
    handledBy: varchar("handled_by", { length: 36 }),
    claimedCommissionIds: text("claimed_commission_ids"),
  },
  (t) => [
    index("idx_wr_partner_id").on(t.partnerId),
    index("idx_wr_status").on(t.status),
    index("idx_wr_provider_batch_status").on(t.payoutProvider, t.payoutBatchDate, t.status),
    index("idx_wr_batch_id").on(t.payoutBatchId),
  ]
)

/** T+1 出款批次；每个上海业务日与渠道唯一。 */
export const payoutBatches = mysqlTable(
  "payout_batches",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    batchDate: varchar("batch_date", { length: 10 }).notNull(),
    provider: mysqlEnum("provider", ["wechat", "alipay"]).notNull(),
    status: mysqlEnum("status", ["open", "processing", "completed", "partial", "failed"]).notNull().default("open"),
    lockedAt: datetime("locked_at"),
    processedAt: datetime("processed_at"),
    totalCount: int("total_count").notNull().default(0),
    processedCount: int("processed_count").notNull().default(0),
    totalAmount: int("total_amount").notNull().default(0),
    failedAmount: int("failed_amount").notNull().default(0),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_payout_batch_date_provider").on(t.batchDate, t.provider),
    index("idx_payout_batches_status_date").on(t.status, t.batchDate),
  ],
)

/** 财务结算档案只记录会计核定结果，不修改提现金额、不触发转账或税务申报。 */
export const financeSettlementRecords = mysqlTable(
  "finance_settlement_records",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    withdrawalId: varchar("withdrawal_id", { length: 36 }).notNull().unique(),
    partnerId: varchar("partner_id", { length: 36 }).notNull(),
    recipientType: mysqlEnum("recipient_type", ["individual", "business"]).notNull(),
    period: varchar("period", { length: 7 }).notNull(),
    grossFen: int("gross_fen").notNull(),
    taxFen: int("tax_fen").notNull(),
    netFen: int("net_fen").notNull(),
    /** 只保存会计资料库引用，禁止写入完整身份证号或证件图片。 */
    evidenceRef: varchar("evidence_ref", { length: 191 }).notNull(),
    filingRef: varchar("filing_ref", { length: 191 }),
    status: mysqlEnum("status", ["draft", "reviewed", "filed"]).notNull().default("draft"),
    revision: int("revision").notNull().default(1),
    updatedBy: varchar("updated_by", { length: 36 }).notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_fsr_period").on(t.period), index("idx_fsr_partner").on(t.partnerId)]
)

export const partnerAgreementAcceptances = mysqlTable(
  "partner_agreement_acceptances",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    version: varchar("version", { length: 32 }).notNull(),
    contentHash: varchar("content_hash", { length: 128 }).notNull(),
    acceptedAt: datetime("accepted_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    orderId: varchar("order_id", { length: 36 }),
  },
  (t) => [
    uniqueIndex("uk_paa_user_version").on(t.userId, t.version),
    index("idx_paa_user").on(t.userId),
  ],
)

/**
 * 提现单 → 转账单的 1:N 子表（见 db/migrations/00056）。
 *
 * 一次提现可拆成多张转账单，各子单拥有唯一商户单号。
 * 聚合语义留在父表 withdrawal_requests.status：全部 SUCCESS 才 completed；
 * 任一 FAIL/CANCELLED 保持 processing 等人工处置，未知结果绝不自动回滚。
 * 转账额度以商户平台确认值及现有配置为准，本次不修改额度逻辑。
 */
export const withdrawalTransfers = mysqlTable(
  "withdrawal_transfers",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    withdrawalId: varchar("withdrawal_id", { length: 36 }).notNull(),
    /**
     * 这笔子单走哪个通道（00077）。对账时按**子单**决定查哪个接口 ——
     * 父单后来被人工改过 provider，也不会把微信单拿去支付宝查。
     */
    provider: mysqlEnum("provider", ["wechat", "alipay"]).notNull().default("wechat"),
    /** 同一笔提现内的第几笔（1 起），保证重放时顺序稳定 */
    seq: int("seq").notNull(),
    /** 商户单号（≤32，仅数字/字母）；微信与支付宝共用，作为幂等键 */
    outBillNo: varchar("out_bill_no", { length: 32 }).notNull(),
    amount: int("amount").notNull(),
    /** ACCEPTED / PROCESSING / TRANSFERING / SUCCESS / FAIL / CANCELLED */
    state: varchar("state", { length: 32 }),
    /** 通道流水号（微信 transfer_bill_no / 支付宝 pay_fund_order_id）；列名保留历史名 */
    wxTransferId: varchar("wx_transfer_id", { length: 64 }),
    failReason: text("fail_reason"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_wt_out_bill_no").on(t.outBillNo),
    uniqueIndex("uk_wt_withdrawal_seq").on(t.withdrawalId, t.seq),
    index("idx_wt_withdrawal").on(t.withdrawalId),
  ]
)

/**
 * 免确认收款授权（见 db/migrations/00056）。
 *
 * 为什么需要：拆单之后若仍是「用户确认收款」模式，一笔 ¥344.5 要用户点 2 次确认，
 * 且任一笔 24 小时未确认就关单退资金。授权一次（长期有效）之后所有转账静默到账 ——
 * 这才是「用户只操作一次」能成立的前提。
 *
 * ⚠️ 授权**按 transfer_scene_id 绑定**：在 1000（现金营销）上拿到的授权，切到
 * 1005（佣金报酬）后全部作废。所以这里落 sceneId，发起转账前必须校验它与当前
 * 场景一致，不一致就当没授权。
 */
export const partnerTransferAuthorizations = mysqlTable(
  "partner_transfer_authorizations",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    partnerId: varchar("partner_id", { length: 36 }).notNull(),
    openid: varchar("openid", { length: 100 }).notNull(),
    /** 商户侧授权单号（≤32，数字/字母，系统内唯一） */
    outAuthorizationNo: varchar("out_authorization_no", { length: 32 }).notNull(),
    /** 微信侧授权单号，授权成功后才有；发起转账时与 outAuthorizationNo 二选一 */
    authorizationId: varchar("authorization_id", { length: 32 }),
    /** WAIT_USER_CONFIRM / TAKING_EFFECT / CLOSED */
    state: varchar("state", { length: 32 }).notNull(),
    /** 授权绑定的转账场景，与当前场景不一致则不可用于转账 */
    sceneId: varchar("scene_id", { length: 36 }).notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_pta_out_authorization_no").on(t.outAuthorizationNo),
    index("idx_pta_partner_state").on(t.partnerId, t.state),
  ]
)

/**
 * 退款流水（见 db/migrations/00040）。
 *
 * 为什么不给 payment_orders.status 加 'refunded'：订单状态是生命周期
 * （pending/paid/expired/cancelled），而退款是**可审计的资金动作**，要记
 * 退款单号、微信退款单号、操作人、原因、退款时的状态。单独一张表才回答得了
 * "谁在什么时候因为什么退了多少"。
 */
export const paymentRefunds = mysqlTable(
  "payment_refunds",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    orderId: varchar("order_id", { length: 36 }).notNull(),
    subscriptionId: varchar("subscription_id", { length: 36 }),
    userId: varchar("user_id", { length: 36 }).notNull(),
    outRefundNo: varchar("out_refund_no", { length: 64 }).notNull(),
    wxRefundId: varchar("wx_refund_id", { length: 64 }),
    /** 退款金额（分）。当前只做全额 = 订单金额 */
    amount: int("amount").notNull(),
    status: mysqlEnum("status", ["processing", "success", "failed"])
      .notNull()
      .default("processing"),
    reason: varchar("reason", { length: 255 }),
    /** 后台操作人（管理员会话 id） */
    operatorId: varchar("operator_id", { length: 36 }),
    error: varchar("error", { length: 500 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    // MySQL 侧用 ON UPDATE CURRENT_TIMESTAMP（见迁移文件），这里只声明列
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    // 幂等：同一笔订单只允许发起一次退款
    uniqueIndex("uniq_pr_order").on(t.orderId),
    uniqueIndex("uniq_pr_out_refund_no").on(t.outRefundNo),
    index("idx_pr_status").on(t.status),
    index("idx_pr_user").on(t.userId),
  ]
)

/**
 * 退款回扣产生的欠款（见 db/migrations/00038）。
 *
 * 佣金已经被提现、之后又发生退款时，钱已经打出去了，不能像 cooling/available
 * 那样直接抹掉。这里记一条欠款，下次提现时先从可提现余额里抵扣。
 * 协议里承诺的「从可提现余额中扣除」就是这张表。
 */
export const partnerDebts = mysqlTable(
  "partner_debts",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    partnerId: varchar("partner_id", { length: 36 }).notNull(),
    orderId: varchar("order_id", { length: 36 }).notNull(),
    /** 欠款金额（分，正数） */
    amount: int("amount").notNull(),
    reason: varchar("reason", { length: 255 }),
    /** 抵扣完成的时刻；NULL = 尚未抵扣 */
    settledAt: datetime("settled_at"),
    /** 抵扣它的那次提现（withdrawal_requests.id），用于对账 */
    settledWithdrawalId: varchar("settled_withdrawal_id", { length: 36 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    // 幂等：同一订单重复退款不会记两次欠款
    uniqueIndex("uniq_pd_order").on(t.orderId, t.partnerId),
    index("idx_pd_partner").on(t.partnerId),
    index("idx_pd_settled").on(t.settledAt),
  ]
)

// ─── Partner Risk Flags ───────────────────────────────────────────────────────
export const partnerRiskFlags = mysqlTable(
  "partner_risk_flags",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    // `self_referral`：邀请人与被邀请人是同一个人的两个账号（见 lib/referral-guard）
    flagType: mysqlEnum("flag_type", [
      "duplicate_ip",
      "abnormal_frequency",
      "manual",
      "self_referral",
    ]).notNull(),
    detail: text("detail"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_prf_user_id").on(t.userId)]
)

/**
 * 站内通知（收件箱），见 db/migrations/00039。
 *
 * 与 `notifications`（外发投递日志）刻意分开：那张表服务于"发没发出去/要不要重试"，
 * 这张服务于"用户打开 App 能看到什么 / 哪条已读"。合并会让两套状态互相污染。
 */
export const userNotices = mysqlTable(
  "user_notices",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    /** invite_registered / commission_earned / withdraw_paid / ... 见 lib/notices.ts */
    kind: varchar("kind", { length: 40 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    body: varchar("body", { length: 500 }).notNull(),
    /** 站内跳转（如 /home/partner）；null 表示纯文本通知 */
    link: varchar("link", { length: 200 }),
    readAt: datetime("read_at"),
    /** 是否额外发了短信（只给钱相关的通知发，见 lib/notices.ts 的策略） */
    smsStatus: mysqlEnum("sms_status", ["none", "sent", "skipped", "failed"])
      .notNull()
      .default("none"),
    smsError: varchar("sms_error", { length: 300 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_un_user_read").on(t.userId, t.readAt),
    index("idx_un_created").on(t.createdAt),
    index("idx_un_sms").on(t.userId, t.smsStatus, t.createdAt),
  ]
)

// ─── Diamond Logs ─────────────────────────────────────────────────────────────
export const diamondLogs = mysqlTable(
  "diamond_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    amount: int("amount").notNull(),
    durationSeconds: int("duration_seconds"),
    /**
     * 来源类型。
     *
     * `member_grant` 是 2026-09-29 新增的：**会员每日赠送的钻石**。
     * `evaluate` / `analyze` 是 2026-10 新增的：**AI 超额扣钻** —— 跟读评分 / AI 讲解
     * 超出每日免费额度后按 AI_OVERAGE_DIAMOND_COST 扣钻（迁移 00042；记账法与
     * `chat` 一致：负数扣费、正数退款，见 src/lib/diamond-ledger.ts）。
     *
     * `writeoff` 是 2026-10 新增的：**注销冲销**（迁移 00043）—— 自助注销清零
     * users.diamonds 时补一条 amount = -余额 的冲销流水，让「流水合计 = 余额」
     * 恒可对账（此前注销只清零不写流水，已注销账号的账本合计永远对不上）。
     *
     * 其余值（sentence / lesson_complete / course_complete / share_invite）是历史遗留 ——
     * 练习奖励已改为发**金币**（见 coin_logs），这些值不再写入，但**保留在 enum 里**：
     * 存量行还在，删值会让老流水无法解释（枚举少一个值，历史记录就变成非法数据）。
     */
    type: mysqlEnum("type", [
      "sentence",
      "lesson_complete",
      "course_complete",
      "share_invite",
      "chat",
      "member_grant",
      "evaluate",
      "analyze",
      "writeoff",
    ]).notNull(),
    refId: varchar("ref_id", { length: 36 }),
    streak: int("streak").notNull().default(0),
    /**
     * 每日赠送的幂等键，**仅 member_grant 有值**（上海日历日 "YYYY-MM-DD"）。
     *
     * 「一天只发一次」由 `uk_diamond_grant_day` 这个**唯一索引**兜住，而不是靠
     * 代码先查后写 —— 并发下先查后写会发两份。MySQL 唯一索引允许多个 NULL，
     * 所以其余类型的行（grant_day 为 NULL）不受影响。
     *
     * 这与 task_logs.share_day 是同一套手法（见 db/migrations/00025）。
     */
    grantDay: varchar("grant_day", { length: 10 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_diamond_logs_user_id").on(t.userId),
    index("idx_diamond_logs_user_created").on(t.userId, t.createdAt),
    // 会员每日赠钻的幂等键：只对 member_grant 生效（其余行 grant_day 为 NULL）
    uniqueIndex("uk_diamond_grant_day").on(t.userId, t.grantDay),
  ]
)

// ─── Coin Logs（免费货币：金币） ───────────────────────────────────────────────
/**
 * 金币流水。
 *
 * 与 `diamond_logs` 的分工是刻意的，也是整个双货币设计的关键：
 *
 *   钻石 —— 对应真金白银的外部调用（AI 助手 / 语音评测），必须严格限量；
 *   金币 —— 只对应站内的会员天数与道具，**不产生任何现金成本**，所以可以敞开发。
 *
 * `amount` 用正负表示收支：正 = 获得，负 = 消耗；`type` 区分具体来源/用途。
 *
 * 兑换会员天数有**每月上限**（lib/coins.ts 的 `MAX_MEMBER_DAYS_PER_MONTH`），
 * 判定在服务端按「该用户当月 `type='redeem_membership'` 的条数」完成 ——
 * 所以这里对 (user_id, date) 建了索引。**这个上限必须服务端强制**：
 * 前端拦等于没拦，而金币是准现金（1000 金币 ≈ 1 天会员 ≈ ¥0.97）。
 *
 * 幂等：赠币动作各自有天然幂等键（打卡靠 check_ins 的 uk_user_date、
 * 练习/课时/课程靠 ref_id、赠钻靠 uk_diamond_grant_day），
 * 所以这张表不需要再加唯一索引 —— 加错了反而会误伤「同一课重复练」这类正常行为。
 */
export const coinLogs = mysqlTable(
  "coin_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    amount: int("amount").notNull(),
    type: mysqlEnum("type", [
      "check_in",
      "sentence",
      "lesson_complete",
      "course_complete",
      "share_invite",
      "redeem_membership",
      "redeem_item",
    ]).notNull(),
    /** 关联对象（句子/课时/课程 id），用于排查「这笔金币是哪来的」。 */
    refId: varchar("ref_id", { length: 36 }),
    /**
     * 本次练习耗时（秒），仅 sentence 有意义；服务端裁剪到 24 小时以内。
     *
     * 为什么放在这里而不是 practice_records：练习时长**只在领奖请求里上报**
     * （客户端在句子完成时把 durationSeconds 一起发过来，见
     * `DictationPractice.tsx:1412` 与 `:1753` 的
     * `Math.max(1, Math.round((Date.now() - sentenceStartRef.current) / 1000))`），
     * practice_records 根本没有这一列。此前它记在 diamond_logs 上，双货币拆分后
     * 练习奖励改发金币，所以跟着搬到这里 —— 否则首页热力图的学习时长会变成 0。
     * （e2e 的 factories.ts 里专门有一条注释提醒过这件事。）
     */
    durationSeconds: int("duration_seconds"),
    /** 打卡时的连续天数快照；仅 check_in 有意义。用来解释「这笔为什么是 12 而不是 10」。 */
    streak: int("streak").notNull().default(0),
    /** 上海日历日 "YYYY-MM-DD"。每日统计与「每月兑换上限」的计数都基于它。 */
    date: varchar("date", { length: 10 }).notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_coin_logs_user_id").on(t.userId),
    index("idx_coin_logs_user_created").on(t.userId, t.createdAt),
    // 每月兑换上限的计数：(user_id, date) + type 过滤
    index("idx_coin_logs_user_date").on(t.userId, t.date),
  ]
)

// ─── Notifications (主动触达 / 生命周期消息) ─────────────────────────────────
/**
 * 主动触达的发送记录。设计见 docs/business-model.md §11，结构见
 * db/migrations/00032_lifecycle_notifications.sql。
 *
 * 这张表同时承担三件事，**不是**单纯的日志：
 *
 *  1. **幂等**：`uk_notification (user_id, scenario, channel)` 保证
 *     「同一用户 + 同一场景 + 同一渠道只发一次」，由数据库约束而不是代码判空。
 *     发送前先 INSERT 占位，靠 affectedRows 判定是否抢到了这次机会 ——
 *     与 `lib/trial.ts` 的 trial_claimed_at 同一个模式。
 *  2. **频次上限**：「每人每周最多 2 条」要按 (user_id, created_at) 统计，
 *     所以有 idx_notifications_user_created。
 *  3. **失败重试**：status='failed' + attempts 上限，扫描路由据此补发。
 *
 * `scenario` 用 varchar 而不是 enum：§11.3 的场景矩阵有十几条且会不断增加，
 * 每加一条都 ALTER enum 不划算。取值清单的唯一事实源在
 * src/lib/lifecycle-scenarios.ts（由单测保证代码与数据一致）。
 */
export const notifications = mysqlTable(
  "notifications",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    /** 场景键，见 lib/lifecycle-scenarios.ts 的 LIFECYCLE_SCENARIOS */
    scenario: varchar("scenario", { length: 50 }).notNull(),
    /** 渠道。三者的能力与限制（成本、时效窗口、内容限制）见 §11.2 */
    channel: mysqlEnum("channel", ["template", "customer_service", "sms"]).notNull(),
    /**
     * pending：已占位、尚未发送（先占位再发送，防并发重复）
     * sent：发送成功
     * failed：发送失败，可被重试扫描拾起（attempts 有上限）
     * skipped：因**预期内**原因跳过（模板未配置、未关注公众号、退订），不算失败、不重试
     */
    status: mysqlEnum("status", ["pending", "sent", "failed", "skipped"])
      .notNull()
      .default("pending"),
    title: varchar("title", { length: 200 }),
    body: text("body"),
    /** 失败原因，截断到 500，避免冗余堆栈把表撑大 */
    error: varchar("error", { length: 500 }),
    attempts: int("attempts").notNull().default(0),
    /**
     * 周期标识 —— 唯一键的第三列，**不能省**。
     *
     * 取值随场景语义而定：到期类 = 到期日（"2026-09-30"）；每日类（连胜提醒）=
     * 当日日期；一次性类（领体验后未练习）= 空串。
     *
     * ⚠️ §11.5 ③ 原设计的键是 `(user_id, scenario, channel)`，有两处需要修正：
     *
     * ① **channel 不该在键里**：它是"送达方式"而不是"这条消息的身份"。
     *    放进键会允许同一场景在同一周期内发三条（模板/客服/短信各一条），
     *    恰好制造出我们要避免的骚扰。渠道降级应当是**更新同一行**。
     * ② **必须多加一个周期维度**：否则年卡用户收到一次「到期前 7 天」并续费后，
     *    明年的同一组合会被唯一键**永久挡住**，他再也收不到续费提醒 —— 且静默无日志。
     *
     * 最终的键：`(user_id, scenario, period_key)`。
     */
    periodKey: varchar("period_key", { length: 50 }).notNull().default(""),
    sentAt: datetime("sent_at"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    // ★ 幂等的全部安全性所在（三列：不含 channel），见上面 periodKey 的说明
    uniqueIndex("uk_notification").on(t.userId, t.scenario, t.periodKey),
    // 频次统计：「该用户最近 N 天发了几条」
    index("idx_notifications_user_created").on(t.userId, t.createdAt),
    // 失败重试扫描：status='failed' 且 attempts 未超上限
    index("idx_notifications_status").on(t.status, t.createdAt),
  ]
)

// ─── Check-ins (daily sign-in streaks) ───────────────────────────────────────
export const checkIns = mysqlTable(
  "check_ins",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    date: varchar("date", { length: 10 }).notNull(), // "YYYY-MM-DD"
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_check_ins_user_id").on(t.userId),
    uniqueIndex("idx_check_ins_user_date").on(t.userId, t.date),
  ]
)

// ─── User Course Progress ─────────────────────────────────────────────────────
export const userCourseProgress = mysqlTable(
  "user_course_progress",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    courseId: varchar("course_id", { length: 36 }).notNull(),
    lastStudiedAt: datetime("last_studied_at").notNull(),
    sentenceCount: int("sentence_count").notNull().default(0),
  },
  (t) => [
    uniqueIndex("uk_user_course").on(t.userId, t.courseId),
    index("idx_ucp_user").on(t.userId),
  ]
)

// ─── Practice Sessions (每课的「继续上次」恢复槽位) ───────────────────────────
export const practiceSessions = mysqlTable(
  "practice_sessions",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    courseId: varchar("course_id", { length: 36 }).notNull(),
    lessonId: varchar("lesson_id", { length: 36 }).notNull(),
    // currentIndex 是「下一句要练的下标（0 基）」，刻意不是「已练句数」：
    // user_course_progress.sentence_count 存的是 GREATEST(...) 单调递增的历史累计句数，
    // 两个数含义不同；拿已练句数当恢复下标，一旦题目数变动就会指到越界位置，
    // 前端读不到句子，表现为「点继续练习白屏」。
    currentIndex: int("current_index").notNull().default(0),
    // 练习模式：dictation（听写/键盘打字）| puzzle（拼图）| learning（学习）| speaking（口语）| fingering（指法）。
    //
 // 五种练习模式各有各的进度，恢复槽位必须是「每课时每模式一行」。
    // 若沿用旧的 (user_id, lesson_id) 唯一键，切模式会覆盖彼此的恢复位置。
    //
    // 默认 'dictation'：本列引入之前只有键盘打字一种练习方式，
    // 存量行归入听写模式即与旧行为一致，不丢进度。
    mode: varchar("mode", { length: 16 }).notNull().default("dictation"),
    state: varchar("state", { length: 16 }).notNull().default("active"),
    // 只统计本次会话，用于结算页展示；跨会话的累计值走 user_course_progress。
    sentenceCount: int("sentence_count").notNull().default(0),
    mistakeCount: int("mistake_count").notNull().default(0),
    elapsedSeconds: int("elapsed_seconds").notNull().default(0),
    /**
     * 该 (user, lesson, mode) **练完了几轮** —— 「已练 N 次」的唯一数据源。
     *
     * 为什么必须是独立计数列：唯一的恢复槽位是就地 upsert，`current_index` 每轮
     * 都被重置、`completed_at` 在下一轮 active 时被清空，行本身完全不留「练过
     * 几遍」的痕迹（历史口径见 api/courses/[id]/detail 里废弃的 practiceCount）。
     *
     * 口径（产品拍板）：**练到完成页算 1 次**，半途退出不计。写入时用
     * `completed_at IS NULL` 当闸门，因此同一轮重复上报（网络重放、客户端
     * 连发两次完成）不会重复 +1；见 api/practice/sessions 的 POST。
     */
    completedRounds: int("completed_rounds").notNull().default(0),
    /** 第一次练完这一课的时间；从未练完则为 NULL（与 completedAt 的「最近一次」区分）。 */
    firstCompletedAt: datetime("first_completed_at"),
    /**
     * 最近一次计入完成轮次的「本轮凭证」（客户端每次进练习页生成一个 uuid）。
     *
     * 为什么不能只靠 `completedAt IS NULL` 当幂等闸门：**单句课节**重练时，
     * 客户端唯一一次上报就是 completed，上一轮留下的 completed_at 还非空，
     * 闸门会把整轮吞掉。凭证相同 = 同一轮（重放不重复计数），不同 = 新一轮。
     * 与 practice_records.attempt_id 是同一套思路。
     */
    lastRoundId: varchar("last_round_id", { length: 36 }),
    startedAt: datetime("started_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    completedAt: datetime("completed_at"),
  },
  (t) => [
    // 每个 (user, lesson, mode) 只保留一个恢复槽位：重练同一课的同一模式要复用同一行
    // 而不是不断累积。若允许多行，GET 时无法判定「上次」是哪一行，恢复位置会随查询计划漂移。
    //
    // 加 mode 的理由：四种模式（听写/拼图/学习/口语）各有各的进度。只按 (user, lesson)
    // 建唯一键时，切模式会覆盖彼此的恢复位置 —— 「练到第 30 句听写，切口语再回来变成第 0 句」。
    uniqueIndex("uk_practice_session").on(t.userId, t.lessonId, t.mode),
    index("idx_practice_session_user").on(t.userId, t.updatedAt),
  ]
)

// ─── Free Time Usage (daily practice seconds for non-members) ────────────────
/**
 * 免费档的每日练习时长记账（数值口径见 lib/free-time，服务端记账见 free-time-server）。
 *
 * 一个 (user, 上海日历日) 一行、只增不改 used 之外的字段：
 *   - 客户端只报「心跳」，服务端用 now - last_beat_at 自量间隔入账，
 *     不信任客户端传的秒数（上限 FREE_TIME_MAX_BEAT_GAP_SECONDS 秒）；
 *   - date 用上海日历日（与打卡/金币统计同口径），跨 0 点天然换行 → 逐日重置；
 *   - 唯一键防并发首拍插重行；会员不写这张表（免费为 null 即「不限」）。
 */
export const freeTimeUsage = mysqlTable(
  "free_time_usage",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    /** 上海日历日 "YYYY-MM-DD"，次日 0 点自动重置 */
    date: varchar("date", { length: 10 }).notNull(),
    /** 当日累计练习秒数（服务端按心跳间隔入账） */
    usedSeconds: int("used_seconds").notNull().default(0),
    /** 最近一次心跳时刻，记账间隔 = now - last_beat_at */
    lastBeatAt: datetime("last_beat_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    // 一个用户一天一行：首拍并发插入靠唯一键兜底，读到重行时重试一次
    uniqueIndex("uk_free_time_user_date").on(t.userId, t.date),
  ]
)

// ─── Word Dictionary Cache (shared across all users) ─────────────────────────
export const wordDictionaryCache = mysqlTable(
  "word_dictionary_cache",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    word: varchar("word", { length: 128 }).notNull(),
    phonetic: varchar("phonetic", { length: 64 }),
    phoneticUk: varchar("phonetic_uk", { length: 64 }),
    translations: json("translations").$type<string[]>().notNull(),
    pos: json("pos").$type<{ pos: string; meaning: string }[]>(),
    synonyms: json("synonyms").$type<string[]>(),
    examples: json("examples").$type<{ en: string; zh: string }[]>(),
    webTranslations: json("web_translations").$type<{ key: string; value: string[] }[]>(),
    raw: json("raw"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [uniqueIndex("uniq_word").on(t.word)]
)

// ─── Word Detail Cache (AI 逐词详解，全站共享) ────────────────────────────────
//
// 与 word_dictionary_cache 的分工：那张表存**词典原文**（Wiktionary / 有道 /
// ECDICT 的客观事实，随时可能回源刷新），这张表存**AI 生成的教学化详解** ——
// 13 段：发音讲解、词性释义、分级例句、搭配、短语、同反义词辨析、词族、易混词、
// 学习提示、快速复习。分开建表的两个理由：
//   · AI 内容一次生成要花一次 LLM 调用，不能被「词典缓存顺手续写」连带作废；
//   · 要能按 prompt_version 一眼查出「哪些还是旧版」，混在词典行里做不到。
//
// 写入前一定过 lib/word-details.ts 的校验（parseWordDetails）：模型偶尔会把
// 某一项写成字符串或漏字段，没校验就会把坏形状写进 JSON 列，之后每次读都要
// 在 UI 里做防御 —— 这里挡住一次，读取端就永远拿到干净的 13 段。
export const wordDetailCache = mysqlTable(
  "word_detail_cache",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    word: varchar("word", { length: 128 }).notNull(),
    /** 13 段详解正文；形状见 lib/word-details.ts 的 WordDetails */
    details: json("details").notNull(),
    /** 生成这份内容的 prompt 版本 —— 改 prompt 后按版本查旧内容重跑，不靠时间猜 */
    promptVersion: varchar("prompt_version", { length: 32 }).notNull(),
    /**
     * 输入事实的指纹：sha256(promptVersion + word + 词典摘要)。
     * 词典那侧拿到更全的释义时指纹会变，据此判断「该重生成」而不是「有过就算」。
     */
    sourceHash: varchar("source_hash", { length: 64 }).notNull(),
    /** ready（可用）/ failed（上次生成失败，允许下次重试） */
    status: varchar("status", { length: 16 }).notNull().default("ready"),
    /** status = failed 时的错误摘要（截断到 512 字符），排障用 */
    error: varchar("error", { length: 512 }),
    model: varchar("model", { length: 64 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uniq_word_detail").on(t.word),
    // 批量重跑要按版本筛（`WHERE prompt_version <> 'word-detail-v2'`）
    index("idx_word_detail_prompt").on(t.promptVersion),
    // 排障：找出所有失败行
    index("idx_word_detail_status").on(t.status),
  ]
)

// ─── Wordbook Items (per-user collection) ────────────────────────────────────
export const wordbookItems = mysqlTable(
  "wordbook_items",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    word: varchar("word", { length: 128 }).notNull(),
    sourceSentenceId: varchar("source_sentence_id", { length: 36 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uniq_user_word").on(t.userId, t.word),
    index("idx_wordbook_user").on(t.userId),
  ]
)

// ─── Study Plans (学习计划第一期：单词学习计划) ──────────────────────────────
//
// 设计与调度口径见 db/migrations/00034_study_plans.sql 文件头。要点：
//   · 第一期一个用户只有一份计划（UNIQUE(user_id)），删除是硬删（连词进度一起删）；
//   · 词进度只在**首次作答**时入库，没学过的词不占行 —— 单元「词总数」随时从
//     sentences.words 现算，不另存会漂移的词表快照；
//   · SRS 列与 review_queue 同形（SM-2 lite），但生命周期不同：句子由判错自动
//     入队，词由计划显式管理，所以不合表。

export const studyPlans = mysqlTable(
  "study_plans",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    courseId: varchar("course_id", { length: 36 }).notNull(),
    status: mysqlEnum("status", ["active", "archived"]).notNull().default("active"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    // ON UPDATE 必须留着：计划概览的「最近学习」用的是最近一次作答时间，
    // 与 pronunciation_scores.updated_at 同一套理由（见 schema.ts:446 的注释）。
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_study_plan_user").on(t.userId),
    index("idx_study_plan_course").on(t.courseId),
  ]
)

export const studyPlanWords = mysqlTable(
  "study_plan_words",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    planId: varchar("plan_id", { length: 36 }).notNull(),
    word: varchar("word", { length: 128 }).notNull(),
    // 归属单元 = 首次作答时所在的课时；复习模式跨单元作答不改归属。
    lessonId: varchar("lesson_id", { length: 36 }).notNull(),
    reviewCount: int("review_count").notNull().default(0),
    consecutiveOk: int("consecutive_ok").notNull().default(0),
    // 0 = 未形成间隔（新答对一轮是 1 天）；与 review_queue 的「默认 1」语义不同。
    intervalDays: int("interval_days").notNull().default(0),
    easeFactor: decimal("ease_factor", { precision: 4, scale: 2 }).notNull().default("2.50"),
    nextReviewAt: datetime("next_review_at"),
    correctCount: int("correct_count").notNull().default(0),
    wrongCount: int("wrong_count").notNull().default(0),
    lastAnsweredAt: datetime("last_answered_at"),
    status: mysqlEnum("status", ["learning", "mastered"]).notNull().default("learning"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_study_plan_word").on(t.planId, t.word),
    index("idx_study_plan_words_due").on(t.planId, t.nextReviewAt),
    index("idx_study_plan_words_lesson").on(t.planId, t.lessonId),
  ]
)

// ─── Study Plan Answers (学习记录逐次作答流水，迁移 00046) ────────────────────
//
// 为什么单独建流水表：计划详情的「学习记录」Tab 要逐次历史（哪个词、对错、
// 哪种模式、什么时间），study_plan_words 只存累计数（correctCount/wrongCount），
// 且 (plan_id, word) 唯一语义决定一词一行——每次作答只能 UPDATE 同一行，
// 历史无处可放。本表 append-only：一次作答 INSERT 一行、从不 UPDATE，
// 与 practice_records（句子维度流水）同族。
//
// 为什么带 user_id 冗余：plan_id 经 study_plans（UNIQUE user_id）也能定位用户，
// 但按用户清理/统计（注销、封禁删全部作答）每次都要 join；冗余一列换来
// idx_study_plan_answers_user_time 直接按「用户 × 时间」查询，与 practice_records
// 的 (user_id, created_at) 是同一笔取舍。
export const studyPlanAnswers = mysqlTable(
  "study_plan_answers",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    planId: varchar("plan_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    word: varchar("word", { length: 128 }).notNull(),
    // 作答所属练习语境：unit/review 是一期既有两模式，wrong/free 是批次 C 新增
    // 的错词强化/自由练习（自由练习也推进 SRS，见规格批次 C 口径）。
    mode: mysqlEnum("mode", ["unit", "review", "wrong", "free"]).notNull().default("unit"),
    // 0 = 答错、1 = 答对（TINYINT，与迁移文件 00046 同列型）。
    isCorrect: tinyint("is_correct").notNull().default(0),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_study_plan_answers_time").on(t.planId, t.createdAt),
    index("idx_study_plan_answers_user_time").on(t.userId, t.createdAt),
  ]
)

export type StudyPlan = typeof studyPlans.$inferSelect
export type StudyPlanWord = typeof studyPlanWords.$inferSelect
export type StudyPlanAnswer = typeof studyPlanAnswers.$inferSelect

// ─── Course AI Meta (课程详情 AI 元数据) ─────────────────────────────────────
//
// 任务④：课程简介 + 课节语法点/句子复杂度，DeepSeek 生成、DB 缓存（迁移 00035）。
// 课程简介无用户维度：一课一行（PK=course_id），全站共享；课节分析一课节一行
// （PK=lesson_id），首次展开时生成，之后命中缓存。与派生数据（lib/lesson-insight.ts
// 每次从 sentences JSON 现算的词汇/短语）分工：派生快而浅不入库；AI 分析慢而
// 花 token，必须落库，否则每次展开课节都重算一次。
export const courseAiMeta = mysqlTable("course_ai_meta", {
  courseId: varchar("course_id", { length: 36 }).primaryKey(),
  // AI 导学简介（中文 200-350 字），前端按换行拆段渲染
  intro: mediumtext("intro").notNull(),
  // 记录生成模型（如 deepseek-flash），便于审计与将来换模型后定向重生成
  model: varchar("model", { length: 64 }).notNull(),
  createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: datetime("updated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`),
})

// grammar/complexity 可空：LLM 输出逐块校验（lib/course-ai），合法块照存、
// 非法块置 NULL，前端渲染「暂未生成」占位（m20696 决议：不造假数据）。
export const lessonAiInsights = mysqlTable("lesson_ai_insights", {
  lessonId: varchar("lesson_id", { length: 36 }).primaryKey(),
  grammar: json("grammar").$type<GrammarPoint[]>(),
  complexity: json("complexity").$type<LessonComplexity>(),
  model: varchar("model", { length: 64 }).notNull(),
  createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: datetime("updated_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`),
})

export type CourseAiMeta = typeof courseAiMeta.$inferSelect
export type LessonAiInsight = typeof lessonAiInsights.$inferSelect

// ─── Sentence Favorites (收藏句子) ───────────────────────────────────────────
//
// 收藏的是**句子**而不是单词 —— 单词收藏走 `wordbook_items`，两者互相独立。
//
// **一个练习项一行**：UNIQUE(user_id, sentence_id)。带 chunks 的句子在练习页会
// 展开成多个分块练习项（`<sentenceId>_c<order>`），各自可独立收藏，与
// `pronunciation_scores` 的口径一致（见上面那张表的说明）。
//
// 业务上不算学习进度：收藏不写 practice_records / review_queue / 课程进度。
export const sentenceFavorites = mysqlTable(
  "sentence_favorites",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    // 练习项 id（可能带 `_c<order>` 后缀），不是原句 id；故无法建外键
    sentenceId: varchar("sentence_id", { length: 64 }).notNull(),
    courseId: varchar("course_id", { length: 36 }),
    lessonId: varchar("lesson_id", { length: 36 }),
    // 句子原文快照：原句被改/删后收藏夹里仍能看到当时收藏的内容
    sentenceText: text("sentence_text"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_favorite_user_sentence").on(t.userId, t.sentenceId),
    index("idx_favorite_user_time").on(t.userId, t.createdAt),
  ]
)

// ─── User Notes (independent of sentences) ───────────────────────────────────
export const userNotes = mysqlTable(
  "user_notes",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    title: varchar("title", { length: 200 }).notNull().default(""),
    content: text("content").notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_user_notes_user").on(t.userId, t.updatedAt)]
)

// ─── Task Logs (daily share dedup + 邀请有礼 次数/天数记录) ───────────────────
export const taskLogs = mysqlTable(
  "task_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    taskType: mysqlEnum("task_type", ["share_invite", "invite_register", "invite_purchase"]).notNull(),
    rewardType: mysqlEnum("reward_type", ["diamond", "trial_days", "coin"]).notNull(),
    /**
     * 这条记录里 **userId（邀请人）本人** 获得的天数。
     *
     * 与历史含义保持一致（以前 invite_register 记的就是邀请人拿到的 3 天）。
 * 因此 invite_register 恒为 0 —— 按天数制，注册档只给**被邀请人**
     * 7 天，邀请人的天数来自首购档。被邀请人拿到多少天体现在他自己的
     * users.pro_expires 上，不记在邀请人的任务流水里。
     */
    rewardAmount: int("reward_amount").notNull(),
    date: varchar("date", { length: 10 }).notNull(),
    refId: varchar("ref_id", { length: 36 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    /**
     * 「当天」的影子列，**仅 share_invite 有值**（虚拟生成列，见
     * db/migrations/00025_task_logs_daily_index.sql）。
     *
     * 存在的理由是修一个会静默吞掉奖励的约束：原本的
     * `uk_task_user_type_date (user_id, task_type, date)` 对**所有** task_type
     * 生效，于是同一邀请人同一天拉到第二个付费用户时，invite_purchase 那行会撞
     * 唯一键，而 lib/auth/invite.ts 把它当成「已发过」直接 return ——
     * 邀请人少 30 天、被邀请人少 20 天，且没有任何日志。
     *
     * 不能简单把 ref_id 加进那个键：share_invite 的 ref_id 是 NULL，而 MySQL
     * 认为多个 NULL 互不相等，分享的每日去重会**整个失效**。所以改成只把日期
     * 在分享任务上暴露出来，再对它建唯一索引：
     *   share_invite → share_day = date → 每天一次照旧
     *   invite_*     → share_day = NULL → 不再互相冲突
     */
    shareDay: varchar("share_day", { length: 10 }).generatedAlwaysAs(
      sql`IF(\`task_type\` = 'share_invite', \`date\`, NULL)`,
      { mode: "virtual" },
    ),
  },
  (t) => [
    /**
     * 「每天只能领一次」只作用于**分享任务**（历史机制）。
     *
     * 等价于原 `uk_task_user_type_date (user_id, task_type, date)` 在
     * task_type = 'share_invite' 上的那一部分，而不再误伤邀请奖励。
     * 2026-10-21 起分享任务不再发放金币（/api/tasks/share 路由已删），
     * 这个索引只为历史数据保留 —— 不要据此恢复发放逻辑。
     */
    uniqueIndex("uk_task_share_day").on(t.userId, t.shareDay),
    /**
     * 幂等键 = (类型, 被邀请人)。
     *
     * 原来是 `uk_invite_ref` 单独作用于 ref_id，那会让同一个被邀请人**只能有一条**
     * 记录 —— 「注册」写过之后，「首购」就再也插不进去（撞唯一键），而首购奖励
     * 正是「仅首购有效」要靠它兜住的那一条。
     * 改成复合键后：① 同一被邀请人每种类型各一条，注册不会被重复计；
     * ② 首购天然只会成功一次，续费再触发也插不进去 —— 这就是「仅首购」的实现。
     * ③ share_invite 的 ref_id 为 NULL，MySQL 唯一索引允许多个 NULL，不受影响
     *    （分享的每日去重由 uk_task_share_day 负责）。
     */
    uniqueIndex("uk_task_ref_type").on(t.taskType, t.refId),
  ]
)

// ─── Posts (dynamic feed) ──────────────────────────────────────────────────────
export const posts = mysqlTable(
  "posts",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    content: text("content").notNull(),
    likeCount: int("like_count").notNull().default(0),
    commentCount: int("comment_count").notNull().default(0),
    status: mysqlEnum("status", ["published", "deleted"]).notNull().default("published"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_posts_user").on(t.userId),
    index("idx_posts_created").on(t.createdAt),
  ]
)

// ─── Post Likes ────────────────────────────────────────────────────────────────
export const postLikes = mysqlTable(
  "post_likes",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    postId: varchar("post_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [uniqueIndex("uk_post_like").on(t.postId, t.userId)]
)

// ─── Acquired Courses ─────────────────────────────────────────────────────────
/**
 * 用户「获取」过的课程。
 *
 * 这份状态**必须**在服务端：它原先只存在浏览器 localStorage，
 * 于是清一次浏览器数据就丢，而"我的课程"列表还按"已练习过"把课留在列表里 ——
 * 结果是列表里有、点进去却显示「获取课程」（用户实际报过这个问题）。
 */
export const userAcquiredCourses = mysqlTable(
  "user_acquired_courses",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    courseId: varchar("course_id", { length: 36 }).notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    // 同一用户对同一门课只能有一条：接口走 upsert，唯一键兜底防重复
    uniqueIndex("uk_user_course_acquired").on(t.userId, t.courseId),
    index("idx_user_acquired_user").on(t.userId),
  ]
)

// ─── User Feedback ────────────────────────────────────────────────────────────
export const userFeedback = mysqlTable(
  "user_feedback",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    category: mysqlEnum("category", ["bug", "feature", "suggestion", "other"]).notNull().default("other"),
    content: text("content").notNull(),
    /**
     * 来源：门户端 / 学习中心 / 未知。两者共用同一个 FeedbackModal，
     * 由前端按当前路由上报，服务端用白名单校验（只用于展示与分组）。
     * 存量数据是 'unknown' —— 当时没有记录，不去猜。
     */
    source: varchar("source", { length: 20 }).notNull().default("unknown"),
    /**
     * 整理方式：'user' 用户手动提交（FeedbackModal / 建议反馈页），
     * 'ai' AI 小咪从对话里识别出反馈后自动整理落库（chat 路由）。
     * AI 条目没有经过用户亲手填写，措辞与完整度都来自模型转述，
     * 后台列表用「AI整理」标记区分，处理时要多一分核对。
     */
    via: varchar("via", { length: 10 }).notNull().default("user"),
    /**
     * 处理状态。**没有这一列的话后台列表就只能按时间铺开**，
     * 处理过与没处理过的混在一起，没人看得下去（见 00018 迁移说明）。
     */
    status: mysqlEnum("status", ["open", "in_progress", "resolved", "ignored"])
      .notNull()
      .default("open"),
    /** 处理人（后台用户 id）与处理时间 */
    handledBy: varchar("handled_by", { length: 36 }),
    handledAt: datetime("handled_at"),
    /** 处理备注，例如"已修复，下版生效" */
    adminNote: text("admin_note"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_feedback_created").on(t.createdAt),
    // 按状态筛（含仪表盘「待处理反馈」计数）
    index("idx_feedback_status").on(t.status),
    // 按状态筛之后按时间倒序翻页
    index("idx_feedback_status_created").on(t.status, t.createdAt),
  ]
)

// ─── Admin Audit Log ──────────────────────────────────────────────────────────
/**
 * 后台操作审计日志（完整理由见 db/migrations/00022_admin_audit_logs.sql）。
 *
 * 三条约束，改这张表之前先读一遍：
 * 1. `adminLabel` / `targetLabel` 是**快照**，不是冗余 —— 审计要在几个月后仍可读，
 *    而那时的用户可能已改名或删除，只留 id 等于留了一行无法解读的 UUID。
 * 2. **不建外键**：日志必须比它记录的对象活得久，被删掉的对象正是最需要审计的。
 * 3. `detail` 只写白名单字段，写入前统一脱敏（见 lib/admin-audit.ts）。
 */
/**
 * AI 私教对话日志（审计用）。
 *
 * 此前 AI 对话**完全不落库**：只有 diamond_logs 记了"扣了多少钻石"，
 * 记不下"问了什么、答了什么"。于是出问题时无法回答任何实质问题：
 * 用户投诉答非所问、怀疑有人在刷额度、想评估回答质量 —— 全都无从查起。
 *
 * 两个刻意的取舍：
 *
 *   1. **只记一次问答，不记整段会话**：客户端每次请求都会把最多 20 条历史
 *      一起带上来（见 /api/chat），若按整段存取会把同一内容重复写 20 遍。
 *      这里记下本轮的问题、回答，以及 history_count（用于判断是否是有上下文的
 *      追问），需要还原整段会话时按 user_id + 时间顺序拼即可。
 *   2. **问题与回答都截断存储**：question 最多 2000 字（与接口的入参上限一致），
 *      answer 最多 8000 字。审计要的是"能看清说了什么"，不是无限存档；
 *      不设上限等于把 TEXT 当对象存储用。
 *
 * ⚠️ 这里存的是用户与 AI 的对话原文，属于个人信息 —— 隐私政策里必须写明
 * （见 app/(public)/privacy 的收集范围），不能只写"我们会记录")。
 */
export const aiChatLogs = mysqlTable(
  "ai_chat_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    /** 本轮用户提问（截断至 2000 字） */
    question: text("question").notNull(),
    /** AI 回答（截断至 8000 字）；失败时为 NULL */
    answer: text("answer"),
    /** 实际使用的模型名（lib/llm 的 DEEPSEEK_MODEL） */
    model: varchar("model", { length: 64 }),
    /** 本轮带上来的历史条数：用于区分"首问"与"带上下文的追问" */
    historyCount: int("history_count").notNull().default(0),
    /** 本轮消耗的钻石；命中会员免费额度时为 0 */
    diamondsCost: int("diamonds_cost").notNull().default(0),
    /** 是否走了会员每日免费额度（0 钻石） */
    usedFreeQuota: tinyint("used_free_quota").notNull().default(0),
    status: mysqlEnum("status", ["ok", "error"]).notNull().default("ok"),
    /** 失败原因（截断）；成功时为 NULL */
    errorMessage: varchar("error_message", { length: 255 }),
    /** 端到端耗时（毫秒），用于判断"慢"是不是集中在某段时间/某个人 */
    latencyMs: int("latency_ms"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_ai_chat_user_created").on(t.userId, t.createdAt),
    index("idx_ai_chat_created").on(t.createdAt),
    index("idx_ai_chat_status_created").on(t.status, t.createdAt),
  ]
)

/**
 * AI 口语对练的「一局」记录。
 *
 * 为什么按 conversation_id 而不是每条消息落一行：产品口径是「对话次数」，
 * 一局 5 轮只算一次；按轮次计会把一次练习拆成 5 次，会员权益页写的
 * 「每天 N 次对话」就对不上。免费/会员额度见 lib/membership-benefits。
 *
 * 不存对话原文：这里只做额度计数，聊天内容留在客户端；需要审计时用
 * ai_chat_logs（站内助手）而不是这张表。
 *
 * 唯一键 (user_id, conversation_id) 用于幂等：客户端重试同一局不会重复计数。
 */
export const aiTalkLogs = mysqlTable(
  "ai_talk_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 }).notNull(),
    /** 客户端生成的一局 id（UUID），用于重试去重 */
    conversationId: varchar("conversation_id", { length: 36 }).notNull(),
    topicId: varchar("topic_id", { length: 32 }).notNull(),
    personaId: varchar("persona_id", { length: 32 }).notNull(),
    levelId: varchar("level_id", { length: 8 }).notNull(),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_ai_talk_user_conversation").on(t.userId, t.conversationId),
    index("idx_ai_talk_user_created").on(t.userId, t.createdAt),
  ]
)

export const aiUsageLog = mysqlTable(
  "ai_usage_log",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    /** 稳定 key（ai-chat / sentence-analyze / ...），中文名见 lib/ai-cost 的 FEATURE_LABELS */
    feature: varchar("feature", { length: 64 }).notNull(),
    /** 触发用户；脚本类调用（预烧）与管理端操作记 NULL/操作者 */
    userId: varchar("user_id", { length: 36 }),
    /** 实际使用的模型名（官方 deepseek-flash 或自定义路由模型） */
    model: varchar("model", { length: 64 }).notNull(),
    /** 输入 tokens（含缓存命中部分） */
    promptTokens: int("prompt_tokens").notNull().default(0),
    completionTokens: int("completion_tokens").notNull().default(0),
    /** DeepSeek 缓存命中的输入 tokens；未命中 = prompt - cache_hit */
    cacheHitTokens: int("cache_hit_tokens").notNull().default(0),
    /** 0 = 失败调用（拿不到 usage，token 记 0）；失败率是成本看板的一部分 */
    ok: tinyint("ok").notNull().default(1),
    errorMessage: varchar("error_message", { length: 255 }),
    latencyMs: int("latency_ms"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_ai_usage_feature_created").on(t.feature, t.createdAt),
    index("idx_ai_usage_created").on(t.createdAt),
    index("idx_ai_usage_user_created").on(t.userId, t.createdAt),
  ]
)

export const adminAuditLogs = mysqlTable(
  "admin_audit_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    /** 操作者 id；dev 旁路下没有真实用户，为 NULL */
    adminId: varchar("admin_id", { length: 36 }),
    /** 操作者快照，例如 "张三(166****2010)" */
    adminLabel: varchar("admin_label", { length: 191 }),
    action: varchar("action", { length: 50 }).notNull(),
    targetType: varchar("target_type", { length: 50 }).notNull(),
    targetId: varchar("target_id", { length: 64 }),
    /** 对象快照，例如句子中文前 80 字 / 课程名 */
    targetLabel: varchar("target_label", { length: 191 }),
    /** 变更摘要（白名单 + 脱敏），例如 {"level":{"from":1,"to":5}} */
    detail: json("detail"),
    ip: varchar("ip", { length: 64 }),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_audit_created").on(t.createdAt),
    index("idx_audit_admin_created").on(t.adminId, t.createdAt),
    index("idx_audit_target").on(t.targetType, t.targetId, t.createdAt),
    index("idx_audit_action_created").on(t.action, t.createdAt),
  ]
)

// ─── Knowledge Lessons (知识库文章，迁移 00047) ─────────────────────────────
//
// 知识库 6 个频道里，「音标」「16 时态」沿用既有独立页面（不进本表）；
// 核心语法 / 词汇宝典 / 常用句型 / 日常英文 四频道的内容存在这里。
// channel_key 的合法性由 src/lib/knowledge-channels.ts 注册表把关（唯一事实源），
// 表上不加 CHECK：频道增删改只改注册表，不必同步 DDL。
export const knowledgeLessons = mysqlTable(
  "knowledge_lessons",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    channelKey: varchar("channel_key", { length: 32 }).notNull(),
    slug: varchar("slug", { length: 128 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    summary: varchar("summary", { length: 500 }),
    tags: json("tags").$type<string[]>(),
    /** 预计阅读分钟 */
    minutes: int("minutes").notNull().default(5),
    /** KnowledgeSection[]：写入前用 validateKnowledgeContent 校验 */
    content: json("content").$type<KnowledgeSection[]>().notNull(),
    sortOrder: int("sort_order").notNull().default(0),
    /** draft 只能后台可见；published 才对外，且仍需通过内容校验 */
    status: mysqlEnum("status", ["draft", "published"]).notNull().default("draft"),
    /** 生成模型名；人工编辑保存后写 "human" */
    model: varchar("model", { length: 64 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_kl_channel_slug").on(t.channelKey, t.slug),
    index("idx_kl_channel").on(t.channelKey, t.status, t.sortOrder),
  ]
)

// ─── Client Error Reports ────────────────────────────────────────────────────
// 前端运行时错误上报：错误边界（global-error / home/error）与全局
// error + unhandledrejection 监听把线上真实设备上的报错写进来。
// 线上有些报错（真实移动端浏览器的内核特性）开发环境复现不了，只能靠这个定位。
export const clientErrorReports = mysqlTable(
  "client_error_reports",
  {
    id: bigint("id", { mode: "number" }).primaryKey().autoincrement(),
    userId: varchar("user_id", { length: 36 }),
    url: varchar("url", { length: 500 }),
    userAgent: varchar("user_agent", { length: 300 }),
    name: varchar("name", { length: 120 }),
    message: varchar("message", { length: 1000 }).notNull(),
    stack: text("stack"),
    digest: varchar("digest", { length: 120 }),
    source: varchar("source", { length: 40 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_client_errors_created").on(t.createdAt),
    index("idx_client_errors_user").on(t.userId),
  ]
)

// ─── WeCom KF（企业微信「微信客服」）─────────────────────────────────────────
// 客服会话的落库点。企业微信只保证「事件 + 增量拉取」：回调是一个薄薄的通知
// （kf_msg_or_event + cursor），真正的消息要拿 cursor 去 sync_msg 拉，且同一批
// 可能被重复拉到 —— 所以 msgid 必须唯一，落库用 INSERT IGNORE 语义去重。
//
// 为什么要落库（用户明确要求「落库，并在隐私政策补一条」）：
//   1. 平台侧消息只保留一段时间，过了就查不到历史；
//   2. 后台工作台要按会话维度聚合、要能翻历史，不能每次现拉；
//   3. 出纠纷时「用户当时到底说了什么」只能以本地记录为准。
export const wecomKfMessages = mysqlTable(
  "wecom_kf_messages",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    /** 企业微信消息唯一 id，拉取幂等靠它 */
    msgid: varchar("msgid", { length: 128 }).notNull(),
    openKfid: varchar("open_kfid", { length: 64 }).notNull(),
    /**
     * 会话身份。注意：微信客服的 external_userid ≠ 用户表里的 wechat_openid，
     * 两者之间目前没有可靠映射（要靠开放平台 unionid 才能真正打通），
     * 所以这里只存平台给的值，不强行关联 users。
     */
    externalUserid: varchar("external_userid", { length: 64 }).notNull(),
    /** user=客户发来；auto_reply=关键词/菜单自动应答；agent=后台人工回复 */
    sender: mysqlEnum("sender", ["user", "auto_reply", "agent"]).notNull(),
    msgtype: varchar("msgtype", { length: 32 }).notNull(),
    /** 文本内容；图片/语音等存「[图片]」这类占位，原始报文另存 payload */
    content: text("content"),
    /** 原始消息 JSON，排查问题时用（也是唯一能还原菜单选择等结构的地方） */
    payload: json("payload"),
    /** 人工回复时记录管理员 userId */
    operatorId: varchar("operator_id", { length: 64 }),
    /** 平台给的发送时间（unix 秒，可能缺失） */
    sendTime: datetime("send_time"),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("uk_wecom_kf_msgid").on(t.msgid),
    // 工作台的主查询：某会话按时间翻历史；也供「未读数」统计用
    index("idx_wecom_kf_thread").on(t.openKfid, t.externalUserid, t.createdAt),
    index("idx_wecom_kf_created").on(t.createdAt),
  ]
)

/**
 * 每个客服账号的拉取游标。
 *
 * 游标必须持久化：进程重启后如果丢掉游标就只能从头拉（企业微信一次最多
 * 返回 1000 条），或者更糟 —— 从最新开始拉，中间那段消息永远丢了。
 * 主键是 open_kfid，一个企业可以有多个客服账号，各拉各的。
 */
export const wecomKfState = mysqlTable("wecom_kf_state", {
  openKfid: varchar("open_kfid", { length: 64 }).primaryKey(),
  /** sync_msg 返回的 next_cursor；NULL = 还没拉过 */
  cursor: varchar("cursor", { length: 512 }),
  lastSyncAt: datetime("last_sync_at"),
  updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
})

// ─── Media Links（后台素材库：只登记外链，不存文件）────────────────────────────
/**
 * 后台「素材库」登记的外部图片/视频链接（2026-11）。
 *
 * 【为什么只存链接，不存文件】
 * 线上 ECS 的公网出口只有 3 Mbps，且是全站共享 —— 把视频放在这台机器上，
 * 一个 10MB 的片子就要占满出口 27 秒，期间所有访客一起等；40G 的盘也经不起
 * 几百条视频。所以这里的定位是「目录 + 备注」：文件本体放在对象存储 / B 站 /
 * 其他 CDN，数据库只记一行访问地址，用的时候直接引。
 *
 * 【为什么不复用 public/uploads】
 * 那个目录是给课程封面的**站内文件**用的（`lib/cover-upload`），部署时被保护、
 * 由 Next 静态服务。素材库要的是"和项目无关的自有内容"，混进去以后
 * 既不好清理，也会让「哪些是代码、哪些是运营上传」彻底分不清。
 *
 * 软删：deletedAt 非空即视为已删除，列表查询一律带 `deleted_at is null`。
 * 不做物理删除是因为外链可能已被别的页面引用，留一行能查到"谁在什么时候加的"。
 */
export const mediaLinks = mysqlTable(
  "media_links",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`(UUID())`),
    /** image / video —— 决定列表里怎么预览 */
    kind: varchar("kind", { length: 16 }).notNull(),
    /** 外部访问地址，http(s)，最长 1024（B 站分享链接常带一长串参数） */
    url: varchar("url", { length: 1024 }).notNull(),
    title: varchar("title", { length: 128 }).notNull(),
    /** 备注：用途、来源、授权说明等 */
    note: varchar("note", { length: 500 }),
    sortOrder: int("sort_order").notNull().default(0),
    /** 谁加的（后台账号 id），只用于追溯 */
    createdBy: varchar("created_by", { length: 36 }),
    createdAt: datetime("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    deletedAt: datetime("deleted_at"),
  },
  (t) => [
    index("idx_media_links_kind").on(t.kind),
    index("idx_media_links_created_at").on(t.createdAt),
  ],
)

// ─── Type Exports ─────────────────────────────────────────────────────────────
export type CheckIn = typeof checkIns.$inferSelect
export type User = typeof users.$inferSelect
export type Session = typeof sessions.$inferSelect
export type Course = typeof courses.$inferSelect
export type Lesson = typeof lessons.$inferSelect
export type Sentence = typeof sentences.$inferSelect
export type PracticeRecord = typeof practiceRecords.$inferSelect
export type PaymentOrder = typeof paymentOrders.$inferSelect
export type Subscription = typeof subscriptions.$inferSelect
export type PartnerCommission = typeof partnerCommissions.$inferSelect
export type InviteReward = typeof inviteRewards.$inferSelect
export type WithdrawalRequest = typeof withdrawalRequests.$inferSelect
export type PartnerRiskFlag = typeof partnerRiskFlags.$inferSelect
export type UserCourseProgress = typeof userCourseProgress.$inferSelect
export type PracticeSession = typeof practiceSessions.$inferSelect
export type DiamondLog = typeof diamondLogs.$inferSelect
export type CoinLog = typeof coinLogs.$inferSelect
export type WordDictionaryCache = typeof wordDictionaryCache.$inferSelect
export type WordbookItem = typeof wordbookItems.$inferSelect
export type UserNote = typeof userNotes.$inferSelect
export type TaskLog = typeof taskLogs.$inferSelect
export type Post = typeof posts.$inferSelect
export type PostLike = typeof postLikes.$inferSelect
export type UserFeedbackRow = typeof userFeedback.$inferSelect
export type AdminAuditLog = typeof adminAuditLogs.$inferSelect
export type KnowledgeLesson = typeof knowledgeLessons.$inferSelect
export type WecomKfMessage = typeof wecomKfMessages.$inferSelect
export type WecomKfStateRow = typeof wecomKfState.$inferSelect
export type MediaLink = typeof mediaLinks.$inferSelect
