import {
  LayoutDashboard, BookOpen, ShoppingBag, GraduationCap,
  BookText, BookMarked, Search, FileText,
  Crown, TrendingUp, UserPlus,
  ListChecks, Library, Trophy,
} from "lucide-react"

/**
 * 侧边栏导航的数据 —— 与渲染分开。
 *
 * 放在独立模块里而不是塞在 RefSidebar 组件里，有两个实际好处：
 *   · 组件只负责画（图标、选中态、折叠、徽标），改顺序/分组不需要碰 JSX；
 *   · 单测可以直接 import 这份数据，逐项校验"每个 key 都有对应页面"
 *     （RefSidebar 是客户端组件、还引了 server action，node 环境里不好直接 import）。
 *
 * ── 排布逻辑（2026-10-17 重排，2026-10-21 两次恢复后为 6 组）─────────────
 *
 * 隐藏「动态广场 / 排行榜」之后，原先是 4/8/2 三组：中间那组塞了 8 个互不相干的
 * 东西（单词本、查单词、学习计划、音标、时态、指法、错题本、笔记本），扫起来没有
 * 任何抓手。现在按"用户来干什么"切成 6 组，组序也就是一天的动线：
 *
 *   ① 首页            — 第一落点，单独一组
 *   ② 课程            — 我该练哪一课 / 去哪找课 / 对上教材
 *   ③ 练习            — 今天做什么、错的怎么补
 *   ④ 查与记          — 先查（知识库 / 词 / 音标 / 时态），再存（单词本 / 笔记本）
 *   ④★ 排行榜         — 跟别人比，动机独立，单独一组
 *   ⑤ 账户与增长      — 低频，沉到最后
 *
 * 分组**不加标题**：这一版的视觉语言就是"细线分隔、无标题"；144px 宽
 * （折叠 76px）的侧边栏再塞组标题会更碎。要加的话建议只在展开态显示。
 *
 * ── 2026-10-17：隐藏「动态广场」「排行榜」「指法跟打」──────────────────────
 *
 * 按需求把这三个入口从导航里摘掉了（前两个一批，指法跟打后补），
 * 但**只摘入口**：`/home/feed`、`/home/leaderboard`、`/home/typing` 的路由、
 * 页面、接口、数据一律原样保留，直接访问 URL 仍然可用（老用户的书签不会 404）。
 *
 * 「动态广场」「指法跟打」至今仍是隐藏状态。要恢复的话，把下面这段加回
 * ③ 练习组，并把图标补回本文件顶部的 lucide import：
 *   { key: "/home/typing", label: "指法跟打", icon: Keyboard }
 * 动态广场则是独立一组、放在"账户与增长"之前（图标 Newspaper）：
 *   [{ key: "/home/feed", label: "动态广场", icon: Newspaper }]
 * 有测试盯着"导航里没有、但路由还在"（见 hidden-features.test.ts）。
 *
 * ── 2026-10-21：恢复「学习计划」入口 ─────────────────────────────────────
 *
 * 学习计划曾按"隐藏 ≠ 删除"临时收起（导航摘入口、首页空态改指单词本），
 * 页面、接口、数据表一直保留。现在学习计划的三块内容补齐，重新放开：
 *   · ③ 练习组恢复 { key: "/home/study-plan", label: "学习计划", icon: ListChecks }；
 *   · 首页 VocabCard 空态按钮改回「创建学习计划」→ /home/study-plan（见 HomeClient.tsx）。
 *
 * ── 2026-10-21：恢复「排行榜」入口（批次 E）───────────────────────────────
 *
 * 排行榜同样按"隐藏 ≠ 删除"收起过。这次恢复之前先把它做完整了：
 * 周榜 / 月榜 × 练习句数 / 练习时长 两个维度都能用（见 /home/leaderboard 与
 * /api/leaderboard），所以单独成一组加回来，位置在④查与记与⑤账户与增长之间。
 *
 * 若以后要再藏起来，回退对应那一段即可（路由与测试的"隐藏≠删除"约束见
 * hidden-features.test.ts）；动态广场 / 指法跟打仍保持隐藏。
 *
 * ── 2026-10-21：摘除「音标」「16 时态」侧边栏入口 ─────────────────────────
 *
 * 用户要求：这两个工具只从知识库进，不占侧边栏。按"隐藏 ≠ 删除"惯例：
 *   · 只摘导航项 —— /home/phonetics、/home/tenses 的路由、页面、接口原样保留，
 *     直接访问 URL 仍然可用；
 *   · 知识库（/home/knowledge）的 phonetics / tenses 频道本来就是跳转到这两个
 *     页面的（见 knowledge/[channel]/page.tsx），所以"从知识库进"天然成立；
 *   · 图标 AudioLines / CalendarClock 已从顶部 import 移除，恢复时记得补回。
 * 要恢复入口的话，在④ 查与记组加回：
 *   { key: "/home/phonetics", label: "音标", icon: AudioLines },
 *   { key: "/home/tenses", label: "16 时态", icon: CalendarClock },
 */

export interface NavItem {
  key: string
  label: string
  icon: React.ComponentType<{ className?: string }>
}

export const NAV_GROUPS: NavItem[][] = [
  // ① 首页单独一组：每天的第一落点，也避免"单条混进别的组"显得奇怪
  [{ key: "/home", label: "首页", icon: LayoutDashboard }],

  // ② 课程：学什么、去哪找、怎么对上教材 —— 解决"我该练哪一课"
  [
    { key: "/home/courses", label: "我的课程", icon: BookOpen },
    { key: "/home/store", label: "课程广场", icon: ShoppingBag },
    { key: "/home/textbook", label: "教材同步", icon: GraduationCap },
  ],

  // ③ 练习：今天做什么、错的怎么补（「指法跟打」仍隐藏，见文件顶部的说明）
  [
    { key: "/home/review", label: "错题本", icon: BookMarked },
    { key: "/home/study-plan", label: "学习计划", icon: ListChecks },
  ],

  // ④ 查与记：遇到不会的先查（知识库 / 词），查完存下来（单词本 / 笔记本）。
  //   音标 / 16 时态已从导航摘除（2026-10-21），只从知识库频道进，见文件顶部说明。
  [
    { key: "/home/dictionary", label: "查单词", icon: Search },
    { key: "/home/knowledge", label: "知识库", icon: Library },
    { key: "/home/wordbook", label: "单词本", icon: BookText },
    { key: "/home/notes", label: "笔记本", icon: FileText },
  ],

  // ④★ 排行榜：独立一组，放在账户与增长之前
  //   2026-10-21 恢复（批次 E 把周/月 × 句数/时长 两个维度做完）。
  //   仍单独成组而不并入其它组：它是"跟别人比"，与查/记/练是不同动机，
  //   混进哪一组都会让那一组的目的变模糊。
  [{ key: "/home/leaderboard", label: "排行榜", icon: Trophy }],

  // ⑤ 账户与增长：低频，放最后
  //   2026-10-23 新增「合伙人招募」(/home/partner-recruit)：无论是否已开通合伙人，
  //   始终展示合伙人计划介绍（比例/规则/FAQ）。「推广中心」(/home/partner) 保留
  //   身份分流：未开通看介绍、已开通看推广工作台。两者并存，各管一头。
  //   ⚠️ 会员中心必须保持本组第一：hidden-features 钉住 flatKeys 末位 = /home/membership。
  [
    { key: "/home/membership", label: "会员中心", icon: Crown },
    { key: "/home/partner-recruit", label: "合伙人招募", icon: UserPlus },
    { key: "/home/partner", label: "推广中心", icon: TrendingUp },
  ],
]