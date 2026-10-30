export type CourseSource = "official" | "user"

export type SortMode = "latest" | "most_used" | "name"

export interface Course {
  id: string
  title: string
  coverUrl: string | null
  source: CourseSource
  sourceName: string
  sourceAvatar?: string
  learnerCount: number
  categoryKey: string | null
  subCategoryKey: string | null
  createdAt: string
  /** 死字段（usage_count 从未被任何代码累加，全 0）。列表接口已裁列不再返回，保留为可选仅为兼容。 */
  usageCount?: number
  /** 课时数：列表接口附带的相关子查询统计（课本同步卡片「N课时」用），其余消费方可不读。 */
  lessonCount?: number
  /**
   * 课程简介。2026-10 列表裁列后**只有详情接口返回**（列表卡片不展示它）——
   * 列表消费方不要读这个字段。
   */
  description?: string | null
  isPublished: number
  /**
   * 课程载体：`text` 普通句子课 / `video` 视频跟练课。
   *
   * 2026-11 起「我的课程」也收视频课（用户要求：视频课和正常课程一样），
   * 卡片必须靠这一列决定点击去哪 —— 视频课的学习详情是 `/home/animation/[id]`，
   * 不是 `/home/courses/[id]`（后者是句子课的练习详情，进去没有视频入口）。
   *
   * 2026-11 起课程广场也收（用户要求：广场是所有课程，加一个「视频课」选项）——
   * 见 COURSE_TYPE_FILTERS。首页推荐（/api/home/starter）仍按 `textCourseOnly()`
   * 排除，那里要的是「今天练哪门句子课」，视频课插进去会点错入口。
   */
  contentType?: "text" | "video"
  /**
   * 是否已在「我的课程」里（已获取 ∪ 练习过）。
   * 只有 `/api/courses/list` 会带；卡片据此决定点击去商城详情还是学习详情。
   */
  owned?: boolean
}

export interface Lesson {
  id: string
  courseId: string
  title: string
  summary: string
  order: number
}

export interface CourseCategory {
  key: string
  label: string
  subCategories: { key: string; label: string }[]
}

export const COURSE_CATEGORIES: CourseCategory[] = [
  { key: "all", label: "全部课程", subCategories: [] },
  // 零基础/背单词紧随 all：学习起点类入口要排在最显眼处，新用户打开课程广场
  // 第一眼看到的是「从哪开始」，而不是排在四个内容大类之后。
  // 两者定位边界：教「怎么读」的音标拼读课归零基础；纯词表背诵课归背单词。
  {
    key: "beginner",
    label: "零基础",
    subCategories: [
      { key: "pronunciation", label: "音标拼读" },
      { key: "starter_courses", label: "入门课程" },
      { key: "basic_sentences", label: "基础短句" },
    ],
  },
  {
    key: "vocabulary",
    label: "背单词",
    subCategories: [
      { key: "basic_vocab", label: "基础词汇" },
      { key: "school_vocab", label: "中小学词汇" },
      { key: "exam_vocab", label: "考试词汇" },
      { key: "practical_vocab", label: "专业与实用词汇" },
    ],
  },
  {
    key: "graded_reading",
    label: "分级阅读",
    subCategories: [
      { key: "oxford_reading_tree", label: "牛津树" },
      { key: "raz", label: "RAZ" },
      { key: "heinemann", label: "海尼曼" },
      { key: "big_cat", label: "大猫分级阅读" },
      { key: "red_rocket", label: "红火箭" },
      { key: "lets_go", label: "Let's Go" },
      { key: "oxford_bookworm", label: "牛津书虫" },
    ],
  },
  {
    key: "school_sync",
    label: "中小学同步",
    subCategories: [
      { key: "grade_1", label: "一年级" },
      { key: "grade_2", label: "二年级" },
      { key: "grade_3", label: "三年级" },
      { key: "grade_4", label: "四年级" },
      { key: "grade_5", label: "五年级" },
      { key: "grade_6", label: "六年级" },
      { key: "grade_7", label: "七年级" },
      { key: "grade_8", label: "八年级" },
      { key: "grade_9", label: "九年级" },
      { key: "high_school", label: "高中" },
      { key: "vocational", label: "中职英语" },
    ],
  },
  {
    key: "exam_prep",
    label: "应试考试",
    subCategories: [
      { key: "zhongkao", label: "中考" },
      { key: "gaokao", label: "高考" },
      { key: "degree_english", label: "学位英语" },
      { key: "zhuan_sheng_ben", label: "专升本" },
      { key: "cet_4_6", label: "大学四六级" },
      { key: "postgraduate", label: "考研" },
      { key: "tem_4_8", label: "专四专八" },
      { key: "ielts_toefl", label: "雅思托福" },
      { key: "ket", label: "KET" },
      { key: "pet", label: "PET" },
      { key: "fce", label: "FCE" },
      { key: "pte", label: "PTE" },
      { key: "gre", label: "GRE" },
      { key: "toeic", label: "托业" },
    ],
  },
  {
    key: "practical",
    label: "实用英语",
    subCategories: [
      { key: "listening_speaking", label: "听力口语" },
      { key: "classic_textbooks", label: "经典教材" },
      { key: "grammar_vocab", label: "语法词汇" },
      { key: "daily_oral", label: "日常口语" },
      { key: "travel_english", label: "旅游英语" },
      { key: "business_career", label: "商务职场" },
      { key: "movies_stories", label: "电影与故事" },
    ],
  },
]

/**
 * 课型筛选 —— 与「分类」正交的另一条轴（课程广场第一排标签里跟分类并排出现）。
 *
 * 为什么不能把「视频课」做成一个分类：一门分级阅读课既可能是纯文本课，
 * 也可能是动画跟练课，载体由 `courses.content_type` 决定，和 category_key
 * 完全是两件事（见 src/app/home/animation/page.tsx 顶部注释：分级阅读底下
 * 将来会同时有纯文本课和动画课，按分类过滤会误伤）。所以这里是一条独立轴，
 * 列表接口用 `?contentType=` 过滤，不叫 categoryKey。
 *
 * **以后加「音频课」只需要动两处**：① `src/lib/db/schema.ts` 的
 * `content_type` enum 先加 `"audio"`（enum 改值要跑迁移）；② 下面数组加一项。
 * 筛选栏标签、计数角标、列表/计数接口的过滤全是按这张表驱动的，前端零改动。
 */
export const COURSE_TYPE_FILTERS = [
  { key: "video", label: "视频课" },
  // { key: "audio", label: "音频课" },  ← 有音频课内容、并且 enum 加了 audio 之后放开
] as const

/** 课型筛选的 key（目前只有 video）。 */
export type CourseTypeFilterKey = (typeof COURSE_TYPE_FILTERS)[number]["key"]

/**
 * 判断一个筛选 key 属于「课型」轴还是「分类」轴。
 *
 * 筛选栏复用同一条 `activeMainTab` 状态（用户视角就一排标签，点哪个亮哪个），
 * 所以请求参数得靠这个函数分派：课型 → `?contentType=`，分类 → `?categoryKey=`。
 */
export function isCourseTypeFilter(key: string): key is CourseTypeFilterKey {
  return COURSE_TYPE_FILTERS.some((t) => t.key === key)
}

export interface SentenceKnowledge {
  chineseExplanation: string
  englishExplanation: string
  wordAnnotations: string
  grammarAnalysis: string
  cultureNotes: string
  usageScenarios: string
  relatedExamples: string
}

export const SORT_OPTIONS: { key: SortMode; label: string }[] = [
  { key: "latest", label: "最新发布" },
  { key: "most_used", label: "最热门" },
  { key: "name", label: "课程名称" },
]
