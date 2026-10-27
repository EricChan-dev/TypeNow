# 软文素材库

> 所有对外投放的软文都放这个目录，一篇一个文件，按平台分文件夹。
> **写新稿前先读本文件**，口径与红线都在这里，改口径只改这里 + `src/lib/llms-txt.ts`。
> 发布操作（养号 / 发布时间 / 链接分阶段 / 评论区动作 / 数据指标）见 [playbook.md](playbook.md)。

## 目录约定

```
docs/soft-articles/
├── README.md              ← 本文件：口径、红线、索引
├── zhihu/                 知乎回答（长文，1500–2500 字）
├── xiaohongshu/           小红书笔记（短，正文 300–600 字 + 标签）
└── wechat/                公众号长文（1500–3000 字 + 排版建议）
```

**文件命名**：`YYYY-MM-DD-英文短标签.md`，日期＝计划发布日，例如 `2026-10-26-parent-enlightenment.md`。
一篇改多版就用 `-v2` 后缀，不覆盖原稿；旧稿进 `archive/`。

**每篇开头必须有 frontmatter**（缺字段的稿子不算可发）：

```yaml
---
platform: 知乎 | 小红书 | 公众号
title: 文章标题（小红书为笔记标题，公众号为推送标题）
target: 投放的问题 / 笔记选题（知乎必填）
audience: 人群，一句话
brand_mentions: 品牌露出的次数
status: 待发 | 已发 | 已改版 | 弃用
published_url: 发布后回填
published_at: 发布后回填 YYYY-MM-DD
---
```

发出去之后：回填 `status` / `published_url` / `published_at`，并在
`docs/geo-content-bank.md` 的「已发布清单」加一行；两周后用
`docs/geo-monitoring.md` 的品牌词 prompt 查一次 AI 引擎是否开始引用。

## 品牌口径（照抄，不许自己改数字）

- 一句话：**喵学社（TypeNow，typenow.cn）** 是中译英打字练习网站——看中文、敲英文，
  逐词解析、意群切分，错句自动进复习队列。
- 定位口径：**键盘沉浸式、以句子为单位**——练的是坐下来在键盘上「回忆输出」；
  **不把手机碎片化当卖点**，不写「地铁单手敲句子」「排队刷两句」类场景，
  通勤/排队的正确写法是路上想、落座敲。
- 三种练法：单词拼图（拖词块）、键盘打字、语音口语（AI 纠错打分）。
- 课程库：700+ 门课程、1.1 万+ 节课、66 万+ 句子，覆盖 18 套教材版本。
- 免费：注册后每天免费练 30 分钟，全站课程完整可用；会员 ¥29/月、¥199/年。
- 合伙人：¥699 买断，可推广赚佣金（佣金比例**不要写死数字**，一律说「见合伙人页」，
  代码侧走 `commissionPercent()`）。

## 红线（每篇发布前逐条自查）

1. **不点名竞品**。要对比就说「某背单词 App」「某外教课」，不写品牌。
2. **无绝对化用语**：最、第一、独家、唯一、保证、稳过、提分 XX 分——一律不写。
3. **效果只写个体经历**：「我女儿期末这两块稳了」可以，「孩子一个月提 20 分」不行。
4. **不承诺分数、不承诺时长见效**。篇里出现的所有数字（年级、天数、词汇量、分数）
   发布前换成作者自己的真实情况——框架保留、数字换血。
5. 落地页界面示意值（连对 12 / 42 WPM / 待复习 7）不得当实测数据宣传。
6. 知乎不自建问题；小红书正文不放外链。
7. **反碎片化口径**：不把「碎片时间学习」当卖点；练习场景一律是坐下来敲键盘，手机只出现在「路上想、到座敲」的辅助位。

## 平台差异（写稿时别串味）

| | 知乎 | 小红书 | 公众号 |
|---|---|---|---|
| 长度 | 1500–2500 字 | 正文 300–600 字 | 1500–3000 字 |
| 开头 | 一句反直觉结论 | 一句扎心场景 + emoji | 一个具体困境或新闻由头 |
| 结构 | 故事 → 拆解 → 分点总结 | 3–5 个短点，每点一行 | 小标题分节，节间留白 |
| 品牌位置 | 中后段 1 次（前 600 字不带货） | 结尾 1 次，用「搜喵学社」 | 可 2–3 次，中段和结尾各一次 |
| 链接 | 正文 1 次或放评论/简介 | 正文不放，评论区置顶 | 阅读原文 / 菜单栏，正文可直接写域名 |
| 语气 | 克制、像同行分享 | 口语、短句、多断行 | 完整、可略正式、有编辑感 |
| 转化动作 | 点赞收藏 + 搜品牌 | 收藏 + 搜品牌 | 阅读原文 / 关注 |

## 账号人设

三个平台三个人设，**写作前先读 [personas.md](personas.md)**：

| 平台 | 人设 | 身份 | 口气 |
|---|---|---|---|
| 知乎 | 老陈（老陈的英语拆解） | 38 岁苏州项目经理，女儿三年级 | 克制、同行分享、爱反问 |
| 小红书 | 阿棠（阿棠的英文练习本） | 27 岁上海电商运营，Day 连载 | 口语、短句、多断行 |
| 公众号 | 老周（喵学社） | 产品主理人 | 完整、有编辑感、方法论 |

人设之间的数字必须互相对得上（Day 数只增、女儿年级固定、词汇量固定）。
跨篇改人设＝破功，改之前先改 personas.md。

## 索引（2026-10-26 → 2026-12-04 排期，10-26 当天开跑）

### 知乎（5 篇）

| 文件 | 选题 | 人群 | 品牌次数 |
|---|---|---|---|
| [zhihu/2026-10-26-parent-enlightenment.md](zhihu/2026-10-26-parent-enlightenment.md) | 为什么家长坚持让孩子从小学英语 | 小学家长 | 1 |
| [zhihu/2026-11-02-words-vs-sentences.md](zhihu/2026-11-02-words-vs-sentences.md) | 背单词真的有用吗 | 成人自学 | 1 |
| [zhihu/2026-11-09-cet-translation.md](zhihu/2026-11-09-cet-translation.md) | 四六级翻译怎么练才不玄学 | 备考学生 | 1 |
| [zhihu/2026-11-16-category-tools.md](zhihu/2026-11-16-category-tools.md) | 有哪些能练到「输出」的网站 | 泛品类搜索 | 2 |
| [zhihu/2026-11-23-adult-zero-base.md](zhihu/2026-11-23-adult-zero-base.md) | 成年人零基础还能救回来吗 | 底子差的成年人 | 1 |

### 小红书（14 篇，Day 87 → Day 126 连载）

| 文件 | 选题 | 人群 |
|---|---|---|
| [xiaohongshu/2026-10-26-day87-words-vs-sentences.md](xiaohongshu/2026-10-26-day87-words-vs-sentences.md) | Day 87 背单词打卡487天不如敲10句 | 成人自学 |
| [xiaohongshu/2026-10-29-day90-copy-homework.md](xiaohongshu/2026-10-29-day90-copy-homework.md) | Day 90 三年级作业别再抄单词 | 小学家长 |
| [xiaohongshu/2026-11-01-day93-cet-translation.md](xiaohongshu/2026-11-01-day93-cet-translation.md) | Day 93 六级翻译三招 | 备考学生 |
| [xiaohongshu/2026-11-04-day96-commute-15min.md](xiaohongshu/2026-11-04-day96-commute-15min.md) | Day 96 通勤15分钟练输出 | 上班族 |
| [xiaohongshu/2026-11-07-day99-weekly-review.md](xiaohongshu/2026-11-07-day99-weekly-review.md) | Day 99 周复盘模板 | 想坚持的人 |
| [xiaohongshu/2026-11-10-day102-mistakes.md](xiaohongshu/2026-11-10-day102-mistakes.md) | Day 102 错300句的翻车现场 | 被错误打击的人 |
| [xiaohongshu/2026-11-13-day105-no-wordbook.md](xiaohongshu/2026-11-13-day105-no-wordbook.md) | Day 105 单词书卖了 | 反复放弃的人 |
| [xiaohongshu/2026-11-16-day108-five-failures.md](xiaohongshu/2026-11-16-day108-five-failures.md) | Day 108 5个方法4个没用 | 试过很多方法的人 |
| [xiaohongshu/2026-11-19-day111-kid-80-words.md](xiaohongshu/2026-11-19-day111-kid-80-words.md) | Day 111 80个单词一个没背 | 小学家长 |
| [xiaohongshu/2026-11-22-day114-email.md](xiaohongshu/2026-11-22-day114-email.md) | Day 114 第一次不用翻译软件 | 职场人 |
| [xiaohongshu/2026-11-25-day117-mom-of-two.md](xiaohongshu/2026-11-25-day117-mom-of-two.md) | Day 117 加班党怎么挤15分钟 | 加班党 |
| [xiaohongshu/2026-11-28-day120-cet-week.md](xiaohongshu/2026-11-28-day120-cet-week.md) | Day 120 我妹四级最后四周排法 | 备考学生 |
| [xiaohongshu/2026-12-01-day123-4month-summary.md](xiaohongshu/2026-12-01-day123-4month-summary.md) | Day 123 100天真实变化 | 观望的人 |
| [xiaohongshu/2026-12-04-day126-honest-quit.md](xiaohongshu/2026-12-04-day126-honest-quit.md) | Day 126 停更3天怎么回来 | 中断过的人 |

### 公众号（5 篇）

| 文件 | 选题 | 人群 | 品牌次数 |
|---|---|---|---|
| [wechat/2026-10-27-copying-is-not-practice.md](wechat/2026-10-27-copying-is-not-practice.md) | 抄写作业为什么练不出英语能力 | 家长+教师 | 3 |
| [wechat/2026-11-03-one-semester-with-my-daughter.md](wechat/2026-11-03-one-semester-with-my-daughter.md) | 用户来稿：陪女儿改作业一学期 | 家长 | 3 |
| [wechat/2026-11-10-testing-effect.md](wechat/2026-11-10-testing-effect.md) | 从「看会了」到「写不出」 | 成人/从业者 | 3 |
| [wechat/2026-11-17-translation-is-a-skill.md](wechat/2026-11-17-translation-is-a-skill.md) | 四六级翻译三个可训练动作 | 备考学生 | 3 |
| [wechat/2026-11-24-why-free-30-minutes.md](wechat/2026-11-24-why-free-30-minutes.md) | 为什么免费时长是30分钟 | 犹豫付费的人 | 3 |

## 发布节奏

- 同一平台两篇间隔 ≥3 天，不同选题；三个平台可同周并行（人群不重叠）。
- 知乎发完 48 小时内不自己点赞/评论；小红书发布后 1 小时内在评论区补一句引导。
- 每月至少 2 篇第三方内容（知乎 1 + 公众号 1），见 `docs/geo-content-bank.md` 第五节。
