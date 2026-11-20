import type { IResourceItem } from "@refinedev/core"
import {
  AuditOutlined,
  DashboardOutlined, UserOutlined, FileTextOutlined, DollarOutlined,
  CrownOutlined, BarChartOutlined, BookOutlined, UnorderedListOutlined,
  UploadOutlined, LineChartOutlined, ThunderboltOutlined, MessageOutlined,
  SafetyCertificateOutlined, CommentOutlined, PieChartOutlined, ReadOutlined,
  FundOutlined, FolderOutlined, TeamOutlined, WalletOutlined,
  RobotOutlined, SettingOutlined, MobileOutlined, CustomerServiceOutlined,
  PictureOutlined,
} from "@ant-design/icons"

/**
 * 后台侧边栏资源表（Refine `resources`）。
 *
 * 二级菜单机制（不是我们发明的，走 Refine 原生能力）：
 * 子资源声明 `meta.parent`，父资源的 `name`/`identifier` 与它对应，
 * Refine 的 `createTree` 就会把这些子项挂到父节点下，`ThemedSider` 渲染成
 * `<Menu.SubMenu>`。所以分组是**纯数据**：加/挪一个菜单项只改这里，
 * 不碰布局组件、不手写 Sidebar。
 *
 * 父资源本身可以**没有 `list`** —— 它只作为分组标题存在（prepareItem 只在
 * 「没有 list 且没有 children」时才丢弃节点）。这样 `/admin` 下不会凭空多出
 * 一个点进去 404 的「分组首页」。
 *
 * 分组原则：
 * · 概览类（仪表盘、经营看板）留在一级 —— 天天要看，不该多点一次；
 * · 其余按「改什么」聚合：内容 / 用户 / 钱 / AI 与数据 / 系统。
 *   18 个平铺入口收成 7 个一级项，扫视成本从翻列表变成看分类。
 */
export const resources: IResourceItem[] = [
  {
    name: "dashboard",
    list: "/admin",
    meta: { label: "仪表盘", icon: <DashboardOutlined /> },
  },
  {
    // 经营看板：收入/退款/佣金/平台收入/提现/订阅一屏看完。
    // 紧跟仪表盘而不是塞进 payment-orders 旁边 —— 它和仪表盘一样是「概览」，
    // 下面那些是单表明细；放在支付组里会被当成又一张订单报表。
    name: "finance",
    list: "/admin/finance",
    meta: { label: "经营看板", icon: <FundOutlined /> },
  },

  /* ── 分组：内容 ─────────────────────────────────────────────────────── */
  {
    name: "content",
    meta: { label: "内容管理", icon: <FolderOutlined /> },
  },
  {
    name: "courses",
    list: "/admin/courses",
    create: "/admin/courses/new",
    edit: "/admin/courses/:id/edit",
    meta: { label: "课程管理", icon: <BookOutlined />, parent: "content" },
  },
  {
    /**
     * 课程审核管理（孵化间投稿课）。
     *
     * 放在「内容管理」组里、紧跟课程管理：它审的就是即将进课程库的东西，
     * 审核员从课程列表往上/下一眼就能看到待审队列，不用记第二个菜单名。
     */
    name: "studio",
    list: "/admin/studio",
    meta: { label: "课程审核", icon: <AuditOutlined />, parent: "content" },
  },
  {
    name: "lessons",
    list: "/admin/lessons",
    create: "/admin/lessons/new",
    edit: "/admin/lessons/:id/edit",
    meta: { label: "课时管理", icon: <UnorderedListOutlined />, parent: "content" },
  },
  {
    name: "sentences",
    list: "/admin/sentences",
    create: "/admin/sentences/new",
    edit: "/admin/sentences/:id/edit",
    meta: { label: "句子管理", icon: <FileTextOutlined />, parent: "content" },
  },
  {
    name: "materials",
    list: "/admin/materials",
    meta: { label: "教材导入", icon: <UploadOutlined />, parent: "content" },
  },
  {
    // 素材库：只登记外链（图片/视频），文件不落本站 —— 见 db/migrations/00079。
    name: "media",
    list: "/admin/media",
    meta: { label: "素材库", icon: <PictureOutlined />, parent: "content" },
  },
  {
    name: "knowledge",
    list: "/admin/knowledge",
    create: "/admin/knowledge/new",
    // 编辑页不是 refine 的 Edit（正文要先 parse 成 JSON 文本），
    // 所以不声明 edit：声明了 refine 会生成一个用不到的入口，
    // 且列表里的「编辑」是普通 Link，走 /admin/knowledge/:id
    meta: { label: "知识库文章", icon: <ReadOutlined />, parent: "content" },
  },

  /* ── 分组：用户 ─────────────────────────────────────────────────────── */
  {
    name: "people",
    meta: { label: "用户与练习", icon: <TeamOutlined /> },
  },
  {
    name: "users",
    list: "/admin/users",
    show: "/admin/users/:id",
    meta: { label: "用户管理", icon: <UserOutlined />, parent: "people" },
  },
  {
    name: "practice-records",
    list: "/admin/practice",
    // 只读：练习记录是用户行为的历史事实，后台不应该能改
    meta: { label: "练习记录", icon: <ThunderboltOutlined />, parent: "people" },
  },
  {
    name: "feedback",
    list: "/admin/feedback",
    meta: { label: "反馈管理", icon: <MessageOutlined />, parent: "people" },
  },
  {
    // 微信客服（企业微信 kf）的会话工作台：消息由回调拉取落库，这里只做收取与回复
    name: "wecom-kf",
    list: "/admin/support",
    meta: { label: "客服工作台", icon: <CustomerServiceOutlined />, parent: "people" },
  },

  /* ── 分组：钱 ───────────────────────────────────────────────────────── */
  {
    name: "money",
    meta: { label: "交易与订阅", icon: <WalletOutlined /> },
  },
  {
    name: "payment-orders",
    list: "/admin/payments",
    meta: { label: "支付订单", icon: <DollarOutlined />, parent: "money" },
  },
  {
    name: "withdrawals",
    list: "/admin/withdrawals",
    // 只读 + 人工核对标记：资金状态不能在这里改（见 api/admin/withdrawals 的注释）
    meta: { label: "提现流水", icon: <DollarOutlined />, parent: "money" },
  },
  {
    name: "subscriptions",
    list: "/admin/subscriptions",
    meta: { label: "订阅管理", icon: <CrownOutlined />, parent: "money" },
  },

  {
    name: "finance-tools",
    list: "/admin/finance-tools",
    meta: { label: "财务导出与对账", icon: <FundOutlined />, parent: "money" },
  },
  {
    name: "finance-settlements",
    list: "/admin/finance-settlements",
    meta: { label: "佣金结算档案", icon: <FileTextOutlined />, parent: "money" },
  },

  /* ── 分组：AI 与数据 ─────────────────────────────────────────────────── */
  {
    name: "insight",
    meta: { label: "AI 与数据", icon: <RobotOutlined /> },
  },
  {
    name: "ai-chats",
    list: "/admin/ai-chats",
    meta: { label: "AI 对话日志", icon: <CommentOutlined />, parent: "insight" },
  },
  {
    name: "ai-cost",
    list: "/admin/ai-cost",
    meta: { label: "AI 成本", icon: <PieChartOutlined />, parent: "insight" },
  },
  {
    name: "content-analytics",
    list: "/admin/content-analytics",
    meta: { label: "内容分析", icon: <BarChartOutlined />, parent: "insight" },
  },
  {
    name: "analytics",
    list: "/admin/analytics",
    meta: { label: "数据分析", icon: <BarChartOutlined />, parent: "insight" },
  },
  {
    name: "events",
    list: "/admin/events",
    // 详情页是 /admin/events/:id，但这里不声明 show：
    // 该页不是 refine 的 Show（自己 fetch 带上下文），声明了反而会让
    // refine 在菜单里生成一个用不到的入口
    meta: { label: "埋点分析", icon: <LineChartOutlined />, parent: "insight" },
  },

  /* ── 分组：系统 ─────────────────────────────────────────────────────── */
  {
    name: "system",
    meta: { label: "系统", icon: <SettingOutlined /> },
  },
  {
    name: "audit-logs",
    list: "/admin/audit-logs",
    // 只读：审计日志就是"不能被改的记录"，declaring create/edit 等于自毁前提
    meta: { label: "操作审计", icon: <SafetyCertificateOutlined />, parent: "system" },
  },
  {
    // 只读：回执来自阿里云，后台不改任何东西，只回答「发出去没有、卡在哪一环」。
    // 归在「系统」而不是「用户」：它排查的是短信通道，不是某个人的资料。
    name: "sms",
    list: "/admin/sms",
    meta: { label: "短信回执", icon: <MobileOutlined />, parent: "system" },
  },
]

/**
 * 分组节点的名字。抽出来是给测试用的：子资源的 `meta.parent` 必须命中
 * 这里的某一个，否则 Refine 的 `getParentResource` 会退化成
 * `{ name: parentName }` 这个空壳 —— 菜单不报错，但那一项会凭空消失。
 */
export const RESOURCE_GROUPS = ["content", "people", "money", "insight", "system"] as const
