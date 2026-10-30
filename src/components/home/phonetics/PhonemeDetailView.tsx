"use client"

/**
 * 单音详情 —— 一个音标的全部内容都在这一页，不再分屏。
 *
 * 结构顺序是照着「家长打开这一页想干什么」排的（2026-11 按讲义《音标学练》重排）：
 *   ① 先听（口音切换 + 单音录音 + 连播）→ ② 看嘴怎么动（口型剖面图 + 唇/舌/声三行）
 *   → ③ 看老师怎么发（视频 + 讲义）→ ④ 它长什么样（常见拼写形式）
 *   → ⑤ 例词（带词图，可连播）→ ⑥ 拼一拼（先听单音、再听词）→ ⑦ 我最可能错在哪
 *   → ⑧ 练一下（最小对立对 + 练习入口）。
 *
 * 第一期内容（`tip` / `examples`）和第二期字段混排：缺第二期字段时整块隐藏，
 * 不会出现「这个音标没有口型图」的空窗。
 *
 * 关于「拼一拼」为什么不是讲义里那种纯音标串（[kɑ:] [stɑ:t]）：
 *   那种串需要有「单词 → 音标」的词典，仓库里没有这份数据，硬写就是编造。
 *   所以这里改成诚实的两个真实动作：先播这个音的单独录音，再播它在词里的读法
 *   —— 效果等价（听出「音」和「词」的关系），且素材是真的（48 条 m4a + TTS）。
 */
import { useState } from "react"
import Image from "next/image"
import { ArrowLeft, ExternalLink, FileText, Play, TriangleAlert, Volume2 } from "lucide-react"
import { MANNER_LABELS, PLACE_LABELS, VOWEL_POS_LABELS } from "@/lib/phonetics-view"
import type { PhonemeEntry } from "@/lib/phonetics-view"
import { formatDuration, handoutOf, videoOf } from "@/lib/phoneme-videos"
import { phonemeAudioUrl, playPhonemeAudio } from "@/lib/phoneme-audio"
import { getWordImage } from "@/lib/word-images"
import { MouthDiagram } from "./MouthDiagram"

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
  // 孤立单音录音（48 条自录）。缺这一条时不显示「听单音」按钮，而不是显示一个死按钮。
  const audioUrl = phonemeAudioUrl(phoneme.ipa)
  // CDN 上文件被删/改名时不要留一个黑框，直接收起这一块。
  const [videoBroken, setVideoBroken] = useState(false)
  const showVideo = Boolean(video) && !videoBroken

  /** 拼一拼：先放这个音的单独录音，再放它在词里的读法。 */
  const drill = (word: string) => {
    if (audioUrl) {
      playPhonemeAudio(audioUrl, () => onSpeak(word))
      window.setTimeout(() => onSpeak(word), 700)
    } else {
      onSpeak(word)
    }
  }

  return (
    <div>
      <button type="button" className="ph-back" onClick={onBack}>
        <ArrowLeft size={15} />
        返回音标表
      </button>

      {/* ① 头部：符号 + 名字 + 分类 + 口音切换 + 三个动作 */}
      <div className="ph-hero">
        <div className="ph-hero-ipa">{phoneme.ipa}</div>
        <div className="ph-hero-body">
          <div className="ph-hero-name">
            {phoneme.name}（{phoneme.mnemonic}）
            {detail && <em aria-hidden>{detail.emoji}</em>}
            {detail && <ClassTags entry={entry} />}
            <span className="ph-seg" role="group" aria-label="口音切换">
              {(["us", "uk"] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  className={accent === a ? "on" : undefined}
                  onClick={() => onAccentChange(a)}
                >
                  {a === "us" ? "美音" : "英音"}
                </button>
              ))}
            </span>
          </div>

          <p className="ph-lead">{phoneme.tip}</p>

          <div className="ph-acts">
            <button type="button" className="ph-act" onClick={() => onPractice(phoneme.ipa)}>
              <Play size={14} />
              练这个音
            </button>
            {audioUrl && (
              <button
                type="button"
                className="ph-act is-ghost"
                onClick={() => playPhonemeAudio(audioUrl, () => onSpeak(phoneme.examples[0].word))}
              >
                <Volume2 size={14} />
                听单音
              </button>
            )}
            <button
              type="button"
              className="ph-act is-ghost"
              onClick={() => {
                for (const [i, { word }] of phoneme.examples.entries()) {
                  window.setTimeout(() => onSpeak(word), i * 900)
                }
              }}
            >
              <Volume2 size={14} />
              连播例词
            </button>
            {mastery > 0 && (
              <span className="ph-act is-plain">掌握度 {mastery}%</span>
            )}
          </div>
        </div>
      </div>

      {/* ② 发音要领：口型图 + 唇 / 舌 / 声 */}
      {detail && (
        <section className="ph-block">
          <h2>怎么发这个音</h2>
          <div className="ph-mouth-row">
            <MouthDiagram mouth={detail.mouth} size={190} />
            <dl className="ph-mouth-lines">
              <i style={{ background: "var(--ph-accent)" }} aria-hidden />
              <p>
                <b>唇　</b>
                {detail.mouthText.lips}
              </p>
              <i style={{ background: "var(--ph-ok)" }} aria-hidden />
              <p>
                <b>舌　</b>
                {detail.mouthText.tongue}
              </p>
              <i style={{ background: "var(--ph-warn)" }} aria-hidden />
              <p>
                <b>声　</b>
                {detail.mouthText.voice}
              </p>
            </dl>
          </div>
          {detail.glide && (
            <p className="ph-glide">
              双元音公式：由 <b>[{detail.glide[0]}]</b> 和 <b>[{detail.glide[1]}]</b>{" "}
              两个单音组成，[{detail.glide[0]}] 重读、[{detail.glide[1]}] 轻读，中间不能断开。
            </p>
          )}
        </section>
      )}

      {/* ③ 视频 + 讲义 */}
      {(showVideo || handout) && (
        <section className="ph-block">
          <h2>
            看老师怎么发
            {showVideo && video && <span>{formatDuration(video.durationSec)}</span>}
          </h2>
          {showVideo && video && (
            <>
              {/* preload="none"：44 个视频合计 360MB，进详情页就预取会把流量打爆 */}
              <video
                className="ph-video"
                src={video.url}
                poster={video.posterUrl}
                controls
                playsInline
                preload="none"
                onError={() => setVideoBroken(true)}
              />
              <p className="ph-block-note">
                先看嘴型再开口。跟读用下面的例词，一个词听三遍比自己念十遍有用。
              </p>
            </>
          )}
          {handout && (
            <a className="ph-link" href={handout} target="_blank" rel="noopener noreferrer">
              <FileText size={14} />
              配套讲义（PDF）
              <ExternalLink size={12} style={{ opacity: 0.5 }} />
            </a>
          )}
        </section>
      )}

      {/* ④ 常见拼写形式 */}
      {detail && detail.letterPatterns.length > 0 && (
        <section className="ph-block">
          <h2>常见拼写形式</h2>
          <p className="ph-block-note">
            同一个音有这么多写法，所以「按字母猜读音」一定会错 —— 这就是要学音标的原因。
          </p>
          <div className="ph-patterns">
            {detail.letterPatterns.map((p) => (
              <span key={p}>{p}</span>
            ))}
          </div>
        </section>
      )}

      {/* ⑤ 例词（带词图） */}
      <section className="ph-block">
        <h2>
          高频例词
          <span>点词朗读</span>
        </h2>
        <div className="ph-words">
          {phoneme.examples.map(({ word, zh }) => {
            const img = getWordImage(word)
            return (
              <button key={word} type="button" className="ph-word-row" onClick={() => onSpeak(word)}>
                {/* 同单词视图：有图才渲染，CDN 缺文件时收起来不留灰块。 */}
                {img && (
                  <Image
                    src={img}
                    alt=""
                    width={44}
                    height={30}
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
            )
          })}
        </div>
      </section>

      {/* ⑥ 拼一拼：先听单音，再听它在词里怎么念 */}
      {audioUrl && (
        <section className="ph-block">
          <h2>
            拼一拼
            <span>音 + 词</span>
          </h2>
          <p className="ph-block-note">
            点一个词，先播这个音的单独录音，再播它在词里的读法 —— 听出「音」和「词」的对应。
          </p>
          <div className="ph-syl">
            {phoneme.examples.map(({ word }) => (
              <button key={word} type="button" onClick={() => drill(word)}>
                <Volume2 size={13} />
                {word}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ⑦ 常见错误 */}
      {detail && (
        <section className="ph-warn">
          <h2>
            <TriangleAlert size={15} />
            最容易错在哪
          </h2>
          <p>{detail.whyHard}</p>
          <ul>
            {detail.commonErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </section>
      )}

      {/* ⑧ 最小对立对 */}
      {detail && detail.minimalPairs.length > 0 && (
        <section className="ph-block">
          <h2>最小对立对</h2>
          <p className="ph-block-note">
            两个词只差这一个音。能把它们听出来、读出来，这个音才算真的会了。
          </p>
          <div className="ph-pairs">
            {detail.minimalPairs.map((pair) => (
              <div key={pair.word} className="ph-pair-line">
                <button type="button" onClick={() => onSpeak(pair.word)}>
                  <b>{pair.word}</b>
                  <span>{pair.zh}</span>
                </button>
                <i>vs</i>
                <button type="button" onClick={() => onSpeak(pair.against)}>
                  <b>{pair.against}</b>
                  <span>{pair.againstZh}</span>
                </button>
              </div>
            ))}
          </div>
          <button type="button" className="ph-act" style={{ marginTop: 12 }} onClick={() => onPractice(phoneme.ipa)}>
            <Play size={14} />
            用这组词做听辨
          </button>
        </section>
      )}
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
    <>
      {tags.map((t) => (
        <span key={t} className="ph-tag">
          {t}
        </span>
      ))}
    </>
  )
}
