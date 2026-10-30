"use client"

/**
 * 音标前置说明 —— 进练习之前必须让家长看懂的四件事：
 *   1. 音标是什么、为什么排在最前面；
 *   2. 市面上有 44 / 48 / 美式三套数法，本页用的是哪一套（不写清楚，家长会拿自己那套来对数）；
 *   3. 这个页面五种模式各自解决什么问题；
 *   4. 家长自己读不准怎么办 —— 这是最大的劝退点，必须正面回答。
 *
 * 内容取舍：不写语音学史、不写音系学理论。家长要的是「我现在该做什么」。
 *
 * 样式：2026-11 起整页换成 `.ph-*` 手写样式表（`src/app/home/phonetics/phonetics.css`），
 * 与站内其它页同一套容器宽度/字号/主色。这里不再用 Tailwind 工具类 —— 原来那套
 * text-[11px] + sky-400 跟「我的课程」「课程广场」并排放着像两个产品。
 */
import { ArrowRight, BookOpen, Ear, Mic, Sparkles, TriangleAlert } from "lucide-react"

const CHAIN = [
  { step: "音标", desc: "看见符号能读出来" },
  { step: "单词课", desc: "读得出就记得住" },
  { step: "连词成句", desc: "记得住才连得起来" },
  { step: "打字默写", desc: "连得起来才写得对" },
]

const MODES = [
  { name: "速览", desc: "48 个音标一屏看完，点一下听发音。先建立整体印象。" },
  { name: "图标", desc: "每个音标配一张图和一个例词，用画面记音，比记符号快。" },
  { name: "分类", desc: "按发音部位和方式排成表，看清哪些音是一对（p/b、t/d、s/z）。" },
  { name: "单词", desc: "每个音标的高频例词表，直接照着读，读完就知道这个音长什么样。" },
  { name: "口型", desc: "侧视剖面图：张口多大、舌头在哪、声带振不振、气从哪出。" },
]

const MYTHS = [
  {
    wrong: "用中文谐音记，「thank」记成「三克」",
    right: "谐音只能当天记，第二天就串味。谐音当拐杖可以，上手后必须扔掉。",
  },
  {
    wrong: "只看视频不动嘴",
    right: "口型是肌肉记忆。看十遍不如对着镜子做三遍。",
  },
  {
    wrong: "一次把 48 个全学完",
    right: "一天 6–8 个，六天学完，第七天测评。贪多必然全部混淆。",
  },
  {
    wrong: "先背单词再补音标",
    right: "顺序反了。不会读的单词只能死记字母顺序，遗忘率极高。",
  },
  {
    wrong: "英音美音混着学",
    right: "同一份材料只用一套。混着学，孩子会把两套的例外都学到。",
  },
]

const DAYS = [
  ["第 1 天", "前元音 + 中元音（6 个）"],
  ["第 2 天", "后元音（6 个）"],
  ["第 3 天", "八个双元音"],
  ["第 4 天", "爆破音 + 摩擦音（14 个）"],
  ["第 5 天", "破擦音 + 鼻音 + 舌侧音（11 个）"],
  ["第 6 天", "半元音（3 个）"],
]

export function PhoneticsIntro({ onStart }: { onStart: () => void }) {
  return (
    <div className="ph-intro">
      <section className="ph-card">
        <h2>
          <Sparkles />
          音标是英语的「拼音」
        </h2>
        <p>
          中文有拼音，看见拼音就能读出不认识的字；英语没有拼音，但有音标。学会 48
          个音标，任何一个生词，只要词典里标了音标，孩子就能自己读出来 ——
          不需要家长在旁边教，也不需要等老师。
        </p>
        <p>
          这就是为什么音标必须排在单词和默写的前面：
          <strong>不会读的词，只能死记字母顺序，忘得最快。</strong>
        </p>
      </section>

      <section className="ph-card">
        <h2>
          <BookOpen />
          本站的四步链条
        </h2>
        <div className="ph-chain">
          {CHAIN.map((c, i) => (
            <div key={c.step}>
              <b>{c.step}</b>
              <span>{c.desc}</span>
              {i < CHAIN.length - 1 && <i aria-hidden>→</i>}
            </div>
          ))}
        </div>
        <p>
          单词课、连词成句、打字默写都已经上线，只有最上游的音标是空的。补上它，链条才闭合。
        </p>
      </section>

      <section className="ph-card is-accent">
        <h2>先把「用哪一套」说清楚</h2>
        <p>英语音标在世界上有好几套数法，家长最容易在这一点上被绕晕：</p>
        <ul>
          <li>
            <strong>英式 44 音标</strong>
            ：不含 tr / dr / ts / dz 这四个，多见于原版教材和英式词典。
          </li>
          <li>
            <strong>国内教材 48 音标</strong>
            ：20 元音 + 28 辅音，把人教版、外研版课本里那四对破擦音单独列出来。
            <strong className="ph-accent">本站用的就是这一套</strong>，和孩子的课本对得上。
          </li>
          <li>
            <strong>美式带儿化</strong>
            ：在元音后标 r（bird → /bɝːd/），美剧和美语词典里常见，和国内课本对不上。
          </li>
        </ul>
        <p>
          所以孩子课本上是 48 个，词典 App 上可能是 44 个，两个都对 —— 只是数的不是同一件事。
        </p>
      </section>

      <section className="ph-card">
        <h2>
          <Ear />
          五种看法，各解决一个问题
        </h2>
        <ul className="ph-modes">
          {MODES.map((m) => (
            <li key={m.name}>
              <span className="ph-tag">{m.name}</span>
              <span>{m.desc}</span>
            </li>
          ))}
        </ul>
        <p>
          点任意一个音标进详情页，上面这些内容会在同一页里全部出现：口型、字母组合、例词、
          最容易读错的地方、最小对立对，以及一段专门讲「这个音为什么难」的话。
        </p>
      </section>

      <section className="ph-card">
        <h2>
          <Mic />
          家长自己读不准，怎么办
        </h2>
        <p>这是最多人卡住的地方，直接说结论：</p>
        <ul>
          <li>
            <strong>你不需要读得准</strong>。你需要做的是放音、看着孩子做口型、按结束键。
            发音对不对，交给系统的听力题和跟读评分去判断。
          </li>
          <li>
            <strong>陪着做，比教得对重要</strong>。孩子坚持不下去，几乎都不是因为难，
            而是因为一个人练没人管。
          </li>
          <li>
            <strong>你自己跟着练，收益是双份的</strong>。一天 15 分钟，
            六天下来你的口型也会变，孩子看在眼里。
          </li>
        </ul>
      </section>

      <section className="ph-card">
        <h2>
          <TriangleAlert />
          五个最常见的走弯路方式
        </h2>
        <div className="ph-myth">
          {MYTHS.map((m) => (
            <div key={m.wrong}>
              <p className="is-wrong">✕ {m.wrong}</p>
              <p className="is-right">✓ {m.right}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="ph-card">
        <h2>六天学完，第七天测评</h2>
        <p>
          按「从好学的到难学的」排：先元音（口型差别看得见），再爆破音和摩擦音（有中文参照），
          最后半元音（只出现一瞬间，最难）。每天 6–8 个，15–20 分钟。
        </p>
        <div className="ph-days">
          {DAYS.map(([day, what]) => (
            <div key={day}>
              <b>{day}</b>
              <span>{what}</span>
            </div>
          ))}
        </div>
      </section>

      <button type="button" onClick={onStart} className="ph-cta">
        看懂了，开始学
        <ArrowRight />
      </button>
    </div>
  )
}
