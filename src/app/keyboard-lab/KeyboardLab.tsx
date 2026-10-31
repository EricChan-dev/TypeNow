"use client"

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { PracticeKeyboard } from "@/components/home/learn/PracticeKeyboard"
import { pkbActiveKeys } from "@/lib/practice-keyboard"
import {
  DEFAULT_PKB_SKIN,
  PKB_SKIN_LIST,
  getPkbSkinSnapshot,
  getPkbSkinServerSnapshot,
  setPkbSkin,
  subscribePkbSkin,
  type PracticeKeyboardSkin,
} from "@/lib/practice-keyboard-skin"

/**
 * 键盘风格预览（设计实验室）。
 *
 * 这里只做一件事：把每一套键盘皮肤放在同一个页面上，用同一个
 * `nextChar` / `errorKey` 驱动，让差异一眼看得出。
 *
 * 每张卡渲染的都是练习页**真正在用**的 `PracticeKeyboard`（同一组件、同一份
 * `data-skin`），所以这里看到什么，练习页就是什么 —— 不存在"预览页画得好看、
 * 实际页面是另一套"的偏差。
 */

/** 演示用的句子：字母、大写、标点、空格都有，四种高亮情形都能被看到。 */
const DEMO_TEXT = "Think big, then act fast."

/** 「下一键」快捷试玩：字符 → 说明。 */
const QUICK_CHARS: { char: string; label: string }[] = [
  { char: "a", label: "小写字母 a" },
  { char: "B", label: "大写字母 B（要 Shift）" },
  { char: "?", label: "/ + Shift" },
  { char: ",", label: "逗号" },
  { char: " ", label: "空格" },
  { char: "中", label: "中文（不亮）" },
]

export function KeyboardLab() {
  const skin = useSyncExternalStore(subscribePkbSkin, getPkbSkinSnapshot, getPkbSkinServerSnapshot)
  const [theme, setTheme] = useState<"dark" | "light">("dark")
  const [showHands, setShowHands] = useState(true)
  const [nextChar, setNextChar] = useState<string>("B")
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [demo, setDemo] = useState(false)
  const demoIndexRef = useRef(0)

  /** 逐字演示：每 900ms 前进一个字符，让「基准键 / Shift / 标点 / 空格」四种高亮轮一遍。 */
  useEffect(() => {
    if (!demo) return
    const timer = window.setInterval(() => {
      const chars = Array.from(DEMO_TEXT)
      const i = demoIndexRef.current % chars.length
      demoIndexRef.current = i + 1
      setNextChar(chars[i])
    }, 900)
    return () => window.clearInterval(timer)
  }, [demo])

  const active = useMemo(() => pkbActiveKeys(nextChar), [nextChar])

  const pickSkin = (id: PracticeKeyboardSkin) => {
    setPkbSkin(id)
  }

  return (
    <main className="pk-lab">
      <header className="pk-lab-head">
        <p className="pk-lab-kicker">练习页 · 指法键盘</p>
        <h1>键盘风格实验室</h1>
        <p className="pk-lab-lead">
          所有皮肤共用同一块键盘：键帽尺寸、手部姿势图定位、高亮语义完全一致，
          换风格不会让版面跳动，也不会改变任何输入/判题行为。默认是
          <strong>磨砂玻璃</strong>；在这里选中的风格会被记住，回到练习页即可看到。
        </p>
        <p className="pk-lab-note">
          本页仅在开发环境可用（<code>{"NODE_ENV !== \"production\""}</code>
          ）；生产环境访问会 404。
        </p>
      </header>

      <div className="pk-lab-controls">
        <div className="pk-lab-control">
          <span className="pk-lab-control-label">主题</span>
          <div className="pk-lab-seg">
            <button
              type="button"
              className="pk-lab-seg-btn"
              data-on={theme === "dark"}
              onClick={() => setTheme("dark")}
            >
              深色
            </button>
            <button
              type="button"
              className="pk-lab-seg-btn"
              data-on={theme === "light"}
              onClick={() => setTheme("light")}
            >
              浅色
            </button>
          </div>
        </div>

        <div className="pk-lab-control">
          <span className="pk-lab-control-label">双手姿势图</span>
          <div className="pk-lab-seg">
            <button
              type="button"
              className="pk-lab-seg-btn"
              data-on={showHands}
              onClick={() => setShowHands(true)}
            >
              显示
            </button>
            <button
              type="button"
              className="pk-lab-seg-btn"
              data-on={!showHands}
              onClick={() => setShowHands(false)}
            >
              隐藏
            </button>
          </div>
        </div>

        <div className="pk-lab-control">
          <span className="pk-lab-control-label">逐字演示</span>
          <div className="pk-lab-seg">
            <button
              type="button"
              className="pk-lab-seg-btn"
              data-on={demo}
              onClick={() => {
                demoIndexRef.current = 0
                setDemo(true)
              }}
            >
              开始
            </button>
            <button
              type="button"
              className="pk-lab-seg-btn"
              data-on={!demo}
              onClick={() => setDemo(false)}
            >
              停止
            </button>
          </div>
        </div>

        <div className="pk-lab-control pk-lab-control-wide">
          <span className="pk-lab-control-label">下一键</span>
          <div className="pk-lab-chips">
            {QUICK_CHARS.map((q) => (
              <button
                key={q.label}
                type="button"
                className="pk-lab-chip"
                data-on={!demo && nextChar === q.char}
                title={q.label}
                onClick={() => {
                  setDemo(false)
                  setNextChar(q.char)
                }}
              >
                {q.char === " " ? "空格" : q.char}
              </button>
            ))}
            <input
              className="pk-lab-input"
              value={nextChar}
              maxLength={1}
              aria-label="自定义下一键字符"
              onChange={(e) => {
                setDemo(false)
                setNextChar(e.target.value)
              }}
            />
            <button
              type="button"
              className="pk-lab-chip pk-lab-chip-ghost"
              data-on={errorKey !== null}
              onClick={() => setErrorKey(errorKey === null ? nextChar : null)}
            >
              演示打错
            </button>
          </div>
        </div>
      </div>

      {/* 高亮读出来的语义：把「字母 / Shift / 标点 / 空格」这几种情况讲明白，
          比让设计者自己数格子快得多。 */}
      <p className="pk-lab-readout">
        当前高亮：
        <strong>{active.key ?? "无"}</strong>
        {active.shift ? (
          <>
            {" + "}
            <strong>{active.shift === "left" ? "左 Shift" : "右 Shift"}</strong>
          </>
        ) : null}
        {errorKey !== null ? (
          <>
            {"　｜　打错演示：红键 = "}
            <strong>{errorKey === " " ? "空格" : errorKey}</strong>
          </>
        ) : null}
      </p>

      <section className="pk-lab-grid">
        {PKB_SKIN_LIST.map((meta) => {
          const isCurrent = skin === meta.id
          return (
            <article key={meta.id} className="pk-lab-card" data-current={isCurrent}>
              <div className="pk-lab-card-head">
                <div>
                  <h2>
                    {meta.label}
                    {meta.id === DEFAULT_PKB_SKIN ? <span className="pk-lab-tag">默认</span> : null}
                  </h2>
                  <p>{meta.hint}</p>
                </div>
                <span className="pk-lab-tone" data-tone={meta.tone}>
                  {meta.tone === "auto" ? "跟随主题" : meta.tone === "dark" ? "固定深色" : "固定浅色"}
                </span>
              </div>

              {/* `practice-shell` 只是为了套用皮肤里 `[data-theme="light"]` 的
                  覆写规则（与练习页同一套选择器），这里没有引入 practice.css，
                  所以不会带上外壳的其它样式。 */}
              <div className="pk-lab-stage practice-shell" data-theme={theme}>
                <PracticeKeyboard
                  skin={meta.id}
                  nextChar={nextChar}
                  errorKey={errorKey}
                  showHands={showHands}
                />
              </div>

              <div className="pk-lab-card-foot">
                <button
                  type="button"
                  className="pk-lab-apply"
                  data-on={isCurrent}
                  onClick={() => pickSkin(meta.id)}
                >
                  {isCurrent ? "练习页正在使用" : "设为练习页键盘"}
                </button>
                <span className="pk-lab-foot-note">
                  {meta.tone === "auto" ? "跟随练习页深/浅主题" : "固定色调"}
                </span>
              </div>
            </article>
          )
        })}
      </section>
    </main>
  )
}
