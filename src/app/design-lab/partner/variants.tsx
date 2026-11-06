"use client"

/**
 * 合伙人招募页改版方案（P1 / P2 / P3）· 编辑杂志风
 *
 * 视觉方向：纸感底 + 墨色字 + 一抹朱红，细线分区、不用卡片堆叠。
 * 版式差异：
 *   P1 长信   —— 单栏 760px，像一封说明信，报价块嵌在权益一节里
 *   P2 双栏   —— 左窄栏常驻标题与报价，右侧内容流
 *   P3 数据册 —— 顶部四个事实数字，下方两列分栏
 *
 * ⚠️ 合规红线不变：只讲单级推广、佣金按实际成交、不得承诺收益；
 * 免费申请通道必须始终可见可点。金额与比例沿用 lib/partner-rules。
 * 只有大标题与引导语换成了更克制的说法（用户已同意调整这两处文案）。
 */

/* ── 内容（逐字） ─────────────────────────────────────────────── */

const HERO = {
  pills: ["畅学首单 60% 分佣", "专属链接 · 二维码 · 海报", "全站学习权益终身解锁"],
  cta: "立即开通合伙人版",
}

const QUOTE = {
  name: "合伙人版",
  price: "699",
  suffix: "/ 终身权益 + 推广资格",
  standard: "标准价 ¥999，首期优惠价以实际成交为准",
  cta: "马上加入",
}

const WHY = [
  {
    title: "英语学习的困扰长期存在，需求不是被造出来的",
    body: "「开不了口」是职场人与学生共有的困扰，缺的通常不是决心，而是一个能随时给出反馈的练习环境。你推荐的是一件自己用过的工具，不是一套话术。",
  },
  {
    title: "真实记录比硬广更有说服力",
    body: "不必发惹人厌的广告。把练习记录、评分截图分享出去，当有人主动问「你最近在用什么」，分享就自然变成了对话。",
  },
]

const WHO = [
  { title: "学生 / 备考党", body: "在自习室与打卡群里记录学习日常，同伴之间的互相督促本身就是最自然的使用理由。" },
  { title: "家长 / 知识分享者", body: "在家长圈层里口碑扎实，分享自己真实用过的学习工具，比任何硬广都有说服力。" },
  { title: "职场人", body: "外企或出海业务需要保持语感，把顺手的练习工具推荐给同事与客户，顺手也是互利。" },
  { title: "独立教师 / 教培从业者", body: "把产品布置成学员的课后练习入口，省下重复纠错的时间，同时获得渠道回报。" },
]

const TREND = {
  label: "洞察内容趋势",
  p1: "过去做推广要有渠道、有预算；现在一条真实的记录就可能被推到对的人面前。变化的是分发方式，不变的仍然是产品本身要好用 —— 工具不行，流量来了也留不住。",
  p2: "「打字练习」这件事天然适合被展示：从盯着中文想不出词，到能整句敲下来，这个过程有画面、有对比、也有说服力。你不需要出镜，只需分享自己真实的进步过程。",
  visual: {
    label: "为什么它适合被分享",
    line: "看得见的进度 · 可复制的练习方式",
    foot: "分享的是真实使用，而不是话术",
  },
}

const CHANNELS = [
  {
    badge: "动态展示 · 转化最猛",
    title: "抖音 / 快手 / 视频号 / 直播带练",
    body: "打字练习的过程本身就有画面：从看着中文想半天，到能整句连打下来。录一段屏幕，或者开一场连续打卡的直播，进度是看得见的。",
    tags: ["#沉浸式自律打卡", "#社恐学英语", "#中译英实操"],
  },
  {
    badge: "深度种草 · 长尾效应好",
    title: "小红书 / 公众号 / 朋友圈",
    body: "图文天然具备留存属性。整理你练过的地道表达、发一张正确率对比图，或写一篇自己怎么把英语「用出来」的心得。这类内容能持续被搜到。",
    tags: ["#英语逆袭日记", "#宝藏APP分享", "#雅思口语备考方案"],
  },
]

const SCENES = [
  {
    name: "备考分享",
    role: "留学 / 考研人群",
    body: "在备考群里同步自己的打卡进度，把练习记录当作陪伴式的内容来发，而不是广告。",
    scene: "打卡记录",
  },
  {
    name: "家长圈层",
    role: "亲子教育分享者",
    body: "给粉丝讲清楚「为什么是打字而不是背单词」，用自己的使用体验回答疑问。",
    scene: "使用心得",
  },
  {
    name: "教学场景",
    role: "独立讲师 / 教培从业者",
    body: "把产品作为学员的课后指定练习入口，让练习可追踪，省下反复纠正的精力。",
    scene: "课后布置",
  },
]

const PRODUCT = {
  intro: {
    title: "给别人推荐产品，也是在质押自己的信用",
    lead: "所以我们更愿意把产品能力说清楚，而不是把结论喊得很大声。以下是它真正在做的事：",
  },
  items: [
    { title: "逐词判分，错在哪当场可见", body: "每敲完一个词立刻判定，不必等整句提交；打错的词标红重敲，不会静默吞掉按键。" },
    { title: "以「能用出来」为目标", body: "看中文、敲英文，练的是实际输出能力。练完的词可查看释义、音标与词性，句子讲解按需唤出。" },
    {
      title: "课程按场景与难度分级",
      body: "覆盖生活日常、职场办公、旅行出行、校园学习等场景，按难度递进；非会员每天也能免费练 30 分钟，全站课程完整可用。",
    },
  ],
  closing: "这是一次你能够自己先验证的推荐 —— 自己练明白了，再决定要不要分享。",
}

const BRAND = {
  eyebrow: "BRAND",
  title: "为什么是「打字」这件事",
  p1: "看懂一个句子，和能自己写出这个句子，中间隔着一道很难跨过的坎。我们选择用「看中文、敲英文」这个最朴素的方式去补上它 —— 因为只有能写出来的表达，才算真的属于你。",
  p2: "这也是这套系统希望帮到每一位使用者的地方：不是把英语讲得多么玄妙，而是让你在需要开口、需要动笔的时候，手上有东西可用。",
}

const STEPS = [
  { n: "1", title: "获取专属身份", body: "在推广中心一键生成带结算标记的专属邀请链接、二维码或分享海报。" },
  { n: "2", title: "真实分享体验", body: "参考我们提供的基础素材，结合自己的真实学习感受分享出去 —— 不必发硬广。" },
  {
    n: "3",
    title: "佣金按成交结算",
    body: "好友通过你的链接注册并付费后，佣金按实际成交金额计算，当日入账、当日即可提现（当日结算）。",
  },
]

const BENEFITS = {
  study: {
    title: "全站学习权益，终身有效",
    body: "包含畅学版全部学习权益 —— 全部课程、跟读评分、AI 私教助手与句子讲解额度。一次买断，不再续费。",
  },
  commission: {
    title: "畅学首单 60% · 续签 40% · 合伙人版 50%",
    body: "邀请关系90 天内首付即绑定：好友注册后 90 天内首次付款即正式绑定，此后按实际成交金额计佣、续费同样计佣。仅单级推广。",
  },
  support: [
    { title: "推广中心说明", body: "后台入口、邀请链接与物料生成的常用功能说明。" },
    { title: "推广素材与规则", body: "可参考的产品介绍、分平台分享素材与合作规则。" },
    { title: "结算与提现说明", body: "佣金口径、当日结算与提现流程的基础说明。" },
    { title: "基础技术支持", body: "账号、链接、结算等基础问题提供必要的客服协助。" },
  ],
}

const RULES = [
  "仅单级推广，不存在多层级分销或团队计酬",
  "佣金按被推荐人的实际成交金额计算，退款或撤单会同步冲正",
  "佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务",
  "推广时须遵守各平台规则，不得使用夸大或承诺收益的表述",
]

const FAQ = [
  {
    q: "费用是一次性的还是每年交？",
    a: "一次性的。支付后永久获得合伙人版的推广资格与全站终身学习权益，没有后续隐藏费用，也不需要每年续费。",
  },
  {
    q: "我没有做博主的经验能做吗？",
    a: "不一定需要有博主经验，但建议你对英语学习有一定热情，愿意持续体验产品、理解学习中的痛点，并具备基本的表达能力。",
  },
  {
    q: "佣金按什么计算？",
    a: "推荐畅学版：首单 60%、续签 40%；推荐合伙人版：固定 50%。均依据被推荐人的实际成交金额，而不是发展人员的数量。仅单级推广：你推荐的朋友再推荐他人，你不从后者获得任何收益。佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务。",
  },
  {
    q: "什么时候能提现？有门槛吗？",
    a: "邀请关系90 天内首付即绑定：好友在注册后 90 天内完成首次付款，关系就正式绑定，此后的续费一直计佣；超过这个期限仍未付费，则不再产生佣金（部署前已建立的老关系按终身有效处理，不受影响）。佣金当日入账、当日即可提现，没有冷静期和冻结；提现不设门槛，入账后就能提到微信零钱（受微信单笔转账最低 ¥0.10 的限制）。",
  },
  {
    q: "成为合伙人后能直接用产品吗？",
    a: "可以。合伙人版包含畅学版的全部学习权益，永久有效、无需续费 —— 自己先用明白，分享才站得住脚。",
  },
  {
    q: "推广时有需要注意的规则吗？",
    a: "有。仅单级推广，不存在多层级分销或团队计酬；佣金按被推荐人的实际成交金额计算，退款或撤单会同步冲正；推广时须遵守各平台的发布规则，不得使用夸大或承诺收益的表述。",
  },
]

const BOTTOM = {
  cta: "前往获取我的合伙人资格",
  note: "¥699 开通合伙人版，在分享真实学习体验的同时获得相应权益与合作支持。开通即视为已阅读并同意《合伙人推广合作协议》。",
  freeTitle: "不想付费开通？",
  freeLink: "申请免费获得推广权益",
  freeNote: "（人工审核，需要提交简单材料，不影响任何学习权益）",
}

const STATS = [
  { num: "60%", label: "畅学首单分佣", foot: "续签 40% · 合伙人版 50%" },
  { num: "90", label: "天，首付即绑定", foot: "邀请关系 90 天内首付即绑定" },
  { num: "当日", label: "结算入账", foot: "当日入账，当日即可提现" },
  { num: "¥699", label: "一次买断", foot: "标准价 ¥999" },
]

/* ── 共用小件 ─────────────────────────────────────────────────── */

function Eyebrow() {
  return <span className="ed-eyebrow">合伙人计划</span>
}

function Title() {
  return (
    <h1 className="ed-h1">
      成为<em>喵学社</em>
      <br />
      合作伙伴
    </h1>
  )
}

function Lead() {
  return (
    <p className="ed-lead">
      合伙人版包含畅学版的全部学习权益，一次买断、终身有效。推广是附赠的能力，不是付费的前提 ——
      不想开通，也有一条免费申请的通道。
    </p>
  )
}

function Pills() {
  return (
    <div className="ed-pills">
      {HERO.pills.map((p) => (
        <span key={p}>{p}</span>
      ))}
    </div>
  )
}

function Section({
  num,
  title,
  sub,
  children,
  className = "",
}: {
  num: string
  title: string
  sub?: string
  children?: React.ReactNode
  className?: string
}) {
  return (
    <section className={`ed-sec ${className}`.trim()}>
      <header className="ed-sec-head">
        <span className="ed-num">{num}</span>
        <h2 className="ed-h2">{title}</h2>
        {sub ? <p className="ed-sub">{sub}</p> : null}
      </header>
      {children}
    </section>
  )
}

function QuoteCard({ compact = false }: { compact?: boolean }) {
  return (
    <aside className={`pc-quote${compact ? " pc-quote--compact" : ""}`}>
      <span className="ed-eyebrow">{QUOTE.name}</span>
      <p className="ed-price">
        <i>¥</i>
        <b>{QUOTE.price}</b>
        <em>{QUOTE.suffix}</em>
      </p>
      <p className="ed-note">{QUOTE.standard}</p>
      <button type="button" className="ed-btn ed-btn--accent ed-btn--wide">
        {QUOTE.cta}
      </button>
      <ul className="ed-list pc-quote-list">
        <li>
          <i aria-hidden="true">✓</i>
          <span>{BENEFITS.study.title}</span>
        </li>
        <li>
          <i aria-hidden="true">✓</i>
          <span>具备推广资格与合作支持</span>
        </li>
      </ul>
    </aside>
  )
}

function Why() {
  return (
    <div className="pc-why">
      {WHY.map((w) => (
        <article key={w.title}>
          <b>{w.title}</b>
          <p>{w.body}</p>
        </article>
      ))}
    </div>
  )
}

function Who() {
  return (
    <div className="pc-who">
      {WHO.map((w, i) => (
        <article key={w.title}>
          <span className="ed-num">{String(i + 1).padStart(2, "0")}</span>
          <b>{w.title}</b>
          <p>{w.body}</p>
        </article>
      ))}
    </div>
  )
}

function Trend() {
  return (
    <div className="pc-trend">
      <div>
        <p>{TREND.p1}</p>
        <p>{TREND.p2}</p>
      </div>
      <aside className="pc-trend-visual">
        <span className="ed-num">{TREND.visual.label}</span>
        <b>{TREND.visual.line}</b>
        <em>{TREND.visual.foot}</em>
      </aside>
    </div>
  )
}

function Channels() {
  return (
    <div className="pc-channels">
      {CHANNELS.map((c) => (
        <article key={c.title}>
          <span className="ed-tagline ed-tagline--mute">{c.badge}</span>
          <b>{c.title}</b>
          <p>{c.body}</p>
          <div className="pc-tags">
            {c.tags.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
        </article>
      ))}
    </div>
  )
}

function Scenes() {
  return (
    <div className="pc-scenes">
      {SCENES.map((s) => (
        <article key={s.name}>
          <b>{s.name}</b>
          <span className="pc-role">{s.role}</span>
          <p>{s.body}</p>
          <span className="pc-scene-tag">分享形式 · {s.scene}</span>
        </article>
      ))}
    </div>
  )
}

function Product() {
  return (
    <div className="pc-product">
      <div className="pc-product-intro">
        <b>{PRODUCT.intro.title}</b>
        <p>{PRODUCT.intro.lead}</p>
      </div>
      <ol className="pc-product-list">
        {PRODUCT.items.map((it, i) => (
          <li key={it.title}>
            <span className="ed-num">{String(i + 1).padStart(2, "0")}</span>
            <div>
              <b>{it.title}</b>
              <p>{it.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="ed-quote">{PRODUCT.closing}</p>
    </div>
  )
}

function Brand() {
  return (
    <div className="pc-brand">
      <span className="ed-eyebrow">{BRAND.eyebrow}</span>
      <b>{BRAND.title}</b>
      <p>{BRAND.p1}</p>
      <p>{BRAND.p2}</p>
    </div>
  )
}

function Steps() {
  return (
    <ol className="pc-steps">
      {STEPS.map((s) => (
        <li key={s.n}>
          <span className="pc-step-n">{s.n}</span>
          <b>{s.title}</b>
          <p>{s.body}</p>
        </li>
      ))}
    </ol>
  )
}

function Benefits() {
  return (
    <div className="pc-benefits">
      <div className="pc-benefit-main">
        <b>{BENEFITS.study.title}</b>
        <p>{BENEFITS.study.body}</p>
        <b className="pc-benefit-commission">{BENEFITS.commission.title}</b>
        <p>{BENEFITS.commission.body}</p>
      </div>
      <ul className="ed-list pc-benefit-support">
        {BENEFITS.support.map((s) => (
          <li key={s.title}>
            <i aria-hidden="true">·</i>
            <span>
              <b>{s.title}</b> —— {s.body}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Rules() {
  return (
    <ol className="pc-rules">
      {RULES.map((r, i) => (
        <li key={r}>
          <span className="ed-num">{String(i + 1).padStart(2, "0")}</span>
          {r}
        </li>
      ))}
    </ol>
  )
}

function Faq() {
  return (
    <div className="pc-faq">
      {FAQ.map((f) => (
        <article key={f.q}>
          <b>{f.q}</b>
          <p>{f.a}</p>
        </article>
      ))}
    </div>
  )
}

function BottomCta() {
  return (
    <div className="pc-bottom">
      <div className="pc-bottom-main">
        <b>{BOTTOM.cta}</b>
        <p>{BOTTOM.note}</p>
        <button type="button" className="ed-btn ed-btn--accent">
          {BOTTOM.cta}
        </button>
      </div>
      <div className="pc-bottom-free">
        <b>{BOTTOM.freeTitle}</b>
        <a href="#free-apply">{BOTTOM.freeLink}</a>
        <span>{BOTTOM.freeNote}</span>
      </div>
    </div>
  )
}

/* ── P1 · 长信（单栏 760） ────────────────────────────────────── */

export function P1() {
  return (
    <div className="ed p1">
      <div className="ed-inner">
        <header className="p1-hero">
          <Eyebrow />
          <Title />
          <Lead />
          <Pills />
        </header>

        <Section num="01" title="为什么值得分享">
          <Why />
        </Section>

        <Section num="02" title="谁适合参与">
          <Who />
        </Section>

        <Section num="03" title={TREND.label}>
          <Trend />
        </Section>

        <Section num="04" title="不同平台，不同的分享方式">
          <Channels />
        </Section>

        <Section num="05" title="通常出现在这些场景">
          <Scenes />
        </Section>

        <Section num="06" title={PRODUCT.intro.title}>
          <Product />
        </Section>

        <Section num="07" title={BRAND.title}>
          <Brand />
        </Section>

        <Section num="08" title="三步开通">
          <Steps />
        </Section>

        <Section num="09" title="开通后得到什么">
          <Benefits />
          <QuoteCard />
        </Section>

        <Section num="10" title="推广规则">
          <Rules />
        </Section>

        <Section num="11" title="你可能关心的问题">
          <Faq />
        </Section>

        <BottomCta />
      </div>
    </div>
  )
}

/* ── P2 · 双栏（左常驻） ─────────────────────────────────────── */

export function P2() {
  return (
    <div className="ed p2">
      <div className="ed-inner">
        <div className="p2-grid">
          <aside className="p2-aside">
            <Eyebrow />
            <Title />
            <Lead />
            <QuoteCard compact />
            <Pills />
          </aside>

          <main className="p2-main">
            <Section num="01" title="为什么值得分享">
              <Why />
            </Section>
            <Section num="02" title="谁适合参与">
              <Who />
            </Section>
            <Section num="03" title={TREND.label}>
              <Trend />
            </Section>
            <Section num="04" title="不同平台，不同的分享方式">
              <Channels />
            </Section>
            <Section num="05" title="通常出现在这些场景">
              <Scenes />
            </Section>
            <Section num="06" title={PRODUCT.intro.title}>
              <Product />
            </Section>
            <Section num="07" title={BRAND.title}>
              <Brand />
            </Section>
            <Section num="08" title="三步开通">
              <Steps />
            </Section>
            <Section num="09" title="开通后得到什么">
              <Benefits />
            </Section>
            <Section num="10" title="推广规则">
              <Rules />
            </Section>
            <Section num="11" title="你可能关心的问题">
              <Faq />
            </Section>
            <BottomCta />
          </main>
        </div>
      </div>
    </div>
  )
}

/* ── P3 · 数据册（顶部事实栏 + 两列） ────────────────────────── */

export function P3() {
  return (
    <div className="ed p3">
      <div className="ed-inner">
        <header className="p3-hero">
          <Eyebrow />
          <Title />
          <Lead />
          <Pills />
        </header>

        <div className="p3-stats">
          {STATS.map((s) => (
            <div key={s.label}>
              <b>{s.num}</b>
              <span>{s.label}</span>
              <em>{s.foot}</em>
            </div>
          ))}
        </div>

        <div className="p3-cols">
          <Section num="01" title="为什么值得分享">
            <Why />
          </Section>
          <Section num="02" title="谁适合参与">
            <Who />
          </Section>
          <Section num="03" title={TREND.label}>
            <Trend />
          </Section>
          <Section num="04" title="不同平台，不同的分享方式">
            <Channels />
          </Section>
          <Section num="05" title="通常出现在这些场景">
            <Scenes />
          </Section>
          <Section num="06" title={PRODUCT.intro.title}>
            <Product />
          </Section>
          <Section num="07" title={BRAND.title}>
            <Brand />
          </Section>
          <Section num="08" title="三步开通">
            <Steps />
          </Section>
        </div>

        <Section num="09" title="开通后得到什么">
          <Benefits />
          <QuoteCard />
        </Section>

        <Section num="10" title="推广规则">
          <Rules />
        </Section>

        <Section num="11" title="你可能关心的问题">
          <Faq />
        </Section>

        <BottomCta />
      </div>
    </div>
  )
}

/* ── P4 大刊版：大色块 + 超大标题 ─────────────────────────────── */

function P4Section({
  num,
  title,
  sub,
  tone = "paper",
  children,
}: {
  num: string
  title: string
  sub?: string
  tone?: "paper" | "ink" | "accent"
  children?: React.ReactNode
}) {
  return (
    <section className={`p4-band p4-band--${tone}`}>
      <div className="p4-inner">
        <header className="p4-sec-head">
          <span className="p4-ghost">{num}</span>
          <div className="p4-sec-titles">
            <h2 className="p4-h2">{title}</h2>
            {sub ? <p className="p4-sub">{sub}</p> : null}
          </div>
        </header>
        {children}
      </div>
    </section>
  )
}

export function P4() {
  return (
    <div className="p4">
      {/* 封面 */}
      <section className="p4-cover">
        <div className="p4-inner p4-cover-inner">
          <div className="p4-cover-main">
            <span className="p4-kicker">合伙人计划 · 一次买断</span>
            <h1 className="p4-title">
              成为<em>喵学社</em>
              <br />
              合作伙伴
            </h1>
            <p className="p4-lead">
              合伙人版包含畅学版的全部学习权益，一次买断、终身有效。推广是附赠的能力，不是付费的前提 ——
              不想开通，也有一条免费申请的通道。
            </p>
            <div className="p4-cover-cta">
              <a className="p4-btn p4-btn--paper">{HERO.cta}</a>
              <span className="p4-cover-note">¥699 · 终身权益 + 推广资格 · 标准价 ¥999</span>
            </div>
          </div>
          <aside className="p4-cover-aside">
            <p className="p4-block-quote">
              推广是附赠的能力，
              <br />
              不是付费的前提。
            </p>
            <ul className="p4-pill-list">
              {HERO.pills.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </aside>
        </div>
        <div className="p4-stats">
          {STATS.map((s) => (
            <div className="p4-stat" key={s.num}>
              <b>{s.num}</b>
              <span>{s.label}</span>
              <em>{s.foot}</em>
            </div>
          ))}
        </div>
      </section>

      {/* 01 为什么 */}
      <P4Section num="01" title="为什么值得分享" sub="分享是一件顺手的事，不是一项任务。">
        <div className="p4-two">
          {WHY.map((w, i) => (
            <article className="p4-why" key={w.title}>
              <span className="p4-why-num">{String(i + 1).padStart(2, "0")}</span>
              <h3>{w.title}</h3>
              <p>{w.body}</p>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 02 谁适合 · 墨黑 */}
      <P4Section num="02" title="谁适合参与" tone="ink">
        <div className="p4-grid4">
          {WHO.map((w, i) => (
            <article className="p4-who" key={w.title}>
              <span className="p4-who-num">{String(i + 1).padStart(2, "0")}</span>
              <h3>{w.title}</h3>
              <p>{w.body}</p>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 03 趋势 · 大引文 */}
      <P4Section num="03" title="洞察内容趋势">
        <blockquote className="p4-pull">内容平台让分享与被看见的门槛前所未有地低</blockquote>
        <div className="p4-two p4-two--top">
          <p className="p4-body">{TREND.p1}</p>
          <p className="p4-body">{TREND.p2}</p>
        </div>
        <aside className="p4-aside-note">
          <span>{TREND.visual.label}</span>
          <b>{TREND.visual.line}</b>
          <em>{TREND.visual.foot}</em>
        </aside>
      </P4Section>

      {/* 04 渠道 · 朱红大色块 */}
      <P4Section num="04" title="不同平台，不同的分享方式" tone="accent">
        <div className="p4-two">
          {CHANNELS.map((c) => (
            <article className="p4-channel" key={c.title}>
              <span className="p4-channel-badge">{c.badge}</span>
              <h3>{c.title}</h3>
              <p>{c.body}</p>
              <ul className="p4-tags">
                {c.tags.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 05 场景 */}
      <P4Section num="05" title="大家通常在什么场景下分享">
        <div className="p4-grid3">
          {SCENES.map((s) => (
            <article className="p4-scene" key={s.name}>
              <h3>{s.name}</h3>
              <span className="p4-scene-role">{s.role}</span>
              <p>{s.body}</p>
              <span className="p4-scene-tag">分享形式 · {s.scene}</span>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 06 产品 · 墨黑 */}
      <P4Section num="06" title="产品本身站得住，推荐才有底气" tone="ink" sub={PRODUCT.intro.lead}>
        <div className="p4-rows">
          {PRODUCT.items.map((it, i) => (
            <article className="p4-row" key={it.title}>
              <span className="p4-row-num">{String(i + 1).padStart(2, "0")}</span>
              <h3>{it.title}</h3>
              <p>{it.body}</p>
            </article>
          ))}
        </div>
        <p className="p4-closing">{PRODUCT.closing}</p>
      </P4Section>

      {/* 07 品牌 */}
      <P4Section num="07" title={BRAND.title}>
        <p className="p4-body p4-body--wide">{BRAND.p1}</p>
        <p className="p4-body p4-body--wide p4-body--muted">{BRAND.p2}</p>
      </P4Section>

      {/* 08 三步 */}
      <P4Section num="08" title="只需 3 步，开启推广之旅">
        <div className="p4-grid3 p4-steps">
          {STEPS.map((s) => (
            <article className="p4-step" key={s.n}>
              <b className="p4-step-num">{s.n}</b>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 09 权益 + 报价 */}
      <P4Section num="09" title="开通合伙人版，你会得到什么">
        <div className="p4-benefits">
          <div className="p4-benefits-main">
            <article className="p4-benefit">
              <h3>{BENEFITS.study.title}</h3>
              <p>{BENEFITS.study.body}</p>
            </article>
            <article className="p4-benefit">
              <h3>{BENEFITS.commission.title}</h3>
              <p>{BENEFITS.commission.body}</p>
            </article>
            <div className="p4-support">
              {BENEFITS.support.map((s) => (
                <div className="p4-support-item" key={s.title}>
                  <h4>{s.title}</h4>
                  <p>{s.body}</p>
                </div>
              ))}
            </div>
          </div>
          <aside className="p4-quote">
            <span className="p4-quote-name">{QUOTE.name}</span>
            <p className="p4-quote-price">
              ¥<b>{QUOTE.price}</b>
              <em>{QUOTE.suffix}</em>
            </p>
            <span className="p4-quote-note">{QUOTE.standard}</span>
            <a className="p4-btn">{QUOTE.cta}</a>
          </aside>
        </div>
      </P4Section>

      {/* 10 规则 */}
      <P4Section num="10" title="推广规则">
        <ol className="p4-rules">
          {RULES.map((r, i) => (
            <li key={r}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <p>{r}</p>
            </li>
          ))}
        </ol>
      </P4Section>

      {/* 11 FAQ */}
      <P4Section num="11" title="加入前你可能关心的问题">
        <div className="p4-faq">
          {FAQ.map((f) => (
            <article className="p4-faq-item" key={f.q}>
              <h3>{f.q}</h3>
              <p>{f.a}</p>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 底部 */}
      <section className="p4-band p4-band--accent p4-end">
        <div className="p4-inner">
          <h2 className="p4-end-title">自己先用明白，再决定要不要分享</h2>
          <a className="p4-btn p4-btn--paper p4-btn--lg">{BOTTOM.cta}</a>
          <p className="p4-end-note">{BOTTOM.note}</p>
          <p className="p4-end-free">
            {BOTTOM.freeTitle}
            <a> {BOTTOM.freeLink}</a>
            {BOTTOM.freeNote}
          </p>
        </div>
      </section>
    </div>
  )
}
