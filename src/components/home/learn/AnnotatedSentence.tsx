"use client"

import { useDeferredValue } from "react"
import { buildAnnotation } from "@/lib/annotated-sentence"
import type { Sentence } from "@/types"

/**
 * 句子的「单词视图」：每个词带中文、音标、词性，并可点击查词
 * （`.clickable-word` 由全局的 WordDetailCard 接管）。
 *
 * 为什么单独抽出来：这套标记原本只长在复习屏（`ReviewScreen`）里，
 * 而「按 ⌘A 看答案」的浮层用的是另一套**语法结构视图**（`StructuredAnswerView`）。
 * 用户反馈：看答案时想看的是「这句话由哪些单词组成、怎么读」，不是句法树 ——
 * 「把句子练习完成后的单词模式拿过来」。两边共用同一个组件，才不会日后又漂移出
 * 两套注音排版。
 *
 * 注音版延后到空闲时机再换（同步注音在 iPad 上会阻塞主线程 100–400ms），
 * 这里先渲纯文本、下一帧再换 —— 用同一套「先给内容，再补装饰」的顺序，
 * 慢设备上不会白屏。
 *
 * 判据是 `segments` 而不是 `words`：只要 `english` 非空，`buildAnnotation`
 * 就会产出 segments；词表为空时整句并成一个纯文本段。只有 `english` 本身为空
 * 才回落到纯文本。
 */
export function AnnotatedSentence({ sentence }: { sentence: Sentence | null }) {
  const annotation = useDeferredValue(buildAnnotation(sentence))

  if (annotation.segments.length === 0) {
    return <div className="answer-text-plain">{sentence?.english ?? ""}</div>
  }

  return (
    <div className="annotated-sentence">
      <div className={`sentence-line${annotation.hasPhonetics ? " has-phonetics" : ""}`}>
        {annotation.segments.map((seg, i) =>
          seg.kind === "plain" ? (
            <span className="sentence-plain" key={`p${i}`}>
              {seg.pieces.map((piece, j) => {
                if (piece.kind === "space") return piece.text
                if (piece.kind === "phonetic" && piece.phonetic) {
                  return (
                    <span className="sentence-word plain-with-phonetic" key={`pw${j}`}>
                      <span className="word-unit-plain">
                        <span className="word-phonetic">{piece.phonetic}</span>
                        <span className="word-text">
                          {piece.query ? (
                            <span className="clickable-word" data-word={piece.query}>
                              {piece.text}
                            </span>
                          ) : (
                            piece.text
                          )}
                        </span>
                      </span>
                    </span>
                  )
                }
                if (piece.query) {
                  return (
                    <span className="clickable-word" data-word={piece.query} key={`pc${j}`}>
                      {piece.text}
                    </span>
                  )
                }
                return piece.text
              })}
            </span>
          ) : (
            <span
              className={`sentence-word annotated${seg.word.contractionSuffix ? " contraction-suffix" : ""}`}
              key={seg.word.key}
            >
              <span className="word-unit" style={seg.word.styleVars as React.CSSProperties}>
                <span className="word-annotation">
                  {seg.word.chinese ? (
                    <div className="word-chip">
                      <div className="word-translation">{seg.word.chinese}</div>
                    </div>
                  ) : null}
                </span>
                {seg.word.phonetic ? (
                  <div className="word-phonetic">{seg.word.phonetic}</div>
                ) : annotation.hasPhonetics ? (
                  // 整句有音标但这个词没有 → 输出不可见占位，让中文翻译行对齐。
                  <div className="word-phonetic phonetic-placeholder" aria-hidden="true">
                    &nbsp;
                  </div>
                ) : null}
                <span className="word-text">
                  <span className="clickable-word" data-word={seg.word.text}>
                    {seg.word.text}
                  </span>
                </span>
                <div className="word-pos-label">{seg.word.posLabel}</div>
              </span>
            </span>
          ),
        )}
      </div>
    </div>
  )
}
