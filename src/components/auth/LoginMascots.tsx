"use client"

import { useEffect, useRef } from "react"

/**
 * 登录页左侧的四个扁平几何小人。
 *
 * 为什么是自己画的 SVG：参考站的插画是对方的位图资源，不能搬。这里用纯几何
 * 图形重画同一套「高瘦的圆角矩形 / 圆顶 + 一对会看人的眼睛」的形态，配色也按
 * 参考站的暖橙 / 靛蓝 / 近黑 / 明黄四色。
 *
 * 体型（用户 m01561：对比参考站的「拉长」和占位）：四个角色都是**高瘦**的，
 * 不是矮胖的团块。按参考站截图量出来的相对比例（以舞台宽高为基准）折算到
 * 下面这个 620×512 的 viewBox：靛蓝 247×512、近黑 172×398、暖橙 337×263、
 * 明黄 194×294，四者底边对齐在同一条地线上，横向互相搭接遮挡。
 *
 * 视线与身体（用户 m01499 第 2、3 条）：每帧按「这个小人的眼珠中点 → 鼠标」
 * 的真实向量算朝向，同一向量再驱动身体的拉扯（skew，底边不动）与纵向拉伸；
 * 位移直接写 DOM 的
 * transform，没有 React state、不触发重渲染；触摸设备、prefers-reduced-motion、
 * 指针离开窗口时全部复位。
 */

interface CharacterSpec {
  key: "indigo" | "dark" | "orange" | "yellow"
  /** 两只眼珠的中点（viewBox 用户坐标）——视线从这里算向鼠标 */
  eye: [number, number]
}

const CHARACTERS: CharacterSpec[] = [
  { key: "indigo", eye: [254, 68] },
  { key: "dark", eye: [412, 158] },
  { key: "orange", eye: [179, 365] },
  { key: "yellow", eye: [524, 271] },
]

/** 与下方 <svg viewBox> 保持一致 */
const VIEW_WIDTH = 620
const VIEW_HEIGHT = 512

/** 眼珠最大位移（viewBox 用户坐标，渲染时跟着缩放） */
const MAX_PUPIL = 8
/** 身体最大拉扯角（skew：底边不动，上端被拽向鼠标） */
const MAX_PULL = 11
/** 身体最大纵向拉伸比例 */
const MAX_STRETCH = 0.045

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
          // 倾斜跟水平偏离走，拉伸跟纵向偏离走 —— 系数都取小，不能让四个小人
          // 一起顶到上限（那样看着还是一动不动）。
          const pull = Math.max(-MAX_PULL, Math.min(MAX_PULL, (dx / rect.width) * 26))
          const stretch = MAX_STRETCH * Math.min(1, Math.abs(dy) / 700)
          // skewX 的正角会把上端推向左边（SVG 的 y 轴向下），所以取反：
          // 鼠标在右 → 上端被拽向右，底边完全不动，就是橡皮筋的拉扯感。
          part.body.style.transform =
            `skewX(${(-pull).toFixed(2)}deg) scale(${(1 - stretch * 0.55).toFixed(3)}, ${(1 + stretch).toFixed(3)})`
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
            <path d="M139 512V22q0-22 22-22h203q22 0 22 22v490Z" fill="#6366f1" />
            <ellipse cx="228" cy="68" rx="13" ry="15.5" fill="#ffffff" />
            <ellipse cx="281" cy="68" rx="13" ry="15.5" fill="#ffffff" />
            <g className="login-mascot__pupil">
              <circle cx="228" cy="70" r="6.5" fill="#111827" />
              <circle cx="281" cy="70" r="6.5" fill="#111827" />
            </g>
          </g>
        </g>

        {/* 近黑：窄高条，压在靛蓝右前方 */}
        <g className="login-mascot login-mascot--dark">
          <g className="login-mascot__body">
            <path d="M345 512V122q0-8 8-8h156q8 0 8 8v390Z" fill="#26262b" />
            <ellipse cx="383" cy="158" rx="11" ry="13" fill="#ffffff" />
            <ellipse cx="442" cy="158" rx="11" ry="13" fill="#ffffff" />
            <g className="login-mascot__pupil">
              <circle cx="383" cy="160" r="5.5" fill="#111827" />
              <circle cx="442" cy="160" r="5.5" fill="#111827" />
            </g>
          </g>
        </g>

        {/* 暖橙：最宽的圆顶，压在最前面靠左 */}
        <g className="login-mascot login-mascot--orange">
          <g className="login-mascot__body">
            <path d="M0 512V417a168 168 0 0 1 336 0v95Z" fill="#f9885c" />
            <g className="login-mascot__pupil">
              <circle cx="153" cy="365" r="8" fill="#1f2937" />
              <circle cx="206" cy="365" r="8" fill="#1f2937" />
            </g>
          </g>
        </g>

        {/* 明黄：高圆顶 + 一条横线嘴 */}
        <g className="login-mascot login-mascot--yellow">
          <g className="login-mascot__body">
            <path d="M426 512V315a97 97 0 0 1 194 0v197Z" fill="#f2c94c" />
            <rect x="495" y="319" width="96" height="8" rx="4" fill="#1f2937" />
            <g className="login-mascot__pupil">
              <circle cx="506" cy="271" r="9" fill="#1f2937" />
              <circle cx="543" cy="271" r="9" fill="#1f2937" />
            </g>
          </g>
        </g>
      </svg>
    </div>
  )
}
