import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, BookOpen, CheckCircle2, HelpCircle, Sparkles } from "lucide-react"
import { MANUAL_SECTIONS } from "@/lib/manual"
import { BRAND } from "@/lib/brand"
import { ContactLink } from "@/components/auth/ContactLink"

export const metadata: Metadata = {
  title: `操作手册 - ${BRAND.nameZh}`,
  description: `${BRAND.nameZh} 使用指南：快速上手、打字与跟读快捷键、AI 口语对练、课程孵化间、会员与合伙人提现全流程说明。`,
}

/**
 * 公开操作手册页（/help）。
 *
 * 无需登录即可查看，既供老用户随时查阅，也方便客服答疑时直接发送锚点链接
 * （如 `/help#ai-talk`、`/help#studio`）。文案来自 `src/lib/manual.ts` 唯一事实源。
 */
export default function HelpManualPage() {
  return (
    <div className="mx-auto max-w-[880px] px-5 py-10 sm:px-6 sm:py-14">
      <header className="flex flex-col gap-3">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-primary">
          <BookOpen className="h-3.5 w-3.5" />
          使用文档
        </span>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">操作手册</h1>
        <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
          涵盖选课练习、快捷键、AI 口语、课程孵化间与会员/合伙人常见操作，按下方目录可直达对应章节。
        </p>

        {/* 目录快捷锚点 */}
        <nav
          aria-label="手册目录"
          className="mt-2 flex flex-wrap gap-2 rounded-2xl border border-border bg-card p-3.5"
        >
          {MANUAL_SECTIONS.map((sec, idx) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground/85 transition-colors hover:border-primary/40 hover:text-primary"
            >
              <span className="text-[11px] font-bold text-primary/70 tabular-nums">
                {String(idx + 1).padStart(2, "0")}
              </span>
              {sec.title}
            </a>
          ))}
        </nav>
      </header>

      <div className="mt-10 flex flex-col gap-8">
        {MANUAL_SECTIONS.map((sec, idx) => (
          <section
            key={sec.id}
            id={sec.id}
            className="scroll-mt-20 rounded-2xl border border-border bg-card p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary tabular-nums">
                    {idx + 1}
                  </span>
                  <h2 className="text-lg font-bold text-foreground">{sec.title}</h2>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{sec.summary}</p>
              </div>
              {sec.action && (
                <Link
                  href={sec.action.href}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground/85 transition-colors hover:border-primary/40 hover:text-primary"
                >
                  {sec.action.label}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>

            {sec.steps && sec.steps.length > 0 && (
              <ol className="mt-4 flex flex-col gap-2.5 border-t border-border/70 pt-4">
                {sec.steps.map((step, si) => (
                  <li key={step} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground/85">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      <strong className="mr-1 font-semibold text-foreground">第 {si + 1} 步：</strong>
                      {step}
                    </span>
                  </li>
                ))}
              </ol>
            )}

            {sec.tips && sec.tips.length > 0 && (
              <div className="mt-4 flex flex-col gap-3 border-t border-border/70 pt-4">
                {sec.tips.map((tip) => (
                  <div key={tip.q} className="rounded-xl bg-muted/50 px-4 py-3">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <HelpCircle className="h-3.5 w-3.5 shrink-0 text-primary" />
                      {tip.q}
                    </p>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{tip.a}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      {/* 底部衔接：更新日志 + 客服 */}
      <section className="mt-12 flex flex-col items-center gap-4 rounded-2xl border border-border bg-muted/60 px-6 py-8 text-center">
        <p className="text-sm leading-relaxed text-muted-foreground">
          还有没解决的问题？可以查看最新功能变化，或直接联系人工客服协助。
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/releases"
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary"
          >
            <Sparkles className="h-4 w-4 text-primary" />
            查看更新日志
          </Link>
          <ContactLink className="inline-flex items-center justify-center rounded-[10px] bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90">
            联系人工客服
          </ContactLink>
        </div>
      </section>
    </div>
  )
}
