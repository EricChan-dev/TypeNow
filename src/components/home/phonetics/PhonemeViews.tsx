"use client"

/**
 * 音标总览的三种看法。三个视图共用同一份数据（`phonetics-view.ts`），
 * 差别只在「按什么排序 / 露出哪些字段」，不是三套数据。
 *
 *   速览   —— 一个音标一张卡：口型图 + 大号音标符号 + 助记名 + 一个例词；
 *   分类   —— 按舌位 / 发音方式 / 清浊排，每张卡里带口型图和唇·舌·声三行；
 *   单词   —— 每个音标的高频词，解决「知道符号但读不出词」。
 *
 * 所有视图都只管排版，不做判断 —— 分类名、分组顺序全部来自 `phonetics-view.ts`，
 * 这样加一个音标只需要改数据，不用动组件。
 *
 * 2026-11 第二次改版（用户要求）：
 *   · 「速览」吸收原来的「图标」视图（emoji 那一份本来只是速览的另一种长相），
 *     合并后音标字符和口型图占最大权重，助记名退成一行小字；
 *   · 「分类」吸收原来的「口型」视图 —— 分类是骨架，口型信息和口型图塞进卡片里；
 *   · 「六天」删掉（进度本来就在 localStorage，按天分组没人真按天学）。
 *
 * 口型图来自用户提供的《CC English 音标表》PDF（`src/lib/phoneme-mouth-images.ts`），
 * 图里自带「请记住：字母组合」和两条 ★ 发音说明，所以卡片里不用再配文字描述。
 */
import Image from "next/image"
import { Volume2 } from "lucide-react"
import type { PhonemeDetail } from "@/lib/phonetics-detail"
import {
  MANNER_GROUPS,
  PLACE_LABELS,
  PHONEME_ENTRIES,
  TYPE_LABELS,
  VOWEL_GRID_ROWS,
  VOWEL_POS_GROUPS,
  VOICING_PAIRS,
  entryOf,
  vowelAt,
  type PhonemeEntry,
} from "@/lib/phonetics-view"
import { phonemeMouthImage } from "@/lib/phoneme-mouth-images"
import { getWordImage } from "@/lib/word-images"

export interface ViewProps {
  onOpen: (ipa: string) => void
  onSpeak: (word: string) => void
}

/** 口型图：本地静态资源，走 next/image 的 unoptimized（48 张 webp，不划算过优化器） */
function MouthShot({
  ipa,
  className = "",
  width = 490,
  height = 203,
}: {
  ipa: string
  className?: string
  width?: number
  height?: number
}) {
  const src = phonemeMouthImage(ipa)
  if (!src) return null
  return (
    <Image
      src={src}
      alt={`${ipa} 的口型图`}
      width={width}
      height={height}
      unoptimized
      className={className}
    />
  )
}

function GroupHeading({ title, hint, count }: { title: string; hint?: string; count?: number }) {
  return (
    <>
      <div className="ph-section-head">
        <h3>{title}</h3>
        {count !== undefined && <b>{count} 个</b>}
      </div>
      {hint && <p className="ph-section-hint">{hint}</p>}
    </>
  )
}

/* ─────────────────────── ① 速览（原速览 + 原图标） ─────────────────────── */

export function OverviewView({ onOpen, onSpeak }: ViewProps) {
  return (
    <div>
      {(["vowel", "diphthong", "consonant"] as const).map((type) => {
        const items = PHONEME_ENTRIES.filter((e) => e.type === type)
        return (
          <section key={type} className="ph-section">
            <GroupHeading title={TYPE_LABELS[type]} count={items.length} />
            <div className="ph-ov-grid">
              {items.map(({ phoneme, detail }) => {
                const first = phoneme.examples[0]
                return (
                  <div key={phoneme.ipa} className="ph-ov-card">
                    <button
                      type="button"
                      className="ph-ov-main"
                      onClick={() => onOpen(phoneme.ipa)}
                    >
                      <MouthShot ipa={phoneme.ipa} className="ph-ov-img" />
                      <span className="ph-ov-ipa">{phoneme.ipa}</span>
                    </button>
                    <div className="ph-ov-body">
                      <button
                        type="button"
                        className="ph-ov-name"
                        onClick={() => onOpen(phoneme.ipa)}
                      >
                        {detail?.emoji && <em aria-hidden>{detail.emoji}</em>}
                        {phoneme.name}
                        <span>（{phoneme.mnemonic}）</span>
                      </button>
                      {first && (
                        <button
                          type="button"
                          className="ph-ov-word"
                          onClick={() => onSpeak(first.word)}
                          title={first.zh}
                        >
                          {first.word}
                          <Volume2 size={13} />
                        </button>
                      )}
                    </div>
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

/* ─────────────────────── ② 分类（原分类 + 原口型） ─────────────────────── */

/** 分类卡：口型图 + 音标 + 唇 / 舌 / 声三行，一把说清「这个音怎么发」 */
function ClassCard({ entry, onOpen }: { entry: PhonemeEntry; onOpen: (ipa: string) => void }) {
  const { phoneme, detail } = entry
  return (
    <div className="ph-cls-card">
      <button type="button" className="ph-cls-head" onClick={() => onOpen(phoneme.ipa)}>
        <span className="ph-cls-ipa">{phoneme.ipa}</span>
        <span className="ph-cls-name">
          {phoneme.name}
          {detail && <em aria-hidden>{detail.emoji}</em>}
        </span>
      </button>
      <button type="button" className="ph-cls-figure" onClick={() => onOpen(phoneme.ipa)}>
        <MouthShot ipa={phoneme.ipa} className="ph-cls-img" width={300} height={124} />
      </button>
      {detail && (
        <dl className="ph-cls-lines">
          <dt>唇</dt>
          <dd>{detail.mouthText.lips}</dd>
          <dt>舌</dt>
          <dd>{detail.mouthText.tongue}</dd>
          <dt>声</dt>
          <dd>{detail.mouthText.voice}</dd>
        </dl>
      )}
    </div>
  )
}

function ClassCardGrid({ ipas, onOpen }: { ipas: string[]; onOpen: (ipa: string) => void }) {
  return (
    <div className="ph-cls-grid">
      {ipas.map((ipa) => {
        const entry = entryOf(ipa)
        return entry ? <ClassCard key={ipa} entry={entry} onOpen={onOpen} /> : null
      })}
    </div>
  )
}

export function ClassifyView({ onOpen }: ViewProps) {
  return (
    <div>
      <section className="ph-section">
        <GroupHeading title="元音 · 按舌位前后" hint="舌头最高点在哪个位置，决定了这个音的性质。" />
        {VOWEL_POS_GROUPS.filter(
          (g) => g.vowelPos === "front" || g.vowelPos === "central" || g.vowelPos === "back"
        ).map((g) => (
          <div key={g.vowelPos} className="ph-group-card">
            <div className="ph-group-title">
              {g.label}
              <b>{g.ipas.length} 个</b>
            </div>
            <p className="ph-group-hint">{g.hint}</p>
            <ClassCardGrid ipas={g.ipas} onOpen={onOpen} />
          </div>
        ))}
      </section>

      <section className="ph-section">
        <GroupHeading
          title="元音 · 按口形变化"
          hint="双元音是把两个单元音连起来读，前重后轻。"
        />
        {VOWEL_POS_GROUPS.filter(
          (g) => g.vowelPos === "closing" || g.vowelPos === "centring"
        ).map((g) => (
          <div key={g.vowelPos} className="ph-group-card">
            <div className="ph-group-title">
              {g.label}
              <b>{g.ipas.length} 个</b>
            </div>
            <p className="ph-group-hint">{g.hint}</p>
            <ClassCardGrid ipas={g.ipas} onOpen={onOpen} />
          </div>
        ))}
      </section>

      <section className="ph-section">
        <GroupHeading
          title="元音 · 舌位表"
          hint="横向是舌头前后，纵向是舌头高低。同一格里的音听起来最像，也最容易混。"
        />
        <div className="ph-table-wrap">
          <table className="ph-table">
            <thead>
              <tr>
                <th>高低 \ 前后</th>
                <th>前</th>
                <th>中</th>
                <th>后</th>
              </tr>
            </thead>
            <tbody>
              {VOWEL_GRID_ROWS.map((row) => (
                <tr key={row.height}>
                  <td>{row.label}</td>
                  {(["front", "central", "back"] as const).map((pos) => {
                    const ipa = vowelAt(row.height, pos)
                    return (
                      <td key={pos}>
                        {ipa ? (
                          <button
                            type="button"
                            className="ph-vowel-cell"
                            onClick={() => onOpen(ipa)}
                          >
                            {ipa}
                          </button>
                        ) : (
                          <span className="ph-vowel-empty">—</span>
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

      <section className="ph-section">
        <GroupHeading
          title="辅音 · 按发音方式"
          hint="气是怎么出来的：堵住炸开、挤着摩擦、还是从鼻子走。"
        />
        {MANNER_GROUPS.map((g) => (
          <div key={g.manner} className="ph-group-card">
            <div className="ph-group-title">
              {g.label}
              <b>{g.ipas.length} 个</b>
              {g.manner === "affricate" && <em>国内教材单列，英式 44 音标不含</em>}
            </div>
            <p className="ph-group-hint">{g.hint}</p>
            <ClassCardGrid ipas={g.ipas} onOpen={onOpen} />
          </div>
        ))}
      </section>

      <section className="ph-section">
        <GroupHeading
          title="辅音 · 清浊成对"
          hint="左边声带不振动，右边振动。这一列记住，词尾 -s / -ed 的读音规则就不用背了。"
        />
        <div className="ph-pair-table">
          {VOICING_PAIRS.map((pair) => (
            <div key={pair.voiceless} className="ph-pair-row">
              <button type="button" onClick={() => onOpen(pair.voiceless)}>
                {pair.voiceless}
                <em>清</em>
              </button>
              <i>↔</i>
              <button type="button" className="is-voiced" onClick={() => onOpen(pair.voiced)}>
                {pair.voiced}
                <em>浊</em>
              </button>
              <em className="ph-place">{PLACE_LABELS[pair.place]}</em>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

/* ─────────────────────────── ③ 单词 ─────────────────────────── */

export function WordView({ onOpen, onSpeak }: ViewProps) {
  return (
    <div>
      <p className="ph-section-hint">
        每个音标下面列的是高频例词，点单词直接朗读；点音标进详情页，看它的口型、常见拼写和最小对立对。
      </p>
      <div className="ph-word-list">
        {PHONEME_ENTRIES.map(({ phoneme, detail }) => (
          <div key={phoneme.ipa} className="ph-word-card">
            <div className="ph-word-card-head">
              <button type="button" className="ph-word-ipa" onClick={() => onOpen(phoneme.ipa)}>
                {phoneme.ipa}
              </button>
              <span className="ph-word-name">{phoneme.name}</span>
              {detail && <em>{detail.letterPatterns.length} 种拼写</em>}
            </div>
            <ul>
              {phoneme.examples.map(({ word, zh }) => {
                const img = getWordImage(word)
                return (
                  <li key={word}>
                    <button type="button" onClick={() => onSpeak(word)} title={zh}>
                      {/* 词图：一图一义但并非每个词都有（CDN 清单里没有就返回 null）。
                          有图才渲染；CDN 上偶尔缺文件，onError 直接收起来，
                          不留一个灰块 —— 空占位比没有图更难看（词卡里定过这条）。
                          unoptimized：48 张卡一次最多 288 张小图，走优化器会打爆服务端。 */}
                      {img && (
                        <Image
                          src={img}
                          alt=""
                          width={44}
                          height={29}
                          unoptimized
                          className="ph-word-thumb"
                          onError={(e) => {
                            e.currentTarget.style.display = "none"
                          }}
                        />
                      )}
                      <b>{word}</b>
                      <span>{zh}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}

export type { PhonemeDetail }
