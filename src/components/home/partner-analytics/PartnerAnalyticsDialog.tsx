"use client"

import { useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { X } from "lucide-react"
import { PartnerAnalyticsView } from "./PartnerAnalyticsView"

interface Props { onClose: () => void }

export function PartnerAnalyticsDialog({ onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const router = useRouter()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const overflow = document.body.style.overflow
    // 原生 modal 让背景 inert，并提供 Tab 焦点圈定和 Escape 语义。
    dialog.showModal()
    document.body.style.overflow = "hidden"
    const media = window.matchMedia("(min-width: 1024px)")
    const onViewportChange = () => {
      if (!media.matches) {
        onClose()
        router.push("/home/partner/analytics")
      }
    }
    media.addEventListener("change", onViewportChange)
    onViewportChange()
    return () => {
      media.removeEventListener("change", onViewportChange)
      dialog.close()
      document.body.style.overflow = overflow
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [onClose, router])

  return (
    <dialog ref={ref} role="dialog" aria-labelledby="partner-analytics-dialog-title" aria-modal="true"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        const bounds = event.currentTarget.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
      }}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(1200px,94vw)] max-w-none overflow-y-auto overscroll-contain rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-background px-6 py-4">
        <div><p className="text-xs text-muted-foreground">推广中心</p><h1 id="partner-analytics-dialog-title" className="text-lg font-semibold">数据分析</h1></div>
        <button type="button" autoFocus onClick={onClose} aria-label="关闭数据分析" className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-muted focus-visible:outline-2 focus-visible:outline-brand"><X aria-hidden="true" className="h-5 w-5" /></button>
      </header>
      <div className="p-6"><PartnerAnalyticsView /></div>
    </dialog>
  )
}
