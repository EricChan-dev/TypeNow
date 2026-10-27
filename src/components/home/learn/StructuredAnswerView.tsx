/**
 * 结构化答案视图的展示层。
 *
 * 本仓是把答案 HTML 交给 React 渲染，而不是拼字符串再 `innerHTML` 进
 * `#sentenceHintContent` / 复习屏容器；同一套 DOM 换 React 输出，
 * 好处是题库里的句子（用户可编辑）不需要自己写转义。
 *
 * **类名与嵌套结构不能动** —— 移植过来的 `practice.css` 里
 * `.structured-answer` / `.answer-component` / `.component-*` 那几族
 * 全靠这些类名生效：
 *
 *   有标签：
 *     <span class="answer-component component-<type>[ contraction-suffix]"
 *           data-word-start data-word-end>
 *       <span class="component-label">主语</span>
 *       <span class="component-text"><span class="clickable-word" data-word>…</span>标点</span>
 *       [<span class="component-phonetics">音标</span> | 占位 span]
 *       [<span class="component-meaning">成分释义</span>]
 *     </span>
 *
 *   无标签：
 *     <span class="answer-component-plain[ contraction-suffix]" data-word-start data-word-end>
 *       <span class="clickable-word" data-word>…</span>[标点][<span class="component-phonetics">…</span>]
 *     </span>
 *
 * 注意「有标签」分支把音标放在 `.component-text` **之后**、
 * `.component-meaning` 之前；「无标签」分支则把音标直接接在文本后面。
 * 顺序不同是因为两套 CSS 的 flex 排列方向不同，顺序不能换。
 */
import { useState } from "react"
import type { StructuredAnswer, StructuredPart } from "@/lib/structured-answer"

/** 一个成分里的文本段（可点单词会被包成 `.clickable-word`）。 */
function PartText({ part }: { part: StructuredPart }) {
  return (
    <>
      {part.tokens.map((t, i) =>
        t.query ? (
 // `data-word` 是查词键（原形），查词弹层按它取词
          <span className="clickable-word" data-word={t.query} key={i}>
            {t.text}
          </span>
        ) : (
          <span key={i}>{t.text}</span>
        ),
      )}
      {/*
        句末标点补在最后一个非空成分的文本里（不是它的外面）——
 标点写在 `.component-text` 内部，好让它跟着词一起排列。
      */}
      {part.trailingPunctuation ? (
        <span className="answer-terminal-punctuation">{part.trailingPunctuation}</span>
      ) : null}
    </>
  )
}

function Phonetics({ part }: { part: StructuredPart }) {
  if (part.phonetics.length > 0) {
    return <span className="component-phonetics">{part.phonetics.join(" ")}</span>
  }
  // 缩写后缀（'s / 're）查不到音标时插一个不可见占位，
 // 让它下面的中文释义与相邻成分对齐。
  if (part.phoneticsPlaceholder) {
    return (
      <span className="component-phonetics" style={{ visibility: "hidden" }}>
        {"\u00a0"}
      </span>
    )
  }
  return null
}

function Part({
  part,
  highlightedIndex,
  picked,
  onPick,
  pendingTranslations,
}: {
  part: StructuredPart
  highlightedIndex: number | null
  /** 说明栏正在展示这个成分的语法说明。 */
  picked: boolean
  onPick: () => void
  /**
   * 成分翻译正在路上（库里没有 + 接口在途）：没有翻译的成分**不要**回落到
   * `explanation`，先占一行空白。见下面渲染处的说明。
   */
  pendingTranslations: boolean
}) {
  // 禁用高亮时（整句存在撇号开头的成分）两个属性都不输出，
 // （给的是空串也行 —— React 传 undefined 即不渲染该属性）。
  const highlight =
    part.wordStart === null || part.wordEnd === null
      ? {}
      : { "data-word-start": part.wordStart, "data-word-end": part.wordEnd }

  const contraction = part.contractionSuffix ? " contraction-suffix" : ""

 // 「聚焦第 N 格 → 高亮第 N 格所属成分」：给命中的成分加
  // `.answer-highlight`，判据完全相同，
  // 但手写 DOM 得 querySelector 找面板；我们在 React 里直接按区间判断，
  // 结果等价且不受面板是否存在影响。
  const active =
    highlightedIndex !== null &&
    part.wordStart !== null &&
    part.wordEnd !== null &&
    highlightedIndex >= part.wordStart &&
    highlightedIndex <= part.wordEnd
  const highlightClass = active ? " answer-highlight" : ""
  // `.explain-picked` 是「说明栏正在讲这一块」的选中态，与上面按输入格
  // 高亮的 `.answer-highlight` 是两件事（一个来自键盘焦点，一个来自鼠标/触摸）。
  const pickedClass = picked ? " explain-picked" : ""
  /*
    「点/悬浮看语法说明」。**不做浮层**：手机没有 hover，浮层还要按锚点算
    位置（WordDetailPopover 那套近 200 行）。这里只上报「选中了第几块」，
    由下方说明栏统一显示 —— 零定位、零布局跳动、触摸和鼠标同一套。
  */
  const pickProps = { onMouseEnter: onPick, onClick: onPick }

  if (part.label) {
    const componentClass = part.componentType ? `component-${part.componentType}` : ""
    return (
      <span
        className={`answer-component ${componentClass}${contraction}${highlightClass}${pickedClass}`
          .replace(/\s+/g, " ")
          .trim()}
        {...(part.explanation ? { title: part.explanation } : {})}
        {...highlight}
        {...pickProps}
      >
        <span className="component-label">{part.label}</span>
        <span className="component-text">
          <PartText part={part} />
        </span>
        <Phonetics part={part} />
        {/*
          默认展示**中文翻译**（`translation`）；一条中文都没拿到时才回落
          显示语法说明 —— 那时「空着一行」比显示说明更糟。
          `.gloss` 标记逐词拼装，样式上弱化一点。

          **在途例外**（`pendingTranslations`）：库里没有、接口还没回来的成分
          绝不回落到 `explanation`。那份文案是语法说明（「这是介词短语，作状语…」），
          等正式翻译一到就整行被换掉 —— 用户看到的就是「先一句解释、马上变一句
          翻译」，这正是 2026-10-26 那次修复漏掉的一半（它只按住了逐词拼装的
          猜测，没按住语法说明回落）。等待期间宁可空着：空着是「还没出」，
          换字是「刚才那句是错的」。
        */}
        {part.translation ? (
          <span
            className={`component-meaning${part.translationSource === "gloss" ? " gloss" : ""}`}
          >
            {part.translation}
          </span>
        ) : pendingTranslations ? (
          /*
            空白占位而不是「什么都不渲染」：`.component-meaning` 撑着成分块的
            高度，整块空掉会让这一行在翻译到达时**上跳**（与 Phonetics 里那个
            `visibility:hidden` 占位同一个理由）。`\u00a0` 占宽高、`.pending`
            用 visibility 把它藏掉、`aria-hidden` 让读屏不必念一个空行。
            字号沿用 `.component-meaning` 自己的 0.85rem —— 翻译到达时行高不变。
          */
          <span className="component-meaning pending" aria-hidden="true">
            {"\u00a0"}
          </span>
        ) : part.explanation ? (
          /*
            没有译文、也不在途：**这一格不再回落到语法说明**。2026-11 用户原话：
            「不能不要展示 ai 的那个解释吗，解释（这是一个介词。。。。），这种放到
            悬浮展示就行不要展示出来啊」—— 说明只留在成分块的 `title` 上（鼠标停
            上去由浏览器浮层显示），触摸端靠下方说明栏（点一下成分）看同一段文字。
            这里只留一行 `explain-tip` 占位撑住高度，与 `pending` 同一套隐藏规则，
            但类名分开：`pending` 是「马上会来字」，`explain-tip` 是「本来就没有」。
          */
          <span className="component-meaning explain-tip" aria-hidden="true">
            {"\u00a0"}
          </span>
        ) : null}
      </span>
    )
  }

  return (
    <span
      className={`answer-component-plain${contraction}${highlightClass}${pickedClass}`}
      {...highlight}
      {...pickProps}
    >
      <PartText part={part} />
      <Phonetics part={part} />
    </span>
  )
}

/**
 * 结构化答案本体（不含外层容器）。
 *
 * `structured === false` 时渲染降级形态
 * `<span class="answer-text-plain">`，调用方不用自己分支。
 *
 * @param highlightedIndex 当前聚焦的输入格下标；为 null 时不加
 * `.answer-highlight`。
 *   这里只实现**策略 1**（按 `data-word-start/end` 区间高亮），
 *   没有实现策略 2（按单词文本兜底匹配 `.clickable-word`）：策略 2 是给
 *   「结构数据的分段与输入框对不上」时兜底的，而我们的 `start/end` 来自
 *   数据库、已实测与 `dictationTokens()` 切法一致，不需要文本兜底。
 * @param pendingTranslations 成分翻译正在路上（库里没有、接口在途）。
 *   为 true 时，没有翻译的成分渲染一行**空白占位**而不是语法说明 —— 否则
 *   「这是介词短语，作状语…」会在正式翻译到达时整行被换掉，读起来就是闪变。
 *   调用方的取值口径见 DictationPractice 的 `hideGuesses`（同一份判断）。
 */
export function StructuredAnswerView({
  answer,
  highlightedIndex = null,
  pendingTranslations = false,
}: {
  answer: StructuredAnswer
  highlightedIndex?: number | null
  pendingTranslations?: boolean
}) {
  /**
   * 说明栏当前讲第几块 —— 连**句子原文**一起存。
   *
   * 为什么不用「effect 里 setPicked(null)」来换句重置：`answer` 是
   * `buildStructuredAnswer()` 每次渲染新建的对象（外层还套 `useDeferredValue`），
   * 身份几乎每帧都变，拿它做依赖会把用户刚点的选中态立刻清掉（点了没反应）。
   * 而 `setState` 写在 effect 里还会命中 `react-hooks/set-state-in-effect`。
   *
   * 所以把「属于哪一句」存在状态里，渲染期比对：句子变了，旧选中态自然失效，
   * 不需要任何重置动作。
   */
  const [picked, setPicked] = useState<{ text: string; index: number } | null>(null)

  if (!answer.structured) {
    return <span className="answer-text-plain">{answer.plainText}</span>
  }

  /** 选中态只在这一句里有效；换句（plainText 变了）自动视为未选中。 */
  const pickedIndex = picked !== null && picked.text === answer.plainText ? picked.index : null
  const pickedPart = pickedIndex === null ? null : (answer.parts[pickedIndex] ?? null)
  const pick = (index: number) =>
    setPicked((cur) =>
      cur !== null && cur.text === answer.plainText && cur.index === index
        ? null
        : { text: answer.plainText, index },
    )

  return (
    <div className="structured-answer-with-explain">
      <div className="structured-answer">
        {answer.parts.map((p, i) => (
          <Part
            part={p}
            highlightedIndex={highlightedIndex}
            picked={pickedIndex === i}
            onPick={() => pick(i)}
            pendingTranslations={pendingTranslations}
            key={i}
          />
        ))}
      </div>
      {/*
        说明栏：默认一句提示，点/悬浮成分后显示该成分的语法说明。
        `aria-live="polite"` 让读屏用户改选成分时能听到新说明。
      */}
      <div className={`structure-explain-bar${pickedPart ? " show" : ""}`} aria-live="polite">
        {pickedPart ? (
          <>
            <span className="structure-explain-label">{pickedPart.label || "语法"}</span>
            <span className="structure-explain-text">
              {pickedPart.explanation || "本成分暂无语法说明"}
            </span>
          </>
        ) : (
          <span className="structure-explain-hint">
            点一下（或把鼠标停在）某个成分，这里显示它的语法说明
          </span>
        )}
      </div>
    </div>
  )
}
