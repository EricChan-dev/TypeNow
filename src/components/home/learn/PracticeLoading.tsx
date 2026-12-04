"use client"

import { useEffect, useState } from "react"
import {
  pickLoadingQuote,
  type PracticeLoadingQuote,
} from "@/lib/practice-loading-quotes"
import { LoadingCatLogo } from "@/components/common/LoadingCatLogo"
import { CatPawIcon } from "@/components/common/CatBrandMarks"

/**
 * 练习页过渡页（加载中）—— 文本课与视频课共用。
 *
 * 视觉层级：奔跑猫动图 → 中英双语励志短语（英文为主、中文翻译紧随其下）
 * → 精致品牌蓝流动进度条（末端跟一枚迷你猫爪）→ 底部轻灰状态字。
 */
export function PracticeLoading({ tip }: { tip?: string }) {
  const [progress, setProgress] = useState(8)
  const [quote, setQuote] = useState<PracticeLoadingQuote | null>(null)

  // 渐近曲线：平滑推进到 ~80% 再渐缓逼近 94%，只表达「还在动」，不谎报百分比。
  useEffect(() => {
    const timer = setInterval(() => {
      setProgress((p) => (p >= 94 ? p : p + Math.max(0.9, (94 - p) * 0.15)))
    }, 150)
    return () => clearInterval(timer)
  }, [])

  // 在微任务中随机抽句：保证 SSR 与客户端首帧一致，避免水合不一致与 effect 同步 setState 告警。
  useEffect(() => {
    const id = window.setTimeout(() => {
      setQuote(pickLoadingQuote())
    }, 0)
    return () => window.clearTimeout(id)
  }, [])

  return (
    <div className="pl-loading" role="status" aria-live="polite">
      <div className="pl-loading-badge">
        <LoadingCatLogo size={116} />
      </div>

      <div className="pl-loading-quote-card">
        {tip ? (
          <p className="pl-loading-quote-zh">{tip}</p>
        ) : (
          <>
            <p className="pl-loading-quote-en">{quote?.en ?? "\u00a0"}</p>
            <p className="pl-loading-quote-zh">{quote?.zh ?? "\u00a0"}</p>
          </>
        )}
      </div>

      <div className="pl-loading-progress-wrap">
        <div className="pl-loading-bar">
          <i style={{ width: `${progress}%` }}>
            <span className="pl-loading-paw" aria-hidden="true">
              <CatPawIcon size={13} />
            </span>
          </i>
        </div>
        <div className="pl-loading-status">正在准备这一课…</div>
      </div>
    </div>
  )
}
