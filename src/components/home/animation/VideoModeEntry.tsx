"use client"

import { useCallback, useState } from "react"
import { useRouter } from "next/navigation"
import { Eye, Headphones, Keyboard, Mic, Play, type LucideIcon } from "lucide-react"
import { ModePicker, type ModeOption } from "@/components/home/learn/ModePicker"
import {
  DEFAULT_VIDEO_MODE,
  VIDEO_MODE_DESCS,
  VIDEO_MODE_LABELS,
  VIDEO_MODE_TAGS,
  VIDEO_PRACTICE_MODES,
  videoPracticeHref,
  type VideoPracticeMode,
} from "@/lib/video-practice-mode"

/**
 * 详情页的「进练习」入口 —— 点下去先选模式，选完才进跟练页。
 *
 * 用户 2026-11 的要求：句乐部每个视频有观看/中译英/听写/跟读四种模式，必须在
 * **进入练习页之前**选，而且「复用之前的句子练习模式的选择框」。所以这里不改
 * 详情页的服务端结构，只把「开始跟练」按钮和每一条分集行换成客户端按钮，点开
 * `ModePicker`（文本课那个框），确认后带 `&mode=` 跳转。
 *
 * 为什么不把模式做成练习页里的下拉：练习页是全屏沉浸层，进去再切模式会让
 * 已敲了一半的句子作废；模式是「这一次怎么练」的决定，属于入口。
 */

const MODE_ICONS: Record<VideoPracticeMode, LucideIcon> = {
  watch: Eye,
  c2e: Keyboard,
  dictation: Headphones,
  shadowing: Mic,
}

const MODE_OPTIONS: readonly ModeOption[] = VIDEO_PRACTICE_MODES.map((m) => ({
  key: m,
  label: VIDEO_MODE_LABELS[m],
  tag: VIDEO_MODE_TAGS[m],
  desc: VIDEO_MODE_DESCS[m],
  icon: MODE_ICONS[m],
}))

/**
 * 选中模式后跳转。
 * `lessonId` 用 state 记着「用户点的是哪一集」，而不是挂在按钮的闭包上 ——
 * 分集列表用一次弹窗服务 N 条，闭包里带 id 要渲染 N 个弹窗。
 */
function useVideoModeLaunch(courseId: string) {
  const router = useRouter()
  const [pending, setPending] = useState<{ lessonId: string; mode: VideoPracticeMode } | null>(null)

  const open = useCallback((lessonId: string) => {
    setPending({ lessonId, mode: DEFAULT_VIDEO_MODE })
  }, [])

  const picker = pending ? (
    <ModePicker
      title="选择跟练模式"
      options={MODE_OPTIONS}
      initial={pending.mode}
      ctaLabel="开始跟练"
      onConfirm={(key) => {
        const lessonId = pending.lessonId
        setPending(null)
        router.push(videoPracticeHref(courseId, lessonId, key as VideoPracticeMode))
      }}
      onClose={() => setPending(null)}
    />
  ) : null

  return { open, picker }
}

/** Hero 里的主按钮。 */
export function StartPracticeButton({
  courseId,
  lessonId,
  label,
}: {
  courseId: string
  lessonId: string
  label: string
}) {
  const { open, picker } = useVideoModeLaunch(courseId)
  return (
    <>
      <button
        type="button"
        onClick={() => open(lessonId)}
        className="mt-5 inline-flex items-center gap-2 rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90"
      >
        <Play size={14} />
        {label}
      </button>
      {picker}
    </>
  )
}

export interface EpisodeEntry {
  id: string
  title: string
  summary: string | null
  durationMs: number | null
  playable: boolean
}

/**
 * 分集列表。
 * 有媒体地址的行走按钮（先弹模式框），没导入视频的行走灰态 div。
 * 样式与页面上原来的 `<ol>` 完全一致，`durationMs` 为 0 时退回显示「开始」。
 */
export function EpisodeStartList({
  courseId,
  episodes,
}: {
  courseId: string
  episodes: readonly EpisodeEntry[]
}) {
  const { open, picker } = useVideoModeLaunch(courseId)
  return (
    <>
      <ol className="overflow-hidden rounded-xl border border-border/60">
        {episodes.map((l, i) => {
          const inner = (
            <>
              <span className="w-8 shrink-0 text-xs tabular-nums text-muted-foreground">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{l.title}</span>
                {l.summary ? (
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {l.summary}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {l.playable && l.durationMs
                  ? `${Math.round(l.durationMs / 60000)} 分钟`
                  : l.playable
                    ? "开始"
                    : "未导入"}
              </span>
              {l.playable && (
                <Play
                  size={14}
                  className="shrink-0 text-muted-foreground/40 transition-colors group-hover:text-foreground"
                />
              )}
            </>
          )
          return (
            <li key={l.id} className="border-b border-border/60 last:border-b-0">
              {l.playable ? (
                <button
                  type="button"
                  onClick={() => open(l.id)}
                  className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
                >
                  {inner}
                </button>
              ) : (
                <div className="flex cursor-not-allowed items-center gap-3 px-4 py-3 opacity-50">
                  {inner}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      {picker}
    </>
  )
}
