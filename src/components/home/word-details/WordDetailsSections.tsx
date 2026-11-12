"use client"

/**
 * 单词详解的「教学内容」区（AI 生成，13 段结构，见 `lib/word-details`）。
 *
 * 为什么单独一个组件：词条详情有两处入口 —— 练习页里的浮层
 * （`learn/WordDetailCard.tsx`）和查词页（`home/DictionaryClient.tsx`）。
 * 两边要展示的东西几乎一样，但排布不同（浮层要紧凑），所以这里只负责
 * **内容与顺序**，样式交给 `word-details.css` 的 `wd-*` 类，两处共用。
 *
 * 设计原则（照 typlingo 的词条页）：
 *   · 「这个词怎么用」优先于「这个词是什么」—— 搭配、短语、辨析在前，
 *     释义本身反而靠后（释义浮层头部已经有了）。
 *   · 空段直接不渲染，绝不留空标题。
 *   · 标点 / 引号一律不二次加工，模型给什么显示什么（它已经按中文写作要求输出）。
 *
 * `compact` 用于浮层：跳过与浮层已有区块重复的部分（发音、例句、词性释义）。
 */

import type { WordDetails } from "@/lib/word-details"
import "@/app/home/word-details.css"

interface Props {
  details: WordDetails | null | undefined
  /** 浮层模式：只保留浮层里没有的段（搭配 / 短语 / 辨析 / 词族 / 易混 / 提示） */
  compact?: boolean
}

/** 义项使用频率 → 小标签文案。空值不渲染。 */
const FREQUENCY_LABEL: Record<string, string> = {
  common: "常用",
  uncommon: "少见",
  rare: "罕用",
}

const LEVEL_LABEL: Record<string, string> = {
  basic: "基础",
  intermediate: "进阶",
  advanced: "高阶",
}

function Section({
  title,
  count,
  children,
}: {
  title: string
  count?: number
  children: React.ReactNode
}) {
  return (
    <section className="wd-section">
      <h4 className="wd-section__title">
        {title}
        {typeof count === "number" && count > 0 ? <span className="wd-section__count">{count}</span> : null}
      </h4>
      {children}
    </section>
  )
}

export function WordDetailsSections({ details, compact = false }: Props) {
  if (!details) return null

  const {
    pronunciation,
    wordClass,
    definitions,
    examples,
    collocations,
    commonPhrases,
    synonyms,
    antonyms,
    wordFamily,
    confusableWords,
    learningNotes,
    quickReview,
  } = details

  // 浮层里已经展示过「词性与释义」「例句」，compact 时跳过，避免同一屏重复两遍
  const showWordClass = !compact && wordClass.length > 0
  const showExamples = !compact && examples.length > 0
  const showPronunciation =
    !compact && (!!pronunciation.stressNote || !!pronunciation.us || !!pronunciation.uk)

  const hasQuick = !!quickReview.coreMeaning || !!quickReview.memoryTip
  if (
    !hasQuick &&
    !showWordClass &&
    !showExamples &&
    !showPronunciation &&
    definitions.length === 0 &&
    collocations.length === 0 &&
    commonPhrases.length === 0 &&
    synonyms.length === 0 &&
    antonyms.length === 0 &&
    wordFamily.length === 0 &&
    confusableWords.length === 0 &&
    learningNotes.length === 0
  ) {
    return null
  }

  return (
    <div className="wd-root">
      {hasQuick ? (
        <div className="wd-quick">
          {quickReview.coreMeaning ? (
            <p className="wd-quick__core">
              <span className="wd-quick__tag">一句话记住</span>
              {quickReview.coreMeaning}
            </p>
          ) : null}
          {quickReview.memoryTip ? (
            <p className="wd-quick__tip">
              <span className="wd-quick__tag wd-quick__tag--tip">记忆法</span>
              {quickReview.memoryTip}
            </p>
          ) : null}
        </div>
      ) : null}

      {showPronunciation ? (
        <Section title="发音要点">
          <div className="wd-pron">
            {pronunciation.us ? (
              <span className="wd-pron__item">
                <span className="wd-pron__label">美</span>
                {pronunciation.us}
              </span>
            ) : null}
            {pronunciation.uk ? (
              <span className="wd-pron__item">
                <span className="wd-pron__label">英</span>
                {pronunciation.uk}
              </span>
            ) : null}
          </div>
          {pronunciation.stressNote ? <p className="wd-note">{pronunciation.stressNote}</p> : null}
        </Section>
      ) : null}

      {showWordClass ? (
        <Section title="词性与用法">
          <ul className="wd-list">
            {wordClass.map((item, i) => (
              <li className="wd-list__row" key={`wc${i}`}>
                <span className="wd-pos">{item.partOfSpeech}</span>
                <span className="wd-list__main">{item.meaning}</span>
                {item.usageNote ? <span className="wd-list__sub">{item.usageNote}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {definitions.length > 0 ? (
        <Section title="详细释义" count={definitions.length}>
          <ul className="wd-list">
            {definitions.map((item, i) => (
              <li className="wd-list__row" key={`df${i}`}>
                <span className="wd-list__main">
                  {item.sense ? <b className="wd-sense">{item.sense}</b> : null}
                  {item.chinese}
                  {item.frequency && FREQUENCY_LABEL[item.frequency] ? (
                    <span className="wd-chip wd-chip--freq">{FREQUENCY_LABEL[item.frequency]}</span>
                  ) : null}
                </span>
                {item.context ? <span className="wd-list__sub">{item.context}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {showExamples ? (
        <Section title="分级例句">
          <ul className="wd-examples">
            {examples.map((item, i) => (
              <li className="wd-example" key={`ex${i}`}>
                <div className="wd-example__head">
                  {item.level && LEVEL_LABEL[item.level] ? (
                    <span className={`wd-chip wd-chip--${item.level}`}>{LEVEL_LABEL[item.level]}</span>
                  ) : null}
                  <span className="wd-example__en">{item.sentence}</span>
                </div>
                {item.translation ? <div className="wd-example__zh">{item.translation}</div> : null}
                {item.usageNote ? <div className="wd-example__note">{item.usageNote}</div> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {collocations.length > 0 ? (
        <Section title="常用搭配" count={collocations.length}>
          <ul className="wd-list">
            {collocations.map((item, i) => (
              <li className="wd-list__row" key={`co${i}`}>
                <span className="wd-list__main">
                  <b className="wd-phrase">{item.collocation}</b>
                  {item.meaning}
                </span>
                {item.example ? <span className="wd-list__sub wd-list__sub--en">{item.example}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {commonPhrases.length > 0 ? (
        <Section title="常用短语" count={commonPhrases.length}>
          <ul className="wd-list">
            {commonPhrases.map((item, i) => (
              <li className="wd-list__row" key={`ph${i}`}>
                <span className="wd-list__main">
                  <b className="wd-phrase">{item.phrase}</b>
                  {item.meaning}
                </span>
                {item.example ? <span className="wd-list__sub wd-list__sub--en">{item.example}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {synonyms.length > 0 ? (
        <Section title="同义词辨析" count={synonyms.length}>
          <ul className="wd-list">
            {synonyms.map((item, i) => (
              <li className="wd-list__row" key={`sy${i}`}>
                <span className="wd-list__main">
                  <b className="wd-phrase">{item.word}</b>
                  {item.meaning}
                </span>
                {item.difference ? <span className="wd-list__sub">{item.difference}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {antonyms.length > 0 ? (
        <Section title="反义词" count={antonyms.length}>
          <ul className="wd-list">
            {antonyms.map((item, i) => (
              <li className="wd-list__row" key={`an${i}`}>
                <span className="wd-list__main">
                  <b className="wd-phrase">{item.word}</b>
                  {item.meaning}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {wordFamily.length > 0 ? (
        <Section title="词族" count={wordFamily.length}>
          <ul className="wd-list">
            {wordFamily.map((item, i) => (
              <li className="wd-list__row" key={`wf${i}`}>
                <span className="wd-list__main">
                  <b className="wd-phrase">{item.word}</b>
                  {item.partOfSpeech ? <span className="wd-pos">{item.partOfSpeech}</span> : null}
                  {item.meaning}
                  {item.relationship ? <span className="wd-list__sub">{item.relationship}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {confusableWords.length > 0 ? (
        <Section title="易混词" count={confusableWords.length}>
          <ul className="wd-list">
            {confusableWords.map((item, i) => (
              <li className="wd-list__row" key={`cf${i}`}>
                <span className="wd-list__main">
                  <b className="wd-phrase">{item.word}</b>
                </span>
                {item.difference ? <span className="wd-list__sub">{item.difference}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {learningNotes.length > 0 ? (
        <Section title="学习提示">
          <ul className="wd-notes">
            {learningNotes.map((note, i) => (
              <li key={`ln${i}`}>{note}</li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  )
}

export default WordDetailsSections
