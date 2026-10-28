"use client"

/**
 * 单音详情 —— 一个音标的全部内容都在这一页，不再分屏。
 *
 * 结构顺序是照着「家长打开这一页想干什么」排的：
 *   ① 先听（右上角口音切换 + 连播）→ ② 看嘴怎么动（口型图）→ ③ 它属于哪一类（分类标签）
 *   → ④ 它长什么样（拼写形式 + 例词）→ ⑤ 我最可能错在哪（常见错误）→ ⑥ 练一下（对立对 + 练习入口）
 *   → ⑦ 想看真人 3D 口型再出去（外链）。
 *
 * 第一期内容（`tip` / `examples`）和第二期字段混排：缺第二期字段时整块隐藏，
 * 不会出现「这个音标没有口型图」的空窗。
 */
import { useState } from "react"
import { ArrowLeft, ExternalLink, FileText, Play, TriangleAlert, Volume2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { MANNER_LABELS, PLACE_LABELS, VOWEL_POS_LABELS } from "@/lib/phonetics-view"
import type { PhonemeEntry } from "@/lib/phonetics-view"
import { formatDuration, handoutOf, videoOf } from "@/lib/phoneme-videos"
import { MouthDiagram } from "./MouthDiagram"

/** 第三方 3D 口型动画（爱荷华大学 Sounds of Speech）。版权内容，站内只外链不缓存。 */
export const SOUNDS_OF_SPEECH_URL = "https://soundsofspeech.uiowa.edu/main/english"

export function PhonemeDetailView({
  entry,
  accent,
  onAccentChange,
  onSpeak,
  onBack,
  onPractice,
  mastery,
}: {
  entry: PhonemeEntry
  accent: "us" | "uk"
  onAccentChange: (a: "us" | "uk") => void
  onSpeak: (word: string) => void
  onBack: () => void
  onPractice: (ipa: string) => void
  mastery: number
}) {
  const { phoneme, detail } = entry
  // 视频是分批补齐的（英式素材缺 ts/dz/tr/dr），没有就整块不渲染。
  const video = videoOf(phoneme.ipa)
  // 讲义和视频是两条独立的可用性，可能只有其一。
  const handout = handoutOf(phoneme.ipa)
  // CDN 上文件被删/改名时不要留一个黑框，直接收起这一块。
  const [videoBroken, setVideoBroken] = useState(false)
  const showVideo = Boolean(video) && !videoBroken

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        返回音标表
      </button>

      {/* ① 头部 */}
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5">
              <span className="text-4xl font-bold leading-none text-foreground">{phoneme.ipa}</span>
              {detail && (
                <span className="text-2xl leading-none" aria-hidden>
                  {detail.emoji}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-sm text-foreground/70">
                {phoneme.name}（{phoneme.mnemonic}）
              </span>
              {detail && <ClassTags entry={entry} />}
            </div>
          </div>
          <div
            className="flex shrink-0 overflow-hidden rounded-lg border border-border"
            role="group"
            aria-label="口音切换"
          >
            {(["us", "uk"] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => onAccentChange(a)}
                className={cn(
                  "px-2.5 py-1 text-xs transition-colors",
                  accent === a ? "bg-sky-400/15 text-sky-400" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {a === "us" ? "美音" : "英音"}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-foreground/70">{phoneme.tip}</p>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onPractice(phoneme.ipa)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-400/10 px-3 py-1.5 text-xs font-medium text-sky-400 transition-colors hover:bg-sky-400/20"
          >
            <Play className="h-3.5 w-3.5" />
            练这个音
          </button>
          {mastery > 0 && (
            <span className="inline-flex items-center rounded-lg bg-background/70 px-2.5 py-1.5 text-[11px] text-foreground/50">
              掌握度 {mastery}%
            </span>
          )}
        </div>
      </div>

      {/* ② 口型 */}
      {detail && (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold text-foreground">怎么发这个音</h2>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex justify-center sm:justify-start">
              <MouthDiagram mouth={detail.mouth} size={170} />
            </div>
            <dl className="flex-1 space-y-2 text-xs leading-relaxed">
              <div className="flex gap-2">
                <dt className="w-1 shrink-0 rounded bg-sky-400/60" aria-hidden />
                <dd>
                  <span className="text-foreground/40">唇　</span>
                  <span className="text-foreground/75">{detail.mouthText.lips}</span>
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-1 shrink-0 rounded bg-emerald-400/60" aria-hidden />
                <dd>
                  <span className="text-foreground/40">舌　</span>
                  <span className="text-foreground/75">{detail.mouthText.tongue}</span>
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-1 shrink-0 rounded bg-amber-400/60" aria-hidden />
                <dd>
                  <span className="text-foreground/40">声　</span>
                  <span className="text-foreground/75">{detail.mouthText.voice}</span>
                </dd>
              </div>
            </dl>
          </div>
          {detail.glide && (
            <p className="mt-3 rounded-lg bg-background/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-foreground/60">
              双元音公式：由 <b className="text-sky-400">[{detail.glide[0]}]</b> 和{" "}
              <b className="text-sky-400">[{detail.glide[1]}]</b> 两个单音组成，
              [{detail.glide[0]}] 重读、[{detail.glide[1]}] 轻读，中间不能断开。
            </p>
          )}
        </section>
      )}

      {/* ②.5 教学视频 + 配套讲义 */}
      {(showVideo || handout) && (
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">看老师怎么发</h2>
            {showVideo && video && (
              <span className="text-[11px] text-foreground/35">{formatDuration(video.durationSec)}</span>
            )}
          </div>

          {showVideo && video && (
            <>
              {/* preload="none"：44 个视频合计 360MB，进详情页就预取会把流量打爆 */}
              <video
                className="mt-2 w-full rounded-lg bg-black/40"
                src={video.url}
                poster={video.posterUrl}
                controls
                playsInline
                preload="none"
                onError={() => setVideoBroken(true)}
              />
              <p className="mt-1.5 text-[11px] leading-relaxed text-foreground/40">
                先看嘴型再开口。跟读用下面的例词，一个词听三遍比自己念十遍有用。
              </p>
            </>
          )}

          {handout && (
            <a
              href={handout}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/60 px-2.5 py-1.5",
                "text-xs text-foreground/75 transition-colors hover:border-sky-400/40 hover:text-sky-400",
                showVideo && "mt-3",
              )}
            >
              <FileText className="h-3.5 w-3.5" />
              配套讲义（PDF）
              <ExternalLink className="h-3 w-3 opacity-50" />
            </a>
          )}
        </section>
      )}

      {/* ③ 拼写形式 */}
      {detail && detail.letterPatterns.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold text-foreground">常见拼写形式</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-foreground/40">
            同一个音有这么多写法，所以「按字母猜读音」一定会错 —— 这就是要学音标的原因。
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {detail.letterPatterns.map((p) => (
              <span
                key={p}
                className="rounded-md bg-background/70 px-2 py-1 font-mono text-[11px] text-foreground/70"
              >
                {p}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* ④ 例词 */}
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">高频例词</h2>
          <button
            type="button"
            onClick={() => {
              for (const [i, { word }] of phoneme.examples.entries()) {
                window.setTimeout(() => onSpeak(word), i * 900)
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-sky-400 transition-colors hover:bg-sky-400/10"
          >
            <Volume2 className="h-3 w-3" />
            连播
          </button>
        </div>
        <ul className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {phoneme.examples.map(({ word, zh }) => (
            <li key={word}>
              <button
                type="button"
                onClick={() => onSpeak(word)}
                className="flex w-full items-center gap-2 rounded-lg bg-background/60 px-2.5 py-1.5 text-left transition-colors hover:bg-sky-400/10"
              >
                <Volume2 className="h-3 w-3 shrink-0 text-sky-400/70" />
                <span className="text-xs font-medium text-foreground/85">{word}</span>
                <span className="text-[10px] text-foreground/35">{zh}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* ⑤ 常见错误 / 为什么难 */}
      {detail && (
        <section className="rounded-xl border border-amber-400/25 bg-amber-400/5 p-4">
          <div className="flex items-center gap-1.5">
            <TriangleAlert className="h-3.5 w-3.5 text-amber-400" />
            <h2 className="text-sm font-semibold text-foreground">最容易错在哪</h2>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-foreground/70">{detail.whyHard}</p>
          <ul className="mt-2 space-y-1">
            {detail.commonErrors.map((e) => (
              <li key={e} className="flex gap-1.5 text-[11px] leading-relaxed text-foreground/65">
                <span className="shrink-0 text-amber-400">·</span>
                {e}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ⑥ 最小对立对 */}
      {detail && detail.minimalPairs.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold text-foreground">最小对立对</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-foreground/40">
            两个词只差这一个音。能把它们听出来、读出来，这个音才算真的会了。
          </p>
          <ul className="mt-2 space-y-1.5">
            {detail.minimalPairs.map((pair) => (
              <li key={pair.word} className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSpeak(pair.word)}
                  className="rounded-lg bg-sky-400/10 px-2 py-1.5 text-left transition-colors hover:bg-sky-400/20"
                >
                  <span className="block text-xs font-medium text-foreground/85">{pair.word}</span>
                  <span className="block text-[10px] text-foreground/35">{pair.zh}</span>
                </button>
                <span className="text-[10px] text-foreground/25">vs</span>
                <button
                  type="button"
                  onClick={() => onSpeak(pair.against)}
                  className="rounded-lg bg-background/70 px-2 py-1.5 text-left transition-colors hover:bg-sky-400/10"
                >
                  <span className="block text-xs font-medium text-foreground/85">{pair.against}</span>
                  <span className="block text-[10px] text-foreground/35">{pair.againstZh}</span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => onPractice(phoneme.ipa)}
            className="mt-2.5 inline-flex items-center gap-1 rounded-lg bg-sky-400 px-2.5 py-1.5 text-[11px] font-medium text-white transition-opacity hover:opacity-90"
          >
            用这组词做听辨
          </button>
        </section>
      )}

      {/* ⑦ 外链视频 */}
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold text-foreground">想看真人 3D 口型</h2>
        <p className="mt-1 text-[11px] leading-relaxed text-foreground/50">
          爱荷华大学 Sounds of Speech 是公认最权威的发音口型库，每个音素都有 MRI 与真人录像。
          它是第三方版权内容，本站不缓存、不分发，只做外链。
        </p>
        <a
          href={SOUNDS_OF_SPEECH_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11px] text-foreground/70 transition-colors hover:border-sky-400/50 hover:text-sky-400"
        >
          打开 Sounds of Speech
          <ExternalLink className="h-3 w-3" />
        </a>
        <p className="mt-1.5 text-[10px] leading-relaxed text-foreground/35">
          进去后在音素表里找到 <b className="text-foreground/60">{phoneme.ipa}</b> 这个符号，点开就是它的口型动画。
        </p>
      </section>
    </div>
  )
}

function ClassTags({ entry }: { entry: PhonemeEntry }) {
  const { detail } = entry
  if (!detail) return null
  const tags: string[] = []
  if (detail.manner) tags.push(MANNER_LABELS[detail.manner])
  if (detail.place) tags.push(PLACE_LABELS[detail.place])
  if (detail.vowelPos) tags.push(VOWEL_POS_LABELS[detail.vowelPos])
  if (detail.manner && !detail.mouth.nasal) tags.push(detail.voiced ? "浊音" : "清音")
  return (
    <span className="flex flex-wrap items-center gap-1">
      {tags.map((t) => (
        <span key={t} className="rounded bg-background/70 px-1.5 py-0.5 text-[10px] text-foreground/45">
          {t}
        </span>
      ))}
    </span>
  )
}


