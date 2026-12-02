import { Suspense } from "react"
import Link from "next/link"
import Image from "next/image"
import type { Metadata } from "next"
import { AuthLink } from "@/components/layout/AuthLink"
import { ScrollToSection } from "@/components/layout/ScrollToSection"
import { ContactLink } from "@/components/auth/ContactLink"
import { InviteWelcomeModal } from "@/components/landing-v2/InviteWelcomeModal"
import { AppWindow } from "@/components/landing-v2/AppWindow"
import { BRAND, brandLockupWithEn } from "@/lib/brand"
import { COURSE_CATEGORIES } from "@/types/course"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { PRACTICE_MODE_LABELS, type PracticeMode } from "@/lib/practice-mode"
import { VIDEO_MODE_LABELS, type VideoPracticeMode } from "@/lib/video-practice-mode"
import { SITE_URL, faqJsonLd, type FaqItem } from "@/lib/seo"
import { ICP_BEIAN } from "@/lib/site"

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
 * ── 2026-11 内容扩充（本次） ──────────────────────────────────────────────
 *
 * 产品在这几个月里长出了不少东西，而落地页还停在「三种玩法 + 课程库」：
 *
 *   · 文本课从「拼图 / 打字 / 口语」变成了**四种练法**
 *     （听写 / 拼图 / 学习 / 口语，见 lib/practice-mode.ts）—— 名字现在直接
 *     从 `PRACTICE_MODE_LABELS` 取，不再在页面里手写第二份；
 *   · 新增**视频跟练**（/home/animation，lib/video-practice-mode.ts 四条链路）；
 *   · 新增**趣学音标**（48 音标 + 口型图/视频）、**查单词**（词图 + 音标 + 单词本）、
 *     **知识库**（六个频道）；
 *   · 学习闭环（错题本 SM-2 / 单词本 / 打卡金币）此前只在 App 里，落地页没提。
 *
 * 于是补了 #features 四练法、#video 视频跟练、#tools 工具箱、#loop 学习闭环、
 * #who 适合谁、#faq 常见问题六段，并**修正了课程库的实测数字**（见
 * COURSE_SNAPSHOT —— 旧口径已失真，对外的规模数字必须按库里真实数量报）。
 *
 * ── 版式上的三条硬约束（改文案时别踩） ────────────────────────────────────
 *
 * 1. 首屏 H1 的**两段式**：文案取自 `BRAND.slogan`，在全角逗号处断行，前半句
 *    纯黑、后半句染紫。这是主口号的排版契约（见 lib/brand.ts 里 slogan 的注释），
 *    所以文案一改，这里要跟着看断行是否还成立。
 * 2. App 界面里的数字（连对 12 / 42 WPM / 待复习 7）是**界面示意值**，不是产品
 *    宣称 —— 别把它们当成"我们的实测数据"往外说。要写真实产品数据时，口径以
 *    这里的数据常量（COURSE_SNAPSHOT / TOOLS / FAQ）为准，不要为了好看编。
 * 3. 四种练法四块小界面（ModeShot）和首屏的 AppWindow 必须保持同一套深色语言，
 *    否则会看起来是几个不同产品的拼盘。
 */

/**
 * 落地页「真实界面」四张截图（2026-11 用户提供）。
 *
 * `public/landing/shots/*.webp` 都是从产品实际界面截的，不是画的 ——
 * 文件名对应能力：learning（学习模式/成分解析）、puzzle（拼图）、
 * fingering（指法键盘）、video（视频跟练的答案浮层）。
 *
 * ⚠️ 换图时同步改 `height`：Next/Image 要按真实比例占位，否则加载前后会跳版。
 */
const SHOTS = [
  {
    src: "/landing/shots/learning.webp",
    short: "学习模式",
    alt: "学习模式截图：一句话按谓语、宾语补足语、宾语分色标注，每个词带音标、词性与中文释义",
    height: 779,
  },
  {
    src: "/landing/shots/puzzle.webp",
    short: "拼图模式",
    alt: "拼图模式截图：中文题干与配图在上，下方是打乱顺序的 let's / open / the / window 词块",
    height: 695,
  },
  {
    src: "/landing/shots/fingering.webp",
    short: "指法键盘",
    alt: "指法练习截图：英文句子下方是虚拟键盘与双手指法提示，正在输入 it's morning",
    height: 727,
  },
  {
    src: "/landing/shots/video.webp",
    short: "视频跟练",
    alt: "视频跟练截图：小猪佩奇画面下方浮着逐词答案条（Sorry George it's only mud）与中文翻译",
    height: 695,
  },
] as const

export const metadata: Metadata = {
  title: BRAND.tabTitle,
  description: `${BRAND.nameZh}把中译英练成肌肉记忆：听写、拼图、逐句精讲、口语跟读四种练法，700+ 门课程与视频跟练，配 48 个音标、查词与错题复习。每天免费练 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟，打开浏览器即练。`,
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
 *     · "没有新手教程"读起来像"我们不管你了"，负面联想。
 *   最终定的是**课程库**（用户第三次反馈：「要表现完善课程库」）：在线英语产品
 *   最常被质疑的就是"内容够不够用、要不要再买一套教材"。这一条正面回答它，
 *   数字全部来自生产库实测（见下面 COURSE_SNAPSHOT）。
 *
 * 02 在 2026-11 随产品从「三种练法」改成「四种练法」，并把练习之外的
 * 音标/查词/复习写进 03 —— 注解只提主张，证据在下面的独立区块里。
 */
const ANNOTATIONS = [
  {
    no: "01",
    title: "从分级阅读到考研",
    desc: "零基础、背单词、分级阅读、中小学同步、应试到实用，6 大类 46 个方向、700+ 门课程，不用另外找教材。",
  },
  {
    no: "02",
    title: "一句话，四种练法",
    desc: "听写、拼图、逐句精讲、开口跟读 —— 同一句话从四个方向过一遍，语序、拼写、语法、发音一起练。",
  },
  {
    no: "03",
    title: "练错的，会自动回来",
    desc: "答错的句子进错题本，按遗忘曲线排下次时间；生词顺手收进单词本，不用你自己定计划。",
  },
]

/**
 * 课程库的真实规模 —— **产品事实，不是文案修辞**。
 *
 * 口径：只读 COUNT，只数未软删 + 已发布数据。**2026-10-29 重测**：
 *   courses 未删                       = 1,085  → 对外写「700+」
 *   courses 未删 + is_published = 1     = 731
 *   lessons 未删                       = 12,955 → 对外写「1.2 万+」
 *   sentences                          = 702,228 → 对外写「70 万+」
 *   courses.textbook_version 去重      = 18     → 「18 套教材版本」
 *   6 大类下 sub_category_key 去重     = 46，且 46 个方向都有课
 *
 * 上一版四项数是 2026-10-20 量的（918 / 11,239 / 667,506 / 18），
 * 10-18 那轮教材同步入库 + 10 月底的视频课与词书迁移之后，lessons 与
 * sentences 都又涨了一截；byCategory 里 practical / school_sync / exam_prep
 * 三个大类更是整体错位（旧值按"含未发布"的历史快照算的）。
 * **旧值继续挂着就是对外虚报规模**，所以按实测整体换掉。
 *
 * 课程数量变了就改这里，别为了好看把 700+ 写成 1000+。重测 SQL：
 *   SELECT COUNT(*) FROM courses WHERE deleted_at IS NULL;
 *   SELECT COUNT(*) FROM courses WHERE deleted_at IS NULL AND is_published = 1;
 *   SELECT COUNT(*) FROM lessons WHERE deleted_at IS NULL;
 *   SELECT COUNT(*) FROM sentences;
 *   SELECT COUNT(DISTINCT textbook_version) FROM courses
 *     WHERE deleted_at IS NULL AND textbook_version IS NOT NULL;
 *   SELECT category_key, COUNT(*) FROM courses
 *     WHERE deleted_at IS NULL AND is_published = 1 GROUP BY category_key;
 */
const COURSE_SNAPSHOT = {
  courses: "700+",
  lessons: "1.2 万+",
  sentences: "70 万+",
  textbookVersions: 18,
  /** 各大类已发布课程数（2026-10-29 重测，is_published=1 口径，与课程广场前台一致；
   *  text 729 + video 2 = 731）。 */
  byCategory: {
    practical: 103,
    school_sync: 317,
    exam_prep: 43,
    graded_reading: 47,
    beginner: 12,
    vocabulary: 207,
  } as Record<string, number>,
  /** 每个大类补一句"标签里看不出来的"信息 */
  notes: {
    graded_reading: "按牛津树、RAZ 等分级读物的难度体系编排的分级短篇，一阶一阶往上爬（非官方授权，非原书内容）",
    school_sync: "按人教版 / 译林版 / 外研版 / 北师大版 / 沪教版等教材的词汇范围编排（非官方授权，非教材原文）",
    exam_prep: "中考、高考、四六级、考研、雅思托福、KET/PET —— 按题型与词汇范围组织，不是把词表倒给你",
    practical: "商务职场、旅游、日常口语、听力口语、经典教材、电影与故事，学完当周就能用上",
    beginner: "从 48 个音标怎么读开始，零基础不用先猜发音",
    vocabulary: "基础、中小学、考试、专业与实用四类词书，按词表本身组织",
  } as Record<string, string>,
}

/**
 * 四种练法 —— **模式的 key 与名称都来自产品**（lib/practice-mode.ts），
 * 页面只写自己的卖点文案。产品改名时落地页跟着变，不会对不上。
 *
 * 顺序：拼图 → 学习 → 听写 → 口语。产品里的 `MODE_TAGS` 把听写标成「新手推荐」，
 * 但落地页的第一块要负责"让人看懂这是在学句子"，所以先摆「理语序」和「精讲」。
 */
const PRACTICE_CARDS: {
  mode: PracticeMode
  pill: string
  pillStyle: { background: string; color: string }
  desc: string
}[] = [
  {
    mode: "puzzle",
    pill: "理语序 · 像搭积木",
    pillStyle: { background: "#fef3c7", color: "#b45309" },
    desc: "把打乱的词块点成正确语序 —— 先看见句子的骨架，再谈语法规则。",
  },
  {
    mode: "learning",
    pill: "精讲 · 词汇与语法",
    pillStyle: { background: "#ede9fe", color: "#6244e0" },
    desc: "逐句拆开词汇、音标与句子结构，看懂了再动手写。长难句卡住时走这条。",
  },
  {
    mode: "dictation",
    pill: "磨耳朵 · 全键盘听写",
    pillStyle: { background: "#e0f2fe", color: "#0369a1" },
    desc: "只放声音、不给英文，听完把整句敲出来 —— 这是「听懂」和「听见」的差距。",
  },
  {
    mode: "speaking",
    pill: "开口 · 实时纠错",
    pillStyle: { background: "#d1fae5", color: "#047857" },
    desc: "跟读整句，AI 从发音与语调上给反馈：哪里读错、哪个音没到位。",
  },
]

/**
 * 视频跟练的四条链路 —— **只保留顺序与名称**。
 *
 * 2026-11 整合：原来每條都带一句描述，四条摞起来占掉大半屏，而上面的四练法
 * 已经把「同一句话四种练法」讲透了，这里再逐条解释就是重复。现在只作一排
 * chips 使用，名称仍取 `VIDEO_MODE_LABELS`（lib/video-practice-mode.ts）。
 */
const VIDEO_MODES: VideoPracticeMode[] = ["watch", "c2e", "dictation", "shadowing"]

/**
 * 配套设施里的「闭环」一行（错题本 / 单词本 / 打卡）。
 *
 * 2026-11 整合：原来是独立一段「学习闭环」，四个带序号的大块 + 说明文字；
 * 现在并进辅助设施里，只剩一行小卡 —— 每张卡一个名字 + 一句话，扫一眼就够。
 */
const LOOP_STEPS = [
  { k: "review", title: "错题本", short: "错句按遗忘曲线排队，复习到稳再移出" },
  { k: "wordbook", title: "单词本", short: "生词顺手收进来，单独回练" },
  { k: "checkin", title: "打卡与金币", short: "连对、正确率与趋势，按周看" },
]

/** 「适合谁」—— 四类人 + 他们真实的卡点，比罗列功能更接近用户的自我识别 */
const WHO = [
  {
    title: "零基础 · 音标还没过关",
    q: "二十六个字母都认识，一开口就跑调。",
    a: "从 48 个音标与拼读开始，配入门短句 —— 先敢读，再谈句子。",
  },
  {
    title: "中小学 · 课本学完还是写不出",
    q: "每个单元都学了，一到写句子就卡住。",
    a: "教材同步课按单元词汇范围排，练的是同范围的自编句子，不是教材原文。",
  },
  {
    title: "备考 · 翻译题憋不出完整句",
    q: "单词背了一摞，段落翻译还是写不满。",
    a: "中考、高考、四六级、考研、雅思托福按题型与词汇范围组织。",
  },
  {
    title: "职场 · 邮件能写、开口就卡",
    q: "邮件还能凑合，一开会就不敢说。",
    a: "商务职场、旅游与日常口语的场景句，配视频跟练的听与说。",
  },
]

/**
 * 常见问题 —— 同时是页面可见内容与 FAQPage 结构化数据（见文件下方 FAQ_JSON_LD）。
 *
 * 每条都必须是能兑现的：不确定的事实（比如"课程是不是真题"）就直说不是，
 * 把"规模/机制"讲清楚比给一个漂亮答案有用。免费额度一律插值常量。
 */
const FAQ: FaqItem[] = [
  {
    q: "免费能练到什么程度？",
    a: `每天 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用 —— 不是只放几节试听课。会员不限时长，并且每天送钻石，用于 AI 精讲与语音评测。`,
  },
  {
    q: "一定要用电脑吗？",
    a: "打字类练法（听写、拼图、中译英）需要键盘，建议用电脑；手机和平板可以看课程、跟读、复习错题与单词。",
  },
  {
    q: "课程是考试真题吗？",
    a: "不是真题。课程按学段、教材词汇范围与考试题型组织，练的是「把中文写成英文」这个能力，不是刷题。",
  },
  {
    q: "四种练法要都练一遍吗？",
    a: "不必。零基础建议先走「学习模式」把句子看懂，再用「拼图」理语序；想练耳朵走「听写」，想练开口走「口语」。每个课时的四种进度各自独立。",
  },
  {
    q: "视频跟练和文本课有什么区别？",
    a: "视频跟练以「一集」为单位：先看完，再逐句用观看 / 中译英 / 听写 / 跟读过一遍。文本课以「一句」为单位，四种练法随时切。",
  },
  {
    q: "练错的句子会一直留着吗？",
    a: "错句进错题本，按遗忘曲线排下次复习时间，连着复习到稳定后自动移出队列；生词可以单独收进单词本回练。",
  },
]

/**
 * 站点级结构化数据（B2）—— WebSite + Organization 双节点，告诉搜索引擎与
 * AI 引擎「这个站是谁、叫什么、规范域名是什么」。GEO 的基本功：让模型在
 * 引用品牌口径时有权威锚点（配合 /llms.txt 与场景页/指南页的 FAQPage）。
 *
 * nameEn 在结构化数据里给出是安全的：JSON-LD 不进视觉稿，「喵学未来不宣传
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
      description: `${BRAND.nameZh}：中译英打字练习网站，看中文、敲英文，把英语用出来。`,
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

/**
 * FAQPage —— 2026-11 之前这里**刻意没有**这一段，因为页面上没有 FAQ 区块，
 * 而 FAQ 富结果要求 JSON-LD 与可见内容一致。现在有了 #faq（两列全展开的
 * 问答），所以从同一个 `FAQ` 数组生成，正文与结构化数据不会再各说一套。
 */
const FAQ_JSON_LD = JSON.stringify(faqJsonLd(FAQ))

export default function LandingV2Page() {
  return (
    <>
      {/* 站点级结构化数据（WebSite + Organization，口径见上方 SITE_JSON_LD 注释） */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SITE_JSON_LD }} />
      {/* FAQ 结构化数据（与 #faq 区块同源，见 FAQ_JSON_LD 注释） */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: FAQ_JSON_LD }} />

      {/* ── 顶栏 ─────────────────────────────────────────────────── */}
      <header className="nav">
        <div className="wrap nav-in">
          <Link href="/" className="logo" aria-label={`${BRAND.nameZh} ${BRAND.nameEn} 首页`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/icon.png" alt="" aria-hidden />
            {/*
              中英双品牌（2026-11-23，用户要求）：中文是主标识，英文名以副行出现。
              英文单独一行而不是「喵学未来 · TypeNow」一行，是因为字标字号 25px 时
              一行拼到 190px 宽，会把右侧导航挤到换行；副行还能顺便承载
              typenow.cn 这个域名记忆点。
            */}
            <span className="name">
              <span className="name-zh">{BRAND.nameZh}</span>
              <span className="name-en">{BRAND.nameEn}</span>
            </span>
          </Link>
          <nav className="nav-links" aria-label="页面导航">
            <a href="#app">产品界面</a>
            <a href="#features">练法</a>
            <a href="#video">视频跟练</a>
            <a href="#courses">课程库</a>
            <a href="#tools">工具箱</a>
            <a href="#faq">常见问题</a>
          </nav>
          <div className="nav-act">
            {/* 登录入口也按登录态分流：已登录 → /home，未登录 → /login（AuthLink 默认值）。 */}
            <AuthLink className="link-quiet" cta="landing_nav_login">登录</AuthLink>
            <AuthLink className="btn btn-dark btn-sm" cta="landing_nav_cta">免费开始</AuthLink>
          </div>
        </div>
      </header>

      <main>
        {/* ── 首屏：左文案 + 右界面 ─────────────────────────────── */}
        <section className="hero" id="app">
          <div className="wrap">
            <div className="hero-grid">
              <div>
                <span className="eyebrow">无需下载安装 · 打开浏览器即练</span>
                <h1 className="h1">
                  {HERO_LINE_1}
                  {HERO_LINE_2 ? "，" : ""}
                  <br />
                  <span className="accent">{HERO_LINE_2}</span>
                </h1>
                <p className="lede">
                  看一句中文，把它写成英文。听写、拼图、逐句精讲、开口跟读四种练法，配上 700+ 门课程与视频跟练
                  —— 从看懂，到写得出。
                </p>
                <div className="hero-act">
                  <AuthLink className="btn btn-dark btn-lg" cta="landing_hero_cta">免费开始学习 →</AuthLink>
                  <a className="btn btn-lg" href="#features">
                    看看怎么练
                  </a>
                </div>
                <div className="ticks">
                  <span className="tick">
                    <i>✓</i>每天免费练 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用
                  </span>
                  <span className="tick">
                    <i>✓</i>零基础音标到考研，一套课程库全接住
                  </span>
                  <span className="tick">
                    <i>✓</i>电脑敲句子，手机平板看课、跟读、复习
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

        {/* ── 四种练法 ───────────────────────────────────────────── */}
        <section className="sec" id="features">
          <div className="wrap">
            <div className="sec-head">
              <span className="eyebrow">四种练法</span>
              <h2 className="h2">一句话，四个方向练透</h2>
              <p className="lede">
                同一句中文，可以只靠耳朵写下来、可以动手拼语序、可以逐词看清结构、也可以开口读出来。
                四种练法的进度各自独立，随时切。
              </p>
            </div>

            <div className="features">
              {PRACTICE_CARDS.map((m) => (
                <article key={m.mode} className="mode-card is-text">
                  <div className="txt">
                    <span className="pill" style={m.pillStyle}>
                      {m.pill}
                    </span>
                    <h3 className="h3">{PRACTICE_MODE_LABELS[m.mode]}</h3>
                    <p>{m.desc}</p>
                  </div>
                </article>
              ))}
            </div>

            {/*
              真实截图条（2026-11 整合）：原来单独占一整段（#shots），标题、
              lede、四张大图带说明 —— 和上面的四练法讲的是同一件事，页面因此
              又长又重复。现在缩成一行缩略图，说明文字一律删掉（要解释的上面
              已经解释了）；2026-11 用户又要求去掉「真界面 · 没有加滤镜」那行
              小字，所以这里**只剩图和四个模式名**，不再有引导语。
            */}
            <div className="shot-strip">
              <div className="shot-strip-row">
                {SHOTS.map((s) => (
                  <figure key={s.src}>
                    <Image
                      src={s.src}
                      alt={s.alt}
                      width={1200}
                      height={s.height}
                      sizes="(max-width: 760px) 44vw, 270px"
                      loading="lazy"
                    />
                    <figcaption>{s.short}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ── 视频跟练 ─────────────────────────────────────────────
            2026-11 整合：原来这里把「观看 / 中译英 / 听写 / 跟读」四条链路
            逐条列了一遍，播放器小样底下又用 chips 列了一遍 —— 加上上面的四练法，
            等于同一套玩法讲了三遍。现在只留一句「四种练法再过一遍」+ 一排 chips，
            视觉换成真实截图（比 HTML 小样更像证据，也少了一段绝对定位的标记）。
        */}
        <section className="sec" id="video" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="video-grid">
              <div className="video-txt">
                <span className="eyebrow">视频跟练</span>
                <h2 className="h2">看一集动画，把台词练成自己的</h2>
                <p className="lede">
                  分级动画、美剧台词、电影片段、名著简写 —— 一集只有几分钟。看完不算完，
                  同一句台词还能切成四种练法再过一遍。
                </p>
                <div className="vpills">
                  {VIDEO_MODES.map((m) => (
                    <span key={m}>{VIDEO_MODE_LABELS[m]}</span>
                  ))}
                </div>
              </div>

              <figure className="video-shot">
                <Image
                  src="/landing/shots/video.webp"
                  alt="视频跟练截图：动画暂停在台词上，画面底部浮着逐词答案与中文翻译"
                  width={1200}
                  height={695}
                  sizes="(max-width: 760px) 92vw, 520px"
                  loading="lazy"
                />
              </figure>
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
                从分级阅读到中小学同步，从中高考、四六级到考研雅思，再到日常口语与商务职场 ——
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
                <span>套教材词汇范围</span>
              </div>
            </div>
            <p className="stat-note">
              以上只统计课程库里已发布、未下架的课程与课时；对外数字一律向下取整。
            </p>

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

        {/* ── 学习工具：音标 / 查词 / 知识库 ──────────────────────── */}
        <section className="sec" id="tools" style={{ paddingTop: 0 }}>
          <div className="wrap">
            {/*
              2026-11 整合：原来是「学习工具」和「学习闭环」两段，各占一屏 ——
              前者讲音标/查词/知识库，后者讲练/判/复/记。两段都是"练句子之外的
              配套设施"，合成一段、两行小卡，页面直接短一屏。
            */}
            <div className="sec-head">
              <span className="eyebrow">配套设施</span>
              <h2 className="h2">卡住的地方配齐了，练过的也留得下</h2>
              <p className="lede">
                发音不准、单词不认识、语法没底 —— 各有一个专门的地方；练错的句子进错题本、
                生词进单词本、每天打卡攒金币。
              </p>
            </div>

            <div className="tools">
              <article className="tool">
                <div className="art" aria-hidden>
                  <span className="ipa-chip on">iː</span>
                  <span className="ipa-chip">æ</span>
                  <span className="ipa-chip">θ</span>
                  <span className="ipa-chip">ʃ</span>
                </div>
                <h3 className="h3">趣学音标</h3>
                <p>
                  48 个国际音标按常用教学顺序排好：20 个元音 + 28 个辅音。点一下符号就发音，
                  配口型剖面图、发音要点和例词 —— 先把音读对，再谈句子。
                </p>
              </article>

              <article className="tool">
                <div className="art" aria-hidden>
                  <div className="dict-mini">
                    <b>map</b>
                    <em>/mæp/</em>
                    <span>n. 地图 · 词图</span>
                  </div>
                </div>
                <h3 className="h3">查单词</h3>
                <p>
                  释义、例句、同义词一次给全，美式/英式音标各带朗读；一万多张「一图一义」的词图，
                  替单词在脑子里挂个画面，顺手就能收进单词本。
                </p>
              </article>

              <article className="tool">
                <div className="art" aria-hidden style={{ flexWrap: "wrap", alignContent: "center", gap: 6 }}>
                  <span className="kb-chip">国际音标</span>
                  <span className="kb-chip">16 时态</span>
                  <span className="kb-chip">核心语法</span>
                  <span className="kb-chip">词汇宝典</span>
                  <span className="kb-chip">常用句型</span>
                  <span className="kb-chip">日常英文</span>
                </div>
                <h3 className="h3">知识库</h3>
                <p>
                  国际音标、16 个时态、核心语法、词汇宝典、常用句型、日常英文六个频道 ——
                  练到哪儿卡住，就翻到那一块看一眼。
                </p>
              </article>
            </div>

            {/* 闭环：一行小卡，不再是独立一段 */}
            <div className="loop-mini">
              {LOOP_STEPS.map((s) => (
                <div key={s.k}>
                  <b>{s.title}</b>
                  <span>{s.short}</span>
                </div>
              ))}
            </div>
            <p className="loop-note">
              免费用户每天 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟；会员不限时长，每天另送钻石，用于 AI 精讲与语音评测。
            </p>
          </div>
        </section>

        {/* ── 适合谁 ─────────────────────────────────────────────── */}
        <section className="sec" id="who" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="sec-head">
              <span className="eyebrow">适合谁</span>
              {/* 原来写「卡在这四步之一」—— 那说的是已被合并掉的"练/判/复/记"四步，
                  现在这四张卡是四类人，标题跟着改成"卡点"，别让读者去找那四步。 */}
              <h2 className="h2">四种卡点，总有一个是你</h2>
            </div>
            <div className="who">
              {WHO.map((w) => (
                <article className="who-card" key={w.title}>
                  <b>{w.title}</b>
                  <p className="q">「{w.q}」</p>
                  <p className="a">{w.a}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── 常见问题 ───────────────────────────────────────────── */}
        <section className="sec" id="faq" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="sec-head">
              <span className="eyebrow">常见问题</span>
              <h2 className="h2">开始之前，你可能想知道</h2>
            </div>
            <dl className="faq">
              {FAQ.map((f) => (
                <div className="faq-item" key={f.q}>
                  <dt>{f.q}</dt>
                  <dd>{f.a}</dd>
                </div>
              ))}
            </dl>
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
                  从一句「我昨天把钥匙落在办公室了」开始。四种练法随你切换，练错的句子明天会自己回来找你。
                </p>
                <div className="end-tags">
                  <span className="eyebrow">✓ 每天免费练 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用</span>
                  <span className="eyebrow">✓ 无需下载，浏览器打开即练</span>
                  <span className="eyebrow">✓ 电脑练句子，手机看课复习</span>
                </div>
              </div>
              <AuthLink className="btn btn-dark btn-lg" cta="landing_footer_cta">立即免费体验 →</AuthLink>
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
              <span className="name">
                <span className="name-zh">{BRAND.nameZh}</span>
                <span className="name-en">{BRAND.nameEn}</span>
              </span>
            </span>
            <span>{BRAND.tagline}</span>
            <nav className="foot-links" aria-label="站内页面">
              <Link href="/features">功能介绍</Link>
              <Link href="/releases">更新日志</Link>
              <Link href="/guides/translation-practice">中译英怎么练</Link>
              <Link href="/scenes/daily">日常口语句集</Link>
            </nav>
            {/* 客服入口放页脚而不是悬浮球：落地页首屏要干净（LCP），悬浮球会压住
                报价与 CTA；而真正想找人问的访客本来就会扫到页脚。 */}
            <nav className="foot-links" aria-label="联系我们">
              <ContactLink>联系客服</ContactLink>
            </nav>
            <nav className="foot-links" aria-label="协议与备案">
              <Link href="/terms">用户协议</Link>
              <Link href="/privacy">隐私政策</Link>
              <Link href="/children-privacy">儿童隐私</Link>
              {ICP_BEIAN && (
                <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">
                  {ICP_BEIAN}
                </a>
              )}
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
