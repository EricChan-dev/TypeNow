"use client"

import { useEffect, useRef } from "react"

interface LoginMotionShellProps {
  children: React.ReactNode
}

export function LoginMotionShell({ children }: LoginMotionShellProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<number | null>(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const finePointer = window.matchMedia("(pointer: fine)")
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
    let pointerX = 0.5
    let pointerY = 0.5

    const onPointerMove = (event: PointerEvent) => {
      // 混合输入设备上的触摸操作不应驱动鼠标装饰。
      if (event.pointerType === "touch") return
      const rect = root.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      pointerX = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
      pointerY = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
      if (frameRef.current !== null) return

      // 只改装饰变量，避免指针移动触发表单重新渲染或移动输入焦点。
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null
        root.style.setProperty("--login-pointer-x", `${pointerX * 100}%`)
        root.style.setProperty("--login-pointer-y", `${pointerY * 100}%`)
        root.style.setProperty("--login-parallax-x", `${(pointerX - 0.5) * 12}px`)
        root.style.setProperty("--login-parallax-y", `${(pointerY - 0.5) * 12}px`)
        // 小人的瞳孔：以视口中心为「直视前方」，最大偏移 5px。
        root.style.setProperty("--login-look-x", `${(pointerX - 0.5) * 10}px`)
        root.style.setProperty("--login-look-y", `${(pointerY - 0.5) * 10}px`)
      })
    }

    const stopMotion = () => {
      root.removeEventListener("pointermove", onPointerMove)
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      root.style.removeProperty("--login-pointer-x")
      root.style.removeProperty("--login-pointer-y")
      root.style.removeProperty("--login-parallax-x")
      root.style.removeProperty("--login-parallax-y")
      root.style.removeProperty("--login-look-x")
      root.style.removeProperty("--login-look-y")
    }

    const syncMotion = () => {
      stopMotion()
      if (finePointer.matches && !reducedMotion.matches) {
        root.addEventListener("pointermove", onPointerMove, { passive: true })
      }
    }

    syncMotion()
    finePointer.addEventListener("change", syncMotion)
    reducedMotion.addEventListener("change", syncMotion)
    return () => {
      finePointer.removeEventListener("change", syncMotion)
      reducedMotion.removeEventListener("change", syncMotion)
      stopMotion()
    }
  }, [])

  return <div ref={rootRef} className="login-motion-shell">{children}</div>
}
