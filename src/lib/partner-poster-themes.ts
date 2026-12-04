/**
 * 合伙人推广中心：多主题专属二维码海报配置与离线高清素材包元数据。
 *
 * 设计约束：
 *   1. 纯函数、零服务端依赖，前端组件与 Node 单测直接复用；
 *   2. 体验会员天数统一取自 `INVITE_REGISTER_DAYS`，禁止手写数字；
 *   3. 离线包默认走已核验公网可达的阿里云 CDN 地址，亦支持 `NEXT_PUBLIC_PARTNER_PACK_URL` 覆盖。
 */
import { BRAND } from "@/lib/brand"
import { INVITE_REGISTER_DAYS } from "@/lib/invite-rules"
import {
  COMMISSION_RATE,
  commissionPercent,
} from "@/lib/partner-rules"

export type PartnerPosterThemeId = "general" | "k12" | "exam" | "speaking"

export interface PartnerPosterTheme {
  id: PartnerPosterThemeId
  /** 顶部切换胶囊短标签 */
  tabLabel: string
  /** 适用人群一句话说明 */
  audienceHint: string
  /** 预渲染 750×1334 底图站内路径（上半区主视觉，下半区预留名片白卡位） */
  bgSrc: string
  /** 弱网底图加载失败时的渐变兜底色 [top, bottom] */
  fallbackStops: readonly [string, string]
  /** 兜底绘制用主标题 */
  headline: string
  /** 兜底绘制与名片说明用副标题（含动态体验天数） */
  subheadline: string
  /** 兜底绘制用 3 条核心卖点 */
  features: readonly [string, string, string]
  /** 名片白卡内邀请码胶囊强调色 */
  badgeColor: string
}

const trialNote = `每天免费 30 分钟 · 注册送 ${INVITE_REGISTER_DAYS} 天完整体验会员`

export const PARTNER_POSTER_THEMES: readonly PartnerPosterTheme[] = [
  {
    id: "general",
    tabLabel: "通用闯关款",
    audienceHint: "适合全年龄段朋友圈/私聊：主打游戏化敲句闯关与每日免费体验",
    bgSrc: "/poster/themes/theme-general.jpg",
    fallbackStops: ["#0f172a", "#1e3a8a"],
    headline: BRAND.slogan,
    subheadline: trialNote,
    features: [
      "看中文敲英文整句 · 告别哑巴英语",
      "逐词音标语法拆解 · AI 口语评分",
      "1,100+ 门课程覆盖全学段与日常场景",
    ],
    badgeColor: "#2563eb",
  },
  {
    id: "k12",
    tabLabel: "K12 课本同步",
    audienceHint: "适合宝妈/家长交流：主打 2026 新课标小初高同步与 3D 场景句图",
    bgSrc: "/poster/themes/theme-k12.jpg",
    fallbackStops: ["#064e3b", "#0f766e"],
    headline: "2026 新课标小初高课本同步",
    subheadline: `22,500+ 张 3D 场景句图 · 注册送 ${INVITE_REGISTER_DAYS} 天体验会员`,
    features: [
      "同步学校教材单元 · 省心免报听写",
      "词块拼图 + 整句默写 + 口语跟读",
      "每天免费练 30 分钟 · 闯关不枯燥",
    ],
    badgeColor: "#0d9488",
  },
  {
    id: "exam",
    tabLabel: "考级考研款",
    audienceHint: "适合大学生/备考党：主打四六级考研雅思翻译写作痛点破局",
    bgSrc: "/poster/themes/theme-exam.jpg",
    fallbackStops: ["#111827", "#1d4ed8"],
    headline: "治好英语「看得懂、写不出」",
    subheadline: `四六级 / 考研 / 雅思整句输出 · 送 ${INVITE_REGISTER_DAYS} 天体验会员`,
    features: [
      "看中文敲英文长句 · 专攻翻译与写作",
      "句法主干即时拆解 · 卡壳词一秒看懂",
      "错句自动进间隔复习队列 · 越刷越牢",
    ],
    badgeColor: "#1d4ed8",
  },
  {
    id: "speaking",
    tabLabel: "成人口语款",
    audienceHint: "适合职场人/零基础自学：主打 48 音标校准与 AI 口语跟读打分",
    bgSrc: "/poster/themes/theme-speaking.jpg",
    fallbackStops: ["#172554", "#0369a1"],
    headline: "从 48 音标到地道整句脱口而出",
    subheadline: trialNote,
    features: [
      "48 国际音标真人发音示范与拼读校准",
      "一句话 4 种练法 · AI 口语实时打分",
      "下班每天 15 分钟 · 清脆打字超解压",
    ],
    badgeColor: "#0284c7",
  },
] as const

export function getPartnerPosterTheme(id: string | null | undefined): PartnerPosterTheme {
  return PARTNER_POSTER_THEMES.find((t) => t.id === id) ?? PARTNER_POSTER_THEMES[0]
}

export interface PartnerPackHighlight {
  tag: string
  title: string
  desc: string
}

export const PARTNER_PACK_INFO = {
  version: "2026-12",
  sizeHint: "约 52 MB · ZIP 压缩包（含 5 条 AI 实景视频 + 第一人称直发片 + 全套图文 PDF）",
  downloadUrl:
    process.env.NEXT_PUBLIC_PARTNER_PACK_URL ||
    "https://cdn.typenow.cn/partner-pack/miaoxue-partner-pack-2026-12-a11ace3b.zip",
  highlights: [
    {
      tag: "00 必读 SOP",
      title: "7 天快速启动清单 & 三大平台防封号红线图",
      desc: "一图看懂第一条朋友圈怎么发、后台未付费好友怎么跟进、客户常见问答标准回复。",
    },
    {
      tag: "01 微信私域",
      title: "8 张高清实机练习图卡（配评论区个人链接发圈）",
      desc: "涵盖 2026 课本同步、3D 句图闯关、音标语法拆解、AI 口语打分等真实画面，降低硬广折叠率。",
    },
    {
      tag: "02 小红书专用",
      title: "4 组 3:4 种草笔记套图（共 16 张 · 无码无水印）+ 5 套标题模板",
      desc: "覆盖 K12 伴学、考级考研、成人口语、日常闯关 4 大切口，严格零二维码零外链，安全不限流。",
    },
    {
      tag: "03 抖音第一人称种草",
      title: "5 条 15 秒真人实景 AI 素材（母女/父子/考研/女大/AI口语）+ 1 条第一人称配音成片 + 3 段无标切片",
      desc: "全程零网站 Logo、零品牌名、真实使用者视角分享（防硬广限流、防观众自搜飞单），引导进你的粉丝群领专属入口。",
    },
    {
      tag: "04 追单背书",
      title: `价格对比图 + 全站闭环长图 + ${commissionPercent(COMMISSION_RATE.partner.first)} 最新口径说明与企业资质卡`,
      desc: `已同步最新公开口径（会员首单 ${commissionPercent(COMMISSION_RATE.subscription.first)} / 续费 ${commissionPercent(COMMISSION_RATE.subscription.renewal)} / 合伙人版 ${commissionPercent(COMMISSION_RATE.partner.first)}），附北京喵学科技备案背书。`,
    },
  ] satisfies readonly PartnerPackHighlight[],
} as const
