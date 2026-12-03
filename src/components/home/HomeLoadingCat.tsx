import { LoadingCatLogo } from "@/components/common/LoadingCatLogo"

/**
 * /home 统一的奔跑猫加载占位。
 *
 * 为什么抽成共用组件：此前路由级 `app/home/loading.tsx` 显示奔跑猫，
 * 进入 `HomeClientA` 拉取 `/api/home/stats` 时又切换成旋转的 `Loader2` 圆圈，
 * 用户会看到「猫咪消失 → 出现转圈」的两阶段割裂体验。
 * 两处共用完全一致的容器高度与奔跑猫尺寸后，从路由切换到数据就绪只呈现
 * 连续的一段奔跑猫加载动画，无跳动、无转圈切换。
 */
export function HomeLoadingCat() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="flex flex-col items-center gap-4">
        <LoadingCatLogo size={88} />
        <p className="text-sm text-muted-foreground">加载中…</p>
      </div>
    </div>
  )
}
