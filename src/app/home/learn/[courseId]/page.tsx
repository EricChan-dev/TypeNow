import { cookies } from "next/headers"
import { PracticeModeGate } from "@/components/home/learn/PracticeModeGate"
import { OrientationHint } from "@/components/home/learn/OrientationHint"
import { SITE_THEME_COOKIE, normalizeSiteTheme } from "@/lib/site-theme"
// 相对本文件上一级：CSS 落在 `src/app/home/learn/`（与 route 目录同级，
// 不是路由段内部），所以用 `../`。写成 `./` 会让 Turbopack 去找
// `[courseId]/practice.css` 并报 Module not found。
import "../practice.css"
import "../practice-fonts.css"
// 模式切换器的样式单独一份：它是听写页与非听写页共用的组件，最初非听写模式
// 走的是旧 LearnClient（不在 `.practice-shell` 里），`practice.css` 里那套
// `.practice-shell …` 前缀的选择器在那儿一条都命中不了。两份文件同源
// （都由 scripts/extract-practice-css.py 从参考 CSS 抽取），作用域前缀不同。
// 旧界面虽已删除，这份仍不能省：它的规则带 `:not(:where(.practice-shell) *)`
// 守卫，在壳内依然命中 mode-dropdown / mdt- / custom-modal 三族（见
// ModeSwitcher.tsx 顶部注释），删掉下拉会退化成无样式裸按钮。
import "../mode-switcher.css"
// 指法练习（打字教练）的样式同理单独一份：手写族，不是抽取产物
// （practice.css 是生成物不能手改），选择器收敛在 `.practice-shell` 下。
import "../fingering-practice.css"
// 练习页 UI 微调覆盖层（三层顶栏 / 常显快捷键底栏 / 标题渐变色），手写族：
// 选择器同特异性，**必须排在 practice.css 之后**，后加载者才生效。
import "../practice-ui-tuning.css"

export default async function LearnPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>
  searchParams: Promise<{ lesson?: string; mode?: string }>
}) {
  const { courseId } = await params
  const { lesson: lessonId, mode } = await searchParams

  // 练习壳的首帧底色。服务端读不到 localStorage，只能读 cookie ——
  // 没有这个值，SSR 出来的壳永远是深色，浅色用户每次刷新都先闪一帧黑。
  const theme = normalizeSiteTheme((await cookies()).get(SITE_THEME_COOKIE)?.value)

  if (!lessonId) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="text-sm font-medium text-muted-foreground">缺少课程信息</p>
        <p className="text-xs text-muted-foreground/70 mt-1">请从课程详情页进入</p>
      </div>
    )
  }

  // 这里**不再**把非会员重定向到 /pricing。
  //
  // 原先是「非会员一律 redirect('/pricing?reason=learn')」，用户连练习页都进不去，
  // 等于在体验产品核心价值之前就先看到收费墙。现在改为放行：免费档限制在时间
  // 维度（每天 30 分钟，lib/free-time），内容对所有人完整下发；
  // 时长用完后由服务端 403 + 客户端付费墙引导。会员校验仍在服务端，不依赖页面层。
  //
  // 模式分发在客户端做（PracticeModeGate）：URL 上的 `?mode=` 服务端就能读到，
  // 但 localStorage 里的「上次用的模式」读不到（服务端没有 window），
  // 所以最终由客户端决定渲染哪一套界面。CSS 统一在这里引入 ——
  // `practice.css` 是抽取产物、选择器全部收敛在 `.practice-shell` 下，
  // 全局引入不会污染其它页面。
  // 只传数据，不传组件/函数：RSC 的序列化边界只能过可序列化的值。
  // 两个实现由 PracticeModeGate 自己 import（它是客户端组件）。
  // OrientationHint（2026-10-21）：手机/pad 竖屏进练习时提示转横屏 ——
  // 五种模式共用一套外壳，提示层在页面级挂一次即可全覆盖。
  return (
    <>
      <PracticeModeGate urlMode={mode} lessonId={lessonId} courseId={courseId} theme={theme} />
      <OrientationHint />
    </>
  )
}
