"use client"

/**
 * 音标口型示意图（侧视剖面）。
 *
 * 为什么自己画而不是找图/找视频：
 *   · 第三方口型视频（Sounds of Speech 等）有版权，站内不能缓存也不能分发，
 *     只能外链；而家长真正需要的是「孩子练的时候能对一眼」，外链跳走就断流了；
 *   · 口型本质上是「张口度 / 唇形 / 舌位高低前后 / 声带清浊 / 气流走口腔还是鼻腔」
 *     五个量，能参数化，48 个音标只对应少量几种图形组合，画一次就能覆盖全部；
 *   · 参数化之后口型图永远和数据同源（`PhonemeDetail.mouth`），不会出现
 *     「文案说舌尖抵下齿、配图却是舌后抬起」这种自相矛盾。
 *
 * 坐标系：viewBox 0 0 200 160，人头朝右，口腔在中部，气流往右出去。
 */
import { cn } from "@/lib/utils"
import type { MouthShape } from "@/lib/phonetics-detail"

/** 张口度 → 上下唇间距（像素） */
const JAW_GAP = [3, 9, 17, 27] as const

const LIP_TEXT: Record<MouthShape["lips"], string> = {
  closed: "双唇闭合",
  round: "双唇收圆前突",
  spread: "双唇向两边展开",
  neutral: "双唇自然放松",
}

export function MouthDiagram({
  mouth,
  size = 180,
  className,
}: {
  mouth: MouthShape
  size?: number
  className?: string
}) {
  const gap = JAW_GAP[mouth.jaw]
  /** 上唇（硬腭末端）y 坐标 */
  const upperY = 80
  /** 下唇 y 坐标，由张口度决定 */
  const lowerY = upperY + gap

  // 舌位：tongueX 0前/1中/2后 → 舌隆起的位置；tongueY 0高/1中/2低 → 隆起的高度
  const hump = 34 - mouth.tongueY * 10
  const humpX = 70 + mouth.tongueX * 34

  // 唇形：round 往前突、spread 往两边摊、closed 收成一条线
  const lipBulge = mouth.lips === "round" ? 16 : mouth.lips === "spread" ? 6 : 10
  const lipLift = mouth.lips === "round" ? 6 : mouth.lips === "spread" ? 1 : 3
  const lipDrop = mouth.lips === "closed" ? 0 : lipLift

  // 气流方向：鼻音走鼻子，其余出口腔
  const airflow = mouth.nasal
    ? `M 112 76 L 112 46`
    : `M ${upperY === lowerY ? 176 : 176} ${(upperY + lowerY) / 2} L 196 ${(upperY + lowerY) / 2}`

  return (
    <svg
      viewBox="0 0 200 160"
      width={size}
      height={(size * 160) / 200}
      role="img"
      aria-label={`口型示意图：${LIP_TEXT[mouth.lips]}，${
        mouth.voiced ? "声带振动" : "声带不振动"
      }，气流从${mouth.nasal ? "鼻腔" : "口腔"}出来`}
      className={cn("shrink-0 text-sky-400", className)}
    >
      {/* 口腔外轮廓 */}
      <path
        d="M56 40 C 104 30, 152 40, 178 74 C 186 88, 186 104, 176 118 C 150 140, 104 148, 56 140 Z"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.16"
        strokeWidth="2"
      />

      {/* 鼻腔通路 */}
      <path
        d="M64 58 C 106 44, 150 48, 174 66"
        fill="none"
        stroke="currentColor"
        strokeOpacity={mouth.nasal ? 0.5 : 0.18}
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* 硬腭（口腔上壁） */}
      <path
        d={`M56 68 C 96 54, 146 60, 176 ${upperY}`}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* 口腔下壁（舌床 / 下颚） */}
      <path
        d={`M56 134 C 110 138, 150 ${lowerY + 8} 176 ${lowerY}`}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* 舌体 */}
      <path
        d={`M60 132 Q ${humpX} ${132 - hump} 168 ${lowerY - 2} L 168 136 L 60 136 Z`}
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* 上唇 */}
      <path
        d={`M172 ${upperY} q ${lipBulge} ${-lipLift} ${lipBulge + 4} ${lipLift}`}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.8"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      {/* 下唇 */}
      <path
        d={`M172 ${lowerY} q ${lipBulge} ${lipDrop} ${lipBulge + 4} ${-lipDrop}`}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.8"
        strokeWidth="3.5"
        strokeLinecap="round"
      />

      {/* 声带：浊音画振动波纹，清音只有两条静止的线 */}
      <path d="M50 78 L50 92" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M58 78 L58 92" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2.5" strokeLinecap="round" />
      {mouth.voiced && (
        <g stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.6" strokeLinecap="round" fill="none">
          <path d="M38 74 q 5 10 0 20" />
          <path d="M31 70 q 8 14 0 28" />
          <path d="M24 67 q 11 18 0 36" />
        </g>
      )}

      {/* 气流 */}
      <g stroke="currentColor" strokeOpacity="0.75" strokeWidth="2" strokeLinecap="round" fill="none">
        <path d={airflow} strokeDasharray="4 5">
          <animate attributeName="stroke-dashoffset" from="18" to="0" dur="0.9s" repeatCount="indefinite" />
        </path>
        {mouth.nasal ? (
          <path d="M108 42 L112 48 L116 42" />
        ) : (
          <path d="M192 74 L198 80 L192 86" transform={`translate(0 ${(upperY + lowerY) / 2 - 80})`} />
        )}
      </g>

      {/* 声带标注 */}
      <text x="34" y="106" fontSize="9" fill="currentColor" fillOpacity="0.45">
        声带
      </text>
    </svg>
  )
}
