import type { IResourceItem } from "@refinedev/core"
import { DashboardOutlined, UserOutlined, FileTextOutlined, DollarOutlined, CrownOutlined, BarChartOutlined, BookOutlined, UnorderedListOutlined, UploadOutlined, LineChartOutlined, ThunderboltOutlined, MessageOutlined, SafetyCertificateOutlined, CommentOutlined, PieChartOutlined, ReadOutlined, FundOutlined } from "@ant-design/icons"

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
  {
    name: "courses",
    list: "/admin/courses",
    create: "/admin/courses/new",
    edit: "/admin/courses/:id/edit",
    meta: { label: "课程管理", icon: <BookOutlined /> },
  },
  {
    name: "lessons",
    list: "/admin/lessons",
    create: "/admin/lessons/new",
    edit: "/admin/lessons/:id/edit",
    meta: { label: "课时管理", icon: <UnorderedListOutlined /> },
  },
  {
    name: "sentences",
    list: "/admin/sentences",
    create: "/admin/sentences/new",
    edit: "/admin/sentences/:id/edit",
    meta: { label: "句子管理", icon: <FileTextOutlined /> },
  },
  {
    name: "materials",
    list: "/admin/materials",
    meta: { label: "教材导入", icon: <UploadOutlined /> },
  },
  {
    name: "knowledge",
    list: "/admin/knowledge",
    create: "/admin/knowledge/new",
    // 编辑页不是 refine 的 Edit（正文要先 parse 成 JSON 文本），
    // 所以不声明 edit：声明了 refine 会生成一个用不到的入口，
    // 且列表里的「编辑」是普通 Link，走 /admin/knowledge/:id
    meta: { label: "知识库文章", icon: <ReadOutlined /> },
  },
  {
    name: "users",
    list: "/admin/users",
    show: "/admin/users/:id",
    meta: { label: "用户管理", icon: <UserOutlined /> },
  },
  {
    name: "practice-records",
    list: "/admin/practice",
    // 只读：练习记录是用户行为的历史事实，后台不应该能改
    meta: { label: "练习记录", icon: <ThunderboltOutlined /> },
  },
  {
    name: "ai-chats",
    list: "/admin/ai-chats",
    meta: { label: "AI 对话日志", icon: <CommentOutlined /> },
  },
  {
    name: "ai-cost",
    list: "/admin/ai-cost",
    meta: { label: "AI 成本", icon: <PieChartOutlined /> },
  },
  {
    name: "payment-orders",
    list: "/admin/payments",
    meta: { label: "支付订单", icon: <DollarOutlined /> },
  },
  {
    name: "withdrawals",
    list: "/admin/withdrawals",
    // 只读 + 人工核对标记：资金状态不能在这里改（见 api/admin/withdrawals 的注释）
    meta: { label: "提现流水", icon: <DollarOutlined /> },
  },
  {
    name: "subscriptions",
    list: "/admin/subscriptions",
    meta: { label: "订阅管理", icon: <CrownOutlined /> },
  },
  {
    name: "feedback",
    list: "/admin/feedback",
    meta: { label: "反馈管理", icon: <MessageOutlined /> },
  },
  {
    name: "analytics",
    list: "/admin/analytics",
    meta: { label: "数据分析", icon: <BarChartOutlined /> },
  },
  {
    name: "audit-logs",
    list: "/admin/audit-logs",
    // 只读：审计日志就是"不能被改的记录"，declaring create/edit 等于自毁前提
    meta: { label: "操作审计", icon: <SafetyCertificateOutlined /> },
  },
  {
    name: "events",
    list: "/admin/events",
    // 详情页是 /admin/events/:id，但这里不声明 show：
    // 该页不是 refine 的 Show（自己 fetch 带上下文），声明了反而会让
    // refine 在菜单里生成一个用不到的入口
    meta: { label: "埋点分析", icon: <LineChartOutlined /> },
  },
]
