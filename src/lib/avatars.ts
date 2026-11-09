/**
 * 默认头像（猫咪九宫格）——单一事实源。
 *
 * 消费方：
 * - src/lib/avatar-default.ts            新用户开箱默认头像（DEFAULT_AVATAR）
 * - src/components/home/SettingsClient.tsx  设置页「或选择默认头像」九宫格
 * - src/app/api/user/profile/route.ts    PUT 校验：avatar 除 data:image/ 外，
 *   只放行这里的路径（服务端不能用 UI 常量之外的白名单，否则两边会漂移）。
 *
 * 图片文件在 public/avatars/cat-1.png … cat-9.png（用户 2026-10-19 用 AI 生成后
 * 提供的位图，sips 压到 256×256；按下载文件名顺序映射到 1-9，品种标签未逐一核对）。
 */
export interface DefaultAvatar {
  /** 站内路径，存入 users.avatar 的就是它 */
  src: string
  /** 品种名（无障碍描述 + tooltip） */
  label: string
}

export const DEFAULT_AVATARS: DefaultAvatar[] = [
  { src: "/avatars/cat-1.png", label: "橘猫" },
  { src: "/avatars/cat-2.png", label: "英短蓝猫" },
  { src: "/avatars/cat-3.png", label: "奶牛猫" },
  { src: "/avatars/cat-4.png", label: "三花猫" },
  { src: "/avatars/cat-5.png", label: "暹罗猫" },
  { src: "/avatars/cat-6.png", label: "白猫" },
  { src: "/avatars/cat-7.png", label: "黑猫" },
  { src: "/avatars/cat-8.png", label: "狸花猫" },
  { src: "/avatars/cat-9.png", label: "布偶猫" },
]

/**
 * 新用户的开箱头像。
 *
 * 2026-11 产品改口：首次登录不再强制选头像（用户刚进来就让他做一个与学习目标
 * 无关的决定，代价大于收益），直接先给一只猫，想换的再去设置页。
 * 所以这里必须取 `DEFAULT_AVATARS` 里的真实文件而不是 `null` —— 头像为空会让
 * 站内到处是默认灰块，看起来像没登录。
 */
export const DEFAULT_AVATAR = DEFAULT_AVATARS[0].src

/** 服务端校验用：是否为合法的默认头像路径（必须与 DEFAULT_AVATARS 同源） */
export function isDefaultAvatar(src: string): boolean {
  return DEFAULT_AVATARS.some((a) => a.src === src)
}
