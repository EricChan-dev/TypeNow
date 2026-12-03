"use client"

/**
 * 字母拼图 —— 单词条目的拼图玩法。
 *
 * 为什么需要单独一个组件：拼图模式（`mode === 'puzzle'`）原本只做
 * 「一句话按词排序」。但背单词课里绝大多数条目本身就是**单个单词**
 * （线上统计：114,684 条里 92,443 条是单单词，占 80.6%），这类条目走
 * `PuzzlePractice` 只会渲染出一个按钮 —— 点一下就判对，等于没有练习。
 *
 * 玩法参照哇学社「单词练习」的「音标拆解 + 逐字母拼写」：
 *   上面给中文词义 + 音标，中间是等长的字母槽，下面是一排打乱的字母块，
 *   按顺序点字母填空，填满自动判题；填错抖动并把字母退回，可以再试。
 *
 * 几个刻意为之的设计（改动前先读）：
 *
 * 1. **字母来自 `dictationTokens()`**（`src/lib/dictation-tokens.ts:43`），
 *    它做小写 + 抹标点 —— 所以槽位里显示的是小写字母，与拼图模式的
 *    单词按钮保持一致，不是笔误。
 *
 * 2. **洗牌用 lazy initializer**（`useState(() => …)`），不用 `useMemo`：
 *    `useMemo` 工厂在渲染期执行，里面出现 `Math.random()` 会被
 *    `react-hooks/purity` 判为渲染中调用不纯函数。洗牌本来就该每题一次，
 *    而外层用 `key={sentence.id}` 挂载本组件，换题即整体重挂。
 *
 * 3. **判题用 `canonical`（原序），不用打乱后的 `tiles`**。二者混用会让
 *    「恰好按原顺序点完」也判错。
 *
 * 4. **填满后延迟 280ms 再判**：让最后一个字母落槽的动画走完，
 *    否则界面会在字母还没出现时就跳走。
 *
 * 5. **提示会直接补上前缀的正确字母**，被提示过的槽位加 `.hinted` 类
 *    做视觉区分 —— 提示过的题仍算通过，但不该看起来像是自己拼出来的。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { dictationTokens } from "@/lib/dictation-tokens"
import { playTyping } from "@/lib/sfx"

interface LetterTile {
  /** 原始下标，同时也是这个字母的唯一 key（`apple` 里两个 `p` 靠它区分）。 */
  id: number
  letter: string
}

interface LetterPuzzlePracticeProps {
  /** 当前条目的英文原文（单词条目只有一个 token）。 */
  text: string
  /** 中文词义，作为提示显示在字母槽上方。 */
  translation?: string
  /** 音标（可空，空则整行不渲染）。 */
  phonetic?: string
  /**
   * 判题结果回调，语义与 `PuzzlePractice` 完全一致：
   * `correct` 为 true 走父组件的答对路径（记完成 + 上报 + 进复习屏），
   * false 走答错路径（错误音 + 错误计数 + 结果条）。
   */
  onResult: (correct: boolean, userInput: string) => void
}

/** 填满到判题之间的停顿（毫秒）。 */
const CHECK_DELAY_MS = 280
/** 答错抖动的持续时间，与 `practice.css` 里 `.shake-animation` 的 0.4s 对齐再留一点余量。 */
const SHAKE_MS = 520

export function LetterPuzzlePractice({
  text,
  translation,
  phonetic,
  onResult,
}: LetterPuzzlePracticeProps) {
  /** 目标单词的字母序列（小写、无标点），判题基准。 */
  const [canonical] = useState<string[]>(() => {
    const token = dictationTokens(text)[0] ?? ""
    return Array.from(token)
  })

  /** 打乱后的字母块，只在挂载时洗一次。 */
  const [tiles] = useState<LetterTile[]>(() =>
    canonical
      .map((letter, id) => ({ id, letter }))
      .sort(() => Math.random() - 0.5),
  )

  /** 字母块 id → 字母，槽位只存 id，渲染时再查字母。 */
  const letterById = useMemo(() => {
    const map = new Map<number, string>()
    for (const tile of tiles) map.set(tile.id, tile.letter)
    return map
  }, [tiles])

  /** 每个槽位存的字母块 id；null 表示空槽。长度恒等于单词字母数。 */
  const [slots, setSlots] = useState<Array<number | null>>(() =>
    canonical.map(() => null),
  )

  /** 被「提示」填进去的槽位下标，用于视觉区分。 */
  const [hinted, setHinted] = useState<Set<number>>(() => new Set())

  const [shaking, setShaking] = useState(false)

  /** 抖动结束的定时器，卸载时清掉，避免在已卸载组件上 setState。 */
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onResultRef = useRef(onResult)
  useEffect(() => {
    onResultRef.current = onResult
  }, [onResult])

  const usedIds = useMemo(() => {
    const set = new Set<number>()
    for (const id of slots) if (id !== null) set.add(id)
    return set
  }, [slots])

  const filledCount = usedIds.size
  const isComplete = filledCount === slots.length && slots.length > 0
  const hasAny = filledCount > 0

  /** 点字母块 → 填进第一个空槽。 */
  const placeTile = useCallback(
    (tileId: number) => {
      if (shaking) return
      setSlots((prev) => {
        const next = [...prev]
        const target = next.indexOf(null)
        if (target < 0) return prev
        next[target] = tileId
        // 手动填入的槽位不再算「被提示过」，否则清空重来后颜色会串。
        setHinted((h) => {
          if (!h.has(target)) return h
          const copy = new Set(h)
          copy.delete(target)
          return copy
        })
        void playTyping()
        return next
      })
    },
    [shaking],
  )

  /** 点槽位 → 把字母退回待选池（被提示的槽位也允许清掉重来）。 */
  const clearSlot = useCallback(
    (index: number) => {
      if (shaking) return
      setSlots((prev) => {
        if (prev[index] === null) return prev
        const next = [...prev]
        next[index] = null
        return next
      })
      setHinted((h) => {
        if (!h.has(index)) return h
        const copy = new Set(h)
        copy.delete(index)
        return copy
      })
    },
    [shaking],
  )

  /** 撤销最后一个填入的槽位。 */
  const undoLast = useCallback(() => {
    setSlots((prev) => {
      const next = [...prev]
      for (let i = next.length - 1; i >= 0; i -= 1) {
        if (next[i] !== null) {
          next[i] = null
          setHinted((h) => {
            if (!h.has(i)) return h
            const copy = new Set(h)
            copy.delete(i)
            return copy
          })
          break
        }
      }
      return next
    })
  }, [])

  const clearAll = useCallback(() => {
    setSlots((prev) => prev.map(() => null))
    setHinted(new Set())
  }, [])

  /**
   * 提示：把下一个空槽填上正确答案。
   *
   * 选块不能只看字母相等 —— `apple` 里有两个 `p`，必须挑一个**还没被用掉**
   * 的块，否则会出现同一个块被两处引用的错乱（`usedIds` 会少算一个）。
   */
  const revealNext = useCallback(() => {
    if (shaking) return
    const target = slots.indexOf(null)
    if (target < 0) return
    const wanted = canonical[target]
    const used = new Set(slots.filter((id): id is number => id !== null))
    const candidate = tiles.find((t) => t.letter === wanted && !used.has(t.id))
    if (!candidate) return
    setSlots((prev) => {
      if (prev[target] !== null) return prev
      const next = [...prev]
      next[target] = candidate.id
      return next
    })
    setHinted((h) => {
      const copy = new Set(h)
      copy.add(target)
      return copy
    })
  }, [canonical, shaking, slots, tiles])

  /**
   * 填满自动判题。
   *
   * 答错时的顺序很重要：先抖动 + 上报（父组件据此计错），抖动结束后再把
   * 槽位清空。同一帧里清空会让「填错」这件事完全看不见。
   */
  useEffect(() => {
    if (!isComplete || shaking) return
    const attempt = slots
      .map((id) => (id === null ? "" : letterById.get(id) ?? ""))
      .join("")

    const timer = setTimeout(() => {
      const onResult = onResultRef.current
      if (attempt === canonical.join("")) {
        onResult(true, attempt)
        return
      }
      setShaking(true)
      onResult(false, attempt)
      shakeTimerRef.current = setTimeout(() => {
        setShaking(false)
        setSlots(canonical.map(() => null))
        setHinted(new Set())
      }, SHAKE_MS)
    }, CHECK_DELAY_MS)

    return () => clearTimeout(timer)
  }, [canonical, isComplete, letterById, shaking, slots])

  // 卸载时清掉抖动定时器：答错后立刻换题（父组件换 key）会让它悬空。
  useEffect(
    () => () => {
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current)
    },
    [],
  )

  if (canonical.length === 0) return null

  return (
    <div className="letter-puzzle">
      <div className="letter-puzzle-hints">
        {phonetic ? (
          <span className="letter-puzzle-phonetic">/{phonetic}/</span>
        ) : null}
        {translation ? (
          <span className="letter-puzzle-translation">{translation}</span>
        ) : null}
      </div>

      <div
        className={`letter-puzzle-answer${shaking ? " shake-animation" : ""}`}
        id="letterPuzzleAnswer"
        role="group"
        aria-label="已拼出的字母"
      >
        {slots.map((tileId, index) => (
          <button
            type="button"
            // 槽位的位置是稳定的语义标识，不用 id 做 key。
            key={index}
            className={`letter-slot${tileId !== null ? " filled" : ""}${
              hinted.has(index) ? " hinted" : ""
            }`}
            aria-label={`第 ${index + 1} 个字母${
              tileId !== null ? `，已填 ${letterById.get(tileId) ?? ""}` : "，空"
            }`}
            disabled={tileId === null || shaking}
            onClick={() => clearSlot(index)}
          >
            {tileId !== null ? letterById.get(tileId) ?? "" : ""}
          </button>
        ))}
      </div>

      <div className="letter-puzzle-actions">
        <button
          type="button"
          className="letter-puzzle-btn"
          onClick={undoLast}
          disabled={!hasAny || shaking}
        >
          撤销
        </button>
        <button
          type="button"
          className="letter-puzzle-btn"
          onClick={clearAll}
          disabled={!hasAny || shaking}
        >
          清空
        </button>
        <button
          type="button"
          className="letter-puzzle-btn letter-puzzle-hint-btn"
          onClick={revealNext}
          disabled={isComplete || shaking}
        >
          提示
        </button>
      </div>

      <div className="letter-puzzle-tiles" id="letterPuzzleTiles">
        {tiles.map((tile) => {
          const used = usedIds.has(tile.id)
          return (
            <button
              type="button"
              key={tile.id}
              className={`letter-tile${used ? " selected" : ""}`}
              data-letter={tile.letter}
              disabled={used || shaking}
              onClick={() => placeTile(tile.id)}
            >
              {tile.letter}
            </button>
          )
        })}
      </div>
    </div>
  )
}
