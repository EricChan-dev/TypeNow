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
 *
 * 2026-11 改版：整份换成 `.ph-*` 语义类（src/app/home/phonetics/phonetics.css）。
 * 原来用的是 Tailwind 工具类（text-[10px] / sky-400），而站内其它页没有这两个尺度，
 * 这正是用户说的「和网站其它页面不搭」。同时补了两处内容：
 *   速览格子第三行直接给一个例词（原来只有助记名，看了也不知道词长什么样）；
 *   单词视图的例词带词图（`getWordImage`，命中 CDN 清单才有，没图就不占位）。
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
import { getWordImage } from "@/lib/word-images"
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
}: {
  ipa: string
  label?: string
  onOpen: (ipa: string) => void
}) {
  const entry = entryOf(ipa)
  return (
    <button type="button" className="ph-chip" onClick={() => onOpen(ipa)}>
      <b>{ipa}</b>
      <span>{label || (entry?.phoneme.name ?? "")}</span>
    </button>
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

/* ─────────────────────────── ① 速览 ─────────────────────────── */

export function ClassicView({ onOpen }: ViewProps) {
  return (
    <div>
      {(["vowel", "diphthong", "consonant"] as const).map((type) => {
        const items = PHONEME_ENTRIES.filter((e) => e.type === type)
        return (
          <section key={type} className="ph-section">
            <GroupHeading title={TYPE_LABELS[type]} count={items.length} />
            <div className="ph-grid">
              {items.map(({ phoneme }) => (
                <button
                  key={phoneme.ipa}
                  type="button"
                  className="ph-cell"
                  onClick={() => onOpen(phoneme.ipa)}
                >
                  <b>{phoneme.ipa}</b>
                  <span>
                    {phoneme.name}（{phoneme.mnemonic}）
                  </span>
                  {phoneme.examples[0] && (
                    <em className="ph-cell-word">{phoneme.examples[0].word}</em>
                  )}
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
    <div>
      {(["vowel", "diphthong", "consonant"] as const).map((type) => {
        const items = PHONEME_ENTRIES.filter((e) => e.type === type)
        return (
          <section key={type} className="ph-section">
            <GroupHeading title={TYPE_LABELS[type]} count={items.length} />
            <div className="ph-icon-grid">
              {items.map(({ phoneme, detail }) => {
                const first = phoneme.examples[0]
                return (
                  <div key={phoneme.ipa} className="ph-icon-card">
                    <button
                      type="button"
                      className="ph-icon-head"
                      onClick={() => onOpen(phoneme.ipa)}
                    >
                      <span className="ph-emoji" aria-hidden>
                        {detail?.emoji ?? "🔤"}
                      </span>
                      <span className="ph-icon-txt">
                        <b>{phoneme.ipa}</b>
                        <span>{phoneme.name}</span>
                      </span>
                    </button>
                    {first && (
                      <button type="button" className="ph-wordchip" onClick={() => onSpeak(first.word)}>
                        <span className="ph-wordchip-txt">
                          <b>{first.word}</b>
                          <span>{first.zh}</span>
                        </span>
                        <Volume2 size={14} className="ph-wordchip-ico" />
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
            <div className="ph-chips">
              {g.ipas.map((ipa) => (
                <IpaChip key={ipa} ipa={ipa} label="" onOpen={onOpen} />
              ))}
            </div>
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
            <div className="ph-chips">
              {g.ipas.map((ipa) => (
                <IpaChip key={ipa} ipa={ipa} label="" onOpen={onOpen} />
              ))}
            </div>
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
            <div className="ph-chips">
              {g.ipas.map((ipa) => (
                <IpaChip key={ipa} ipa={ipa} label="" onOpen={onOpen} />
              ))}
            </div>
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

/* ─────────────────────────── ④ 单词 ─────────────────────────── */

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

/* ─────────────────────────── ⑤ 口型 ─────────────────────────── */

function MouthCard({ entry, onOpen }: { entry: PhonemeEntry; onOpen: (ipa: string) => void }) {
  const { phoneme, detail } = entry
  if (!detail) return null
  return (
    <div className="ph-mouth-card">
      <div className="ph-mouth-head">
        <button type="button" onClick={() => onOpen(phoneme.ipa)}>
          {phoneme.ipa}
        </button>
        <span>
          {phoneme.name} · {phoneme.mnemonic}
        </span>
        <em aria-hidden>{detail.emoji}</em>
      </div>
      <div className="ph-mouth-figure">
        <MouthDiagram mouth={detail.mouth} size={150} />
      </div>
      <dl className="ph-mouth-dl">
        <dt>唇</dt>
        <dd>{detail.mouthText.lips}</dd>
        <dt>舌</dt>
        <dd>{detail.mouthText.tongue}</dd>
        <dt>声</dt>
        <dd>{detail.mouthText.voice}</dd>
      </dl>
    </div>
  )
}

export function MouthView({ onOpen }: ViewProps) {
  return (
    <div>
      <div className="ph-legend">
        剖面图是示意图，不是照片：右边是嘴唇，中间那条弧线是硬腭，下面鼓起来的是舌头，左边两条竖线是声带。
        <strong>声带旁边有波纹 = 浊音（声带振动）；</strong>
        虚线是气流方向 —— 鼻音往上走，其余往右出去。
      </div>
      {(["vowel", "diphthong", "consonant"] as const).map((type) => {
        const items = PHONEME_ENTRIES.filter((e) => e.type === type)
        return (
          <section key={type} className="ph-section">
            <GroupHeading title={TYPE_LABELS[type]} count={items.length} />
            <div className="ph-mouth-grid">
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
