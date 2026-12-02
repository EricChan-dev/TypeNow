"use client"

import { useCallback, useState, type CSSProperties, type ReactNode } from "react"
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

/** 模式插图（2026-12-02 方案D 分栏预览改版，与文本课共用 public 资源；听写同图）。 */
const MODE_IMAGES: Record<VideoPracticeMode, string> = {
  watch: "/media/mode-select/watch.webp",
  c2e: "/media/mode-select/c2e.webp",
  dictation: "/media/mode-select/dictation.webp",
  shadowing: "/media/mode-select/shadowing.webp",
}

/**
 * 图标包一层 `<i>`：课程目录那套 CSS 的 `i` 规则（字号/颜色）落在包装上，
 * svg 的尺寸由 `size` 自己给，所以包装只负责对齐。
 */
const iconWrap: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  textIndent: 0,
}

function Icon({ children }: { children: ReactNode }) {
  return <i style={iconWrap}>{children}</i>
}

const MODE_OPTIONS: readonly ModeOption[] = VIDEO_PRACTICE_MODES.map((m) => ({
  key: m,
  label: VIDEO_MODE_LABELS[m],
  tag: VIDEO_MODE_TAGS[m],
  desc: VIDEO_MODE_DESCS[m],
  icon: MODE_ICONS[m],
  image: MODE_IMAGES[m],
}))

/**
 * 进跟练 = 这门课已经是「我的课」。
 *
 * 句子课那条线不用这么做：练一句就会写 practice_sessions，「我的课程」按
 * `已获取 ∪ 已练习过` 自然就把它带进来了。视频课的进度单位是秒、练习不落库，
 * 它永远不会因为「练过」进列表 —— 于是在入口补这一笔「已获取」，
 * 保证两边的用户体验一致（用户 2026-11 要求：视频课和正常课程一样）。
 *
 * 三个入口（Hero 主按钮、分集行、分集列表）共用这个 hook，所以放在这里一网打尽。
 * 必须 `keepalive`：请求发出后立刻 router.push，普通 fetch 会随页面卸载被取消。
 * 失败静默：加不进课程库不该挡住跟练本身（详情页那颗按钮还能手动补）。
 */
function acquireSilently(courseId: string) {
  void fetch("/api/user/acquired-courses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ courseId }),
    keepalive: true,
  }).catch(() => {})
}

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
        acquireSilently(courseId)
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
        // 样式走句子课详情页那一套（.course-detail .detailname .course-actions），
        // 所以这里不带任何 Tailwind 类 —— 两页的主按钮必须长得一样。
        className="course-primary-action"
      >
        <Icon>
          <Play size={14} />
        </Icon>
        {label}
      </button>
      {picker}
    </>
  )
}

/**
 * 分集行右侧那颗「开始」按钮。
 *
 * 为什么单独拆出来：详情页现在复用句子课的课程目录样式（`.lesson-item` 那一套），
 * 行内布局由 CSS 决定，整行不能再是一个大 `<button>`（按钮套按钮是非法嵌套）。
 * 所以入口收敛成行尾的一颗小按钮，弹窗仍然共用 `useVideoModeLaunch` 那一个实例。
 */
export function EpisodeStartButton({
  courseId,
  lessonId,
  disabled,
  label = "开始",
}: {
  courseId: string
  lessonId: string
  disabled?: boolean
  label?: string
}) {
  const { open, picker } = useVideoModeLaunch(courseId)
  return (
    <>
      <button
        type="button"
        className="btn-start"
        disabled={disabled}
        title={disabled ? "这一集还没有导入视频" : undefined}
        onClick={() => open(lessonId)}
      >
        <Icon>
          <Play size={14} />
        </Icon>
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
