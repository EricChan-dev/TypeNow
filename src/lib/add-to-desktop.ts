/**
 * 「保存到桌面」全端环境识别与精准引导配置（纯函数，SSR 与单测安全）。
 *
 * 精准区分：
 *   - 微信内置浏览器（iOS / Android / PC 微信）
 *   - iPhone Safari / iPad Safari（分享图标位置不同：iPhone 在底部、iPad 在顶部）
 *   - iOS / iPadOS 非 Safari 浏览器（需复制链接用 Safari 打开）
 *   - Android 手机 / 平板浏览器（支持 beforeinstallprompt 一键安装，否则走菜单指引）
 *   - PC Mac Safari（添加到程序坞）
 *   - PC Chrome / Edge 等 Chromium 浏览器（支持 beforeinstallprompt 一键安装，否则走地址栏安装）
 *   - PC 其他浏览器（如 Firefox）
 */

export type DesktopInstallEnv =
  | "wechat-ios"
  | "wechat-android"
  | "wechat-pc"
  | "iphone-safari"
  | "ipad-safari"
  | "ios-other"
  | "android-phone"
  | "android-tablet"
  | "mac-safari"
  | "pc-chromium"
  | "pc-other"

export interface DesktopInstallStep {
  title: string
  detail: string
}

export interface DesktopInstallGuide {
  env: DesktopInstallEnv
  /** 当前设备与浏览器名称 */
  envLabel: string
  /** 顶部一句话核心提示 */
  headline: string
  /** 是否属于微信内嵌环境（需先跳出到外部浏览器） */
  inWeChat: boolean
  /** 是否显示「一键复制网址」辅助按钮 */
  showCopyUrl: boolean
  /** 支持原生一键安装时，主按钮文案 */
  nativeBtnLabel: string
  /** 精简操作步骤（2~3 步） */
  steps: DesktopInstallStep[]
}

export function detectDesktopInstallEnv(
  ua: string,
  maxTouchPoints = 0,
  screenMinSide = 0,
): DesktopInstallEnv {
  const isWeChat = /MicroMessenger/i.test(ua)
  const isIPad =
    /iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)
  const isIPhone = /iPhone|iPod/i.test(ua)
  const isIOS = isIPad || isIPhone
  const isAndroid = /Android/i.test(ua)

  if (isWeChat) {
    if (isIOS) return "wechat-ios"
    if (isAndroid) return "wechat-android"
    return "wechat-pc"
  }

  if (isIOS) {
    // iOS 上 Chrome(CriOS) / Edge(EdgiOS) / Firefox(FxiOS) / 夸克 / UC / QQ 均不支持直接添加主屏
    const isOtherIOSBrowser =
      /CriOS|FxiOS|EdgiOS|OPiOS|Quark|UCBrowser|MQQBrowser|baiduboxapp/i.test(ua)
    const isSafari = /Safari/i.test(ua) && !isOtherIOSBrowser
    if (!isSafari) return "ios-other"
    return isIPad ? "ipad-safari" : "iphone-safari"
  }

  if (isAndroid) {
    const isTablet =
      !/Mobile/i.test(ua) || (screenMinSide > 0 && screenMinSide >= 600)
    return isTablet ? "android-tablet" : "android-phone"
  }

  if (/Macintosh/i.test(ua) && /Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR/i.test(ua)) {
    return "mac-safari"
  }

  if (/Chrome|Chromium|Edg|OPR/i.test(ua)) {
    return "pc-chromium"
  }

  return "pc-other"
}

export function getDesktopInstallGuide(env: DesktopInstallEnv): DesktopInstallGuide {
  switch (env) {
    case "wechat-ios":
      return {
        env,
        envLabel: "微信内 · iPhone / iPad",
        headline: "微信内暂不支持直接添加，请先用 Safari 浏览器打开",
        inWeChat: true,
        showCopyUrl: true,
        nativeBtnLabel: "一键添加到主屏幕",
        steps: [
          {
            title: "点右上角「⋯」→ 在默认浏览器打开",
            detail: "选择「在默认浏览器中打开」（系统 Safari）",
          },
          {
            title: "在 Safari 中点「分享」图标（□↑）",
            detail: "iPhone 在底部中间，iPad 在顶部地址栏右侧",
          },
          {
            title: "选择「添加到主屏幕」并确认",
            detail: "完成后桌面就会出现「喵学未来」快捷图标",
          },
        ],
      }

    case "wechat-android":
      return {
        env,
        envLabel: "微信内 · 安卓手机 / 平板",
        headline: "微信内暂不支持直接添加，请先在系统浏览器中打开",
        inWeChat: true,
        showCopyUrl: true,
        nativeBtnLabel: "一键添加到桌面",
        steps: [
          {
            title: "点右上角「⋯」→ 在浏览器打开",
            detail: "选择手机/平板自带浏览器或 Chrome 打开本页",
          },
          {
            title: "点浏览器菜单「⋮ / ≡」→ 添加到桌面",
            detail: "在菜单中选择「添加到主屏幕」或「安装应用」",
          },
        ],
      }

    case "wechat-pc":
      return {
        env,
        envLabel: "电脑端微信内置浏览器",
        headline: "请先切换到系统默认浏览器，即可一键添加到电脑桌面",
        inWeChat: true,
        showCopyUrl: true,
        nativeBtnLabel: "一键添加到电脑桌面",
        steps: [
          {
            title: "点窗口右上角「⋯」→ 用默认浏览器打开",
            detail: "推荐使用 Chrome 或 Edge 浏览器打开",
          },
          {
            title: "在浏览器中点击「保存桌面」一键安装",
            detail: "或点击地址栏右侧的「安装」图标直接固定到桌面",
          },
        ],
      }

    case "iphone-safari":
      return {
        env,
        envLabel: "iPhone · Safari 浏览器",
        headline: "2 步即可固定到 iPhone 主屏幕，像 App 一样打开",
        inWeChat: false,
        showCopyUrl: false,
        nativeBtnLabel: "一键添加到主屏幕",
        steps: [
          {
            title: "点击底部工具栏中间的「分享」图标（□↑）",
            detail: "就在屏幕最下方正中间位置",
          },
          {
            title: "向上滑动选择「添加到主屏幕」→ 点「添加」",
            detail: "完成后主屏幕即可一键直达「喵学未来」",
          },
        ],
      }

    case "ipad-safari":
      return {
        env,
        envLabel: "iPad · Safari 浏览器",
        headline: "2 步即可固定到 iPad 主屏幕，大屏跟练更顺手",
        inWeChat: false,
        showCopyUrl: false,
        nativeBtnLabel: "一键添加到主屏幕",
        steps: [
          {
            title: "点击顶部地址栏右侧的「分享」图标（□↑）",
            detail: "位于 iPad 屏幕右上角工具栏中",
          },
          {
            title: "选择「添加到主屏幕」→ 点「添加」",
            detail: "完成后主屏幕即可全屏无地址栏直接开练",
          },
        ],
      }

    case "ios-other":
      return {
        env,
        envLabel: "iPhone / iPad · 第三方浏览器",
        headline: "苹果系统仅支持在 Safari 中添加到主屏幕",
        inWeChat: false,
        showCopyUrl: true,
        nativeBtnLabel: "一键添加到主屏幕",
        steps: [
          {
            title: "点击下方「复制当前网址」",
            detail: "先复制当前页面链接",
          },
          {
            title: "打开系统自带的 Safari 浏览器粘贴访问",
            detail: "点分享图标（□↑）→ 选择「添加到主屏幕」即可",
          },
        ],
      }

    case "android-phone":
    case "android-tablet":
      return {
        env,
        envLabel: env === "android-tablet" ? "安卓平板浏览器" : "安卓手机浏览器",
        headline: "支持一键添加到桌面，免输网址全屏直达",
        inWeChat: false,
        showCopyUrl: false,
        nativeBtnLabel:
          env === "android-tablet" ? "一键添加到平板桌面" : "一键添加到手机桌面",
        steps: [
          {
            title: "点击浏览器菜单按钮（右上角「⋮」或底部「≡」）",
            detail: "不同品牌浏览器菜单图标位置略有差异",
          },
          {
            title: "选择「添加到主屏幕」或「安装应用」",
            detail: "按提示确认后，桌面即生成「喵学未来」图标",
          },
        ],
      }

    case "mac-safari":
      return {
        env,
        envLabel: "Mac · Safari 浏览器",
        headline: "2 步添加到程序坞，像原生桌面应用一样打开",
        inWeChat: false,
        showCopyUrl: false,
        nativeBtnLabel: "一键添加到程序坞",
        steps: [
          {
            title: "点击右上角「共享」图标（□↑）或顶部「文件」菜单",
            detail: "支持 macOS Sonoma 及以上版本 Safari",
          },
          {
            title: "选择「添加到程序坞」→ 点「添加」",
            detail: "之后可直接从程序坞或启动台一键启动",
          },
        ],
      }

    case "pc-chromium":
      return {
        env,
        envLabel: "电脑浏览器（Chrome / Edge）",
        headline: "支持一键安装为独立桌面应用，打字听写更沉浸",
        inWeChat: false,
        showCopyUrl: false,
        nativeBtnLabel: "一键添加到电脑桌面",
        steps: [
          {
            title: "点击地址栏最右侧的「安装」图标（⊕ / ⬇）",
            detail: "或点右上角「⋮ / ⋯」菜单 → 投放、保存和分享 → 安装页面为应用",
          },
          {
            title: "在弹窗中点击「安装」确认",
            detail: "自动在电脑桌面创建快捷图标，独立窗口运行",
          },
        ],
      }

    case "pc-other":
    default:
      return {
        env: "pc-other",
        envLabel: "电脑浏览器",
        headline: "推荐使用 Chrome / Edge 浏览器一键添加到电脑桌面",
        inWeChat: false,
        showCopyUrl: true,
        nativeBtnLabel: "一键添加到电脑桌面",
        steps: [
          {
            title: "复制网址并在 Chrome / Edge 中打开",
            detail: "打开后即可点击地址栏右侧「安装」一键创建桌面图标",
          },
          {
            title: "或直接按 Ctrl+D / ⌘+D 收藏到书签栏",
            detail: "下次打开浏览器一点书签栏即可进入练习",
          },
        ],
      }
  }
}
