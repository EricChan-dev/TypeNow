import {
  LayoutDashboard, BookOpen, ShoppingBag, GraduationCap,
  BookText, BookMarked, BookA, Search,
  Crown, TrendingUp, UserPlus,
  Library, AudioLines, Clapperboard, Sparkles, Mic,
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
 *
 * ── 2026-10-26：摘除「笔记本」「排行榜」侧边栏入口 ─────────────────────────
 *
 * 用户要求：这两个先不要了，从侧边栏隐藏即可，先别删。按"隐藏 ≠ 删除"惯例：
 *   · 只摘导航项 —— /home/notes、/home/leaderboard 的路由、页面、接口原样保留，
 *     直接访问 URL 仍然可用（老用户书签不 404）；
 *   · 移动端「我的」抽屉与侧边栏同源（MobileTabBar 读的也是这份 NAV_GROUPS），
 *     两处一起收起，不需要单独处理；
 *   · 图标 FileText / Trophy 已从顶部 import 移除，恢复时记得补回。
 * 要恢复的话：
 *   · ④ 查与记组末尾加回：{ key: "/home/notes", label: "笔记本", icon: FileText }
 *   · 排行榜独立成组加回（夹在④ 查与记与⑤ 账户与增长之间）：
 *     [{ key: "/home/leaderboard", label: "排行榜", icon: Trophy }]
 * hidden-features.test.ts 已同步改为锁定"导航里没有、路由还在"。
 *
 * ── 2026-10-27：新增「单词课」入口 ─────────────────────────────────────
 *
 * PEP 3-6 年级 8 本单词课入库后，用户要求侧边栏加直达入口。/home/vocab 是
 * 课程广场的「背单词」预筛视图：复用 StoreClient 整个货架（搜索/排序/筛选/
 * 卡片），只把初始分类钉在 vocabulary/school_vocab，标签仍可自由切换
 * （见 src/app/home/vocab/page.tsx）。放②课程组（"去哪找"的货架之一），
 * 不放④查与记 —— 那组的键序被 hidden-features.test.ts 钉死，别动。
 *
 * ── 2026-11：音标以「趣学音标」回到导航（② 课程组）──────────────────────
 *
 * 2026-10-21 曾把 `/home/phonetics` 从侧边栏摘掉、只留知识库跳转（理由见上面
 * 那一段）。现在恢复，且换了位置和名字：
 *
 *   · 位置从「④ 查与记」挪到「② 课程」—— 用户要求它和「我的课程 / 课程广场 /
 *     单词课 / 教材同步」并列。语义上也更准：音标是认词的前置能力，属于
 *     "学什么"，不属于"查什么"。
 *   · 组内排最后：它是这一组的"新形态"，不打断前四项既有的浏览顺序。
 *   · 名字改「趣学音标」：产品要把它做成可练可测的形态（见
 *     docs/phonetics-completion-plan-2026-11.md），不只是符号表。
 *   · 图标 AudioLines 从顶部 import 恢复（摘除时被一起移除了）。
 *
 * ⚠️ 与知识库的关系不变：`/home/knowledge` 的 phonetics 频道**仍**跳转到同一页
 * （见 knowledge/[channel]/page.tsx），两个入口并存，不冲突。
 *
 * ── 2026-11：学习计划下架 / 单词课改名 / 单词本并入复习组 ────────────────
 *
 * 用户要求三件事一起改：
 *   · 「学习计划」下架 —— ④ 练习组摘掉入口，路由与页面原样保留
 *     （/home/study-plan 仍可直达，首页空态入口也不受影响）。
 *     要恢复的话，把 { key: "/home/study-plan", label: "学习计划", icon: ListChecks }
 *     加回③组，并把 ListChecks 补回顶部 import。
 *   · 「单词营地」改名为「单词课」—— 用户觉得"营地"容易被家长读成要报名的社群营；
 *     这一页本就是 118 本词汇课的货架，叫「单词课」直说是什么。URL 仍是
 *     /home/vocab（不动已发链接）。
 *   · 「单词本」从④ 查与记挪到③，和「错题本」并排 —— 一句错题、一个生词，
 *     都是"回头补的东西"，放一起才顺手。④ 组因此只剩「查单词 / 知识库」。
 */

export interface NavItem {
  key: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  /**
   * 标签右侧的小角标（如「新」）。
   *
   * 与 `.ref-nav-badge`（错题本待复习数量）分开：那个是**数字**、会变化、
   * 带 max-width 压缩，语义是"还有多少事没做"；这个是**状态标记**、
   * 静态、只在功能上新期挂一段时间，语义是"这是新东西"。
   * 混用会让「新」被塞进数字的样式里，变成一个 12 号字的小方块。
   */
  badge?: string
  /**
   * 只对会员显示（不含免费与体验会员）。
   *
   * 目前只有「课程孵化间」用它。渲染层（RefSidebar）按档位过滤 —— 不在这里写死
   * 具体档位：档位口径在 `lib/studio-tier.ts`，导航只声明"这是会员功能"。
   */
  membersOnly?: boolean
}

export const NAV_GROUPS: NavItem[][] = [
  // ① 首页单独一组：每天的第一落点，也避免"单条混进别的组"显得奇怪
  [{ key: "/home", label: "首页", icon: LayoutDashboard }],

  // ② 课程：学什么、去哪找、怎么对上教材 —— 解决"我该练哪一课"
  //   2026-11 用户指定顺序：我的课程 → 课程广场 → 教材同步 → 视频跟练 →
  //   单词课 → 趣学音标。前四个是"仓库与货架"（找课、对上教材、看视频），
  //   后两个是"专项入口"（先认词、再补音标），收在后面当第二落点。
  [
    { key: "/home/courses", label: "我的课程", icon: BookOpen },
    { key: "/home/store", label: "课程广场", icon: ShoppingBag },
    { key: "/home/textbook", label: "教材同步", icon: GraduationCap },
    // 2026-11：新增【视频跟练】(/home/animation)。和「我的课程 / 课程广场 /
    // 教材同步」是同一件"学什么"的事，只是载体从文本换成视频。
    // 判断依据不是分类而是 courses.content_type（见
    // src/app/home/animation/page.tsx 顶部注释）：分级阅读底下将来会同时有
    // 纯文本课和动画课，用分类过滤会把两批搅在一起。
    //
    // 名字从「动画跟练」改成「视频跟练」：内容已经不只是动画 —— 电影片段、
    // 美剧台词、演讲都会进来（分类见 lib/video-categories.ts），
    // 叫「动画」会把后面那些课挡在门外。
    { key: "/home/animation", label: "视频跟练", icon: Clapperboard, badge: "新" },
    // 「单词课」(/home/vocab) 是广场的背单词预筛视图（2026-10-27 新增）。
    // 2026-11 用户调整后挪到「视频跟练」后面：先把货架类入口排完，词课作为
    // 专项第二落点收在后面。
    { key: "/home/vocab", label: "单词课", icon: BookA },
    // 2026-11：音标以「趣学音标」回到导航，落在这一组（"学什么 / 去哪找"），
    // 按用户指定排在组内最后 —— 它是认词的前置，跟在「单词课」后面读起来顺。
    // 与 2026-10-21「只从知识库进」并不矛盾 —— 那次摘的是"工具型入口不该占
    // 侧边栏"，这次是产品结构变了：音标要做成可练可测的课程形态，它和
    // 课程 / 广场 / 词库 / 教材同步并列才说得通（音标是认词的前置）。
    // 名字用「趣学音标」而非「音标」：对 K12 宝妈，「音标」是学科词、
    // 「趣学」是体验承诺。
    { key: "/home/phonetics", label: "趣学音标", icon: AudioLines },
  ],

  // ②★ 孵化：会员自助建课（2026-11）。
  //    单独成组而不是塞进「课程」组，两个理由：
  //      · 方向相反 —— 上面那组是"找课来练"，这里是"造课给别人练"；
  //      · 课程组已经有 6 项（单测的上限就是 6），再塞就成了一坨。
  //    `membersOnly` 标记由 RefSidebar 按 canUseStudio(tier) 过滤（免费与体验会员不显示），
  //    页面与接口各自还有一道校验。
  [{ key: "/home/studio", label: "课程孵化间", icon: Sparkles, membersOnly: true }],

  // ③ 复习：错过的怎么补。「错题本」是句子错题，「单词本」是生词本 ——
  //   两者都是"回头补的东西"，2026-11 按用户要求并到同一组（单词本原在④）。
  //   原在此组的「学习计划」已下架（见文件顶部 2026-11 说明），「指法跟打」
  //   仍隐藏。
  [
    // 2026-11：口语对练重新对外开放。它不属于"课程"（不是按课次推进的），
    // 也不属于"查与记"（不查东西），而是"今天开口说两句"的每日动作，
    // 所以放在练习组第一项：先开口，再回头补错。
    // 公网可见性由 src/proxy.ts 的 AI_TALK_PREVIEW 控制，这里只是入口。
    { key: "/home/ai-talk", label: "AI 口语", icon: Mic },
    { key: "/home/review", label: "错题本", icon: BookMarked },
    { key: "/home/wordbook", label: "单词本", icon: BookText },
  ],

  // ④ 查与记：遇到不会的先查（知识库 / 词）。
  //   音标 / 16 时态（2026-10-21）与笔记本（2026-10-26）已从导航摘除，
  //   路由都保留，URL 直达仍可用 —— 恢复方式见文件顶部说明。
  [
    { key: "/home/dictionary", label: "查单词", icon: Search },
    { key: "/home/knowledge", label: "知识库", icon: Library },
  ],

  // ⑤ 账户与增长：低频，放最后
  //   2026-10-23 新增「合伙人招募」：无论是否已开通合伙人，始终展示合伙人计划
  //   介绍（比例/规则/FAQ）。「推广中心」(/home/partner) 保留身份分流：未开通看
  //   介绍、已开通看推广工作台。两者并存，各管一头。
  //   2026-11-13 入口切到 v3 版式（/home/partner-recruit-v3）。v1 路由保留：
  //   旧链接直达仍可用，hidden-features 测试仍钉住 v1 页面存在。
  //   ⚠️ 会员中心必须保持本组第一：hidden-features 钉住 flatKeys 末位 = /home/membership。
  [
    { key: "/home/membership", label: "会员中心", icon: Crown },
    { key: "/home/partner-recruit-v3", label: "合伙人招募", icon: UserPlus },
    { key: "/home/partner", label: "推广中心", icon: TrendingUp },
  ],
]