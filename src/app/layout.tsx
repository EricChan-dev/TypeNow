import type { Metadata, Viewport } from "next"
import Script from "next/script"
import { Inter, Geist_Mono } from "next/font/google"
import { Toaster } from "sonner"
import { AiChatWidget } from "@/components/layout/AiChatWidget"
import { DeploySkewGuard } from "@/components/layout/DeploySkewGuard"
import { ClientErrorReporter } from "@/components/layout/ClientErrorReporter"
import { PageViewTracker } from "@/components/analytics/PageViewTracker"
import { BRAND } from "@/lib/brand"
import { buildBootScript } from "@/lib/site-theme"
import "./globals.css"

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

// 选项卡标题走 lib/brand 的唯一事实源。格式用「品牌名 - 定位语」的通用形式，
// 两根字符串都是我们自己的话。
export const metadata: Metadata = {
  title: BRAND.tabTitle,
  description:
    "AI 驱动的中译英打字练习平台。打一句、记一句、学会一句。",
  // 「添加到桌面」/ PWA 安装（2026-10-21）：Chromium 只在有 manifest 时才发
  // beforeinstallprompt，见 public/manifest.webmanifest 与 AddToDesktopModal。
  manifest: "/manifest.webmanifest",
}

// 移动端视口（2026-10-21）：Next 默认已有 width=device-width/initial-scale=1，
// 这里显式声明并加 viewportFit:"cover" —— 底部 5-tab 栏与横屏提示层要用
// env(safe-area-inset-bottom) 避开 iPhone 的 home indicator，没有这个标志位
// 该环境变量恒为 0。maximumScale 不锁（弱视用户可双指缩放）。
//
// interactiveWidget:"resizes-visual"（2026-11，用户明确要求）：软键盘弹出只盖住
// 页面、**不许挤压布局** —— 练习页尤其如此（键盘弹一下整页重排等于页面在动）。
// Chromium≥108 默认就是 resizes-visual，显式声明一是把口径钉死、二是覆盖默认
// resizes-content 的内核（部分国产浏览器/微信旧 XWeb）；它们连 meta 都不认，
// 练习页另有 visualViewport 外壳锁兜底（见 DictationPractice）。
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-visual",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="zh-CN"
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
      /*
        主题防闪脚本会在 hydration 之前给 <html> 写 `data-site-theme`，
        服务端渲染的 HTML 上没有这个属性 → React 会对每个页面报一条
        "tree hydrated but some attributes ... didn't match"（本地开发可见，
        生产会被吞掉但审查工具仍在报）。这一条是 React 官方为「主题脚本」
        预留的逃生口：跳过 <html> 的属性比对，其余节点仍正常校验。
      */
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        {/*
          站内主题首屏防闪：在浏览器解析到这段时就同步执行，早于任何内容绘制。
          纯 localStorage 读取要等 React 挂载（HomeShell 的 effect），会先画一帧
          浅色再翻黑 —— 深色用户每次进站都被闪一下。

          **为什么用 `next/script` 而不是裸 `<script>`**（2026-11）：
          裸 `<script>` 直接写在组件里，React 19 会报
          "Encountered a script tag while rendering React component.
          Scripts inside React components are never executed when rendering
          on the client."（先是在 /home 的 layout 报，挪到根 layout 照样报 ——
          报的是 SSR 期那条，开发态还会被 replay 到浏览器控制台）。
          `next/script` + `beforeInteractive` 是官方为此准备的通路：由 Next
          自己注入初始 HTML 的 head，不经过 React 的元素创建路径，因此既不警告、
          也保证在任何 hydrate 之前执行。它**只能放在根 layout**，正好也挡住了
          以后有人把它挪回 /home 的念头。

          代价：落地页/后台也会带上这个 `data-*` 属性。那些页面没引
          site-theme-dark.css，属性无人消费，无副作用（比"防闪偶尔失效"划算）。
        */}
        <Script id="site-theme-boot" strategy="beforeInteractive">
          {buildBootScript()}
        </Script>
        {/* 品牌字体预热。
         *
         * 品牌名出现在每个页面的顶栏，属首屏关键路径，但字体是在解析到 globals.css
         * 里的 @font-face 之后才会被发现并开始下载 —— 那之前浏览器已经用回退字体
         * 排好版了。实测（用 CDP Fetch 拦掉 woff2 与放开各量一次，落地页顶栏字标）：
         * 字标在回退字体下宽 74.11px、换成品牌字体后 67.13px（量测自更名前的
         * 「句学社」，现字标同为三字全字面，量级不变），
         * **swap 瞬间水平位移约 9.4%**，并把右侧元素一起顶走。
         *
         * 这里提前发起下载能把这段「先用回退字体、再换回来」的窗口压到几乎看不见：
         * 文件只有约 1.4KB，预热的代价近乎为零。子集是 12 个字符
         * 「喵学社TypeNow ·」—— 字标本身只用前 3 个字，另外 9 个字符是给
         * `brandLockupWithEn()` 的「喵学社 · TypeNow」（页脚版权行、协议正文）
         * 留的。**不要因为字标只有三个字就把它们裁掉**，否则页脚版权行里
         * 的中英文会一半品牌字体、一半回退字体，字距看着对不齐。
         *
         * 注意 `crossOrigin` 不能省：字体在规范里按 CORS 模式请求，preload 少了它
         * 会因模式不匹配而**再下第二次**，反而更慢。type 也要写全，
         * 否则浏览器无法据此跳过不支持的格式。 */}
        <link
          rel="preload"
          href="/fonts/typenow-brand.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        {children}
        <PageViewTracker />
        <DeploySkewGuard />
        <ClientErrorReporter />
        <AiChatWidget />
        <Toaster
          position="top-center"
          richColors
          toastOptions={{
            style: {
              background: "var(--card)",
              color: "var(--card-foreground)",
              border: "1px solid var(--border)",
            },
          }}
        />
      </body>
    </html>
  )
}
