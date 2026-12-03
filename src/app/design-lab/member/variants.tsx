"use client"

/**
 * 会员中心改版方案（M1 / M2 / M3）· 白卡 + 蓝紫渐变
 *
 * 视觉沿用现网那套：白底卡片、圆角 18、蓝紫渐变标题、暖金合伙人卡。
 * 只有文案改成更克制的说法（标题「先把英语练到能用」+ 说明式引导语）。
 *
 * ⚠️ 内容取自真实页面：价格、额度、权益、对比表、承诺、订阅记录均逐字保留。
 */

/* ── 内容（逐字） ─────────────────────────────────────────────── */

const FREE = {
  name: "免费版",
  sub: "适合轻度学习或体验产品",
  badge: "当前方案",
  price: "0",
  suffix: "/永久",
  note: "基础体验，永久免费",
  cta: "当前方案",
  features: [
    "每天可练 30 分钟 · 全站内容完整可用",
    "背单词与生词本全面开放",
    "跟读评分每天 10 次",
    "AI 私教助手每天 3 次",
    "AI 句子讲解每天 30 次",
    "无推广返利权限",
  ],
}

const PRO_TIERS = [
  { tab: "月卡", price: "29", suffix: "/月", list: "¥39", save: "10", daily: "0.97" },
  { tab: "季卡", price: "79", suffix: "/季", list: "¥99", save: "20", daily: "0.88" },
  { tab: "年卡", price: "199", suffix: "/年", list: "¥299", save: "100", daily: "0.55" },
]

const PRO = {
  name: "畅学版",
  sub: "不限时长，适合深度学习",
  badge: "推荐",
  cta: "升级畅学版",
  features: [
    "解锁全部课程完整内容",
    "打字练习不限次",
    "跟读评分不限次数",
    "AI 私教助手每天 20 次",
    "AI 口语对话每天 30 局",
    "AI 句子讲解每天 200 次",
    "会员每天赠送 30 颗钻石",
    "无推广返利权限",
  ],
}

const PARTNER = {
  name: "合伙人版",
  sub: "终身学习权益",
  price: "699",
  suffix: "/终身",
  list: "¥1999",
  promo: "前 50 名 ¥499（还剩 50 名）",
  pill: "一次付费，终身有效",
  cta: "立即开通合伙人版",
  features: ["含畅学版全部学习权益", "一次买断，终身有效，不再续费", "学习数据永久保留，课程不再单独付费"],
  extra: {
    title: "推广权益（会员附赠，不单独收费）",
    body: "开通会员会同时获得推广权益，可按规则获得佣金并提现；该权益是附赠项，可以随时放弃，不影响任何学习权益。不想购买会员也可以",
    link: "申请免费开通",
  },
}

const GRATITUDE = "您的每一分付费，都将促进产品体验的提升与课程内容的持续丰富。感谢您的支持！"

const PILLS = ["免费版每天可练 30 分钟", "畅学版不限时长", "合伙人版终身畅享"]

const COMPARISON: Array<{ f: string; free: string; pro: string; partner: string; hot?: boolean }> = [
  { f: "价格", free: "¥0", pro: "¥29/月（续费同价 · 划线原价 ¥39）", partner: "¥699 终身 · 划线原价 ¥1999" },
  { f: "课程内容", free: "每天可练 30 分钟（内容完整）", pro: "全部课程不限时长", partner: "全部课程不限时长" },
  { f: "打字练习", free: "无限", pro: "无限", partner: "无限" },
  { f: "跟读评分", free: "每天 10 次", pro: "不限次数", partner: "不限次数" },
  { f: "AI 口语对话", free: "每天 3 局", pro: "每天 30 局", partner: "每天 50 局" },
  { f: "AI 私教助手", free: "每天 3 次", pro: "每天 20 次", partner: "每天 20 次" },
  { f: "AI 句子讲解", free: "每天 30 次", pro: "每天 200 次", partner: "每天 200 次" },
  { f: "会员每日钻石", free: "—", pro: "30 颗/天", partner: "30 颗/天" },
  { f: "间隔重复复习", free: "全部历史", pro: "全部历史", partner: "全部历史" },
  { f: "学习统计", free: "深度统计", pro: "深度统计", partner: "深度统计" },
  { f: "会员有效期", free: "—", pro: "按月", partner: "永久终身" },
  { f: "专属邀请链接 / 二维码 / 海报", free: "—", pro: "—", partner: "尊享" },
  { f: "首次付款佣金", free: "—", pro: "—", partner: "会员卡 60% · 合伙人版 60%", hot: true },
  { f: "续费佣金", free: "—", pro: "—", partner: "会员卡 50%（合伙人版无续签）", hot: true },
  { f: "收益提现", free: "—", pro: "—", partner: "全额提现至微信零钱" },
]

const COMPARISON_NOTE =
  "月卡 / 季卡 / 年卡的学习权益完全一致，只差时长与价格；合伙人版（¥699）在此基础上额外享有更高的 AI 口语额度与推广权益：专属邀请链接、按被推荐人实际付费金额计算的佣金，以及收益提现。"

const PROMISES = [
  {
    icon: "🛡",
    title: "提供永久免费体验",
    body: "还在犹豫是否订阅？没关系。平台保留了永久免费的体验版本。每天都有可练习的内容，不用花一分钱也能持续学习。",
  },
  {
    icon: "⚡",
    title: "高可用极速体验",
    body: "采用高可用云服务架构与就近接入节点，语音评测与 AI 讲解均为在线实时响应，让您的学习不因等待而中断。",
  },
  {
    icon: "📖",
    title: "长期研发与教研投入",
    body: "团队持续迭代产品与课程内容，不断补充新的句子与 AI 语料。您只需一次付费，即可持续享受新增内容带来的价值。",
  },
  {
    icon: "💎",
    title: "坚持底线的亲民定价",
    body: "拒绝暴利溢价和隐藏消费。我们把运营成本压缩到极致，价格远低行业均值，只为让 AI 能力服务于每一位学习者。",
  },
]

const HISTORY = [
  { name: "月度会员", range: "2026-09-01 → 2026-10-01", status: "已到期", tone: "off" },
  { name: "年度会员", range: "2025-10-01 → 2026-10-01", status: "已取消", tone: "off" },
  { name: "月度会员", range: "2026-10-04 → 永久", status: "生效中", tone: "on" },
]

/* ── 共用小件 ─────────────────────────────────────────────────── */

function Hero() {
  return (
    <header className="mc-hero">
      <h2 className="mc-title">
        坚持这件事，值得<em>一次性投资</em>
      </h2>
      <p className="mc-lead">
        中译英打字练习。免费版每天 30 分钟，够你把一段话练完；需要更长时间与更多额度时再升级 ——
        三档会员卡的学习权益完全一致，只差时长与价格；合伙人版额外享有更高的 AI 口语额度。
      </p>
      <div className="mc-pills">
        {PILLS.map((p) => (
          <span key={p}>{p}</span>
        ))}
      </div>
      <p className="mc-status">
        当前身份：<b>普通用户 · 尚未开通付费权益</b>
      </p>
    </header>
  )
}

function Feats({ items }: { items: readonly string[] }) {
  return (
    <ul className="mc-feat">
      {items.map((t) => (
        <li key={t} className={t === "无推广返利权限" ? "is-off" : undefined}>
          <i aria-hidden="true">{t === "无推广返利权限" ? "✕" : "✓"}</i>
          <span>{t}</span>
        </li>
      ))}
    </ul>
  )
}

function Price({
  amount,
  suffix,
  list,
  sm = false,
}: {
  amount: string
  suffix: string
  list?: string
  sm?: boolean
}) {
  return (
    <div>
      {list ? <div className="mc-strike">原价 {list}</div> : null}
      <p className={`mc-price${sm ? " mc-price--sm" : ""}`}>
        <i>¥</i>
        <b>{amount}</b>
        <em>{suffix}</em>
      </p>
    </div>
  )
}

function Tabs() {
  return (
    <div className="mc-tabs">
      {PRO_TIERS.map((t) => (
        <span key={t.tab} className={t.tab === "月卡" ? "is-on" : undefined}>
          {t.tab}
        </span>
      ))}
    </div>
  )
}

function Extra() {
  return (
    <div className="mc-extra">
      <div className="mc-extra-in">
        <b>{PARTNER.extra.title}</b>
        <p>
          {PARTNER.extra.body}
          <a href="#free-apply">{PARTNER.extra.link}</a>，审核通过后同样可用。
        </p>
      </div>
    </div>
  )
}

function ComparisonTable({ slim = false }: { slim?: boolean }) {
  return (
    <table className={slim ? "m3-table" : "mc-table"}>
      <thead>
        <tr>
          <th>核心功能</th>
          <th>免费版</th>
          <th>畅学版</th>
          <th>合伙人版</th>
        </tr>
      </thead>
      <tbody>
        {COMPARISON.map((row) => (
          <tr key={row.f}>
            <th scope="row">{row.f}</th>
            <td>{row.free}</td>
            <td>{row.pro}</td>
            <td className={row.hot ? "is-hot" : undefined}>{row.partner}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Comparison({ slim = false }: { slim?: boolean }) {
  return (
    <section className="mc-sec">
      <header className="mc-sec-head">
        <h3>详细权益对比</h3>
        <p>{COMPARISON_NOTE}</p>
      </header>
      {slim ? (
        <ComparisonTable slim />
      ) : (
        <div className="mc-table-wrap">
          <ComparisonTable />
        </div>
      )}
    </section>
  )
}

function Promises() {
  return (
    <section className="mc-sec">
      <header className="mc-sec-head">
        <h3>我们的服务承诺</h3>
      </header>
      <div className="mc-promises">
        {PROMISES.map((p) => (
          <article key={p.title} className="mc-promise">
            <span aria-hidden="true">{p.icon}</span>
            <b>{p.title}</b>
            <p>{p.body}</p>
          </article>
        ))}
      </div>
    </section>
  )
}

function History({ slim = false }: { slim?: boolean }) {
  const rows = HISTORY.map((h) => (
    <div key={h.range} className={slim ? "m3-history-row" : "mc-history-row"}>
      <b>{h.name}</b>
      <span>{h.range}</span>
      <em className={`is-${h.tone}`}>{h.status}</em>
    </div>
  ))

  return (
    <section className="mc-sec">
      <header className="mc-sec-head">
        <h3>订阅记录</h3>
      </header>
      {slim ? rows : <div className="mc-history">{rows}</div>}
    </section>
  )
}

function Gratitude() {
  return (
    <p className="mc-gratitude">
      <span aria-hidden="true">💎 </span>
      {GRATITUDE}
    </p>
  )
}

/* ── M1 · 定价台 ──────────────────────────────────────────────── */

export function M1() {
  return (
    <div className="mc m1">
      <div className="mc-inner">
        <Hero />

        <div className="m1-grid">
          <article className="mc-card mc-plan mc-plan--free">
            <div className="mc-plan-head">
              <h3>{FREE.name}</h3>
              <span className="mc-badge mc-badge--mute">{FREE.badge}</span>
            </div>
            <p className="mc-plan-sub">{FREE.sub}</p>
            <Price amount={FREE.price} suffix={FREE.suffix} />
            <p className="mc-note">{FREE.note}</p>
            <button type="button" className="mc-btn mc-btn--ghost" disabled>
              {FREE.cta}
            </button>
            <Feats items={FREE.features} />
          </article>

          <article className="mc-card mc-plan mc-plan--pro">
            <div className="mc-plan-head">
              <h3>{PRO.name}</h3>
              <span className="mc-badge mc-badge--pro">{PRO.badge}</span>
            </div>
            <p className="mc-plan-sub">{PRO.sub}</p>
            <Tabs />
            <div className="mc-strike">原价 {PRO_TIERS[0].list}</div>
            <Price amount={PRO_TIERS[0].price} suffix={PRO_TIERS[0].suffix} />
            <span className="mc-save">
              立省 ¥{PRO_TIERS[0].save} · 相当于每天仅 ¥{PRO_TIERS[0].daily}
            </span>
            <button type="button" className="mc-btn">
              {PRO.cta}
            </button>
            <Feats items={PRO.features} />
          </article>

          <article className="mc-card mc-plan mc-plan--partner">
            <div className="mc-plan-head">
              <h3>{PARTNER.name}</h3>
              <span className="mc-badge mc-badge--gold">{PARTNER.pill}</span>
            </div>
            <p className="mc-plan-sub">{PARTNER.sub}</p>
            <Price amount={PARTNER.price} suffix={PARTNER.suffix} list={PARTNER.list} />
            <p className="mc-note">{PARTNER.promo}</p>
            <button type="button" className="mc-btn mc-btn--gold">
              {PARTNER.cta}
            </button>
            <Feats items={PARTNER.features} />
            <Extra />
          </article>
        </div>

        <Comparison />
        <Promises />
        <History />
        <Gratitude />
      </div>
    </div>
  )
}

/* ── M2 · 分层行式 ────────────────────────────────────────────── */

export function M2() {
  return (
    <div className="mc m2">
      <div className="mc-inner">
        <Hero />

        <div className="m2-rows">
          <article className="mc-card m2-row">
            <div className="m2-row-id">
              <h3>
                {FREE.name}
                <span className="mc-badge mc-badge--mute">{FREE.badge}</span>
              </h3>
              <p>{FREE.sub}</p>
            </div>
            <div className="m2-row-price">
              <Price amount={FREE.price} suffix={FREE.suffix} sm />
              <p className="mc-note">{FREE.note}</p>
              <button type="button" className="mc-btn mc-btn--ghost" disabled>
                {FREE.cta}
              </button>
            </div>
            <div className="m2-row-feats">
              <Feats items={FREE.features} />
            </div>
          </article>

          <article className="mc-card m2-row m2-row--pro">
            <div className="m2-row-id">
              <h3>
                {PRO.name}
                <span className="mc-badge mc-badge--pro">{PRO.badge}</span>
              </h3>
              <p>{PRO.sub}</p>
            </div>
            <div className="m2-row-price">
              <Tabs />
              <Price amount={PRO_TIERS[0].price} suffix={PRO_TIERS[0].suffix} list={PRO_TIERS[0].list} sm />
              <span className="mc-save">
                立省 ¥{PRO_TIERS[0].save} · 相当于每天仅 ¥{PRO_TIERS[0].daily}
              </span>
              <button type="button" className="mc-btn">
                {PRO.cta}
              </button>
            </div>
            <div className="m2-row-feats">
              <Feats items={PRO.features} />
            </div>
          </article>

          <article className="mc-card m2-row m2-row--partner">
            <div className="m2-row-id">
              <h3>{PARTNER.name}</h3>
              <p>
                {PARTNER.sub} · {PARTNER.pill}
              </p>
              <span className="mc-badge mc-badge--gold">{PARTNER.promo}</span>
            </div>
            <div className="m2-row-price">
              <Price amount={PARTNER.price} suffix={PARTNER.suffix} list={PARTNER.list} sm />
              <button type="button" className="mc-btn mc-btn--gold">
                {PARTNER.cta}
              </button>
            </div>
            <div className="m2-row-feats">
              <Feats items={PARTNER.features} />
              <Extra />
            </div>
          </article>
        </div>

        <Comparison />
        <Promises />
        <History />
        <Gratitude />
      </div>
    </div>
  )
}

/* ── M3 · 极简单列 ────────────────────────────────────────────── */

export function M3() {
  return (
    <div className="mc m3">
      <div className="mc-inner">
        <div className="m3-head">
          <h2 className="mc-title">
            坚持这件事，值得<em>一次性投资</em>
          </h2>
          <p className="mc-lead">
            中译英打字练习。免费版每天 30 分钟，够你把一段话练完；需要更长时间与更多额度时再升级 ——
            三档会员卡的学习权益完全一致，只差时长与价格；合伙人版额外享有更高的 AI 口语额度。
          </p>
          <p className="mc-status">
            当前身份：<b>普通用户 · 尚未开通付费权益</b>
          </p>
        </div>

        <section className="m3-sec">
          <h3>01 三档会员</h3>
          <p>学习权益四档一致，差别只在时长与价格；不确定要不要付费时，免费版可以一直用。</p>

          <div className="m3-tier">
            <div className="m3-tier-top">
              <h4>{FREE.name}</h4>
              <span className="mc-badge mc-badge--mute">{FREE.badge}</span>
              <span className="mc-plan-sub">{FREE.sub}</span>
            </div>
            <div className="m3-price-row">
              <Price amount={FREE.price} suffix={FREE.suffix} sm />
              <button type="button" className="mc-btn mc-btn--ghost" disabled>
                {FREE.cta}
              </button>
            </div>
            <Feats items={FREE.features} />
          </div>

          <div className="m3-tier">
            <div className="m3-tier-top">
              <h4>{PRO.name}</h4>
              <span className="mc-badge mc-badge--pro">{PRO.badge}</span>
              <span className="mc-plan-sub">{PRO.sub}</span>
            </div>
            <Tabs />
            <div className="m3-price-row">
              <div>
                <Price amount={PRO_TIERS[0].price} suffix={PRO_TIERS[0].suffix} list={PRO_TIERS[0].list} sm />
                <span className="mc-save">
                  立省 ¥{PRO_TIERS[0].save} · 相当于每天仅 ¥{PRO_TIERS[0].daily}
                </span>
              </div>
              <button type="button" className="mc-btn">
                {PRO.cta}
              </button>
            </div>
            <Feats items={PRO.features} />
          </div>

          <div className="m3-tier">
            <div className="m3-tier-top">
              <h4>{PARTNER.name}</h4>
              <span className="mc-badge mc-badge--gold">{PARTNER.pill}</span>
              <span className="mc-plan-sub">{PARTNER.promo}</span>
            </div>
            <div className="m3-price-row">
              <Price amount={PARTNER.price} suffix={PARTNER.suffix} list={PARTNER.list} sm />
              <button type="button" className="mc-btn mc-btn--gold">
                {PARTNER.cta}
              </button>
            </div>
            <Feats items={PARTNER.features} />
            <Extra />
          </div>
        </section>

        <Comparison slim />
        <Promises />
        <History slim />
        <Gratitude />
      </div>
    </div>
  )
}
