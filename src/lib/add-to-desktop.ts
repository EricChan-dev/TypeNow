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
  /** 为什么当前环境需要手动点一下（让用户理解不是坏了，而是系统限制） */
  whyManual: string
  /** 屏幕方向提示（bottom = 底部居中，top-right = 右上角） */
  positionCue?: {
    direction: "bottom" | "top-right"
    text: string
  }
  /** 常见问题/避坑小贴士 */
  caution?: string
  /** 是否属于微信内嵌环境（需先跳出到外部浏览器） */
  inWeChat: boolean
  /** 是否显示「一键复制网址」辅助按钮 */
  showCopyUrl: boolean
  /** PC 浏览器无法自动安装时，是否提供下载桌面快捷方式（.url / .webloc）兜底 */
  allowShortcutDownload?: boolean
  /** 支持原生一键安装时，主按钮文案 */
  nativeBtnLabel: string
  /** 详细操作步骤（2~3 步） */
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
        headline: "微信内无法直接保存，先切换到 Safari 即可固定到桌面",
        whyManual: "微信内置浏览器禁止直接创建桌面图标，需要先切到苹果系统自带 Safari。",
        positionCue: {
          direction: "top-right",
          text: "请先点屏幕右上角「⋯」→ 选择「在默认浏览器中打开」",
        },
        caution: "如果没看到「添加到主屏幕」，在分享菜单里把图标栏往左滑或向上拉一屏就能找到。",
        inWeChat: true,
        showCopyUrl: true,
        nativeBtnLabel: "一键添加到主屏幕",
        steps: [
          {
            title: "点右上角「⋯」→ 在默认浏览器打开",
            detail: "在弹出菜单中找到「在默认浏览器中打开」（即系统 Safari）",
          },
          {
            title: "在 Safari 中点「分享」图标（□↑）",
            detail: "iPhone 在屏幕最底部正中间；iPad 在顶部地址栏右侧",
          },
          {
            title: "向上滑动点「添加到主屏幕」→ 右上角「添加」",
            detail: "完成后桌面会出现「喵学未来」图标，点开即全屏免输网址",
          },
        ],
      }

    case "wechat-android":
      return {
        env,
        envLabel: "微信内 · 安卓手机 / 平板",
        headline: "微信内无法直接保存，切到系统浏览器后即可一键安装",
        whyManual: "微信内置浏览器不支持直接创建桌面快捷方式，切到 Chrome 或自带浏览器后通常可一键安装。",
        positionCue: {
          direction: "top-right",
          text: "请先点屏幕右上角「⋯」→ 选择「在浏览器打开」",
        },
        caution: "部分安卓手机首次添加会弹出「允许浏览器创建桌面快捷方式」，请选择「始终允许」。",
        inWeChat: true,
        showCopyUrl: true,
        nativeBtnLabel: "一键添加到桌面",
        steps: [
          {
            title: "点右上角「⋯」→ 在浏览器打开",
            detail: "优先选择 Chrome、Edge 或手机自带浏览器打开本页",
          },
          {
            title: "再次点击页面上的「保存桌面」按钮",
            detail: "支持一键安装的浏览器会直接弹出系统安装框，点「安装」即可",
          },
          {
            title: "若未自动弹出，点浏览器菜单「⋮ / ≡」→ 添加到桌面",
            detail: "选择「添加到主屏幕 / 添加快捷方式」并确认授权即可",
          },
        ],
      }

    case "wechat-pc":
      return {
        env,
        envLabel: "电脑端微信内置浏览器",
        headline: "先切到电脑默认浏览器，即可一键保存到桌面",
        whyManual: "电脑端微信内置浏览器不支持直接安装桌面应用，切换到 Chrome / Edge 后可全自动安装。",
        positionCue: {
          direction: "top-right",
          text: "请点微信窗口右上角「⋯」→ 选择「使用默认浏览器打开」",
        },
        inWeChat: true,
        showCopyUrl: true,
        allowShortcutDownload: true,
        nativeBtnLabel: "一键添加到电脑桌面",
        steps: [
          {
            title: "点窗口右上角「⋯」→ 使用默认浏览器打开",
            detail: "推荐使用 Chrome 或 Edge 浏览器打开",
          },
          {
            title: "在新打开的浏览器中点「保存桌面」",
            detail: "系统会自动弹出安装确认框，点「安装」即刻生成桌面图标",
          },
        ],
      }

    case "iphone-safari":
      return {
        env,
        envLabel: "iPhone · Safari 浏览器",
        headline: "苹果系统需手动确认 2 步，完成后像 App 一样全屏打开",
        whyManual: "iOS 系统安全机制不支持网页自动写入主屏幕，必须由你点一次底部分享按钮确认。",
        positionCue: {
          direction: "bottom",
          text: "看屏幕最下方正中间：找到方框带向上箭头的「分享」图标（□↑）",
        },
        caution: "点开分享菜单后，如果第一眼没看到「添加到主屏幕」，请把菜单**向上多滑一屏**，它通常排在列表下半部分。",
        inWeChat: false,
        showCopyUrl: false,
        nativeBtnLabel: "一键添加到主屏幕",
        steps: [
          {
            title: "点击底部工具栏正中间的「分享」图标（□↑）",
            detail: "位于屏幕最下方地址栏旁边，是一个方框加向上箭头",
          },
          {
            title: "向上滑动菜单，找到并点击「添加到主屏幕」",
            detail: "旁边带有一个「+」加号方框图标",
          },
          {
            title: "点击右上角「添加」完成保存",
            detail: "回到 iPhone 桌面即可看到「喵学未来」独立图标",
          },
        ],
      }

    case "ipad-safari":
      return {
        env,
        envLabel: "iPad · Safari 浏览器",
        headline: "2 步固定到 iPad 主屏幕，横屏大屏练习更顺手",
        whyManual: "iPadOS 安全机制不支持网页静默写入主屏幕，需手动点一次顶部分享按钮确认。",
        positionCue: {
          direction: "top-right",
          text: "看屏幕右上角地址栏旁边：找到方框带向上箭头的「分享」图标（□↑）",
        },
        caution: "点开分享弹窗后向下轻滑，即可看到带「+」号的「添加到主屏幕」。",
        inWeChat: false,
        showCopyUrl: false,
        nativeBtnLabel: "一键添加到主屏幕",
        steps: [
          {
            title: "点击顶部地址栏右侧的「分享」图标（□↑）",
            detail: "就在 iPad 屏幕右上角工具栏里",
          },
          {
            title: "在弹出列表中选择「添加到主屏幕」",
            detail: "如未直接显示，轻轻向上滑一下菜单列表",
          },
          {
            title: "点击右上角「添加」确认",
            detail: "完成后主屏幕即可全屏无地址栏直接开练",
          },
        ],
      }

    case "ios-other":
      return {
        env,
        envLabel: "iPhone / iPad · 第三方浏览器",
        headline: "苹果系统仅支持在 Safari 中添加到主屏幕",
        whyManual: "苹果限制 Chrome / Edge / 夸克 / 百度等第三方浏览器直接创建桌面图标，需用系统 Safari。",
        caution: "复制链接后打开桌面上蓝色指南针图标的「Safari 浏览器」，粘贴访问即可添加。",
        inWeChat: false,
        showCopyUrl: true,
        nativeBtnLabel: "一键添加到主屏幕",
        steps: [
          {
            title: "点击下方「一键复制当前网址」",
            detail: "先把当前学习页面链接复制到剪贴板",
          },
          {
            title: "打开苹果系统自带的 Safari 浏览器粘贴打开",
            detail: "桌面蓝色指南针图标的浏览器",
          },
          {
            title: "点「分享」（□↑）→「添加到主屏幕」→「添加」",
            detail: "iPhone 在底部中间，iPad 在右上角",
          },
        ],
      }

    case "android-phone":
    case "android-tablet":
      return {
        env,
        envLabel: env === "android-tablet" ? "安卓平板浏览器" : "安卓手机浏览器",
        headline: "浏览器未自动弹窗时，按下面 2 步即可固定到桌面",
        whyManual: "当前浏览器未开放一键安装接口（或此前取消过安装提示），通过浏览器菜单同样可以添加。",
        positionCue: {
          direction: "top-right",
          text: "找到浏览器右上角「⋮」或底部菜单「≡」图标",
        },
        caution: "华为 / 小米 / OPPO / vivo 等手机若提示「是否允许创建桌面快捷方式」，请务必点「允许」，否则桌面不会出现图标。",
        inWeChat: false,
        showCopyUrl: false,
        nativeBtnLabel:
          env === "android-tablet" ? "一键添加到平板桌面" : "一键添加到手机桌面",
        steps: [
          {
            title: "点击浏览器菜单按钮（右上角「⋮」或底部「≡」）",
            detail: "Chrome / Edge 在右上角「⋮」，小米/华为/夸克多在底部中间「≡」",
          },
          {
            title: "找到并点击「添加到主屏幕」或「安装应用」",
            detail: "部分国产浏览器里叫「添加快捷方式」或「发送到桌面」",
          },
          {
            title: "点击「添加 / 安装」并允许桌面快捷方式权限",
            detail: "完成后返回桌面即可看到「喵学未来」图标",
          },
        ],
      }

    case "mac-safari":
      return {
        env,
        envLabel: "Mac · Safari 浏览器",
        headline: "2 步固定到 Mac 程序坞，像原生桌面 App 一样打开",
        whyManual: "Mac Safari 需通过右上角共享菜单确认添加到程序坞，无法网页静默安装。",
        positionCue: {
          direction: "top-right",
          text: "看窗口右上角：点击「共享」图标（□↑）或顶部菜单栏「文件」",
        },
        caution: "「添加到程序坞」需要 macOS 14 Sonoma 及以上；旧版系统可点击下方「下载快捷方式」拖到桌面，或按 ⌘+D 收藏。",
        inWeChat: false,
        showCopyUrl: false,
        allowShortcutDownload: true,
        nativeBtnLabel: "一键添加到程序坞",
        steps: [
          {
            title: "点击右上角「共享」图标（□↑）或顶部「文件」菜单",
            detail: "共享图标位于地址栏右侧",
          },
          {
            title: "选择「添加到程序坞」→ 点击「添加」",
            detail: "之后可直接从桌面下方程序坞或启动台一键打开",
          },
        ],
      }

    case "pc-chromium":
      return {
        env,
        envLabel: "电脑浏览器（Chrome / Edge）",
        headline: "浏览器未自动弹窗时，点地址栏右侧图标即可 1 秒安装",
        whyManual: "你可能已经安装过、此前点过取消，或当前处于无痕模式，所以浏览器未自动弹窗。",
        positionCue: {
          direction: "top-right",
          text: "看浏览器地址栏最右侧：找到电脑+向下箭头样式的「安装」图标",
        },
        caution: "如果地址栏右侧没有安装图标，点浏览器右上角「⋮ / ⋯」→「投放、保存和分享」→「将网页安装为应用」；也可直接下载下方桌面快捷方式。",
        inWeChat: false,
        showCopyUrl: false,
        allowShortcutDownload: true,
        nativeBtnLabel: "一键添加到电脑桌面",
        steps: [
          {
            title: "点击地址栏最右侧的「安装」图标（⊕ / ⬇）",
            detail: "紧挨着收藏星标（☆）的左侧",
          },
          {
            title: "在弹出的小窗中点击「安装」确认",
            detail: "自动在电脑桌面创建「喵学未来」图标，独立窗口沉浸练习",
          },
        ],
      }

    case "pc-other":
    default:
      return {
        env: "pc-other",
        envLabel: "电脑浏览器",
        headline: "可直接下载桌面快捷方式，或用 Chrome / Edge 一键安装",
        whyManual: "当前浏览器不支持网页一键安装桌面应用，你可以直接下载快捷方式文件放到桌面。",
        caution: "下载完快捷方式文件后，将它拖到电脑桌面，以后双击就能直接进入练习。",
        inWeChat: false,
        showCopyUrl: true,
        allowShortcutDownload: true,
        nativeBtnLabel: "一键添加到电脑桌面",
        steps: [
          {
            title: "推荐：点击下方「下载电脑桌面快捷方式」",
            detail: "下载后拖到电脑桌面，双击即可直接打开「喵学未来」",
          },
          {
            title: "或复制网址用 Chrome / Edge 打开一键安装",
            detail: "也可直接按 Ctrl+D / ⌘+D 固定到浏览器书签栏",
          },
        ],
      }
  }
}
