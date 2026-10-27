"use client"

import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

/**
 * 三态猫入口（AI小咪）：
 * - 睡觉（动画一，循环）→ 醒来（动画二，一次性）→ 端坐（动画三，循环）
 *   → 躺下（动画二倒放，一次性）→ 回到睡觉，如此往复。
 * - 节奏由计时器驱动：睡觉、端坐各停 DWELL_MS（用户要求「每隔一分钟」变一次）。
 *   鼠标移入/聚焦只在**睡觉**时把它提前叫醒，不会打断已经在坐的节奏。
 * - 按下：立刻打开聊天面板（不等动画，也不依赖抬手位置）
 *
 * 素材由 brand/mimi/tools/export-web-assets.py 生成：四支视频裁到**同一画布**，
 * 三态切换时猫不会跳位；静态 PNG 供 prefers-reduced-motion 降级与面板头像。
 * 动画一/三 webp 无限循环；动画二 webp loop=1 **只播一次**（播完定格在坐姿末帧），
 * 组件计时 3.7s 后切到动画三坐姿循环，衔接才对。躺下用的是动画二的倒放素材，
 * 所以「端坐 → 躺下 → 睡」两头的姿态都对得上，交叉淡入淡出不会看出跳帧。
 */
type Phase = "sleep" | "awake" | "sit" | "back"
type OneShot = Extract<Phase, "awake" | "back">
type Resting = Extract<Phase, "sleep" | "sit">

/**
 * 素材版本号：**换了 webp/png 内容就要 +1**。
 * 线上 nginx 对 /mimi/ 设了 `expires 7d`（见 docs/ops-server-notes.md），
 * 文件名不变的话，用户浏览器会把旧素材缓存一周。
 * （2026-11 重新导出修腿部闪白，版本 1 → 2）
 */
export const MIMI_ASSET_V = "?v=2"

const MOTION_SRC: Record<Phase, string> = {
  sleep: `/mimi/mimi-sleep.webp${MIMI_ASSET_V}`,
  awake: `/mimi/mimi-awake.webp${MIMI_ASSET_V}`,
  sit: `/mimi/mimi-sit.webp${MIMI_ASSET_V}`,
  back: `/mimi/mimi-awake-back.webp${MIMI_ASSET_V}`,
}

const STATIC_SRC: Record<Resting, string> = {
  sleep: `/mimi/mimi-sleep-static.png${MIMI_ASSET_V}`,
  sit: `/mimi/mimi-sit-static.png${MIMI_ASSET_V}`,
}

/** 睡觉、端坐各停多久再换姿势。 */
const DWELL_MS = 60_000

/** 一次性素材时长：43 帧 × 83ms ≈ 3.57s，留余量到 3.7s。 */
const ONESHOT_MS = 3700

export function MimiCat({ onActivate }: { onActivate: () => void }) {
  const [phase, setPhase] = useState<Phase>("sleep")
  // 上层正在显示（或刚淡出）的那一支。睡觉时不改它，淡出过程才不会重挂载。
  const [active, setActive] = useState<Exclude<Phase, "sleep">>("awake")
  const [reduced, setReduced] = useState(false)
  const [play, setPlay] = useState<{ name: OneShot; url: string } | null>(null)
  const [playSeq, setPlaySeq] = useState(0)

  // 一次性素材每次播放都要换一个 URL：浏览器对 loop=1 的 webp 播完后，
  // 重挂**同一个 URL 不会重播**（实测停在末帧），必须换资源身份才能从第 0 帧开始。
  // 又不能简单加 ?r=N —— 每分钟一次 × 450KB 是纯浪费。所以 webp 只 fetch 一次，
  // 每次播放用 createObjectURL 造一个新 URL：资源身份变了，但不再产生网络请求。
  const blobs = useRef<Partial<Record<OneShot, Blob>>>({})
  const urls = useRef<Partial<Record<OneShot, string>>>({})

  // prefers-reduced-motion：退化为静态图，只在睡觉/端坐之间硬切（不播过渡帧）
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setReduced(mq.matches)
    sync()
    mq.addEventListener("change", sync)
    return () => mq.removeEventListener("change", sync)
  }, [])

  // 空闲后预取：一次性素材的字节（后面 createObjectURL 要用）+ 端坐 webp
  useEffect(() => {
    const t = window.setTimeout(() => {
      for (const name of ["awake", "back"] as OneShot[]) {
        fetch(MOTION_SRC[name])
          .then((r) => (r.ok ? r.blob() : null))
          .then((b) => {
            if (b) blobs.current[name] = b
          })
          .catch(() => {
            /* 预取失败就退回原始 URL：第一次播放正常，之后停在末帧，可接受的降级 */
          })
      }
      new Image().src = MOTION_SRC.sit
    }, 1500)
    return () => window.clearTimeout(t)
  }, [])

  // 卸载时把 blob URL 收干净
  useEffect(
    () => () => {
      for (const u of Object.values(urls.current)) if (u) URL.revokeObjectURL(u)
    },
    []
  )

  /** 取一次播放用的 URL；字节还没到手就返回 null，退回原始 URL。 */
  function takeUrl(name: OneShot): string | null {
    const blob = blobs.current[name]
    if (!blob) return null
    const prev = urls.current[name]
    const url = URL.createObjectURL(blob)
    urls.current[name] = url
    // 旧的等这一轮播完（含淡出）再释放，避免图中途消失
    if (prev) window.setTimeout(() => URL.revokeObjectURL(prev), ONESHOT_MS + 1200)
    return url
  }

  /** 进入一次性过渡：叫醒（sleep→awake）或躺下（sit→back）。 */
  function startOneShot(name: OneShot) {
    const url = takeUrl(name)
    setPlay(url ? { name, url } : null)
    setPlaySeq((n) => n + 1)
    setActive(name)
    setPhase(name)
  }

  // 节奏推进：停留态等 DWELL_MS，过渡态等素材播完就切下一个
  useEffect(() => {
    if (reduced) {
      const t = window.setTimeout(() => setPhase((p) => (p === "sleep" ? "sit" : "sleep")), DWELL_MS)
      return () => window.clearTimeout(t)
    }
    const t = window.setTimeout(() => {
      if (phase === "sleep") startOneShot("awake")
      else if (phase === "awake") {
        setActive("sit")
        setPhase("sit")
      } else if (phase === "sit") startOneShot("back")
      else setPhase("sleep")
    }, phase === "awake" || phase === "back" ? ONESHOT_MS : DWELL_MS)
    return () => window.clearTimeout(t)
    // startOneShot 只读 ref + setState，不参与依赖；进入这里只跟 phase 有关
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, reduced])

  // 上层画面：睡觉时沿用上一次的活跃态（正在淡出），不重挂载
  const topPhase = phase === "sleep" ? active : phase
  const topSrc = reduced
    ? STATIC_SRC[phase === "sit" ? "sit" : "sleep"]
    : topPhase === "sit"
      ? MOTION_SRC.sit
      : play?.name === topPhase
        ? play.url
        : MOTION_SRC[topPhase]

  return (
    <button
      type="button"
      aria-label="有问题就找AI小咪"
      title="有问题就找AI小咪"
      onMouseEnter={() => {
        if (phase === "sleep") startOneShot("awake")
      }}
      onFocus={() => {
        if (phase === "sleep") startOneShot("awake")
      }}
      onPointerDown={() => {
        onActivate() // 按下即开面板：不依赖抬手位置，快速点击或轻微滑动都不会丢
      }}
      onClick={() => {
        onActivate() // 键盘 Enter/Space 走这里；与按下重复触发无副作用
      }}
      className="relative block w-[117px] cursor-pointer border-0 bg-transparent p-0 outline-none sm:w-[139px] sm:-mr-[30px]"
    >
      {/* 睡觉层打底；切去坐立后淡出隐藏（避免和上层叠影），回睡时再淡回来 */}
      <img
        src={reduced ? STATIC_SRC.sleep : MOTION_SRC.sleep}
        alt=""
        draggable={false}
        className={cn(
          "block w-full select-none transition-opacity duration-500",
          phase === "sleep" ? "opacity-100" : "opacity-0"
        )}
      />
      <img
        // 端坐是循环素材，不换 key（不重挂载，避免每次坐回来从头跳一拍）；
        // 一次性素材则靠新的 blob URL + 新 key 保证从第 0 帧开始
        key={topPhase === "sit" ? "sit" : `${topPhase}-${playSeq}`}
        src={topSrc}
        alt=""
        draggable={false}
        className={cn(
          "absolute inset-0 h-full w-full select-none transition-opacity duration-500",
          phase === "sleep" ? "opacity-0" : "opacity-100"
        )}
      />
    </button>
  )
}
