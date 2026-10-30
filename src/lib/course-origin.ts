/**
 * 课程详情的「返回」去向 —— 从哪儿进来，就回哪儿去。
 *
 * 背景：两个详情页（我的课程详情 `/home/courses/[id]`、课程广场详情
 * `/home/store/[id]`）的返回条都写死成各自的列表首页。于是从「单词课」
 * 「教材同步」点进课程的妈妈，一按返回就被扔回一个她没去过的列表，
 * 得自己重新找一遍——返回按钮第一次点错之后，用户会开始怀疑它。
 *
 * 做法：入口在链接上带 `?from=<key>`，详情页只认下面这张白名单里的 key。
 *
 * 为什么是白名单、而不是直接拿 `from` 当路径回跳：
 *
 *   1. `?from=https://evil.example` 这类外链跳转不能开口子；
 *   2. 旧链接里可能带着各种脏值，白名单让它们安静地落回默认值；
 *   3. 新增入口时只有「加一行」这一个动作，不会因为某处漏了校验而各自为政。
 *
 * 注意：这里的 origin 是「用户来时的列表页」，不是商品来源。课程广场详情里
 * 那个 `?source=textbook-sync`（教材同步 → 商城详情）是另一套语义，别合并。
 */

/** 会链到课程详情的列表页。新增入口时在这里加 key。 */
export type CourseOriginKey = "my-courses" | "store" | "vocab" | "textbook"

export interface CourseOriginTarget {
  /** 返回时要去到的列表页路径（站内绝对路径，不带 query） */
  href: string
  /** 返回条上显示的文字。要能一眼看出「回到刚才那一页」，别写成「返回」 */
  label: string
  /** 这一页自己的名字，给面包屑首层用（面包屑上写「单词课」，不写「返回单词课」） */
  name: string
}

export const COURSE_ORIGINS: Record<CourseOriginKey, CourseOriginTarget> = {
  "my-courses": { href: "/home/courses", label: "返回我的课程", name: "我的课程" },
  store: { href: "/home/store", label: "返回课程广场", name: "课程广场" },
  vocab: { href: "/home/vocab", label: "返回单词课", name: "单词课" },
  textbook: { href: "/home/textbook", label: "返回教材同步", name: "教材同步" },
}

/**
 * 链接里没带 `from`（老链接、收藏夹、分享出去的直接链接）时的去向。
 *
 * 指向「我的课程」而不是课程广场：课程详情的正常入口是已获取的课，
 * 回到自己的课程列表才有继续学习的意义。
 */
export const DEFAULT_COURSE_ORIGIN: CourseOriginTarget = {
  href: "/home/courses",
  label: "返回课程列表",
  name: "我的课程",
}

const ORIGIN_KEYS = Object.keys(COURSE_ORIGINS) as CourseOriginKey[]

function isCourseOriginKey(value: string): value is CourseOriginKey {
  return (ORIGIN_KEYS as string[]).includes(value)
}

/**
 * 把 `searchParams.from` 解析成已知来源。
 *
 * 接受 `string | string[]`（Next.js 的 searchParams 在重复参数时给数组），
 * 取第一个值；`null` / 空串 / 未知值一律返回 null，由调用方落回默认。
 */
export function parseCourseOrigin(
  raw: string | string[] | null | undefined,
): CourseOriginKey | null {
  if (Array.isArray(raw)) return parseCourseOrigin(raw[0])
  if (!raw) return null
  return isCourseOriginKey(raw) ? raw : null
}

/** 解析来源并给出返回条要用的 href / label；未知来源落回默认。 */
export function resolveCourseOrigin(
  raw: string | string[] | null | undefined,
): CourseOriginTarget {
  const key = parseCourseOrigin(raw)
  return key ? COURSE_ORIGINS[key] : DEFAULT_COURSE_ORIGIN
}

/**
 * 给站内路径追加 `from=<origin>`。
 *
 * 用 `?` 还是 `&` 取决于路径里本来有没有 query（比如商城详情带着
 * `?source=textbook-sync`），不要手动拼字符串。
 */
export function withCourseOrigin(
  href: string,
  origin: CourseOriginKey | null | undefined,
): string {
  if (!origin) return href
  if (href.endsWith("?") || href.endsWith("&")) return `${href}from=${origin}`
  const sep = href.includes("?") ? "&" : "?"
  return `${href}${sep}from=${origin}`
}

/** 我的课程详情链接（带来源）。 */
export function courseDetailHref(
  courseId: string,
  origin?: CourseOriginKey | null,
): string {
  return withCourseOrigin(`/home/courses/${courseId}`, origin)
}

/** 课程广场详情链接（带来源）。 */
export function storeDetailHref(
  courseId: string,
  origin?: CourseOriginKey | null,
): string {
  return withCourseOrigin(`/home/store/${courseId}`, origin)
}

/**
 * 视频跟练课的学习详情链接。
 *
 * 视频课的练习入口和句子课完全不同：进度单位是**秒**而不是句序下标，
 * 所以它有自己的路由 `/home/animation/[courseId]`，不能落到 `/home/courses/[id]`
 * （那边是句子课练习详情，进去没有视频播放器，用户会卡住）。
 *
 * 刻意**不在**这里拼 `from=`：视频详情页的返回条固定回视频目录
 * （详情页只认 `?lesson=` / `?mode=` 两个参数），拼上去只会变成死参数。
 */
export function videoCourseHref(courseId: string): string {
  return `/home/animation/${courseId}`
}
