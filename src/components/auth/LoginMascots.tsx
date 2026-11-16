"use client"

import { useEffect, useRef } from "react"

/**
 * 登录页左侧的四个扁平几何小人。
 *
 * 为什么是自己画的 SVG：参考站的插画是对方的位图资源，不能搬。这里用纯几何
 * 图形重画同一套「圆顶 / 圆角矩形 + 一对会看人的眼睛」的形态，配色也按参考站
 * 的暖橙 / 靛蓝 / 近黑 / 明黄四色。
 *
 * 视线与身体（用户 m01499 第 2、3 条：眼珠要跟着鼠标**实际位置**动，而且
 * 「小人的身子也会动，跟着鼠标倾斜拉长」）：
 * - 每帧按「这个小人的眼珠中点 → 鼠标」算真实向量，所以鼠标在左边时眼珠往左、
 *   在右边时往右，不是四个小人统一平移（统一平移看着就呆滞）。
 * - 同一向量再驱动身体的倾斜（rotate）与拉伸（scale），支点在小人底部中点，
 *   观感是「被鼠标吸过去、顺手拉长了一点」。
 * - 所有位移直接写 DOM 的 transform，没有 React state、不触发重渲染；只在指针
 *   移动时跑 rAF，静止时零开销。
 * - 触摸设备、`prefers-reduced-motion: reduce`、指针离开窗口时全部复位。
 */

interface CharacterSpec {
  key: "indigo" | "dark" | "orange" | "yellow"
  /** 两只眼珠的中点（viewBox 用户坐标）——视线从这里算向鼠标 */
  eye: [number, number]
}

const CHARACTERS: CharacterSpec[] = [
  { key: "indigo", eye: [171, 170] },
  { key: "dark", eye: [265, 212] },
  { key: "orange", eye: [111, 336] },
  { key: "yellow", eye: [380, 330] },
]

/** 与下方 <svg viewBox> 保持一致 */
const VIEW_WIDTH = 520
const VIEW_HEIGHT = 452

/** 眼珠最大位移（viewBox 用户坐标，渲染时跟着缩放） */
const MAX_PUPIL = 7
/** 身体最大倾斜角 */
const MAX_LEAN = 6
/** 身体最大纵向拉伸比例 */
const MAX_STRETCH = 0.035

export function LoginMascots() {
  const svgRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return

    const finePointer = window.matchMedia("(pointer: fine)")
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

    // 节点只查一次：动画里每帧 querySelector 是纯浪费
    const parts = CHARACTERS.map((spec) => ({
      spec,
      body: svg.querySelector<SVGGElement>(`.login-mascot--${spec.key} .login-mascot__body`),
      pupil: svg.querySelector<SVGGElement>(`.login-mascot--${spec.key} .login-mascot__pupil`),
    }))

    let frame: number | null = null
    let pointerX = 0
    let pointerY = 0
    let tracking = false

    const resetTransforms = () => {
      for (const part of parts) {
        if (part.body) part.body.style.transform = ""
        if (part.pupil) part.pupil.style.transform = ""
      }
    }

    const render = () => {
      frame = null
      if (!tracking) {
        resetTransforms()
        return
      }
      const rect = svg.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) return
      const scale = rect.width / VIEW_WIDTH

      for (const part of parts) {
        const eyeX = rect.left + part.spec.eye[0] * scale
        const eyeY = rect.top + part.spec.eye[1] * scale
        const dx = pointerX - eyeX
        const dy = pointerY - eyeY
        const distance = Math.hypot(dx, dy) || 1
        const ux = dx / distance
        const uy = dy / distance
        // 距离越远越"尽力看"（饱和到 1）；贴得极近时不至于把眼珠顶出眼眶
        const reach = Math.min(1, distance / (rect.width * 0.7))

        if (part.pupil) {
          const px = ux * MAX_PUPIL * reach
          const py = uy * MAX_PUPIL * reach
          part.pupil.style.transform = `translate(${px.toFixed(2)}px, ${py.toFixed(2)}px)`
        }

        if (part.body) {
          // 倾斜跟水平偏离走，拉伸跟距离走 —— 都用小系数，不能让四个小人
          // 一起顶到上限（那样看着还是一动不动）。
          const lean = Math.max(-MAX_LEAN, Math.min(MAX_LEAN, (dx / rect.width) * 9))
          // 纵向偏离越大拉得越长（指针与眼睛齐平时回正），横向不参与
          const stretch = MAX_STRETCH * Math.min(1, Math.abs(dy) / 600)
          part.body.style.transform =
            `rotate(${lean.toFixed(2)}deg) scale(${(1 - stretch * 0.5).toFixed(3)}, ${(1 + stretch).toFixed(3)})`
        }
      }
    }

    const schedule = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(render)
    }

    const onPointerMove = (event: PointerEvent) => {
      // 混合输入设备上的触摸操作不该驱动装饰动画
      if (event.pointerType === "touch") return
      pointerX = event.clientX
      pointerY = event.clientY
      tracking = true
      schedule()
    }

    const onPointerLeave = () => {
      tracking = false
      schedule()
    }

    const stop = () => {
      window.removeEventListener("pointermove", onPointerMove)
      document.documentElement.removeEventListener("pointerleave", onPointerLeave)
      if (frame !== null) {
        cancelAnimationFrame(frame)
        frame = null
      }
      tracking = false
      resetTransforms()
    }

    const sync = () => {
      stop()
      if (finePointer.matches && !reducedMotion.matches) {
        window.addEventListener("pointermove", onPointerMove, { passive: true })
        document.documentElement.addEventListener("pointerleave", onPointerLeave, { passive: true })
      }
    }

    sync()
    finePointer.addEventListener("change", sync)
    reducedMotion.addEventListener("change", sync)
    return () => {
      finePointer.removeEventListener("change", sync)
      reducedMotion.removeEventListener("change", sync)
      stop()
    }
  }, [])

  return (
    <div className="login-ref__mascots" aria-hidden="true">
      <svg ref={svgRef} viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`} role="presentation" focusable="false">
        {/* 靛蓝：最高的圆角矩形，压在最后面 */}
        <g className="login-mascot login-mascot--indigo">
          <g className="login-mascot__body">
            <rect x="112" y="48" width="118" height="400" rx="26" fill="#6366f1" />
            <ellipse cx="148" cy="170" rx="13" ry="15" fill="#ffffff" />
            <ellipse cx="194" cy="170" rx="13" ry="15" fill="#ffffff" />
            <g className="login-mascot__pupil">
              <circle cx="148" cy="172" r="6.5" fill="#111827" />
              <circle cx="194" cy="172" r="6.5" fill="#111827" />
            </g>
          </g>
        </g>

        {/* 近黑：窄长条，站在黄色小人后面 */}
        <g className="login-mascot login-mascot--dark">
          <g className="login-mascot__body">
            <rect x="222" y="140" width="84" height="308" rx="8" fill="#26262b" />
            <ellipse cx="249" cy="212" rx="10" ry="12" fill="#ffffff" />
            <ellipse cx="281" cy="212" rx="10" ry="12" fill="#ffffff" />
            <g className="login-mascot__pupil">
              <circle cx="249" cy="214" r="5" fill="#111827" />
              <circle cx="281" cy="214" r="5" fill="#111827" />
            </g>
          </g>
        </g>

        {/* 暖橙：最宽最矮的圆顶，压在最前面靠左 */}
        <g className="login-mascot login-mascot--orange">
          <g className="login-mascot__body">
            <path d="M16 448 V332 A94 94 0 0 1 204 332 V448 Z" fill="#f9885c" />
            <g className="login-mascot__pupil">
              <circle cx="82" cy="336" r="8" fill="#1f2937" />
              <circle cx="140" cy="336" r="8" fill="#1f2937" />
            </g>
          </g>
        </g>

        {/* 明黄：圆顶 + 一条横线嘴 */}
        <g className="login-mascot login-mascot--yellow">
          <g className="login-mascot__body">
            <path d="M300 448 V318 A82 82 0 0 1 464 318 V448 Z" fill="#f2c94c" />
            <rect x="352" y="372" width="80" height="7" rx="3.5" fill="#1f2937" />
            <g className="login-mascot__pupil">
              <circle cx="350" cy="330" r="9" fill="#1f2937" />
              <circle cx="410" cy="330" r="9" fill="#1f2937" />
            </g>
          </g>
        </g>
      </svg>
    </div>
  )
}
