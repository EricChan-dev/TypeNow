"use client"

import { useState } from "react"
import {
  APP_WINDOW_DEMO,
  DEMO_POOL_ORDER,
  slotWidth,
  splitDemo,
} from "@/components/landing-v2/demo-sentence"

/**
 * 首屏那块界面里的**可交互**单词拼图。
 *
 * 为什么要有它：静态的假界面说服力有限 —— 访客看到的是"一个看起来像产品的截图"。
 * 能点、能拼对、能重置之后，首屏第一秒就是一次真实的体验，也顺带证明
 * "这产品真的能在浏览器里跑"。
 *
 * ── 交互模型：点击放置（不是拖拽） ────────────────────────────────────────
 *
 * 真实 App 里是拖拽（dnd-kit），落地页这里刻意用**点击**：
 *   · 手机 / 微信内置浏览器里拖拽要么和页面滚动打架，要么需要 pointer 事件兜底，
 *     而访客只会给这一屏几秒钟 —— 点一下就进去的成功率高得多；
 *   · 键盘用户天然可用（词块都是 <button>，Enter / Space 就能放）；
 *   · 不用引入手势库，不必担心长按选中文字。
 * 所以图上写着"拖拽"的文案讲的是产品，这里的手感是"点"。提示行会说明怎么点。
 *
 * ── 状态机 ───────────────────────────────────────────────────────────────
 *   idle  → 有空槽：提示"点词块，按顺序拼进句子"
 *   correct → 全部落位且顺序正确：绿色反馈，锁定，不再响应点击
 *   wrong  → 全部落位但顺序错：红色反馈 + 抖一下；用户可点已落位的词取回重排
 * 任何时候都能「重置」回到初始状态（保留已锁定的前两个词块）。
 */
type Status = "idle" | "correct" | "wrong"

/**
 * 已锁定的前缀 / 需要用户排的词。
 *
 * 放在模块作用域而不是组件内：这是静态数据（APP_WINDOW_DEMO 是常量），
 * 每次渲染重新 split 会得到新数组引用 —— 那样任何依赖它的 useCallback 都失效，
 * React Compiler 的 lint 也会直接报 "memoization could not be preserved"。
 */
const { locked, answer } = splitDemo()

export function PuzzleDemo() {
  /** 用户已经放进空槽的词，按放置顺序 */
  const [picked, setPicked] = useState<string[]>([])
  const [status, setStatus] = useState<Status>("idle")

  // 待选词块用写死的展示顺序（不是答案顺序），取走一个就少一个，剩余相对顺序不变
  const pool = DEMO_POOL_ORDER.filter((token) => !picked.includes(token))
  const solved = status === "correct"

  /** 放满即判：顺序与 tokens 完全一致才算对 */
  function check(next: string[]) {
    if (next.length < answer.length) {
      setStatus("idle")
      return
    }
    const correct = next.every((token, i) => token === answer[i])
    setStatus(correct ? "correct" : "wrong")
  }

  function place(token: string) {
    if (solved || picked.includes(token)) return
    const next = [...picked, token]
    setPicked(next)
    check(next)
  }

  function takeBack(index: number) {
    if (solved) return
    const next = picked.filter((_, i) => i !== index)
    setPicked(next)
    setStatus("idle")
  }

  function reset() {
    setPicked([])
    setStatus("idle")
  }

  return (
    <>
      <p className="cn-line">{APP_WINDOW_DEMO.cn}</p>
      <p className="en-line">{APP_WINDOW_DEMO.en}</p>

      {/* 句子行：已锁定的词块 + 空槽/用户放入的词块。
          错了给整行抖一下（错的状态清空后重新放错会再次触发）。 */}
      <div className={status === "wrong" ? "word-row shake" : "word-row"}>
        {locked.map((token) => (
          <span className="word on locked" key={`locked-${token}`}>
            {token}
          </span>
        ))}
        {answer.map((expected, i) => {
          const token = picked[i]
          if (token) {
            // 已答对就锁死：这时它不该还是"点一下取回"的按钮（点了没反应像坏了）
            if (solved) {
              return (
                <span className="word on locked" key={`picked-${expected}`}>
                  {token}
                </span>
              )
            }
            // 判错时逐块标出位置对不对：整块只有一个错/对一个时，这才是有效反馈
            const posClass =
              status === "wrong" ? (token === expected ? " pos-ok" : " pos-bad") : ""
            return (
              <button
                type="button"
                className={`word on${posClass}`}
                key={`picked-${expected}`}
                onClick={() => takeBack(i)}
                title="点一下取回"
                aria-label={`取回「${token}」`}
              >
                {token}
              </button>
            )
          }
          return (
            <span
              className="slot"
              key={`slot-${expected}`}
              style={{ width: slotWidth(expected) }}
            />
          )
        })}
      </div>

      {/* 待选词块：点完就整行收起，避免句子和反馈之间留一条空带 */}
      <div className="word-row" hidden={pool.length === 0}>
        {pool.map((token) => (
          <button
            type="button"
            className="word"
            key={`pool-${token}`}
            onClick={() => place(token)}
            aria-label={`拼入「${token}」`}
          >
            {token}
          </button>
        ))}
      </div>

      {/* 反馈行 + 重置。高度恒定（idle 时显示提示），避免点一下整块界面上下跳。 */}
      <div className="demo-foot" role="status" aria-live="polite">
        {status === "correct" && <span className="fb ok">✓ 拼对了！连对 +1 · +12 钻石</span>}
        {status === "wrong" && <span className="fb bad">✗ 顺序不对，把词块点回来再试试</span>}
        {status === "idle" && <span className="fb hint">点词块，按顺序拼进句子</span>}
        <button type="button" className="reset" onClick={reset}>
          重置
        </button>
      </div>
    </>
  )
}
