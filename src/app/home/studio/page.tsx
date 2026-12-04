import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  ClipboardList,
  FileText,
  ListChecks,
  Mic2,
  PenLine,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react"
import { BRAND } from "@/lib/brand"
import { getUser } from "@/app/actions/auth"
import { resolveMemberTier } from "@/lib/studio-auth"
import { canUseStudio } from "@/lib/studio"
import "./studio-intro.css"

/**
 * 课程孵化间 · 介绍页。
 *
 * 为什么单独一页：工作台（/home/studio/workbench）一进来就是「粘贴文本」的输入框，
 * 没交代这是干什么的、产出什么、谁可以用 —— 新用户看不懂，老用户也说不清。
 * 这一页只做三件事：讲清楚它做什么、给出四步流程、说明权限，末尾才是「开始孵化」。
 *
 * 权限判断不在这一页做：介绍页要对所有人可见（它同时是会员权益的一部分），
 * 真正的门槛留在工作台与接口（`canUseStudio` / `resolveMemberTier`）。
 */
export const metadata: Metadata = {
  title: `课程孵化间 - ${BRAND.nameZh}`,
  robots: { index: false, follow: false },
}

const STEPS = [
  {
    n: "01",
    icon: Upload,
    title: "上传素材",
    desc: "粘一段课文、贴一份单词表，或传 PDF / Word / TXT（≤ 10MB）。中英混排也行。",
  },
  {
    n: "02",
    icon: Wand2,
    title: "AI 拆句",
    desc: "自动挑出适合练的句子，逐句生成中文翻译、逐词音标与词性。",
  },
  {
    n: "03",
    icon: PenLine,
    title: "你逐句审校",
    desc: "拆错、译偏、解释不到位的地方，逐句改、删、补，直到你认可。",
  },
  {
    n: "04",
    icon: BadgeCheck,
    title: "提交上架",
    desc: "提交后由我们复核，通过即进入课程广场，别的用户可以直接练。",
  },
]

const SOURCES = [
  {
    icon: BookOpen,
    title: "教材课文与单元",
    desc: "人教版、外研版、牛津等教材的词汇与单元范围，可转成跟读、听写练习（非官方授权，非教材原文）。",
  },
  {
    icon: ListChecks,
    title: "单词表与词表",
    desc: "单元词表、考试高频词表，拆成带例句和音标的逐词练习。",
  },
  {
    icon: ClipboardList,
    title: "真题与试卷",
    desc: "阅读、完形、七选五，按句子拆开练，比整篇刷题更容易发现问题。",
  },
  {
    icon: FileText,
    title: "长文与专栏",
    desc: "外刊段落、行业文章、自己的笔记，长文也能切成一口一个的句子。",
  },
]

const REASONS = [
  "练的是你真正要用的句子，不是别人编的通用例句。",
  "审校权在你手里：每一句的翻译、音标、讲解都归你定，AI 只是初稿。",
  "上架后进入课程广场，其他用户也能练；投稿内容不进搜索引擎，版权仍归你。",
]

export default async function StudioIntroPage() {
  const user = await getUser()
  const tier = user ? await resolveMemberTier(user.id) : "free"
  const isMember = canUseStudio(tier)

  return (
    <div className="si-page">
      {/* ── Hero ── */}
      <section className="si-hero">
        <span className="si-eyebrow">
          <Sparkles size={13} aria-hidden="true" />
          AI 创课坊 · 课程孵化间
        </span>
        <h1 className="si-h1">
          把自己的<span className="si-mark">课文</span>，变成能练的课
        </h1>
        <p className="si-lead">
          粘一段课文、一份单词表或一套真题进来，AI 逐句拆开：中文翻译、逐词音标与词性一次给全（练习时还支持 AI 语法讲解）。
          你逐句审校后提交上架到课程广场 —— 以后缺什么课，自己造。
        </p>

        <div className="si-cta-row">
          <Link href="/home/studio/workbench" className="si-btn si-btn--primary">
            {isMember ? "进入孵化工作台" : "开始孵化"}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <Link href="/home/store" className="si-btn si-btn--ghost">
            先逛逛课程广场
          </Link>
        </div>

        <p className="si-hero-note">会员专享（不含免费会员与体验会员）· 单份素材 ≤ 10MB · 审校完才会提交</p>
        {/*
          视频课不走孵化间。
          孵化间的产物是「Course → Lesson → Sentence」的句子课，视频课是另一套
          内容类型（courses.content_type = video，播 `/home/animation/[id]`），
          目前只能由我们这边上传。用户在选择素材之前就该知道这件事，别等到
          传了 20MB 的 mp4 才提示 —— 所以这句写在介绍页，不塞进错误提示。
        */}
        <p className="si-hero-note si-hero-note--sub">
          课程孵化间暂不支持视频课上传，如有需要请联系客服。
        </p>
      </section>

      {/* ── 四步流程 ── */}
      <section className="si-section">
        <div className="si-section-head">
          <h2 className="si-h2">从一份素材到一门课，四步</h2>
          <p className="si-sub">全程在浏览器里完成，不用装软件，也不用懂排版。</p>
        </div>

        <ol className="si-steps">
          {STEPS.map(({ n, icon: Icon, title, desc }) => (
            <li key={n} className="si-step">
              <span className="si-step-n">{n}</span>
              <span className="si-step-ico">
                <Icon size={17} aria-hidden="true" />
              </span>
              <b>{title}</b>
              <p>{desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ── 能孵化什么 ── */}
      <section className="si-section">
        <div className="si-section-head">
          <h2 className="si-h2">什么素材都能孵化</h2>
          <p className="si-sub">只要是英文句子组成的材料，都能拆成逐句练习。</p>
        </div>

        <div className="si-cards">
          {SOURCES.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="si-card">
              <span className="si-card-ico">
                <Icon size={18} aria-hidden="true" />
              </span>
              <b>{title}</b>
              <p>{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── 为什么值得 ── */}
      <section className="si-section">
        <div className="si-section-head">
          <h2 className="si-h2">为什么值得自己造一门</h2>
        </div>
        <ul className="si-reasons">
          {REASONS.map((r) => (
            <li key={r}>
              <Mic2 size={15} aria-hidden="true" />
              <span>{r}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* ── 权限（已开通会员不再重复劝购） ── */}
      {!isMember && (
        <section className="si-gate">
          <div>
            <b>课程孵化间面向会员开放</b>
            <p>免费会员与体验会员可以先逛课程广场；开通会员后即可上传素材、建课与审校。</p>
          </div>
          <Link href="/home/membership" className="si-btn si-btn--ghost">
            查看会员权益
          </Link>
        </section>
      )}

      {/* ── 底部 CTA ── */}
      <section className="si-foot">
        <h2 className="si-h2">准备好了就把第一份素材放进来</h2>
        <p className="si-sub">十分钟能审完一课，上架前可随时保存修改，审核通过即进入课程广场。</p>
        <Link href="/home/studio/workbench" className="si-btn si-btn--primary">
          {isMember ? "进入孵化工作台" : "开始孵化"}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </section>
    </div>
  )
}
