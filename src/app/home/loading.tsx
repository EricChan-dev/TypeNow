import { LoadingCatLogo } from "@/components/common/LoadingCatLogo"

/**
 * /home/* 路由级加载占位：2026-12-02 起统一用全站的奔跑猫动图
 * （原来是转圈 spinner），与课程加载页同一个形象。
 */
export default function HomeLoading() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="flex flex-col items-center gap-4">
        <LoadingCatLogo size={88} />
        <p className="text-sm text-muted-foreground">加载中…</p>
      </div>
    </div>
  )
}
