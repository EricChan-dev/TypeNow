import { PracticeModeGate } from "@/components/home/learn/PracticeModeGate"
// 相对本文件上一级：CSS 落在 `src/app/home/learn/`（与 route 目录同级，
// 不是路由段内部），所以用 `../`。写成 `./` 会让 Turbopack 去找
// `[courseId]/practice.css` 并报 Module not found。
import "../practice.css"
import "../practice-fonts.css"
// 四 tab 练习设置面板（一比一复刻 typlingo）的样式。class 统一 `psx-` 前缀，
// 与 practice.css 里既有的 `.settings-*` / `.personalization-*` 互不干扰。
import "../practice-settings-panel.css"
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
// 新版（多风格）键盘的样式：`.pk-*` 一族，与上面的 `.fg-*` 零共享。
//
// 多风格键盘默认就渲染（默认皮肤「分区·海军蓝」，见 lib/practice-keyboard-skin），
// CSS 也是按路由整体下发的静态资源，所以这里无条件引入（gzip 后约 2KB）。
// 不引的后果是「皮肤对不上、渲染成一块没有样式的裸键盘」—— 那种故障只在切换
// 风格之后才出现，很难在开发时被撞见。
import "../practice-keyboard.css"
// 练习页 UI 微调覆盖层（三层顶栏 / 常显快捷键底栏 / 标题渐变色），手写族：
// 选择器同特异性，**必须排在 practice.css 之后**，后加载者才生效。
import "../practice-ui-tuning.css"
// 练习页「常见问题」弹窗（PracticeFaq.tsx 的样式；手写，不进 practice.css）
import "../practice-faq.css"
// 过渡页样式（手写族）：文本课与视频跟练共用同一个加载组件。
import "../practice-loading.css"
// 练习页「退出」弹窗（两个练习页共用，手写族）
import "../exit-practice-modal.css"
// 练习页柔和学习风主题层（替换赛博朋克底板、荧光色、科幻字体与发光边框）
import "../practice-soft-theme.css"
// 直播绿幕模式（`html.chroma-safe` 下）的配色覆盖层：绿/青 → 琥珀/蓝。
// 生成物，见 scripts/gen-chroma-safe-css.py；必须排在所有练习页样式之后，
// 否则同特异性的原色规则会反压回来。
import "../practice-chroma-safe.css"

export default async function LearnPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>
  searchParams: Promise<{ lesson?: string; mode?: string }>
}) {
  const { courseId } = await params
  const { lesson: lessonId, mode } = await searchParams

  // 练习页与站点主题**互不相关**：练习壳固定先渲染暗色，主题由练习页自己的
  // 开关（practice_theme）决定；这里不再读 site_theme cookie，避免把两套偏好
  // 又接回一起。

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
  // 2026-11 用户要求：**练习页不再提示/推向横屏**（`OrientationHint` 已摘掉）。
  // 视频课本来就没挂它，句子课这次一起去掉 —— 竖屏能不能练，交给版面自己解决，
  // 而不是弹一层「建议横屏」把用户拦在门口。
  return <PracticeModeGate urlMode={mode} lessonId={lessonId} courseId={courseId} />
}
