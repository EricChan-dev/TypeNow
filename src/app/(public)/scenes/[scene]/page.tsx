import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { SCENES } from "@/types"
import { BRAND } from "@/lib/brand"
import { AuthLink } from "@/components/layout/AuthLink"
import { getSceneContent, SENTENCES_PER_SCENE } from "@/lib/public-content"
import { breadcrumbJsonLd, canonicalUrl, faqJsonLd, type FaqItem } from "@/lib/seo"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { GUIDES } from "@/lib/guide-content"

/**
 * 场景落地页（/scenes/[scene]）—— 线1 SEO 的主战场。
 *
 * ── 这一页为什么存在 ────────────────────────────────────────────────────────
 *
 * 全站此前只有 7 个静态 URL 可被收录（见 sitemap.ts），搜索「日常英语口语
 * 常用句」这类场景词时没有落地页可排。本页把「场景词 + 中英对照例句」做成
 * 未登录可读的真实内容：20 句句子来自课程库（口径见 lib/public-content.ts），
 * 配逐词释义摘要、FAQ、场景互链与注册 CTA。
 *
 * 渲染策略：ISR（revalidate 一天）。generateStaticParams 返回空数组 ——
 * 构建期不渲染任何场景页，build 不依赖数据库；首访时渲染并缓存，
 * DB 不可用时页面降级为「纯介绍 + 内链」而不是 500（getSceneContent 的
 * 契约，见其文件头）。
 */

interface ScenePageProps {
  /** Next 15+：动态段 params 是 Promise，页面与元数据都要 await。 */
  params: Promise<{ scene: string }>
}

/** 内容只随课程库变化，一天重渲染一次足够。 */
export const revalidate = 86400

/** 空数组回退：六个场景全部走首访 ISR，构建期零 DB 查询。 */
export async function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: ScenePageProps): Promise<Metadata> {
  const { scene: key } = await params
  const scene = SCENES.find((s) => s.key === key)
  if (!scene) return {}
  return {
    title: `${scene.label}英语句子 · 中英对照与逐词解析 - ${BRAND.nameZh}`,
    description: `${scene.label}场景常用英语句子，中英对照、逐词解析、意群切分。${scene.description}，每天免费练 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟。`,
    alternates: { canonical: canonicalUrl(`/scenes/${scene.key}`) },
  }
}

export default async function ScenePage({ params }: ScenePageProps) {
  const { scene: key } = await params
  const scene = SCENES.find((s) => s.key === key)
  if (!scene) notFound()

  const content = await getSceneContent(key)
  const sentences = content?.sentences ?? []

  // FAQ 与页面下方可见的 <dl> 一一对应（JSON-LD 的内容必须是可见内容，
  // 这是 Google FAQ 富结果与 AI 引擎引用的共同前提）。
  const faqs: FaqItem[] = [
    {
      q: `${scene.label}英语从哪里开始练？`,
      a: `${scene.description}。建议从短句开始：先练 2–6 个词的基础表达，正确率稳定后再加长句子。${
        sentences.length > 0 ? `本页的 ${sentences.length} 句就是按词数从短到长排列的。` : ""
      }`,
    },
    {
      q: `每天练多少${scene.label}英语合适？`,
      a: "每天 15–30 分钟即可，重点是先想后敲、错了必改。坚持每天一练，比单次练很久更有效。",
    },
    {
      q: `这些${scene.label}句子可以免费学吗？`,
      a: `可以。本页句子公开可读；注册后每天可免费练习 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用，会员不限时长。`,
    },
    {
      q: `${scene.label}英语句子有逐词解析吗？`,
      a: "有。每个句子都提供逐词释义与意群切分，敲完即时判分，错句自动进入错词本安排复习。",
    },
  ]

  return (
    <div className="mx-auto max-w-[1000px] px-6 py-12 sm:py-16">
      {/* 结构化数据：面包屑 + 本页 FAQ */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            breadcrumbJsonLd([
              { name: "首页", path: "/" },
              { name: `${scene.label}英语句子` },
            ]),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd(faqs)) }}
      />

      <p className="text-sm text-gray-500">
        <span
          className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
          style={{ backgroundColor: scene.color }}
        />
        {scene.labelEn} · 学习场景
      </p>
      <h1 className="mt-3 text-3xl font-bold sm:text-4xl">
        {scene.label}场景英语句子 · 中英对照
      </h1>
      <p className="mt-4 text-gray-600">
        {scene.description}。
        {content
          ? `站内现有 ${content.courseCount} 门${scene.label}相关课程，以下句子按词数从短到长选取：`
          : "以下例句整理中，也可以先从学习方法入手。"}
      </p>

      {sentences.length > 0 ? (
        <ol className="mt-10 space-y-6">
          {sentences.map((s) => (
            <li
              key={`${s.chinese}|${s.english}`}
              className="rounded-lg border border-gray-200 p-5"
            >
              <p className="text-lg font-semibold text-gray-900">{s.english}</p>
              <p className="mt-1 text-gray-600">{s.chinese}</p>
              {s.words.length > 0 && (
                <p className="mt-3 flex flex-wrap gap-2 text-sm">
                  {s.words.slice(0, 8).map((w, i) => (
                    <span
                      key={`${w.english}-${i}`}
                      className="rounded bg-gray-100 px-2 py-0.5 text-gray-600"
                    >
                      {w.english}
                      {w.chinese ? ` ${w.chinese}` : ""}
                    </span>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-10 rounded-lg border border-dashed border-gray-300 p-8 text-center text-gray-500">
          例句内容整理中，可以先看看下面的学习方法。
        </p>
      )}

      <div className="mt-12 rounded-xl border-2 border-gray-900 p-8 text-center">
        <p className="text-xl font-bold">
          把今天这 {sentences.length > 0 ? sentences.length : SENTENCES_PER_SCENE} 句练熟
        </p>
        <p className="mt-2 text-gray-600">
          看中文、敲英文：逐词解析、意群切分、错词本复习。每天免费练{" "}
          {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用。
        </p>
        <div className="mt-6">
          <AuthLink className="btn btn-dark btn-lg">免费开始练习 →</AuthLink>
        </div>
      </div>

      <nav className="mt-12">
        <h2 className="text-lg font-bold">其他场景</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {SCENES.filter((s) => s.key !== scene.key).map((s) => (
            <Link
              key={s.key}
              href={`/scenes/${s.key}`}
              className="rounded-lg border border-gray-200 p-4 transition-colors hover:border-gray-400"
            >
              <p className="font-medium">{s.label}英语句子</p>
              <p className="mt-1 text-sm text-gray-500">{s.labelEn}</p>
            </Link>
          ))}
        </div>
      </nav>

      <nav className="mt-10">
        <h2 className="text-lg font-bold">学习方法</h2>
        <ul className="mt-4 space-y-2">
          {GUIDES.map((g) => (
            <li key={g.slug}>
              <Link className="text-blue-600 hover:underline" href={`/guides/${g.slug}`}>
                {g.title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section className="mt-12">
        <h2 className="text-lg font-bold">关于{scene.label}英语的常见问题</h2>
        <dl className="mt-4 space-y-4">
          {faqs.map((f) => (
            <div key={f.q}>
              <dt className="font-medium text-gray-900">{f.q}</dt>
              <dd className="mt-1 text-gray-600">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}
