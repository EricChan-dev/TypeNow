import "server-only"
import { unstable_cache } from "next/cache"
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { courses } from "@/lib/db/schema"
import { courseGradient, getTheme } from "@/lib/course-cover"
import type {
  AudienceTrackId,
  PopularCourseCard,
} from "@/lib/landing-popular-courses-meta"

export type { AudienceTrackId, PopularCourseCard }

/**
 * 生产库实测已上架热门课程兜底快照（含真实 OSS 版本化封面 URL + 课程级渐变底色）。
 * 当构建环境未连数据库或冷启动时直接使用，保证首屏 100% 稳定可渲染。
 */
export const FALLBACK_POPULAR_COURSES: Record<AudienceTrackId, readonly PopularCourseCard[]> = {
  school: [
    {
      id: "a15eb9f7-0cdb-4eda-bd9c-9463c3c69fc1",
      title: "【人教版 PEP】五年级下册 · 课本同步",
      tag: "小学同步 · 课文精练",
      meta: "逐单元同步句型 · 支持听写与拼图",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/a15eb9f7-0cdb-4eda-bd9c-9463c3c69fc1.4a13006b.webp",
      fallbackGradient: courseGradient("a15eb9f7-0cdb-4eda-bd9c-9463c3c69fc1", getTheme("school_sync")),
    },
    {
      id: "fb6b8e3c-9834-45bf-9af1-8bcc01d195ca",
      title: "【外研版】七年级下册 · 课本同步",
      tag: "初中同步 · 重点句型",
      meta: "配套课堂进度 · 错句自动加入复习",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/fb6b8e3c-9834-45bf-9af1-8bcc01d195ca.cf93c042.webp",
      fallbackGradient: courseGradient("fb6b8e3c-9834-45bf-9af1-8bcc01d195ca", getTheme("school_sync")),
    },
    {
      id: "e8f37bca-6256-4a1c-99c6-a4ef6ff9fa8c",
      title: "【沪教版】八年级上册 · 课本同步",
      tag: "初中同步 · 听说读写",
      meta: "单元核心课文 · 四种练法自由切换",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/e8f37bca-6256-4a1c-99c6-a4ef6ff9fa8c.b6b33d6a.webp",
      fallbackGradient: courseGradient("e8f37bca-6256-4a1c-99c6-a4ef6ff9fa8c", getTheme("school_sync")),
    },
    {
      id: "00c3c712-5119-4bc0-b4d9-155622dfbb8b",
      title: "【人教新版】高中必修一 · 同步词汇与例句",
      tag: "高中同步 · 必修核心",
      meta: "新课标核心词句 · 夯实高中写作基础",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/00c3c712-5119-4bc0-b4d9-155622dfbb8b.67846ac2.webp",
      fallbackGradient: courseGradient("00c3c712-5119-4bc0-b4d9-155622dfbb8b", getTheme("school_sync")),
    },
  ],
  daily: [
    {
      id: "0b39520c-977a-4d1c-89ff-9a8905cd9c78",
      title: "新概念英语第 2 册美音【原版音频】",
      tag: "经典教材 · 语感进阶",
      meta: "96 篇经典短文逐句听写与精讲",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/0b39520c-977a-4d1c-89ff-9a8905cd9c78.b9b865f2.webp",
      fallbackGradient: courseGradient("0b39520c-977a-4d1c-89ff-9a8905cd9c78", getTheme("practical")),
    },
    {
      id: "13fd5535-7b55-4e07-8d5d-1e1c3c70c509",
      title: "从 850 个高频词开始说地道英语",
      tag: "零基础友好 · 日常口语",
      meta: "短句起步 · 每天 15 分钟敢开口",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/13fd5535-7b55-4e07-8d5d-1e1c3c70c509.4fa2d4ff.webp",
      fallbackGradient: courseGradient("13fd5535-7b55-4e07-8d5d-1e1c3c70c509", getTheme("practical")),
    },
    {
      id: "082176ba-d3fd-40b9-93c6-f46ee3b15bbf",
      title: "Little Fox Level 02 分级动画原声",
      tag: "趣味动画 · 听力磨耳朵",
      meta: "看趣味故事学鲜活口语表达",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/082176ba-d3fd-40b9-93c6-f46ee3b15bbf.ec621f07.webp",
      fallbackGradient: courseGradient("082176ba-d3fd-40b9-93c6-f46ee3b15bbf", getTheme("graded_reading")),
    },
    {
      id: "1a1abb3f-d74e-49b7-9f6f-22a7a3db8db9",
      title: "2000 句美剧高频日常口语实战",
      tag: "生活场景 · 美音跟读",
      meta: "高频生活对白 · 听写跟读双管齐下",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/1a1abb3f-d74e-49b7-9f6f-22a7a3db8db9.719d1ba6.webp",
      fallbackGradient: courseGradient("1a1abb3f-d74e-49b7-9f6f-22a7a3db8db9", getTheme("practical")),
    },
  ],
  exam: [
    {
      id: "1d89bd33-1f02-4268-9253-1da6ce5d06eb",
      title: "TED 科普精听 · 初高中核心词汇实战",
      tag: "中高考进阶 · 听说提分",
      meta: "真实语境记忆高频考点词与句式",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/1d89bd33-1f02-4268-9253-1da6ce5d06eb.96003a28.webp",
      fallbackGradient: courseGradient("1d89bd33-1f02-4268-9253-1da6ce5d06eb", getTheme("exam_prep")),
    },
    {
      id: "03281fde-87e3-4703-a6b1-78cacde6f8cd",
      title: "100 句中译英核心翻译基本功训练",
      tag: "四六级 / 写作翻译",
      meta: "专治中式英语 · 句法成分逐词拆解",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/03281fde-87e3-4703-a6b1-78cacde6f8cd.74a0cf42.webp",
      fallbackGradient: courseGradient("03281fde-87e3-4703-a6b1-78cacde6f8cd", getTheme("exam_prep")),
    },
    {
      id: "08d9321a-4456-42fe-a504-a04739ce9bfc",
      title: "谓语动词与非谓语动词 · 长难句突破",
      tag: "高考 / 四六级 / 考研",
      meta: "攻克阅读与写作最核心语法骨架",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/08d9321a-4456-42fe-a504-a04739ce9bfc.64bc48a4.webp",
      fallbackGradient: courseGradient("08d9321a-4456-42fe-a504-a04739ce9bfc", getTheme("exam_prep")),
    },
    {
      id: "0c77684a-b7d2-46cb-b12c-6682f4814833",
      title: "TED 演讲高分词汇与学术地道表达",
      tag: "考研 / 雅思托福实战",
      meta: "高阶听说读写地道同义替换句库",
      coverUrl: "https://cdn.miaoxueshe.cn/courses/0c77684a-b7d2-46cb-b12c-6682f4814833.4281197f.webp",
      fallbackGradient: courseGradient("0c77684a-b7d2-46cb-b12c-6682f4814833", getTheme("exam_prep")),
    },
  ],
}

async function queryPopularByCategories(
  categories: string[],
  tagLabel: string,
  fallback: readonly PopularCourseCard[],
): Promise<readonly PopularCourseCard[]> {
  if (!db) return fallback
  try {
    const rows = await db
      .select({
        id: courses.id,
        title: courses.title,
        coverUrl: courses.coverUrl,
        categoryKey: courses.categoryKey,
        learnerCount: courses.learnerCount,
      })
      .from(courses)
      .where(
        and(
          eq(courses.isPublished, 1),
          isNull(courses.deletedAt),
          eq(courses.source, "official"),
          isNotNull(courses.coverUrl),
          inArray(courses.categoryKey, categories),
        ),
      )
      .orderBy(desc(courses.learnerCount), desc(courses.usageCount))
      .limit(12)

    const valid = rows.filter((r) => r.coverUrl && r.coverUrl.trim().length > 0).slice(0, 4)
    if (valid.length < 4) return fallback

    return valid.map((r) => ({
      id: r.id,
      title: r.title.replace(/【2026版(课本同步|单词)】/g, "").trim() || r.title,
      tag: tagLabel,
      meta: r.learnerCount > 0 ? `${r.learnerCount}+ 人正在练 · 点击登录开练` : "支持听写 · 拼图 · 跟读",
      coverUrl: r.coverUrl!.trim(),
      fallbackGradient: courseGradient(r.id, getTheme(r.categoryKey)),
    }))
  } catch {
    return fallback
  }
}

export const getLandingPopularCourses = unstable_cache(
  async (): Promise<Record<AudienceTrackId, readonly PopularCourseCard[]>> => {
    const [school, daily, exam] = await Promise.all([
      queryPopularByCategories(["school_sync"], "中小学课本同步", FALLBACK_POPULAR_COURSES.school),
      queryPopularByCategories(
        ["practical", "graded_reading"],
        "口语与分级原声",
        FALLBACK_POPULAR_COURSES.daily,
      ),
      queryPopularByCategories(["exam_prep"], "考试提分实战", FALLBACK_POPULAR_COURSES.exam),
    ])
    return { school, daily, exam }
  },
  ["landing-popular-courses-v1"],
  { revalidate: 3600 },
)
