import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import {
  courses,
  lessons,
  sentences,
  users,
  pronunciationScores,
  sentenceTimelines,
} from "@/lib/db/schema"
import { and, eq, asc, getTableColumns, type SQL } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { checkAndExpirePro } from "@/lib/subscription"
import { typeableAnswerSql, usableSentenceSql } from "@/lib/sentence-quality"
import { alignWordsWithEnglish } from "@/lib/word-align"
import { loadFreeTimeState } from "@/lib/free-time-server"
import { practiceOrderSeed, shuffledBySeed } from "@/lib/shuffle"

export async function GET(request: Request) {
  try {
    const session = await getSession()
    if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const lessonId = searchParams.get("lessonId")
    if (!lessonId) return NextResponse.json({ error: "缺少 lessonId 参数" }, { status: 400 })
    // 顺序模式（opt-in）：`order=sequence` 跳过下方的课时内混排。
    // 视频跟练的数据单位是句子，而句子的顺序**就是时间轴**——打乱等于让
    // 播放器播第 3 句时练习区显示第 41 句。文本课默认行为不变（仍是混排）。
    const sequential = searchParams.get("order") === "sequence"
    if (!db) return NextResponse.json({ sentences: [] })

    // 会员校验：句子正文就是付费内容本身。此前这里只校验登录，页面层
    // (home/learn/[courseId]/page.tsx) 的跳转是唯一防线，任何免费账号直接 curl
    // 这个接口就能把整库句子拖走，而且这里也不该区分「课时是否存在」。
    // 2026-10 会员调整：免费档不再做「每课前 N 句」的内容截断，改为**每天 30 分钟**
    // 的时间额度（口径见 lib/free-time）。因此这里对非会员下发**全量**句子，
    // 免费限制挪到时间维度：额度内正常下发，额度用完（见下方 exhausted 分支）当天
    // 停止练习，次日 0 点重置。「整库拖走」防线依旧成立 —— 接口仍要求登录。
    const revoked = await checkAndExpirePro(session.userId)
    const [viewer] = await db
      .select({ isPro: users.isPro, trialClaimedAt: users.trialClaimedAt })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1)
    const isPro = revoked ? false : !!viewer?.isPro
    // 还能领体验会员吗？非会员且从未领过。前端据此在时长付费墙上决定主按钮是
    // 「免费领取体验会员」还是「开通会员」——省掉一次 /api/auth/me 往返。
    const trialAvailable = !isPro && viewer?.trialClaimedAt == null

    // 免费时长（会员为 null = 不限）。先用当前用量做闸门，再决定要不要查句子。
    const freeTime = await loadFreeTimeState(session.userId, isPro)
    if (freeTime?.exhausted) {
      // 额度用完：明确 403 + 独立 code，前端据此弹「今日免费时长已用完」付费墙，
      // 而不是把空列表当成「本课暂无可练习内容」。
      return NextResponse.json(
        { error: "今日免费练习时长已用完，开通会员不限时长", code: "free_time_exhausted", freeTime, trialAvailable },
        { status: 403 },
      )
    }

    // 只返回已发布课程下的句子，避免未发布内容泄露
    const [lesson] = await db
      .select({ id: lessons.id })
      .from(lessons)
      .innerJoin(courses, eq(lessons.courseId, courses.id))
      // 已软删除的课程/课时不再下发内容（见 lib/soft-delete）
      .where(and(eq(lessons.id, lessonId), eq(courses.isPublished, 1), aliveCourse, aliveLesson))
      .limit(1)
    if (!lesson) return NextResponse.json({ error: "课时不存在或未发布" }, { status: 404 })

    // 不可用的句子不进练习（线上题干脏 1,674 条 + 答案脏 160 条）：
    //   题干脏 —— chinese 无中文 / 与答案雷同，用户看到的提示就是答案本身；
    //   答案脏 —— english 是空串或只有标点，练习页渲染不出任何输入格，是个死画面。
    // （闭包里必须用下面这个已收窄的非空别名，直接用 db 会丢掉 null 检查。）
    const database = db
    // 跟读分随句子一起下发（LEFT JOIN，且**只 JOIN 当前用户自己的**记录）：
    //   · LEFT 而不是 INNER —— 绝大多数句子没有跟读分，INNER 会把它们滤掉
    //   · JOIN 条件必须带 userId，否则会取到别人的分
    // 省掉「每句再请求一次」的 N 次往返。
    const forLesson = (where: SQL<unknown>) =>
      database
        .select({
          ...getTableColumns(sentences),
          // 视频课的句级时间轴来自旁表（不是 sentences 的列，原因见 schema 里
          // sentenceTimelines 的注释）。文本课 LEFT JOIN 不到 → 两个字段是 null。
          startMs: sentenceTimelines.startMs,
          endMs: sentenceTimelines.endMs,
          pronunciationScore: pronunciationScores.score,
          pronunciationAccuracy: pronunciationScores.accuracy,
          pronunciationFluency: pronunciationScores.fluency,
          pronunciationIntegrity: pronunciationScores.integrity,
          pronunciationSpeed: pronunciationScores.speed,
          pronunciationWords: pronunciationScores.words,
          pronunciationComment: pronunciationScores.comment,
          pronunciationUpdatedAt: pronunciationScores.updatedAt,
        })
        .from(sentences)
        .leftJoin(
          pronunciationScores,
          and(
            eq(pronunciationScores.sentenceId, sentences.id),
            eq(pronunciationScores.userId, session.userId),
          ),
        )
        .leftJoin(sentenceTimelines, eq(sentenceTimelines.sentenceId, sentences.id))
        .where(and(eq(sentences.lessonId, lessonId), aliveSentence, where))
        .orderBy(asc(sentences.sortOrder))

    let data = await forLesson(usableSentenceSql(sentences.chinese, sentences.english))

    // 兜底：整节课的题干都「不可用」时，只放宽题干这一条，看能不能凑出一节课来。
    // 线上确实存在这种课时，且它是**正常内容**，只是不符合「中文题干」这个假设：
    //   26字母绘本版（幼儿启蒙英语）—— a/a b/b … z/z，字母本身就是题干（答案可敲）。
    // 这种课时的 `a`/`a` 与用户抱怨的 `I`/`I` 在数据上无法区分（都是单字符且相等），
    // 所以只能按「整节课」兜底，而不是放宽行级判定。
    // 注意：答案是空的那一条**不**放宽 —— 那种句子本来就没法练，放出来只会让用户
    // 卡在一个没有任何输入格的句子上。宁可返回空，由前端给出「本课暂无可练习内容」。
    if (data.length === 0) {
      data = await forLesson(typeableAnswerSql(sentences.english))
    }

    // 课时内混排：题序不再等于课本顺序。对着课本背「下一句是什么」是无效记忆，
    // 重练同一课也该换换顺序。三个刻意的设计决定（机制见 lib/shuffle.ts）：
    //   · 种子固定为 user×lesson —— current_index 是「下一句的下标」，题目顺序
    //     必须跨请求稳定，恢复下标才不会指到另一句；practice_sessions 的行按
    //     (user, lesson, mode) upsert 复用，重练不换行 id，没有可靠的会话熵源。
    //   · 洗牌后全序列对会员与非会员一致（免费限制在时间维度，不动内容），
    //     升级会员前后题目顺序不变，已练位置依旧有效。
    //   · 只动这一个练习队列接口 —— 查单词/洞察等其他读句子的路径不受影响。
    // 唯一的例外是 `order=sequence`（视频跟练）：它的题序必须是时间轴顺序，
    // 混排会让画面与练习区指向不同的句子，见上方 sequential 的注释。
    if (!sequential) {
      data = shuffledBySeed(data, practiceOrderSeed(session.userId, lessonId))
    }

    // words 一律以 english 的分词为骨架重建：库里导入的 words 普遍缺标点，
    // 直接下发会让练习页那行的标点与翻译对不上（线上 40% 的句子如此）。
    const normalized = data.map((s) => {
      const {
        pronunciationScore,
        pronunciationAccuracy,
        pronunciationFluency,
        pronunciationIntegrity,
        pronunciationSpeed,
        pronunciationWords,
        pronunciationComment,
        pronunciationUpdatedAt,
        ...rest
      } = s
      return {
        ...rest,
        words: alignWordsWithEnglish(s.english, s.words),
        // ⚠️ 没有跟读分时**字段完全不出现**（而不是 null / 0）。
        // 界面只要写 `if (s.pronunciation)` 就行，不会有人误把 0 当成"读了得 0 分"。
        ...(pronunciationScore != null
          ? {
              pronunciation: {
                score: pronunciationScore,
                // ⚠️ 三维度**保留 null**，不要 `?? 0`：库里的 NULL 意思是
                // "有道没给这个维度"，兜底成 0 会把"没数据"显示成"得了 0 分"，
                // 还会骗过「该维度 < 75 就出短板建议」的评语规则。
                accuracy: pronunciationAccuracy,
                fluency: pronunciationFluency,
                integrity: pronunciationIntegrity,
                speed: pronunciationSpeed === null ? null : Number(pronunciationSpeed),
                // 这里**不要**再 cast 成字面量形状：列的 $type<EvaluateWordScore[]>() 已经
                // 给出同一种类型，重复写一遍只会让这一行赢过 schema 的类型推导 —— 日后
                // EvaluateWordScore 改了，本该报错的地方会被这里静默吞掉。
                words: pronunciationWords ?? [],
                comment: pronunciationComment ?? null,
                updatedAt: (pronunciationUpdatedAt as Date).toISOString(),
              },
            }
          : {}),
      }
    })

    // freeTime 随句子一起下发：练习页不用再等一次 /api/free-time 往返就能
    // 显示今日剩余时长、启动心跳。显示值与闸门值同源（同一个 freeTimeInfo），
    // 不会出现「界面显示还剩 5 分钟但下一课就被拦」的口径漂移。
    return NextResponse.json({ sentences: normalized, freeTime, trialAvailable })
  } catch (e) {
    console.error("[courses/sentences]", e)
    return NextResponse.json({ error: "加载句子失败" }, { status: 500 })
  }
}
