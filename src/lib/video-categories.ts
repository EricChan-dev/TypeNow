/**
 * 【视频跟练】的分类体系。
 *
 * 这套分类不是凭空拍的，是照着句乐部**视频课包**的实际货架抄下来的
 * （2026-11 用 mall.search + mall.getDetail 把 90 个含视频的课包全扫了一遍，
 * 按 `primaryShelf.shelf / subShelf` 归类统计）：
 *
 *   少儿英语 / 动画分级   3662 集（70 包）  ← Little Fox 分级动画，绝对主力
 *   影视英语 / 经典教材剧  614 集（ 2 包）
 *   影视英语 / 美剧台词    419 集（ 5 包）
 *   入门基础 / 经典教材    118 集（ 3 包）
 *   少儿英语 / 少儿启蒙     62 集（ 1 包）
 *   少儿英语 / 动画绘本     52 集（ 1 包）
 *   影视英语 / 电影片段     41 集（ 3 包）
 *   短文故事 / 名著简写     24 集（ 1 包）
 *   少儿英语 / 儿歌童谣      7 集（ 1 包）
 *   短文故事 / 文化科普      2 集（ 1 包）
 *   场景口语 / 日常对话      2 集（ 2 包）
 *
 * 句乐部是**两级货架**（shelf / subShelf），我们这边只做一级 filter：
 * 视频课总量还小（当前库里只有两门），两级筛选会让用户点开就看见一个空格子。
 * 一级分类的粒度选了「内容形态」而不是「年龄段」—— 用户找视频课的第一反应是
 * 「我想看动画 / 想看美剧 / 想跟着电影学」，不是「我几岁」。
 *
 * 分类归属**按 subCategoryKey 判**，与「视频课不在普通货架上」同一个口径：
 * 内容类型由 content_type 决定，分类只负责给视频课再分个堆。
 */

export interface VideoCategory {
  key: string
  label: string
  /** 空分类在筛选栏里也显示（用户能看到「这里将来会有电影片段」），但不显示为可点 */
  aliases: string[]
}

/**
 * 顺序即筛选栏顺序。「全部」由组件自己加，不放进来 —— 它不是分类。
 *
 * 分级阅读排第一：它是句乐部视频课的绝对主力（3662/5003 集），
 * 将来我们自己导入的也主要是 Little Fox 这一批。
 */
export const VIDEO_CATEGORIES: VideoCategory[] = [
  { key: "graded", label: "分级阅读", aliases: ["little_fox", "littlefox", "lf_", "oxford", "raz", "heinemann", "graded"] },
  // little_bear / bear：小熊（Little Bear）是老牌动画剧集，不是 Little Fox 的
  // 分级读物，所以归「动画卡通」。这两个别名是必需的：导入脚本按课程标题生成
  // subCategoryKey，中文标题会被压成 `_little_bear_`，认不出来就掉进「其他」。
  { key: "cartoon", label: "动画卡通", aliases: ["peppa", "bluey", "little_bear", "bear", "cartoon", "animation"] },
  { key: "movie", label: "电影片段", aliases: ["movie", "film", "cinema"] },
  { key: "series", label: "美剧台词", aliases: ["tv_series", "sitcom", "series", "drama", "friends"] },
  { key: "nursery", label: "儿歌启蒙", aliases: ["nursery", "rhyme", "kids", "starter"] },
  { key: "classic", label: "名著故事", aliases: ["classic", "story", "novel", "fable"] },
  { key: "speech", label: "演讲科普", aliases: ["speech", "ted", "science", "documentary", "culture"] },
]

/** 认不出来的一律落这里，标签用「其他」。宁可有堆乱，也不要把课藏起来。 */
export const FALLBACK_CATEGORY = "other"

export function videoCategoryOf(subCategoryKey: string | null | undefined): string {
  // 先剥掉首尾下划线：生产库里真有 `_peppa_pig_` 这种早期导入留下的脏值，
  // 不剥的话 `startsWith` 一个别名都匹配不上，卡片上会印成「视频跟练 · 其他」
  // （课程广场放开视频课后这张卡是能看到的，见 CourseCard 的封面标签）。
  const raw = (subCategoryKey ?? "").toLowerCase().replace(/^_+|_+$/g, "")
  if (!raw) return FALLBACK_CATEGORY
  for (const cat of VIDEO_CATEGORIES) {
    if (cat.aliases.some((alias) => raw === alias || raw.startsWith(alias))) return cat.key
  }
  return FALLBACK_CATEGORY
}

export function videoCategoryLabel(key: string): string {
  return VIDEO_CATEGORIES.find((c) => c.key === key)?.label ?? "其他"
}
