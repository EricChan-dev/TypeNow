import "./running-cat-loader.css"

/**
 * 全站通用「加载中」动图：一只按品牌风格画的奔跑猫（纯 SVG + CSS 关键帧，不依赖图片资源）。
 *
 * 为什么手绘 SVG 而不是调生图 API（2026-12-02 的取舍）：
 *   1. 动图要逐帧一致 —— 生图模型每帧重画，会得到七只长得不一样的猫；
 *   2. SVG 跟随主题色（奶油猫身 + 品牌蓝点缀）、任意尺寸清晰、零请求体积。
 *
 * 结构：身后三道速度线 + 地面投影 + 猫本体（四腿奔跑相位、身体起伏、尾巴摆动、耳朵轻抖），
 * 动画与 prefers-reduced-motion 见 running-cat-loader.css。
 * 组件是纯装饰（aria-hidden），「加载中」文案由调用方自己给。
 */
export function RunningCatLoader({ size = 120, className }: { size?: number; className?: string }) {
  return (
    <div
      className={className ? `rcat ${className}` : "rcat"}
      style={{ width: size, height: Math.round(size * (100 / 140)) }}
      aria-hidden="true"
    >
      <svg className="rcat-svg" viewBox="0 0 140 100" xmlns="http://www.w3.org/2000/svg">
        {/* 身后掠过的速度线（方向感：向右冲） */}
        <rect className="rcat-dash rcat-dash-1" x="6" y="34" width="20" height="4" rx="2" />
        <rect className="rcat-dash rcat-dash-2" x="0" y="47" width="26" height="4" rx="2" />
        <rect className="rcat-dash rcat-dash-3" x="10" y="60" width="16" height="4" rx="2" />

        {/* 地面投影 */}
        <ellipse className="rcat-shadow" cx="72" cy="92" rx="34" ry="5" />

        <g className="rcat-cat">
          {/* 尾巴（最底层） */}
          <g className="rcat-tail">
            <path
              d="M42 54 C 28 52 20 40 30 30"
              stroke="var(--rcat-body)"
              strokeWidth="7"
              strokeLinecap="round"
            />
          </g>

          {/* 远侧两条腿（深一档，画在身体后面） */}
          <g transform="translate(52 62)">
            <rect
              className="rcat-leg rcat-leg-hf"
              x="-3.5"
              y="0"
              width="7"
              height="21"
              rx="3.5"
              fill="var(--rcat-body-deep)"
            />
          </g>
          <g transform="translate(86 60)">
            <rect
              className="rcat-leg rcat-leg-ff"
              x="-3.5"
              y="0"
              width="7"
              height="20"
              rx="3.5"
              fill="var(--rcat-body-deep)"
            />
          </g>

          {/* 身体 */}
          <ellipse cx="66" cy="52" rx="27" ry="17" fill="var(--rcat-body)" />

          {/* 头：先画耳廓再画头（耳根埋进头里），粉色内耳最后盖上 */}
          <path className="rcat-ear" d="M83 25 L86 9 L96 21 Z" fill="var(--rcat-body)" />
          <path className="rcat-ear rcat-ear-2" d="M104 25 L105 9 L94.5 21 Z" fill="var(--rcat-body)" />
          <circle cx="94" cy="36" r="16" fill="var(--rcat-body)" />
          <path d="M85.8 21.5 L87.2 13 L92.5 19.5 Z" fill="var(--rcat-pink)" />
          <path d="M101.8 20.8 L103.4 13 L98.5 19.5 Z" fill="var(--rcat-pink)" />
          <ellipse cx="88" cy="34" rx="1.9" ry="2.5" fill="var(--rcat-ink)" />
          <ellipse cx="100" cy="34" rx="1.9" ry="2.5" fill="var(--rcat-ink)" />
          <path
            d="M91 41 Q94 44.5 97 41"
            stroke="var(--rcat-ink)"
            strokeWidth="1.6"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="83" cy="40" r="2.6" fill="var(--rcat-pink)" opacity="0.85" />
          <circle cx="105" cy="40" r="2.6" fill="var(--rcat-pink)" opacity="0.85" />

          {/* 项圈 + 铃铛（品牌蓝点缀） */}
          <rect x="79" y="45" width="17" height="6" rx="3" fill="var(--rcat-collar)" transform="rotate(-6 87.5 48)" />
          <circle cx="88.5" cy="53.5" r="2.8" fill="var(--rcat-bell)" />

          {/* 近侧两条腿（亮色，画在最前） */}
          <g transform="translate(48 64)">
            <rect
              className="rcat-leg rcat-leg-hn"
              x="-3.5"
              y="0"
              width="7"
              height="22"
              rx="3.5"
              fill="var(--rcat-body)"
            />
          </g>
          <g transform="translate(90 62)">
            <rect
              className="rcat-leg rcat-leg-fn"
              x="-3.5"
              y="0"
              width="7"
              height="20"
              rx="3.5"
              fill="var(--rcat-body)"
            />
          </g>
        </g>
      </svg>
    </div>
  )
}
