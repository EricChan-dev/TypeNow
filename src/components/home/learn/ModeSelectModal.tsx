"use client"

import { BookOpen, Headphones, Mic, Puzzle, type LucideIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { ModePicker, type ModeOption } from "@/components/home/learn/ModePicker"
import { PRACTICE_MODES, PRACTICE_MODE_LABELS, type PracticeMode } from "@/lib/practice-mode"

/**
 * 「选择练习模式」弹窗 —— 进入学习之前先选模式。
 *
 * 触发点在课程详情页（CourseDetailClient.startLesson）：点课节不再直接跳
 * `/home/learn/...`，而是先弹这个弹窗；「开始练习」才带 `&mode=` 跳转，
 * 「取消」/ESC/点遮罩关闭并留在详情页。
 *
 * 2026-11 用户决策：**只做极简清单**（色块图标 + 单选圈 + 一行描述，零图片）。
 * 此前有一版「五皮肤 + 顶部悬浮切换舱 + localStorage 记忆」的设计提案
 * （gallery / sheet / neon / mini / bento），用户选定了极简 —— 其余四套皮肤、
 * 切换舱、记忆键 `typenow:msm-skin` 与 neon 的数字键快选已全部删除。
 * 别再把切换舱加回来：一个弹窗五套外观是设计比稿的形态，不是产品形态。
 * （需要旧皮肤看 git 历史，a682f0b 之前的本文件与 mode-select-modal.css。）
 *
 * 画的部分已抽到 `ModePicker`：视频跟练（观看/中译英/听写/跟读）用的是同一个
 * 框、同一份样式，只是换一份 options —— 用户明确要求「复用之前的句子练习模式
 * 的选择框」。这里只保留「文本课四模式 + 跳 learn 页」这份职责。
 */

/** 每个模式的角标文案（占位文案，产品可随时改）。 */
const MODE_TAGS: Record<PracticeMode, string> = {
  dictation: "新手推荐",
  puzzle: "趣味闯关",
  learning: "打牢基础",
  speaking: "开口神器",
}

/** 每个模式的一句描述。 */
const MODE_DESCS: Record<PracticeMode, string> = {
  dictation: "全键盘听写，在敲击中捕捉语音细节",
  puzzle: "点词块拼句子，直观掌握语法结构",
  learning: "逐句精讲词汇与语法，先学后练",
  speaking: "跟读句子练发音，AI 实时纠错",
}

/** 模式图标（极简清单的色块图标）。 */
const MODE_ICONS: Record<PracticeMode, LucideIcon> = {
  dictation: Headphones,
  puzzle: Puzzle,
  learning: BookOpen,
  speaking: Mic,
}

const MODE_OPTIONS: readonly ModeOption[] = PRACTICE_MODES.map((m) => ({
  key: m,
  label: PRACTICE_MODE_LABELS[m],
  tag: MODE_TAGS[m],
  desc: MODE_DESCS[m],
  icon: MODE_ICONS[m],
}))

export function ModeSelectModal({
  courseId,
  lessonId,
  initialMode,
  onClose,
}: {
  courseId: string
  lessonId: string
  /** 打开时预选的模式：本课时上次用的（localStorage），没有则听写。 */
  initialMode: PracticeMode
  onClose: () => void
}) {
  const router = useRouter()

  const start = (m: string) => {
    onClose()
    router.push(`/home/learn/${courseId}?lesson=${lessonId}&mode=${m}`)
  }

  return (
    <ModePicker
      title="选择练习模式"
      options={MODE_OPTIONS}
      initial={initialMode}
      onConfirm={start}
      onClose={onClose}
    />
  )
}
