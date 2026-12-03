"use client"

import { useEffect, useRef } from "react"
import type { CSSProperties } from "react"
import { PKB_FINGER_SHORT, PKB_ROWS, pkbKeyState, type PkbKeyCap } from "@/lib/practice-keyboard"
import { PKB_IMAGE_LAYOUTS } from "@/lib/practice-keyboard-image-layout"
import { pkbSkinMeta, type PracticeKeyboardSkin } from "@/lib/practice-keyboard-skin"

/**
 * 练习页键盘（多风格版）。
 *
 * ── 这是什么、和原键盘什么关系 ──────────────────────────────────────────────
 *
 * 它是原来那块指法键盘（`FingeringGuide` / `FingeringPractice` 共用的 `.fg-*`
 * 那一套）的**副本**：最早的需求是「现有键盘不要动，复制一套出来做几种新风格」，
 * 后来用户决定**默认就换成这里的磨砂玻璃**，所以练习页现在直接渲染本组件，
 * 原键盘保留在仓库里、不再有入口。
 *
 *   · 原键盘的组件、CSS（`fingering-practice.css`）、几何常量一个字节都没改；
 *   · 这里用全新的 `.pk-*` 类名 + `practice-keyboard.css`，与 `.fg-*` 零共享；
 *   · 键帽宽度仍然取自同一份真值（`lib/fingering.KEY_WIDTH` → `PKB_ROWS`），
 *     所以换风格时版面不会跳动；
 *   · 手部姿势图（hand.svg）的定位公式与原来逐行一致 —— 那段公式是从哇学社
 *     压缩产物里反推出来的实测值，重写只会引入新的偏移。
 *
 * ── 高亮语义 ────────────────────────────────────────────────────────────────
 *
 * `nextChar` → 该按的基准键（`is-active`）+ 需要按住的 Shift 侧；
 * `errorKey` → 答错时标红的那一键（`is-error`）。两者的换算都在
 * `lib/practice-keyboard.ts` 里，组件只负责贴类名 —— 纯逻辑可单测。
 *
 * 颜色不写在组件里：所有视觉都收敛成 `practice-keyboard.css` 顶部的
 * `--pk-*` 变量，`data-skin` 只换变量与少量装饰规则。组件额外给每个键帽
 * 挂了 `--pk-i` / `--pk-r` / `--pk-c` 三个**纯数字**，供「彩虹键帽 / 马卡龙 /
 * 果冻」这类逐键上色的风格在 CSS 里算色相，组件不参与配色决策。
 */

/** hand.svg 静态资源路径（public/fingering/hand.svg，MIT，见同目录 LICENSE）。 */
const HAND_SVG_URL = "/fingering/hand.svg"
const HAND_PREFIX = "hand-"
const HAND_NEUTRAL_LEFT = "neutral-left"
const HAND_NEUTRAL_RIGHT = "neutral-right"

/* 哇学社手部定位公式的常量（与 FingeringGuide 同源，改一处必须两处一起改）。 */
const HAND_DESIGN_W = 716.3
const HAND_SCALE_BASE = 1.3
const HAND_LEFT_NUDGE = 50
const HAND_TOP_ANCHOR = 200
const HAND_EXTRA_SCALE_X = 1.24

/** 左手字母集（vkeyboardhand/哇学社同源划分）。 */
const LEFT_LETTERS: ReadonlySet<string> = new Set("qwertasdfgzxcvb".split(""))

/**
 * hand.svg 模板缓存。
 *
 * 刻意**不复用** `FingeringGuide` 里那份模块级缓存：两个模块各自持有自己的
 * 加载 promise，`FingeringGuide` 就不必为了共享而改动（用户明确要求它别动）。
 * 实际运行中两者互斥（同一时刻只渲染一种键盘），所以不会多打一次请求。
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
        const svg = doc.documentElement as unknown as SVGSVGElement
        if (svg.nodeName.toLowerCase() !== "svg") throw new Error("hand.svg 解析失败")
        // 剥掉自带 <style>（.st0~.st5 是全文规则，会外泄污染页面）；
        // 配色由 practice-keyboard.css 在 `.pk-hands` 作用域内重写。
        svg.querySelector("style")?.remove()
        svg.removeAttribute("id")
        svg.querySelectorAll("g[id]").forEach((g) => {
          ;(g as SVGGraphicsElement).style.display = "none"
        })
        handSvgTemplate = svg
        return svg
      })
      .catch(() => {
        // 资产加载失败不阻塞输入：没有手图，键帽高亮照常工作。
        handSvgPromise = null
        return null
      })
  }
  return handSvgPromise
}

/** 应用姿势组名单：不在名单里的（有 id 的）姿势组一律隐藏。 */
function applyPose(svg: Element, ids: string[]): void {
  const wanted = new Set(ids.map((id) => HAND_PREFIX + id))
  svg.querySelectorAll("g[id]").forEach((g) => {
    ;(g as SVGGraphicsElement).style.display = wanted.has(g.id) ? "inline" : "none"
  })
}

/** 字符 → 应该显示的姿势组（字母：击键手摆该键姿势 + 另一手中立）。 */
function poseGroupsFor(ch: string | null | undefined): string[] {
  const lower = ch?.toLowerCase() ?? ""
  if (!/^[a-z]$/.test(lower)) return [HAND_NEUTRAL_LEFT, HAND_NEUTRAL_RIGHT]
  return LEFT_LETTERS.has(lower)
    ? [lower, HAND_NEUTRAL_RIGHT]
    : [lower, HAND_NEUTRAL_LEFT]
}

export function PracticeKeyboard({
  skin,
  nextChar,
  errorKey,
  showHands = true,
  className,
}: {
  /** 风格 id。传未知值会落到 BASE 的兜底外观，调用方应先经 `normalizePkbSkin` 收敛。 */
  skin: PracticeKeyboardSkin
  /** 下一步该按的字符（null = 本句打完 / 无提示）。 */
  nextChar?: string | null
  /** 答错时回传的「正确起手字符」，用于把那一键标红。 */
  errorKey?: string | null
  /** 是否显示双手姿势覆盖层（预览页可关掉做对比）。 */
  showHands?: boolean
  /** 外层附加类名（预览页用来加边框/缩略）。 */
  className?: string
}) {
  const handsRef = useRef<HTMLDivElement>(null)
  const kbRef = useRef<HTMLDivElement>(null)
  const resizeRafRef = useRef(0)
  /**
   * 注入回调要读的「此刻的下一键」。
   *
   * 不用 `nextCharRef.current = nextChar` 那种渲染期赋值：React 19 的
   * `react-hooks/refs` 规则会把「渲染期写 ref」判成错误（并发渲染下确实可能
   * 写出不属于本次提交的值）。改成 effect 同步 —— 声明顺序在注入 effect 之前，
   * 所以挂载那一拍它就是最新的；异步回调（fetch 回来）读到的更是最新值。
   */
  const nextCharRef = useRef<string | null>(nextChar ?? null)
  useEffect(() => {
    nextCharRef.current = nextChar ?? null
  }, [nextChar])

  /**
   * 手部定位（公式与 FingeringGuide 同源）。
   *
   * 比现有实现多一步**缩放归一**：公式里的宽与偏移必须是**布局像素**，
   * 而 `getBoundingClientRect()` 返回的是「经过祖先 transform / zoom 之后的视觉
   * 像素」。小屏上 `.pk-kb-area` 自己就带 `transform: scale(.85/.65/.5)`，
   * 预览页也整块缩放 —— 直接拿 rect 算，手图会按「缩放比²」变大并整体偏移。
   * 做法：用 `offsetWidth`（不受 transform 影响）当真值，
   * 用 `rect.width / offsetWidth` 反推当前生效的缩放比，再把它除掉。
   */
  const positionHands = (svgArg?: SVGElement) => {
    const overlay = handsRef.current
    const svg = svgArg ?? overlay?.querySelector("svg")
    const kb = kbRef.current
    if (!overlay || !svg || !kb) return
    const a = kb.querySelector<HTMLElement>('[data-key="a"]')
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

  useEffect(() => {
    if (!showHands) return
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
    // 只在「显示手图」这个开关变化时重新注入；姿势更新走下面那个 effect。
  }, [showHands])

  // 切换皮肤（纯 CSS 与图片皮肤键位几何微调后）→ 同步修正手部姿势锚点。
  useEffect(() => {
    if (!showHands) return
    const id = window.requestAnimationFrame(() => positionHands())
    return () => window.cancelAnimationFrame(id)
  }, [skin, showHands])

  // 下一键变化 → 重摆姿势。
  useEffect(() => {
    const svg = handsRef.current?.querySelector("svg")
    if (svg) applyPose(svg, poseGroupsFor(nextChar))
  }, [nextChar])

  // 视口变化 → 下一帧重新定位（rAF 节流，与现有实现一致）。
  useEffect(() => {
    if (!showHands) return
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
  }, [showHands])

  /** 键帽状态类：下一键 `is-active`（+ Shift 侧同样点亮），打错的键 `is-error`。 */
  const keyClassNames = (cap: PkbKeyCap): string => {
    const state = pkbKeyState({ id: cap.id, nextChar, errorKey })
    return ["pk-key", state.active ? "is-active" : "", state.error ? "is-error" : ""]
      .filter(Boolean)
      .join(" ")
  }

  const skinImage = pkbSkinMeta(skin).image
  const imageLayout = skinImage ? PKB_IMAGE_LAYOUTS[skin] : undefined

  return (
    <div
      className={["pk-root", className].filter(Boolean).join(" ")}
      data-skin={skin}
      data-skin-type={skinImage ? "image" : undefined}
    >
      <div className="pk-kb-outer">
        <div className="pk-kb-area">
          {/* 双手姿势覆盖层 */}
          {showHands ? <div className="pk-hands" ref={handsRef} aria-hidden="true" /> : null}
          <div className="pk-kb" ref={kbRef}>
            {skinImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="pk-skin-img"
                src={skinImage}
                alt=""
                aria-hidden="true"
                draggable={false}
              />
            ) : null}
            {PKB_ROWS.map((row, r) => {
              const rowRects = imageLayout?.[r]
              return (
                <div key={r} className="pk-row">
                  {row.map((cap, c) => {
                    const keyRect = rowRects?.keys[c]
                    return (
                      <div
                        key={cap.id}
                        className="pk-keyitem"
                        style={
                          rowRects && keyRect
                            ? {
                                left: keyRect[0],
                                top: rowRects.y,
                                width: keyRect[1],
                                height: rowRects.h,
                              }
                            : undefined
                        }
                      >
                        <div
                          className={keyClassNames(cap)}
                          style={
                            {
                              width: rowRects && keyRect ? "100%" : cap.w,
                              "--pk-i": r * 16 + c,
                              "--pk-r": r,
                              "--pk-c": c,
                            } as CSSProperties
                          }
                          data-key={cap.hittable ? cap.id : undefined}
                          data-finger={cap.finger}
                        >
                          {cap.label ? <span className="pk-key-char">{cap.label}</span> : null}
                          {cap.finger ? (
                            <span className="pk-key-finger">{PKB_FINGER_SHORT[cap.finger]}</span>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
