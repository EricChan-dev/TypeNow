"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { Maximize2, X } from "lucide-react"
import { wrapPhonetic } from "@/lib/dict-display"
import { PhoneticSymbols } from "./PhoneticSymbols"

/**
 * 「音标放大」—— 把一个词的全部音素铺成大字，方便看清拆解与音素名称。
 *
 * ── 为什么需要它 ────────────────────────────────────────────────
 * 词卡上的音标是 11–16px，符号之间还挤着 `/`、`ː`、重音符，看不清；
 * 所以单独给一个放大视图：24px 音素 + 每个符号标出名字。
 * 2026-11 起只做展示，不再逐音点读；整词发音走词卡喇叭。
 *
 * ── 为什么是弹层而不是把词卡音标直接调大 ────────────────────────
 * 一句话 6–10 个词，每个词音标都放大，整行会挤成两行且盖住词块本身。
 * 放大只在"用户主动要看某个词"时发生，是点击目标的放大，不是排版的放大。
 */

export interface PhoneticZoomProps {
  word: string
  /** 美式音标（可带/不带斜杠） */
  phoneticUs?: string | null
  /** 英式音标 */
  phoneticUk?: string | null
  className?: string
  /** 触发按钮的无障碍文案 */
  label?: string
}

export function PhoneticZoom({ word, phoneticUs, phoneticUk, className = "", label }: PhoneticZoomProps) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  // ESC 关闭 + 锁滚动，与站内其他弹层（ModePicker）同一套行为
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = prev
    }
  }, [open])

  const us = wrapPhonetic(phoneticUs, "slash")
  const uk = wrapPhonetic(phoneticUk, "slash")
  if (!us && !uk) return null

  const sheet = (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`${word} 的音标`}
    >
      <div className="w-full sm:max-w-lg max-h-[85dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-background border border-foreground/10 shadow-2xl">
        <div className="flex items-center justify-between px-5 pt-4">
          <div className="text-xs text-foreground/45">音标放大 · 音素拆解与名称</div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-8 h-8 -mr-1 rounded-full hover:bg-foreground/10 flex items-center justify-center text-foreground/60"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-2 space-y-5">
          <div className="text-2xl font-bold break-words">{word}</div>

          {us ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-foreground/40">🇺🇸 美式</div>
              <PhoneticSymbols text={us} size="lg" accent="us" showLabels readOnly />
            </div>
          ) : null}

          {uk ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-foreground/40">🇬🇧 英式</div>
              <PhoneticSymbols text={uk} size="lg" accent="uk" showLabels readOnly />
            </div>
          ) : null}

          <p className="text-[11px] leading-relaxed text-foreground/35">
            音素名称用于辅助认读；整词发音请点单词旁的喇叭。
          </p>
        </div>
      </div>
    </div>
  )

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          // 宿主整块可点（打开词条弹层），别让放大按钮顺带把弹层也打开
          e.stopPropagation()
          setOpen(true)
        }}
        title="音标放大"
        aria-label={label ?? `放大 ${word} 的音标`}
        className={`shrink-0 inline-flex items-center justify-center rounded p-0.5 text-foreground/30 hover:text-sky-500 hover:bg-sky-500/10 transition-colors ${className}`}
      >
        <Maximize2 className="h-3 w-3" />
      </button>
      {mounted && open ? createPortal(sheet, document.body) : null}
    </>
  )
}
