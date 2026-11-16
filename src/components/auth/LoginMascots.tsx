"use client"

import { useEffect, useRef } from "react"

/**
 * 登录页左侧的四个扁平几何小人。
 *
 * 这一版照参考站的真实实现复刻（用户 m01675 给的渲染后 DOM）：不是 SVG，
 * 而是一组绝对定位的 div，每个角色的 body 用
 *
 *   transform: skewX(±Ndeg);  transform-origin: center bottom;
 *   transition: 0.7s ease-in-out;
 *
 * 做「拔橡皮筋」式的拉扯 —— 底边钉在地线上纹丝不动，只有上半身被鼠标拽歪；
 * 眼睛是白色圆（overflow hidden）里一颗深色小圆，最多走 5px；眼珠那一行
 * 还会随纵向上/下轻移。位移全靠 CSS transition 补间，所以是参考站那种带惯性
 * 的慢手感，不是每帧硬跟。
 *
 * 尺寸、颜色、圆角、层叠、间距、缓动时长都取参考站实测值（见 SPECS 与 CSS）。
 */

interface MascotSpec {
  key: "indigo" | "dark" | "orange" | "yellow"
  /** 眼珠那一行在 body 内的基准位置 */
  eyeLeft: number
  eyeTop: number
  /** 两眼间距 */
  gap: number
  /** 眼白直径（暖橙/明黄没有眼白，等于瞳孔直径） */
  eyeSize: number
  /** 瞳孔直径 */
  pupilSize: number
}

/** 参考站实测：550×400 的画布，四个角色底边对齐在同一条地线上 */
const SPECS: MascotSpec[] = [
  { key: "indigo", eyeLeft: 60, eyeTop: 46, gap: 32, eyeSize: 18, pupilSize: 7 },
  { key: "dark", eyeLeft: 41, eyeTop: 36, gap: 24, eyeSize: 16, pupilSize: 6 },
  { key: "orange", eyeLeft: 97, eyeTop: 92, gap: 32, eyeSize: 12, pupilSize: 12 },
  { key: "yellow", eyeLeft: 67, eyeTop: 43, gap: 24, eyeSize: 12, pupilSize: 12 },
]

/** body 的最大拉扯角（参考站实测到 5.05deg，留一点余量） */
const MAX_SKEW = 6
/** 眼珠那一行随纵向位置上下移动的最大距离 */
const MAX_EYE_SHIFT = 6

export function LoginMascots() {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const finePointer = window.matchMedia("(pointer: fine)")
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

    const parts = SPECS.map((spec) => ({
      spec,
      body: root.querySelector<HTMLElement>(`.login-mascot--${spec.key}`),
      eyes: root.querySelector<HTMLElement>(`.login-mascot--${spec.key} .login-mascot__eyes`),
      pupils: Array.from(
        root.querySelectorAll<HTMLElement>(`.login-mascot--${spec.key} .login-mascot__pupil`),
      ),
    }))

    let frame: number | null = null
    let pointerX = 0
    let pointerY = 0
    let tracking = false

    const reset = () => {
      for (const part of parts) {
        if (part.body) part.body.style.transform = ""
        if (part.eyes) part.eyes.style.top = ""
        for (const pupil of part.pupils) pupil.style.transform = ""
      }
    }

    const render = () => {
      frame = null
      if (!tracking) {
        reset()
        return
      }

      for (const part of parts) {
        const anchor = part.eyes?.getBoundingClientRect()
        if (!anchor || anchor.width < 1) continue

        const eyeX = anchor.left + anchor.width / 2
        const eyeY = anchor.top + anchor.height / 2
        const dx = pointerX - eyeX
        const dy = pointerY - eyeY
        const distance = Math.hypot(dx, dy) || 1
        const ux = dx / distance
        const uy = dy / distance

        // 眼珠行程被眼白挡住：白色圆半径减瞳孔半径就是物理上限；
        // 暖橙/明黄没有眼白（瞳孔就是那颗圆点），参考站实测走 5px，取同一量级
        const travel = Math.max((part.spec.eyeSize - part.spec.pupilSize) / 2, 5)
        // 距离越远越「尽力看」，贴脸时留一点余地
        const reach = Math.min(1, distance / 220)

        for (const pupil of part.pupils) {
          pupil.style.transform =
            `translate(${(ux * travel * reach).toFixed(2)}px, ${(uy * travel * reach).toFixed(2)}px)`
        }

        // 眼珠行随纵向偏移轻微上下移，横向不动
        if (part.eyes) {
          part.eyes.style.top = `${(part.spec.eyeTop + uy * MAX_EYE_SHIFT * reach).toFixed(2)}px`
        }

        // 负角把上半身推向右（CSS 的 y 轴向下），正好等于「被拽向鼠标」
        if (part.body) {
          const skew = Math.max(-MAX_SKEW, Math.min(MAX_SKEW, ux * MAX_SKEW * (0.45 + 0.55 * reach)))
          part.body.style.transform = `skewX(${(-skew).toFixed(2)}deg)`
        }
      }
    }

    const schedule = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(render)
    }

    const onPointerMove = (event: PointerEvent) => {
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
      reset()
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
      <div className="login-ref__mascots-canvas" ref={rootRef}>
        {SPECS.map((spec) => (
          <div key={spec.key} className={`login-mascot login-mascot--${spec.key}`}>
            <div
              className="login-mascot__eyes"
              style={{
                left: `${spec.eyeLeft}px`,
                top: `${spec.eyeTop}px`,
                gap: `${spec.gap}px`,
              }}
            >
              {[0, 1].map((index) => (
                <div
                  key={index}
                  className="login-mascot__eye"
                  style={{ width: `${spec.eyeSize}px`, height: `${spec.eyeSize}px` }}
                >
                  <div
                    className="login-mascot__pupil"
                    style={{ width: `${spec.pupilSize}px`, height: `${spec.pupilSize}px` }}
                  />
                </div>
              ))}
            </div>
            {spec.key === "yellow" ? <div className="login-mascot__mouth" /> : null}
          </div>
        ))}
      </div>
    </div>
  )
}
