"use client"

import { useEffect } from "react"
import { isChunkLoadFailure } from "@/lib/deploy-skew"
import { reportClientError } from "@/lib/client-error-reporter"

/**
 * /home 段错误边界。
 *
 * 「重新加载」不能一律走 `reset()`：部署错位（手机缓存了旧部署的 chunk 引用，
 * 旧 chunk 已被新构建删掉）落到这里时，reset() 只会原样重渲染、再次加载同一个
 * 404 的 chunk，按多少次都停在报错页。chunk 类失败必须整页 reload 才能拿到
 * 新构建的引用 —— 与根级 global-error.tsx 的 skew 分支同一处理。
 */
export default function HomeError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  // 上报真实错误（含 stack/UA），用于定位线上真实设备上无法复现的报错。
  useEffect(() => {
    reportClientError(error, { source: "home-error-boundary", digest: error?.digest })
  }, [error])

  const text = `${error?.name || ""} ${error?.message || ""}`
  const stale = isChunkLoadFailure(text)

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 px-5">
      <p className="text-lg font-bold text-foreground">
        {stale ? "网站已更新" : "页面加载出错"}
      </p>
      <p className="text-sm text-foreground/40 text-center max-w-md">
        {stale
          ? "本站刚发布了新版本，当前页面用的是旧版本文件，重新加载即可继续。"
          : "抱歉，页面加载过程中出现了问题，请稍后重试。"}
      </p>
      <button
        onClick={() => {
          if (stale) window.location.reload()
          else reset()
        }}
        className="rounded-xl bg-accent px-6 py-2.5 text-sm font-semibold text-foreground hover:bg-accent/90 transition-colors"
      >
        重新加载
      </button>
    </div>
  )
}
