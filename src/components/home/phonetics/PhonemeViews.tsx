"use client"

/**
 * 音标总览的五种看法。五个视图共用同一份数据（`phonetics-view.ts`），
 * 差别只在「按什么排序 / 露出哪些字段」，不是五套数据。
 *
 *   速览   —— 先看全貌，建立「一共 48 个」的印象，点一下能听；
 *   图标   —— 用 emoji + 例词绑住音，解决「记不住符号」；
 *   分类   —— 按发音方式和部位排，解决「48 个孤立记不住」；
 *   单词   —— 每个音标的高频词，解决「知道符号但读不出词」；
 *   口型   —— 侧视剖面图，解决「听不出差别，因为嘴没动对」。
 *
 * 所有视图都只管排版，不做判断 —— 分类名、分组顺序全部来自 `phonetics-view.ts`，
 * 这样加一个音标只需要改数据，不用动五个组件。
 */
import { Volume2 } from "lucide-react"
import { cn } from "@/lib/utils"
import type { PhonemeDetail } from "@/lib/phonetics-detail"
import {
  MANNER_GROUPS,
  PLACE_LABELS,
  PHONEME_ENTRIES,
  TYPE_LABELS,
  VOICING_PAIRS,
  VOWEL_GRID_ROWS,
  VOWEL_POS_GROUPS,
  entryOf,
  vowelAt,
  type PhonemeEntry,
} from "@/lib/phonetics-view"
import { MouthDiagram } from "./MouthDiagram"

export interface ViewProps {
  onOpen: (ipa: string) => void
  onSpeak: (word: string) => void
}

/** 小音标按钮：音标符号 + 助记名，各处复用 */
function IpaChip({
  ipa,
  label,
  onOpen,
  className,
}: {
  ipa: string
  label?: string
  onOpen: (ipa: string) => void
  className?: string
}) {
  const entry = entryOf(ipa)
  return (
    <button
      type="button"
      onClick={() => onOpen(ipa)}
      className={cn(
        "group rounded-lg border border-border bg-card px-2 py-1.5 text-center transition-colors hover:border-sky-400/50 hover:bg-sky-400/5",
        className
      )}
    >
      <span className="block text-base font-semibold leading-tight text-foreground">{ipa}</span>
      {label !== undefined && (
        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
          {label || (entry?.phoneme.name ?? "")}
        </span>
      )}
    </button>
  )
}

function GroupHeading({ title, hint, count }: { title: string; hint?: string; count?: number }) {
  return (
    <div className="mb-2">
      <div className="flex items-baseline gap-1.5">
        <h3 className="text-sm font-medium text-foreground/70">{title}</h3>
        {count !== undefined && <span className="text-[11px] text-foreground/35">{count} 个</span>}
      </div>
      {hint && <p className="mt-0.5 text-[11px] leading-relaxed text-foreground/40">{hint}</p>}
    </div>
  )
}

/* ─────────────────────────── ① 速览 ─────────────────────────── */

export function ClassicView({ onOpen }: ViewProps) {
  return (
    <div className="space-y-5">
      {(["vowel", "diphthong", "consonant"] as const).map((type) => {
        const items = PHONEME_ENTRIES.filter((e) => e.type === type)
        return (
          <section key={type}>
            <GroupHeading title={TYPE_LABELS[type]} count={items.length} />
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {items.map(({ phoneme }) => (
                <button
                  key={phoneme.ipa}
                  type="button"
                  onClick={() => onOpen(phoneme.ipa)}
                  className="rounded-xl border border-border bg-card px-2 py-3 text-center transition-colors hover:border-sky-400/50 hover:bg-sky-400/5"
                >
                  <span className="block text-xl font-semibold text-foreground">{phoneme.ipa}</span>
                  <span className="mt-1 block truncate text-[11px] text-muted-foreground">
                    {phoneme.name}（{phoneme.mnemonic}）
                  </span>
                </button>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/* ─────────────────────────── ② 图标 ─────────────────────────── */

export function IconView({ onOpen, onSpeak }: ViewProps) {
  return (
    <div className="space-y-5">
      {(["vowel", "diphthong", "consonant"] as const).map((type) => {
        const items = PHONEME_ENTRIES.filter((e) => e.type === type)
        return (
          <section key={type}>
            <GroupHeading title={TYPE_LABELS[type]} count={items.length} />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {items.map(({ phoneme, detail }) => {
                const first = phoneme.examples[0]
                return (
                  <div
                    key={phoneme.ipa}
                    className="rounded-xl border border-border bg-card p-2.5 transition-colors hover:border-sky-400/40"
                  >
                    <button
                      type="button"
                      onClick={() => onOpen(phoneme.ipa)}
                      className="flex w-full items-center gap-2 text-left"
                    >
                      <span
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sky-400/10 text-lg
                          transition-transform duration-300 group-hover:scale-110 hover:rotate-6"
                        aria-hidden
                      >
                        {detail?.emoji ?? "🔤"}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-base font-semibold leading-tight text-foreground">
                          {phoneme.ipa}
                        </span>
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {phoneme.name}
                        </span>
                      </span>
                    </button>
                    {first && (
                      <button
                        type="button"
                        onClick={() => onSpeak(first.word)}
                        className="mt-2 flex w-full items-center justify-between gap-1 rounded-lg bg-background/60 px-2 py-1 text-left transition-colors hover:bg-sky-400/10"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[11px] font-medium text-foreground/80">
                            {first.word}
                          </span>
                          <span className="block truncate text-[10px] text-muted-foreground">{first.zh}</span>
                        </span>
                        <Volume2 className="h-3 w-3 shrink-0 text-sky-400" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/* ─────────────────────────── ③ 分类 ─────────────────────────── */

export function ClassifyView({ onOpen }: ViewProps) {
  return (
    <div className="space-y-5">
      <section>
        <GroupHeading title="元音 · 按舌位前后" hint="舌头最高点在哪个位置，决定了这个音的性质。" />
        <div className="space-y-2">
          {VOWEL_POS_GROUPS.filter((g) => g.vowelPos === "front" || g.vowelPos === "central" || g.vowelPos === "back").map(
            (g) => (
              <div key={g.vowelPos} className="rounded-xl border border-border bg-card p-2.5">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-xs font-medium text-foreground/70">{g.label}</span>
                  <span className="text-[10px] text-foreground/35">{g.ipas.length} 个</span>
                </div>
                <p className="mt-0.5 text-[10px] leading-relaxed text-foreground/40">{g.hint}</p>
                <div className="mt-1.5 grid grid-cols-6 gap-1.5">
                  {g.ipas.map((ipa) => (
                    <IpaChip key={ipa} ipa={ipa} label="" onOpen={onOpen} />
                  ))}
                </div>
              </div>
            )
          )}
        </div>
      </section>

      <section>
        <GroupHeading title="元音 · 按口形变化" hint="双元音是把两个单元音连起来读，前重后轻。" />
        <div className="space-y-2">
          {VOWEL_POS_GROUPS.filter((g) => g.vowelPos === "closing" || g.vowelPos === "centring").map((g) => (
            <div key={g.vowelPos} className="rounded-xl border border-border bg-card p-2.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-xs font-medium text-foreground/70">{g.label}</span>
                <span className="text-[10px] text-foreground/35">{g.ipas.length} 个</span>
              </div>
              <p className="mt-0.5 text-[10px] leading-relaxed text-foreground/40">{g.hint}</p>
              <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                {g.ipas.map((ipa) => (
                  <IpaChip key={ipa} ipa={ipa} label="" onOpen={onOpen} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <GroupHeading
          title="元音 · 舌位表"
          hint="横向是舌头前后，纵向是舌头高低。这是语音学最经典的二维表，也是竞品小程序的「经典版」用过的排法。"
        />
        <div className="overflow-x-auto rounded-xl border border-border bg-card p-2.5">
          <table className="w-full min-w-[300px] border-collapse text-center">
            <thead>
              <tr>
                <th className="p-1 text-[10px] font-normal text-foreground/35">高低 \ 前后</th>
                {(["front", "central", "back"] as const).map((p) => (
                  <th key={p} className="p-1 text-[10px] font-medium text-foreground/60">
                    {p === "front" ? "前" : p === "central" ? "中" : "后"}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {VOWEL_GRID_ROWS.map((row) => (
                <tr key={row.height}>
                  <td className="p-1 text-[10px] text-foreground/40">{row.label}</td>
                  {(["front", "central", "back"] as const).map((pos) => {
                    const ipa = vowelAt(row.height, pos)
                    return (
                      <td key={pos} className="p-0.5">
                        {ipa ? (
                          <button
                            type="button"
                            onClick={() => onOpen(ipa)}
                            className="w-full rounded bg-sky-400/10 py-1 text-xs font-semibold text-sky-400 transition-colors hover:bg-sky-400/20"
                          >
                            {ipa}
                          </button>
                        ) : (
                          <span className="block py-1 text-[10px] text-foreground/15">—</span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <GroupHeading title="辅音 · 按发音方式" hint="气是怎么出来的：堵住炸开、挤着摩擦、还是从鼻子走。" />
        <div className="space-y-2">
          {MANNER_GROUPS.map((g) => (
            <div key={g.manner} className="rounded-xl border border-border bg-card p-2.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-xs font-medium text-foreground/70">{g.label}</span>
                <span className="text-[10px] text-foreground/35">{g.ipas.length} 个</span>
                {g.manner === "affricate" && (
                  <span className="text-[10px] text-amber-400/80">国内教材单列，英式 44 音标不含</span>
                )}
              </div>
              <p className="mt-0.5 text-[10px] leading-relaxed text-foreground/40">{g.hint}</p>
              <div className="mt-1.5 grid grid-cols-6 gap-1.5">
                {g.ipas.map((ipa) => (
                  <IpaChip key={ipa} ipa={ipa} label="" onOpen={onOpen} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <GroupHeading
          title="辅音 · 清浊成对"
          hint="左边声带不振动，右边振动。这一列记住，词尾 -s / -ed 的读音规则就不用背了。"
        />
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-y-0">
            {VOICING_PAIRS.map((pair, i) => (
              <div key={pair.voiceless} className="contents">
                <div
                  className={cn(
                    "px-2 py-1.5 text-center",
                    i > 0 && "border-t border-border/60"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onOpen(pair.voiceless)}
                    className="text-sm font-semibold text-foreground hover:text-sky-400"
                  >
                    {pair.voiceless}
                  </button>
                  <span className="ml-1 text-[10px] text-foreground/35">清</span>
                </div>
                <div className={cn("px-1 py-1.5 text-[10px] text-foreground/25", i > 0 && "border-t border-border/60")}>
                  ↔
                </div>
                <div className={cn("px-2 py-1.5 text-center", i > 0 && "border-t border-border/60")}>
                  <button
                    type="button"
                    onClick={() => onOpen(pair.voiced)}
                    className="text-sm font-semibold text-sky-400 hover:opacity-80"
                  >
                    {pair.voiced}
                  </button>
                  <span className="ml-1 text-[10px] text-foreground/35">浊</span>
                </div>
                <div
                  className={cn(
                    "px-2 py-1.5 text-[10px] text-foreground/30",
                    i > 0 && "border-t border-border/60"
                  )}
                >
                  {PLACE_LABELS[pair.place]}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}

/* ─────────────────────────── ④ 单词 ─────────────────────────── */

export function WordView({ onOpen, onSpeak }: ViewProps) {
  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-foreground/40">
        每个音标下面列的是高频例词，点单词直接朗读。整行读完还读不顺，就进详情页看口型。
      </p>
      {PHONEME_ENTRIES.map(({ phoneme, detail }) => (
        <div key={phoneme.ipa} className="rounded-xl border border-border bg-card p-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpen(phoneme.ipa)}
              className="shrink-0 rounded-lg bg-sky-400/10 px-2 py-1 text-base font-semibold text-sky-400 transition-colors hover:bg-sky-400/20"
            >
              {phoneme.ipa}
            </button>
            <span className="text-xs text-foreground/60">{phoneme.name}</span>
            {detail && (
              <span className="ml-auto shrink-0 text-[10px] text-foreground/30">
                {detail.letterPatterns.length} 种拼写
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {phoneme.examples.map(({ word, zh }) => (
              <button
                key={word}
                type="button"
                onClick={() => onSpeak(word)}
                className="inline-flex items-baseline gap-1 rounded-md bg-background/70 px-1.5 py-1 transition-colors hover:bg-sky-400/10"
                title={zh}
              >
                <span className="text-xs font-medium text-foreground/80">{word}</span>
                <span className="text-[10px] text-foreground/35">{zh}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ─────────────────────────── ⑤ 口型 ─────────────────────────── */

function MouthCard({ entry, onOpen }: { entry: PhonemeEntry; onOpen: (ipa: string) => void }) {
  const { phoneme, detail } = entry
  if (!detail) return null
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => onOpen(phoneme.ipa)}
          className="shrink-0 text-xl font-semibold text-foreground transition-colors hover:text-sky-400"
        >
          {phoneme.ipa}
        </button>
        <span className="mt-1 flex-1 text-[11px] text-foreground/50">{phoneme.name}</span>
        <span className="shrink-0 text-lg" aria-hidden>
          {detail.emoji}
        </span>
      </div>
      <div className="mt-1 flex justify-center">
        <MouthDiagram mouth={detail.mouth} size={150} />
      </div>
      <dl className="mt-1 space-y-1 text-[11px] leading-relaxed">
        <div className="flex gap-1.5">
          <dt className="shrink-0 text-foreground/35">唇</dt>
          <dd className="text-foreground/65">{detail.mouthText.lips}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="shrink-0 text-foreground/35">舌</dt>
          <dd className="text-foreground/65">{detail.mouthText.tongue}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="shrink-0 text-foreground/35">声</dt>
          <dd className="text-foreground/65">{detail.mouthText.voice}</dd>
        </div>
      </dl>
    </div>
  )
}

export function MouthView({ onOpen }: ViewProps) {
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-amber-400/25 bg-amber-400/5 p-3">
        <p className="text-[11px] leading-relaxed text-foreground/65">
          剖面图是示意图，不是照片：右边是嘴唇，中间那条弧线是硬腭，下面鼓起来的是舌头，
          左边两条竖线是声带。<strong className="text-foreground/85">声带旁边有波纹 = 浊音（声带振动）；</strong>
          虚线是气流方向 —— 鼻音往上走，其余往右出去。
        </p>
      </div>
      {(["vowel", "diphthong", "consonant"] as const).map((type) => {
        const items = PHONEME_ENTRIES.filter((e) => e.type === type)
        return (
          <section key={type}>
            <GroupHeading title={TYPE_LABELS[type]} count={items.length} />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {items.map((entry) => (
                <MouthCard key={entry.phoneme.ipa} entry={entry} onOpen={onOpen} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export type { PhonemeDetail }
