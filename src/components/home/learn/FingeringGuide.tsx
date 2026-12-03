"use client"

import { useEffect, useRef } from "react"
import { KEYBOARD_ROWS, type KeyCap } from "@/lib/fingering"

/**
 * 学习 / 听写模式内嵌的指法键盘。
 *
 * **这里不是新实现**：DOM 结构、类名（`.fg-kb-outer` / `.fg-keyboard-area` /
 * `.fg-hands` / `.fg-keyboard` / `.fg-key`）、手部定位公式与 hand.svg 注入
 * 全部沿用原独立指法模式 `FingeringPractice` 的那一套，样式也仍然是
 * `fingering-practice.css` 里既有的 `.fg-*` 规则 —— 用户反馈明确要求
 * 「把指法练习的键盘拿过来」，不要再造一套平行实现。
 *
 * 与 `FingeringPractice` 的唯一区别：**只搬键盘，不搬打字行**。
 *   · 不渲染 `.fg-type-area`（目标句 / 打字行 / 光标）；
 *   · 不注册 window keydown，不计分、不推进句子 —— 输入行为由学习/听写外壳
 *     各自负责（听写是 `<input>`，学习根本没有输入框）。
 *
 * 高亮语义与原实现一致：下一键 `fg-key-active`（主题色 `--fg-accent`，
 * 2026-11 起是站内品牌蓝；此前是哇学社的紫 #7e79f7）、
 * 错键 `fg-key-error`（红 #ef4444）。
 */

/** hand.svg 静态资源路径（public/fingering/hand.svg）。 */
const HAND_SVG_URL = "/fingering/hand.svg"
/** 姿势组 g@id 的统一前缀（vkeyboardhand hand.svg 的命名约定）。 */
const HAND_PREFIX = "hand-"
const HAND_NEUTRAL_LEFT = "neutral-left"
const HAND_NEUTRAL_RIGHT = "neutral-right"

/* 哇学社手部定位公式的常量（index-DpewE1vb.js g() 反编译原值）。 */
/** hand.svg 设计宽（viewBox 0 0 716.3 380）。 */
const HAND_DESIGN_W = 716.3
/** SVG 渲染宽 = 键盘宽 × 1.3。 */
const HAND_SCALE_BASE = 1.3
/** left = 键盘left − 覆盖层left + 50 − (T−键盘宽)/2。 */
const HAND_LEFT_NUDGE = 50
/** top = A 键中心 Y − 200 × 缩放比。 */
const HAND_TOP_ANCHOR = 200
/** 额外横向拉伸 scaleX(1.24)，transformOrigin center top。 */
const HAND_EXTRA_SCALE_X = 1.24

/**
 * 模块级缓存：hand.svg 整页只需 fetch+解析一次，句间/重挂共享同一模板。
 * 注入时克隆（cloneNode），模板本身不被组件改到 —— 重挂直接再来一份。
 */
let handSvgTemplate: SVGSVGElement | null = null
let handSvgPromise: Promise<SVGSVGElement | null> | null = null

function loadHandSvg(): Promise<SVGSVGElement | null> {
  if (handSvgTemplate) return Promise.resolve(handSvgTemplate)
  if (!handSvgPromise) {
    handSvgPromise = fetch(HAND_SVG_URL)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`hand.svg ${res.status}`))))
      .then((raw) => {
        const doc = new DOMParser().parseFromString(raw, "image/svg+xml")
        // lib.dom 把 documentElement 定型成 HTMLElement，svg 文档得断言回来。
        const svg = doc.documentElement as unknown as SVGSVGElement
        if (svg.nodeName.toLowerCase() !== "svg") throw new Error("hand.svg 解析失败")
        // 剥掉它自带的 <style>（.st0~.st5 是全文档规则，会外泄污染页面），
        // 配色规则由 fingering-practice.css 收敛在 .fg-hands 之下重写。
        svg.querySelector("style")?.remove()
        svg.removeAttribute("id")
        // 只隐藏「有 id 的姿势组」：hand.svg 里还有一大批无 id 的结构 <g>
        //（Illustrator 导出的分组壳），动它们会把整个姿势一起藏掉。
        svg.querySelectorAll("g[id]").forEach((g) => {
          ;(g as SVGGraphicsElement).style.display = "none"
        })
        handSvgTemplate = svg
        return svg
      })
      .catch(() => {
        // 资产加载失败不阻塞输入：覆盖层留空，键盘高亮仍然完整可用。
        handSvgPromise = null
        return null
      })
  }
  return handSvgPromise
}

/** 把一串姿势组 id 应用到覆盖层 svg：不在名单里的姿势组一律隐藏（只动有 id 的组）。 */
function applyPose(svg: Element, ids: string[]): void {
  const wanted = new Set(ids.map((id) => HAND_PREFIX + id))
  svg.querySelectorAll("g[id]").forEach((g) => {
    ;(g as SVGGraphicsElement).style.display = wanted.has(g.id) ? "inline" : "none"
  })
}

/** 哇学社左手字母集（vkeyboardhand/哇学社同源划分）。 */
const LEFT_LETTERS: ReadonlySet<string> = new Set("qwertasdfgzxcvb".split(""))

/**
 * 下一字符 → 应显示的姿势组（哇学社 Hands.pose 语义）：
 *   - 字母：击键手摆 hand-<小写字母>，另一只手保持自然中立姿势；
 *   - 空格/标点/无句：双手自然中立（哇学社空格自动跳过，不给拇指姿势）。
 */
function poseGroupsFor(ch: string | null | undefined): string[] {
  const lower = ch?.toLowerCase() ?? ""
  if (!/^[a-z]$/.test(lower)) return [HAND_NEUTRAL_LEFT, HAND_NEUTRAL_RIGHT]
  return LEFT_LETTERS.has(lower)
    ? [lower, HAND_NEUTRAL_RIGHT]
    : [lower, HAND_NEUTRAL_LEFT]
}

export function FingeringGuide({
  nextChar,
  errorKey,
}: {
  /** 下一步该按的字符（null = 本句已打完 / 无提示）。 */
  nextChar?: string | null
  /** 打错的键（对应键帽红闪）。 */
  errorKey?: string | null
}) {
  const handsRef = useRef<HTMLDivElement>(null)
  const kbRef = useRef<HTMLDivElement>(null)
  const resizeRafRef = useRef(0)
  const nextCharRef = useRef<string | null>(nextChar ?? null)
  nextCharRef.current = nextChar ?? null

  /** 哇学社手部定位公式（g() 反编译）：宽/left/top/scaleX 全部运行时算（带缩放归一，修复小屏错位）。 */
  const positionHands = (svgArg?: SVGElement) => {
    const overlay = handsRef.current
    const svg = svgArg ?? overlay?.querySelector("svg")
    const kb = kbRef.current
    if (!overlay || !svg || !kb) return
    const a = kb.querySelector<HTMLElement>('[data-key="A"]')
    if (!a) return
    const kbRect = kb.getBoundingClientRect()
    const ovRect = overlay.getBoundingClientRect()
    const aRect = a.getBoundingClientRect()
    const kbWidth = kb.offsetWidth
    if (!kbWidth) return
    const scale = kbRect.width / kbWidth || 1
    svg.setAttribute("preserveAspectRatio", "xMidYMin meet")
    const x = kbWidth / HAND_DESIGN_W
    const w = kbWidth * HAND_SCALE_BASE
    const st = (svg as SVGGraphicsElement).style
    st.position = "absolute"
    st.width = `${w}px`
    st.left = `${(kbRect.left - ovRect.left) / scale + HAND_LEFT_NUDGE - (w - kbWidth) / 2}px`
    st.top = `${(aRect.top + aRect.height / 2 - ovRect.top) / scale - HAND_TOP_ANCHOR * x}px`
    st.transformOrigin = "center top"
    st.transformBox = "fill-box"
    st.transform = `scaleX(${HAND_EXTRA_SCALE_X})`
  }

  // 覆盖层：挂载时加载 hand.svg 模板并克隆注入，随后定位 + 摆当前姿势。
  useEffect(() => {
    let alive = true
    void loadHandSvg().then((tpl) => {
      if (!alive || !tpl || !handsRef.current) return
      const svg = tpl.cloneNode(true) as SVGSVGElement
      handsRef.current.replaceChildren(svg)
      positionHands(svg)
      applyPose(svg, poseGroupsFor(nextCharRef.current))
    })
    return () => {
      alive = false
    }
    // 仅挂载时注入；姿势更新走下面那个 effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 下一键变化 → 重摆姿势（哇学社 watch TypeingNextChar）。
  useEffect(() => {
    const svg = handsRef.current?.querySelector("svg")
    if (svg) applyPose(svg, poseGroupsFor(nextChar))
  }, [nextChar])

  // 视口变化 → 下一帧重新定位（哇学社 resize 同款 rAF 节流）。
  useEffect(() => {
    const onResize = () => {
      if (resizeRafRef.current) window.cancelAnimationFrame(resizeRafRef.current)
      resizeRafRef.current = window.requestAnimationFrame(() => positionHands())
    }
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      if (resizeRafRef.current) {
        window.cancelAnimationFrame(resizeRafRef.current)
        resizeRafRef.current = 0
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 键帽状态类：下一键常亮紫（fg-key-active）+ 打错的键红（fg-key-error）。 */
  const keyStateClass = (cap: KeyCap): string => {
    const cls: string[] = []
    if (cap.key) {
      const upper = cap.key.toUpperCase()
      if (nextChar && upper === nextChar.toUpperCase()) cls.push("fg-key-active")
      if (errorKey && upper === errorKey.toUpperCase()) cls.push("fg-key-error")
    }
    return cls.join(" ")
  }

  return (
    <div className="fingering-guide" aria-label={nextChar ? `指法提示，下一键 ${nextChar}` : "指法提示"}>
      <div className="fg-kb-outer">
        <div className="fg-keyboard-area" aria-hidden="true">
          {/* 双手姿势覆盖层：hand.svg 在挂载时注入（见 loadHandSvg）。 */}
          <div className="fg-hands" ref={handsRef} />
          <div className="fg-keyboard" ref={kbRef}>
            {KEYBOARD_ROWS.map((row, r) => (
              <div key={r} className="fg-kb-row">
                {row.map((cap, c) => {
                  const cls = ["fg-key", keyStateClass(cap)].filter(Boolean).join(" ")
                  return (
                    <div key={c} className="fg-keyitem">
                      <div
                        className={cls}
                        style={{ width: cap.w }}
                        data-key={cap.key ? cap.key.toUpperCase() : undefined}
                      >
                        {cap.label ? <span className="fg-key-char">{cap.label.toUpperCase()}</span> : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
