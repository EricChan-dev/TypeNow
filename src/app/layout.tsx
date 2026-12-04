import type { Metadata, Viewport } from "next"
import { Inter, Geist_Mono } from "next/font/google"
import { Toaster } from "sonner"
import { AiChatWidget } from "@/components/layout/AiChatWidget"
import { DeploySkewGuard } from "@/components/layout/DeploySkewGuard"
import { ClientErrorReporter } from "@/components/layout/ClientErrorReporter"
import { PageViewTracker } from "@/components/analytics/PageViewTracker"
import { BRAND } from "@/lib/brand"
import { SiteThemeBootScript } from "@/components/layout/SiteThemeBootScript"
import { PwaInstallBridge } from "@/components/layout/PwaInstallBridge"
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
          站内主题首屏防闪脚本。原理、踩过的坑、以及为什么最终是「服务端组件
          直接输出裸 script」，全写在组件自己的注释里
          （src/components/layout/SiteThemeBootScript.tsx），那里离代码更近。

          一句话版本：这段 JSX 只被 react-dom-server 渲染成 HTML 字符串，
          客户端不会创建这个 script 元素，所以既能在首屏前同步执行、又不会触发
          React 19 的「组件里出现 script」警告。它**只能放在根 layout**，正好也
          挡住了以后有人挪回 /home 的念头（那层是客户端建的，会重新触发警告）。
        */}
        <SiteThemeBootScript />
        <PwaInstallBridge />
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
         * 文件只有约 1.4KB，预热的代价近乎为零。子集是 13 个字符
         * 「喵学未来TypeNow ·」—— 字标本身只用前 4 个字，另外 9 个字符是给
         * `brandLockupWithEn()` 的「喵学未来 · TypeNow」（页脚版权行、协议正文）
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
