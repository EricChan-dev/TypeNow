import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { BRAND } from "@/lib/brand"
import { GUIDES, getGuide } from "@/lib/guide-content"
import { AuthLink } from "@/components/layout/AuthLink"
import { breadcrumbJsonLd, canonicalUrl, faqJsonLd } from "@/lib/seo"
import { SCENES } from "@/types"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"

/**
 * 学习指南页（/guides/[slug]）—— 方法论内容，GEO 语料同源。
 *
 * 内容本体在 lib/guide-content.ts（静态结构化数据，git 评审）；本页负责
 * 渲染、FAQPage/BreadcrumbList JSON-LD 与内链。渲染策略与场景页相同：
 * ISR 一天 + generateStaticParams 空数组（build 零 DB 依赖）。
 */

interface GuidePageProps {
  params: Promise<{ slug: string }>
}

export const revalidate = 86400

export async function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: GuidePageProps): Promise<Metadata> {
  const { slug } = await params
  const guide = getGuide(slug)
  if (!guide) return {}
  return {
    title: `${guide.title} - ${BRAND.nameZh}`,
    description: guide.description,
    alternates: { canonical: canonicalUrl(`/guides/${guide.slug}`) },
  }
}

export default async function GuidePage({ params }: GuidePageProps) {
  const { slug } = await params
  const guide = getGuide(slug)
  if (!guide) notFound()

  return (
    <div className="mx-auto max-w-[1000px] px-6 py-12 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            breadcrumbJsonLd([
              { name: "首页", path: "/" },
              { name: guide.title },
            ]),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd(guide.faqs)) }}
      />

      <p className="text-sm text-gray-500">学习指南 · 阅读约 {guide.readingMinutes} 分钟</p>
      <h1 className="mt-3 text-3xl font-bold sm:text-4xl">{guide.title}</h1>
      <p className="mt-4 text-gray-600">{guide.description}</p>

      {/* 目录锚点 */}
      <nav className="mt-8 rounded-lg bg-gray-50 p-5">
        <p className="text-sm font-medium text-gray-500">本篇目录</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-blue-600">
          {guide.sections.map((s, i) => (
            <li key={s.heading}>
              <a className="hover:underline" href={`#s${i}`}>
                {s.heading}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <article className="mt-10 space-y-10">
        {guide.sections.map((s, i) => (
          <section key={s.heading} id={`s${i}`}>
            <h2 className="text-xl font-bold">{s.heading}</h2>
            {s.paragraphs.map((p) => (
              <p key={p.slice(0, 24)} className="mt-3 leading-relaxed text-gray-700">
                {p}
              </p>
            ))}
            {s.bullets && (
              <ul className="mt-3 list-disc space-y-2 pl-6 text-gray-700">
                {s.bullets.map((b) => (
                  <li key={b.slice(0, 24)}>{b}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </article>

      <section className="mt-12">
        <h2 className="text-lg font-bold">常见问题</h2>
        <dl className="mt-4 space-y-4">
          {guide.faqs.map((f) => (
            <div key={f.q}>
              <dt className="font-medium text-gray-900">{f.q}</dt>
              <dd className="mt-1 text-gray-600">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-12 rounded-xl border-2 border-gray-900 p-8 text-center">
        <p className="text-xl font-bold">从今天的第一句开始</p>
        <p className="mt-2 text-gray-600">
          看中文、敲英文，每天免费练 {FREE_PRACTICE_MINUTES_PER_DAY} 分钟，全站课程完整可用。
        </p>
        <div className="mt-6">
          <AuthLink className="btn btn-dark btn-lg">免费开始练习 →</AuthLink>
        </div>
      </div>

      <nav className="mt-12">
        <h2 className="text-lg font-bold">继续阅读</h2>
        <ul className="mt-4 space-y-2">
          {GUIDES.filter((g) => g.slug !== guide.slug).map((g) => (
            <li key={g.slug}>
              <Link className="text-blue-600 hover:underline" href={`/guides/${g.slug}`}>
                {g.title}
              </Link>
            </li>
          ))}
        </ul>
        <h2 className="mt-8 text-lg font-bold">按场景练句子</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {SCENES.map((s) => (
            <Link
              key={s.key}
              href={`/scenes/${s.key}`}
              className="rounded-full border border-gray-200 px-4 py-1.5 text-sm transition-colors hover:border-gray-400"
            >
              {s.label}英语句子
            </Link>
          ))}
        </div>
      </nav>
    </div>
  )
}
