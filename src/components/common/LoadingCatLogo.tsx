import type { CSSProperties } from "react"
import "./loading-cat-logo.css"

/**
 * 页面加载 logo —— 奔跑猫透明底动画（2026-12-02）。
 *
 * 来历：用户在视频生成的候选里选了「批次 B」（muse-video-r2 出片，扁平软萌橘白猫 +
 * 蓝项圈，原地奔跑循环，淡黄底），抠掉背景转成带 alpha 的动画 webp：
 *   · `/media/loading-cat.webp`       288×162，26 帧 @12fps，首尾 2 帧交叉淡化软化循环接缝；
 *   · `/media/loading-cat-static.png` 静帧兜底，prefers-reduced-motion 时换它。
 *
 * `size` 只控制**高度**（猫图是 16:9 宽幅），宽度自适应；动画由 webp 自播，
 * 这层 CSS 只管布局与 reduced-motion 互换。
 */
export function LoadingCatLogo({ size = 96 }: { size?: number }) {
  return (
    <span className="loadcat" style={{ "--loadcat-size": `${size}px` } as CSSProperties}>
      <img
        className="loadcat-img loadcat-img--anim"
        src="/media/loading-cat.webp"
        alt=""
        width={288}
        height={162}
        aria-hidden="true"
        draggable={false}
      />
      <img
        className="loadcat-img loadcat-img--static"
        src="/media/loading-cat-static.png"
        alt=""
        width={288}
        height={162}
        aria-hidden="true"
        draggable={false}
      />
    </span>
  )
}
