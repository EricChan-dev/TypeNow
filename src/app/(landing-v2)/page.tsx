import { Suspense } from "react"
import Link from "next/link"
import type { Metadata } from "next"
import { AuthLink } from "@/components/layout/AuthLink"
import { ScrollToSection } from "@/components/layout/ScrollToSection"
import { InviteWelcomeModal } from "@/components/landing-v2/InviteWelcomeModal"
import { AppWindow } from "@/components/landing-v2/AppWindow"
import { ModeShot } from "@/components/landing-v2/ModeShot"
import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { COURSE_CATEGORIES } from "@/types/course"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { SITE_URL } from "@/lib/seo"

/**
 * 落地页 v2 —— 方案 08「应用即首页」。
 *
 * 设计思路：首屏不放插画、不放功能罗列，直接放一块**用 HTML 复刻的 App 界面**
 * （AppWindow），文案退到左边当配角。用户在 3 秒内看到的就是登录后真实要用的
 * 那一屏，而不是"又一个教育产品"的排版。
 *
 * ── 与旧落地页的关系 ──────────────────────────────────────────────────────
 *
 * 旧的落地页没有删、也没有改：它整体挪到了 `/classic`
 * （`src/app/(landing)/classic/page.tsx`，样式仍是 `(landing)/landing.css`）。
 * 两套界面各自独立，回退方式见 `(landing-v2)/layout.tsx` 顶部的说明。
 *
 * ── 版式上的三条硬约束（改文案时别踩） ────────────────────────────────────
 *
 * 1. 首屏 H1 的**两段式**：文案取自 `BRAND.slogan`，在全角逗号处断行，前半句
 *    纯黑、后半句染紫。这是主口号的排版契约（见 lib/brand.ts 里 slogan 的注释），
 *    所以文案一改，这里要跟着看断行是否还成立。
 * 2. App 界面里的数字（连对 12 / 42 WPM / 待复习 7）是**界面示意值**，不是产品
 *    宣称 —— 别把它们当成"我们的实测数据"往外说。要写真实产品数据（例如
 *    15w+ 高频词条、150+ 单词本）时，口径以线上旧版落地页为准，不要为了好看编。
 * 3. 三种玩法三块小界面（ModeShot）和首屏的 AppWindow 必须保持同一套深色语言，
 *    否则会看起来像三个不同产品的拼盘。
 */

export const metadata: Metadata = {
  title: BRAND.tabTitle,
  description: `${BRAND.nameZh}把枯燥的语法拆解成有趣的拼图游戏：单词拼图、键盘打字、AI 口语纠错三种模式，每天 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟。无需下载安装，打开浏览器即练。`,
}

/**
 * 首屏 H1 的两段式拆法（与旧落地页同一套约定）。
 *
 * 从 `BRAND.slogan` 派生而不是写字面量：改 slogan 一处即可，不会出现
 * 「品牌文案改了、首屏还是旧句」的漂移。若将来文案里没有逗号，第二段为空，
 * 首屏退化成一行纯黑文字，不会报错。
 */
const [HERO_LINE_1, HERO_LINE_2 = ""] = BRAND.slogan.split("，")

/**
 * 首屏界面下方的三条注解。
 *
 * 这一块讲的是**产品体验**，不是"我们怎么做的落地页"—— 第一版写成
 * 「这就是你每天打开的界面 / 落地页展示的不是插画……」这类自我说明，
 * 用户看不懂也不关心，已重写成用户视角的三句话。
 *
 * 01 后来又改过一次，记下来免得再踩：
 *   上一版 01 卖的是"没有摩擦"——「注册后直接进到这一屏：不用安装，也没有
 *   新手教程，从第一句话开始就在做真题」。用户否掉了，理由是**这个点宣传得不好**。
 *   原因其实很清楚：
 *     · "免安装/免教程"是**减少阻力**，不是**给出价值**，撑不起首屏第一块文案
 *       （而且首屏顶上的胶囊已经写了「无需下载安装 · 打开浏览器即玩」，重复）；
 *     · "做真题"是个**站不住的词**——我们练的是自建课程里的句子，不是考试真题；
 *     · "没有新手教程"读起来像"我们不管你"，负面联想。
 *   （那时换成「从看懂，到写出来」——卖"输出"。）
 *
 *   最终定的是**课程库**（用户第三次反馈：「要表现完善课程库」）：在线英语产品
 *   最常被质疑的就是"内容够不够用、要不要再买一套教材"。这一条正面回答它，
 *   数字全部来自生产库实测（见下面 COURSE_SNAPSHOT），下面还配了独立的课程库
 *   区块做证明 —— 注解负责"提出主张"，区块负责"拿出证据"。
 */
const ANNOTATIONS = [
  {
    no: "01",
    title: "从牛津树到考研",
    desc: "零基础、背单词、分级阅读、中小学同步、应试到实用，6 大类 46 个方向、700+ 门课程，不用另外找教材。",
  },
  {
    no: "02",
    title: "一句话，三种练法",
    desc: "横着拖词块、竖着敲键盘、再开口读一遍 —— 语序、拼写、发音一次过，进度记在同一个关卡。",
  },
  {
    no: "03",
    title: "练错的，会自动回来",
    desc: "答错的句子进复习队列，按遗忘曲线排下次时间，不用你自己定计划。",
  },
]

/**
 * 课程库的真实规模 —— **产品事实，不是文案修辞**。
 *
 * 口径：只读 COUNT，只数未软删数据。**2026-10-20 重测**：
 *   courses 未删               = 918      → 对外写「700+」
 *   lessons 未删               = 11,239   → 对外写「1.1 万+」
 *   sentences                  = 667,506  → 对外写「66 万+」
 *   courses.textbook_version 去重 = 18    → 「18 套教材版本」
 *   6 大类下 sub_category_key 去重 = 46，且 46 个方向都有课
 *
 * 上一版四项数是 2026-10-17 量的（740 / 16,824 / 546,667 / 18）。10-18 的
 * normalize / unsplit 批量软删把 lessons 从 16,824 压到 11,239，教材同步入库又
 * 把 sentences 抬到 667,506 —— 旧值继续挂着就是对外夸大，所以按实测换掉。
 *
 * 课程数量变了就改这里，别为了好看把 700+ 写成 1000+。重测 SQL：
 *   SELECT COUNT(*) FROM courses WHERE deleted_at IS NULL;
 *   SELECT COUNT(*) FROM lessons WHERE deleted_at IS NULL;
 *   SELECT COUNT(*) FROM sentences;
 *   SELECT COUNT(DISTINCT textbook_version) FROM courses
 *     WHERE deleted_at IS NULL AND textbook_version IS NOT NULL;
 *   SELECT category_key, COUNT(*) FROM courses
 *     WHERE deleted_at IS NULL GROUP BY category_key;
 */
const COURSE_SNAPSHOT = {
  courses: "700+",
  lessons: "1.1 万+",
  sentences: "66 万+",
  textbookVersions: 18,
  /** 各大类当前课程数（2026-10-20 重测，is_published=1 口径，与课程广场
   *  前台一致；六类合计 904 门 + 未归类 9 门 = 913 门已发布）。
   *  旧值 practical 298 / school_sync 193 / exam_prep 191 来自 10-17 快照，
   *  10-18 教材同步批量入库后已严重失真，故按实测整体替换。 */
  byCategory: {
    practical: 228,
    school_sync: 395,
    exam_prep: 121,
    graded_reading: 47,
    // 零基础 / 背单词 2026-10-20 才建分类，同日完成 113 门课程迁移。
    beginner: 7,
    vocabulary: 106,
  } as Record<string, number>,
  /** 每个大类补一句"标签里看不出来的"信息 */
  notes: {
    graded_reading: "原版分级体系，按难度一阶一阶往上爬",
    school_sync: "18 套教材版本：人教版 / 译林版 / 外研版 / 北师大版 / 沪教版…",
    exam_prep: "按考试题型与词汇范围组织，不是把词表倒给你",
    practical: "按真实场景组织，学完当周就能用上",
    beginner: "从音标怎么读开始，零基础不用先猜发音",
    vocabulary: "按词表本身组织：基础、中小学、考试、专业各有归属",
  } as Record<string, string>,
}

const MODES = [
  {
    kind: "puzzle" as const,
    pill: "逻辑构建 · 像搭积木",
    pillStyle: { background: "#fef3c7", color: "#b45309" },
    title: "单词拼图模式",
    desc: "把打乱的单词卡片拖成正确语序，直观感受句子的结构与成分逻辑，告别枯燥的语法规则。",
    reversed: false,
  },
  {
    kind: "typing" as const,
    pill: "肌肉记忆 · 拼写强化",
    pillStyle: { background: "#ede9fe", color: "#6244e0" },
    title: "键盘打字模式",
    desc: "指尖敲击完整句子，拼写、时态、标点一次性练进肌肉记忆。不是选择题，是要你写出来。",
    reversed: true,
  },
  {
    kind: "speech" as const,
    pill: "自信开口 · 智能纠错",
    pillStyle: { background: "#d1fae5", color: "#047857" },
    title: "语音口语模式",
    desc: "AI 语音识别与语法分析，实时给发音、时态打分。哪里读错、哪里时态错了，直接指出来。",
    reversed: false,
  },
]

const COMPARE = [
  {
    head: "只背单词",
    items: ["认识词，组不成句", "拼写靠选择题蒙", "复习计划自己排"],
    us: false,
  },
  {
    head: "只看语法课",
    items: ["规则背得下，开口说不出", "没有机会真的写一遍", "学完不知道练哪里"],
    us: false,
  },
  {
    head: BRAND.nameZh,
    items: [
      "从句子出发，词法语法一起练",
      "拖 / 打 / 说三种输入都要过",
      "错句自动进复习队列，按遗忘曲线排",
    ],
    us: true,
  },
]

/**
 * 站点级结构化数据（B2）—— WebSite + Organization 双节点，告诉搜索引擎与
 * AI 引擎「这个站是谁、叫什么、规范域名是什么」。GEO 的基本功：让模型在
 * 引用品牌口径时有权威锚点（配合 /llms.txt 与场景页/指南页的 FAQPage）。
 *
 * FAQPage 刻意不放这里 —— FAQ 富结果要求 JSON-LD 内容在页面上可见，
 * 落地页没有 FAQ 区块；可见 FAQ 的页面（/scenes/*、/guides/*）各自带自己的。
 * nameEn 在结构化数据里给出是安全的：JSON-LD 不进视觉稿，「喵学社不宣传
 * TypeNow」约束的是页面可见文案。
 */
const SITE_JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: BRAND.nameZh,
      alternateName: BRAND.nameEn,
      description: `${BRAND.nameZh}（TypeNow）：中译英打字练习网站，看中文、敲英文，把英语用出来。`,
      inLanguage: "zh-CN",
    },
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: BRAND.nameZh,
      alternateName: BRAND.nameEn,
      url: SITE_URL,
      logo: `${SITE_URL}/brand/icon.png`,
    },
  ],
})

export default function LandingV2Page() {
  return (
    <>
      {/* 站点级结构化数据（WebSite + Organization，口径见上方 SITE_JSON_LD 注释） */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SITE_JSON_LD }} />
      {/* ── 顶栏 ─────────────────────────────────────────────────── */}
      <header className="nav">
        <div className="wrap nav-in">
          <Link href="/" className="logo" aria-label={`${BRAND.nameZh} 首页`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.png" alt="" aria-hidden />
            <span className="name">{BRAND.lockup}</span>
          </Link>
          <nav className="nav-links" aria-label="页面导航">
            <a href="#app">产品界面</a>
            <a href="#features">三种玩法</a>
            <a href="#courses">课程库</a>
            <a href="#why">为什么不一样</a>
          </nav>
          <div className="nav-act">
            {/* 登录入口也按登录态分流：已登录 → /home，未登录 → /login（AuthLink 默认值）。 */}
            <AuthLink className="link-quiet">登录</AuthLink>
            <AuthLink className="btn btn-dark btn-sm">免费开始</AuthLink>
          </div>
        </div>
      </header>

      <main>
        {/* ── 首屏：左文案 + 右界面 ─────────────────────────────── */}
        <section className="hero" id="app">
          <div className="wrap">
            <div className="hero-grid">
              <div>
                <span className="eyebrow">无需下载安装 · 打开浏览器即玩</span>
                <h1 className="h1">
                  {HERO_LINE_1}
                  {HERO_LINE_2 ? "，" : ""}
                  <br />
                  <span className="violet">{HERO_LINE_2}</span>
                </h1>
                <p className="lede">
                  喵学社把枯燥的语法拆解成有趣的拼图游戏。每天 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，拼词、打字、开口说，把英语用出来。
                </p>
                <div className="hero-act">
                  <AuthLink className="btn btn-dark btn-lg">免费开始学习 →</AuthLink>
                  <a className="btn btn-lg" href="#features">
                    看看怎么玩
                  </a>
                </div>
                <div className="ticks">
                  <span className="tick">
                    <i>✓</i>每天免费练 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用
                  </span>
                  <span className="tick">
                    <i>✓</i>无需配置即刻上手
                  </span>
                  <span className="tick">
                    <i>✓</i>手机 / 平板 / 电脑全兼容
                  </span>
                </div>
              </div>

              <AppWindow />
            </div>

            {/* 三条注解 */}
            <div className="annot">
              {ANNOTATIONS.map((a) => (
                <div key={a.no}>
                  <span className="n">{a.no}</span>
                  <b>{a.title}</b>
                  <p>{a.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── 三种玩法 ───────────────────────────────────────────── */}
        <section className="sec" id="features">
          <div className="wrap">
            <div className="sec-head">
              <span className="eyebrow">三种玩法</span>
              <h2 className="h2">全方位攻克句法语感</h2>
              <p className="lede">
                告别单一枯燥的死记单词。同一句话，横着拖、竖着敲、开口说，三遍下来它就长在你身上了。
              </p>
            </div>

            <div className="features">
              {MODES.map((m) => (
                <article key={m.kind} className={m.reversed ? "feature rev" : "feature"}>
                  <div className="feature-txt">
                    <span className="pill" style={m.pillStyle}>
                      {m.pill}
                    </span>
                    <h3 className="h3">{m.title}</h3>
                    <p>{m.desc}</p>
                  </div>
                  <div className="feature-shot">
                    <ModeShot kind={m.kind} />
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── 课程库 ─────────────────────────────────────────────── */}
        <section className="sec" id="courses" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="sec-head">
              <span className="eyebrow">课程库</span>
              <h2 className="h2">6 大类 46 个方向，一套课程库全接住</h2>
              <p className="lede">
                从牛津树、RAZ 到中小学同步，从中高考、四六级到考研雅思，再到日常口语与商务职场 ——
                按你的学段和目标直接开练，不用再另外找教材。
              </p>
            </div>

            {/* 规模：全部是生产库实测值，口径见文件顶部的 COURSE_SNAPSHOT */}
            <div className="course-stats">
              <div>
                <b>{COURSE_SNAPSHOT.courses}</b>
                <span>门课程</span>
              </div>
              <div>
                <b>{COURSE_SNAPSHOT.lessons}</b>
                <span>节课</span>
              </div>
              <div>
                <b>{COURSE_SNAPSHOT.sentences}</b>
                <span>句练习语料</span>
              </div>
              <div>
                <b>{COURSE_SNAPSHOT.textbookVersions}</b>
                <span>套教材版本</span>
              </div>
            </div>

            {/* 大类卡片：标签直接来自 COURSE_CATEGORIES（分类改了这里跟着变），
                课程数来自同一时点的实测快照；快照里没有的大类显示「—」，
                需在该大类真正有课后再补 byCategory 数值与 notes */}
            <div className="courses">
              {COURSE_CATEGORIES.filter((cat) => cat.key !== "all").map((cat) => {
                const shown = cat.subCategories.slice(0, 6)
                const rest = cat.subCategories.length - shown.length
                return (
                  <article className="course-card" key={cat.key}>
                    <div className="hd">
                      <h3 className="h3">{cat.label}</h3>
                      <span className="cnt">
                        {COURSE_SNAPSHOT.byCategory[cat.key] ?? "—"} 门
                      </span>
                    </div>
                    <div className="course-tags">
                      {shown.map((sub) => (
                        <span key={sub.key}>{sub.label}</span>
                      ))}
                      {rest > 0 && <span className="more">+{rest}</span>}
                    </div>
                    {COURSE_SNAPSHOT.notes[cat.key] && (
                      <p className="note">{COURSE_SNAPSHOT.notes[cat.key]}</p>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        {/* ── 对比条 ─────────────────────────────────────────────── */}
        <section className="sec" id="why" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="sec-head">
              <h2 className="h2">为什么不是又一个背单词 App</h2>
            </div>
            <div className="compare">
              {COMPARE.map((c) => (
                <div key={c.head} className={c.us ? "us" : undefined}>
                  <p className="hd">{c.head}</p>
                  <ul>
                    {c.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── 结尾 CTA ───────────────────────────────────────────── */}
        <section className="sec" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="end">
              <div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/icon.png"
                  alt=""
                  aria-hidden
                  style={{ height: 44, marginBottom: 14 }}
                />
                <h2 className="h2">准备好开始你的英语游戏了吗？</h2>
                <p className="lede" style={{ marginTop: 12 }}>
                  无需下载安装，打开网页即刻开启练习。每天 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，体验轻松掌握地道英语的乐趣。
                </p>
                <div className="end-tags">
                  <span className="eyebrow">✓ 每天免费练 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用</span>
                  <span className="eyebrow">✓ 30 秒免注册上手</span>
                  <span className="eyebrow">✓ 多端全平台适配</span>
                </div>
              </div>
              <AuthLink className="btn btn-dark btn-lg">立即免费体验 →</AuthLink>
            </div>
          </div>
        </section>
      </main>

      {/* ── 页脚 ─────────────────────────────────────────────────── */}
      <footer className="foot">
        <div className="wrap">
          <div className="foot-in">
            <span className="logo sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/icon.png" alt="" aria-hidden />
              <span className="name">{BRAND.lockup}</span>
            </span>
            <span>{BRAND.tagline}</span>
            <nav className="foot-links" aria-label="协议与备案">
              <Link href="/terms">用户协议</Link>
              <Link href="/privacy">隐私政策</Link>
              <Link href="/children-privacy">儿童隐私</Link>
              <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">
                晋ICP备2026006473号
              </a>
            </nav>
          </div>
          <p className="copyright">© 2026 {brandLockupWithEn()}. 保留所有权利.</p>
        </div>
      </footer>

      {/* ?scroll=features 这类站内深链（定价页、帮助中心等处会用到）——与旧落地页一致 */}
      <Suspense fallback={null}>
        <ScrollToSection />
      </Suspense>

      {/*
        邀请弹窗（2026-11）：/ref/<code> 只写 ref_code cookie 再 302 回首页，
        由这里在正常首页上说明「谁邀请你、送几天」。没有 cookie 时它什么都不渲染，
        所以普通访客看到的仍然是一张干净的落地页（不影响首屏与 LCP）。
      */}
      <InviteWelcomeModal />
    </>
  )
}
