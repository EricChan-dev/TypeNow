import { buildBootScript } from "@/lib/site-theme"

/**
 * 站内主题首屏防闪脚本（2026-11，第四次返工，前三次的路子都记在下面）。
 *
 * 目标没变：给 <html> 补上 `data-site-theme="dark"`，早于任何内容绘制。
 * 纯 localStorage 读取要等 React 挂载（HomeShell 的 effect），会先画一帧
 * 浅色再翻黑 —— 深色用户每次进站都被闪一下。
 *
 * **为什么是「服务端组件 + 裸 script」，而不是 `next/script`**：
 * `next/script` 的 beforeInteractive 内联分支
 * （node_modules/next/dist/client/script.js）最终返回的**仍然是一个 `<script>` 元素**
 * （只是把内容包成往 `self.__next_s` 队列 push），照样走 React 的元素创建路径，
 * 照样触发 React 19 的
 *   "Encountered a script tag while rendering React component.
 *    Scripts inside React components are never executed when rendering on the client."
 * 这条警告只在**客户端**渲染器里存在（react-dom-client.development.js /
 * react-dom-profiling.development.js），服务端渲染器 bundle 里没有这个字符串
 * —— 所以它从来不是「SSR 期那条」。React 唯一放行的是 isScriptDataBlock()
 * （application/ld+json 之类），普通 JS 一律警告。
 *
 * **为什么不是 useServerInsertedHTML**：
 * 试过，服务端 HTML 里出现了 **12 份**脚本、其中一份落在 `</html>` 之后。
 * 原因是 renderServerInsertedHTML() 每次都遍历全部回调且从不清空
 * （server/app-render/make-get-server-inserted-html.js），而
 * createHeadInsertionTransformStream 对**每个 chunk** 都调用 insert()
 * （server/stream-utils/node-web-streams-helper.js）。它适合放可重复的
 * <style>/<meta>，不适合放不可重复的脚本。
 *
 * **为什么裸 script 放在这里就不会警告**：
 * 本文件没有 "use client"，是服务端组件 —— 这段 JSX 只被 react-dom-server
 * 渲染成 HTML 字符串，客户端**不会**创建这个 script 元素。它又在**根 layout**
 * 里，根 layout 在整个会话期间不被卸载重建（这也是它不能挪回 /home 的原因：
 * 进 /home 时那层是客户端新建的）。
 * 配套 `suppressHydrationWarning` 在 <html> 上（见 src/app/layout.tsx）：
 * 服务端 HTML 没有 data-site-theme 属性，脚本又在 hydrate 前把它加上，
 * 不抑制的话每个页面都会报属性不匹配。
 *
 * 带 `id` 是为了可观测/可断言（测试与 CDP 都按它查），不会重复执行：
 * 整段 HTML 里只出现一次。
 *
 * 代价：落地页/后台也会带上这个 `data-*` 属性。那些页面没引
 * site-theme-dark.css，属性无人消费，无副作用（比「防闪偶尔失效」划算）。
 */
export function SiteThemeBootScript() {
  return (
    <script
      id="site-theme-boot"
      // 内容来自 lib/site-theme 的唯一事实源，不含任何用户输入。
      dangerouslySetInnerHTML={{ __html: buildBootScript() }}
    />
  )
}
