# Typlingo（www.typlingo.com）站点与接口分析

> 分析时间：2026-11-12 14:10 前后（UTC+8）
> 分析方式：直接 HTTP 抓取前端产物 + 用账号 6998 的 `tl_token` 调用只读接口
> 结论先说：**HTML 只能拿到一个空壳，接口全部可拿**（176 条路由、真实业务数据全都能返回）

---

## 1. 能拿到什么 / 拿不到什么

| 项目 | 结果 |
|---|---|
| HTML 源码 | ✅ 拿到，但**所有路由返回同一个 2,644 字节的空壳**（`<div id="app"></div>` + 一个 373KB 的 JS） |
| 前端完整代码 | ✅ 拿到，`/assets/*.js` 共 68 个按路由拆包的 chunk，约 2.4MB（未混淆变量名，可直接读业务逻辑） |
| 接口路径清单 | ✅ 176 条（去重后），其中后台 `/api/admin/*` 约 105 条 |
| 登录态接口数据 | ✅ 用 `Bearer <tl_token>` 全部 200，含用户资料、课程库、句子内容、课时结构、会员状态 |
| 服务端源码 | ❌ 拿不到（后端在 nginx 后面，只暴露 `/api/*`） |
| 数据库 | ❌ 拿不到；但 `/api/courses` 一条响应里就带出了 151 门课、101,469 句的元数据 |

nginx 响应头：`server: nginx/1.24.0`，`etag` 用的是静态文件哈希；`/` 与 `/practice` 的
`last-modified` 都是同一个时间戳，说明是同一份 `index.html` 直出。

---

## 2. 技术栈

- **前端**：Vite + **Vue 3**（`ref`/`computed`/`onMounted` 全被压缩成 `re`/`te`/`on`），
  `vue-router`（36 条路由），`axios`（实例 `baseURL` 为空，走同源 `/api/*`）。
- **渲染模式**：纯客户端 SPA，**没有 SSR/预渲染**。`/typing-practice`、`/word-typing`
  这些 SEO 页抓下来与首页字节级完全相同（`cmp` 一致），连 `<title>` 都要等 JS 执行后才改。
- **样式**：单个 `index-CX4fg5WZ.css`，Tailwind 风格类名（`text-xs practice-muted`）。
- **PWA**：有 `manifest.webmanifest`，`$(display-mode)` 检测后把标题清空——为安装到桌面的场景做了处理。
- **静态资源域**：`audio.typlingo.com`（课程封面 webp、句子男女声 mp3、句子插图 webp）。
  即音频**全部预生成**并按 `male-<hash>.mp3` / `female-<hash>.mp3` 落盘，不是实时 TTS。

---

## 3. 登录态与鉴权

```js
localStorage: tl_token  // 也读到 tl_admin_token（后台用）
请求头: Authorization: Bearer <tl_token>
401 处理: axios 响应拦截器 → POST /api/auth/refresh，失败则清 tl_token 跳 /login
```

JWT 是 HS256，**payload 只有两个字段**：

```json
{"sub":"6998","exp":1795065092}
```

- 无 `iat`、无 `role`、无 `plan` —— 权限/会员状态一律由服务端查库，前端只做展示。
- `exp` = 2026-11-19 13:11:32，即**签发后 7 天过期**，靠 refresh 续期。
- 前端路由守卫：`meta.requiresAuth && !token → /login?redirect=...`；
  另有 `?admin_preview=1` + `localStorage.tl_admin_token` 的后台预览旁路（服务端是否二次校验未知）。

---

## 4. 账号 6998 的实际数据（只读接口实测）

```json
// GET /api/user/me
{"id":6998,"phone":"16634482010","email":"16634482010","total_words":0,"total_correct":0,
 "streak_days":1,"last_practice_date":"2026-11-12","created_at":"2026-11-12 13:02:22",
 "last_login_at":"2026-11-12 13:11:33","last_login_ip":"119.253.45.138","has_password":true,
 "membership":{"plan":"free","plan_label":"免费版","daily_limit_sec":1800,
   "today_used_sec":17.3,"today_remaining_sec":1782.7,
   "speech_eval_daily_limit":10,"speech_eval_used_today":0,"referral_code":null}}
```

值得注意的三点：

1. `last_login_ip` 直接回给前端 —— 属于不必要的隐私暴露。
2. `total_words` 与实际练习记录不一致：`/api/history` 里今天有 4 次练习、
   其中一次 `total_count:50`，`/api/statistics/overview` 里 `total_words:3`，
   但 `/api/user/me` 仍是 `total_words:0` —— 用户表上的累计字段没有随练习回写（或只在特定条件回写）。
3. 每条练习历史都带 `wordbook: "course_12_lesson_99"`、`mode: "finger"|"audio"`，
   即练习记录以「课程_课_id」+ 模式为维度落库。

---

## 5. 数据模型（从接口响应反推）

```
courses (151 门 / 101,469 句)
  ├ id, title, description, cover_color, cover_url, category, course_type, level
  ├ textbook_stage / textbook_edition / textbook_grade   ← 教材同步课的三级筛选
  ├ lesson_count, sentence_count, learner_count, tags[], is_free, is_premium, is_hot, is_new
  └ in_library   ← 当前用户是否已加入（列表接口按 token 个人化）

lessons
  ├ id, title, subtitle, sentence_count, total_sentence_count, sort_order, locked, is_trial
  ├ core_vocab[]    "hello (interjection)：你好"
  ├ core_phrases[]  "Nice to meet you.：很高兴认识你。"
  ├ grammar_points  "{'grammar': 'be动词的现在时', 'usage_scenario': '...'}；..."  ← 字符串，非结构化
  ├ sentence_complexity: "简单"
  └ video_url / poster_url / start_ms / end_ms   ← 视频课用同一张表挂时间轴

sentences
  ├ id, english, chinese, name_words[]
  ├ audio_male_url, audio_female_url, image_url
  ├ start_ms / end_ms
  ├ analysis           ← spaCy 依存句法
  └ teaching_analysis  ← LLM 生成的教学切分
```

### 5.1 `analysis`（spaCy 产出，确定性）

```json
{"parser":"spacy/en_core_web_sm",
 "tokens":[{"idx":0,"text":"Hello","lemma":"hello","role":"核心词",
            "phonetic":"/hɛˈloʊ/","meaning":"","is_target":false,
            "spacy_dep":"ROOT","spacy_pos":"INTJ",
            "role_class":"bg-blue-50 text-blue-700 border-blue-200"}],
 "grammar_tags":["一般现在时","口语表达"]}
```

`role_class` 直接把 Tailwind 类名写进数据 —— 前端零映射，但颜色语义被数据层绑死。

### 5.2 `teaching_analysis`（LLM 产出，版本化）

```json
{"schema_version":1,"prompt_version":"teaching-analysis-v6",
 "source_hash":"bf2113be…","strategy":"full_only","review_status":"generated",
 "tokens":[{"index":0,"text":"Hello","pos":"感叹词","meaning":"你好","phonetic":"/hɛˈloʊ/"}],
 "sense_groups":[{"start":0,"end":1,"text":"Hello.","meaning":"你好",
                  "role":"独立成分","explanation":"问候语，独立使用"}],
 "practice_segments":[],"generated_at":"2026-08-12T16:40:34"}
```

这套设计比 TypeNow 现在的 `sentence_structure` 多出三个可直接借鉴的字段：
`prompt_version` + `source_hash`（可判断缓存是否过期）、`strategy`（生成策略）、
`review_status`（人工复核状态）。后台还配了 `name-review/scan`、`name-review/save` 专门扫译文问题。

---

## 6. 练习页（`/practice`）机制

这是该站最核心的页面，128KB 的 `PracticeView-4lzLml1f.js` 全部在讲它。

### 6.1 四种模式

`mode` 取值：`audio`（听音拼写）、`finger`（看义拼写）、`puzzle`（拼图）、`speaking`（跟读），
另有一个正交的 `segment`（分段练习）开关，对应句子里的 `practice_segments`。

### 6.2 会话生命周期（接口）

| 步骤 | 接口 | 关键字段 |
|---|---|---|
| 开课 | `POST /api/practice/start-course` | `course_id, lesson_id, course_title, lesson_title, admin_preview` |
| 续跑 | `PUT /api/practice/checkpoint` | `word_ids? / item_ids, results[], current_index, current_draft, mode, course_title, lesson_title`；`keepalive:true` 供 `beforeunload` 兜底 |
| 分页取题 | `GET /api/practice/sessions/{id}/items?start&limit` | 按 `{start,limit}` 懒加载 + 本地缓存 `itemsByIndex` |
| 单题提交 | `POST /api/practice/submit` | `session_id, word_id, user_input, is_correct, time_spent_ms, entry_type` |
| 结束 | `POST /api/practice/end` | `session_id, total_correct, total_count, details`（**JSON 字符串**，不是数组） |

细节：`/api/practice/submit` 返回体里带 `review.{status}`，说明提交会**同步推进间隔重复队列**；
`/api/review/start`、`/api/review/batch` 是另一条复习入口。

### 6.3 前端自己算对错

`WordPracticeView` 里是纯前端比对（`Mt(t,e)` 比较用户输入与目标词）+ 错误重试计数
（`wrongRetryCount`，如「答错了，请再拼对 N 次」），拼错也是先本地判负再 `submit`。
`is_correct` 由客户端上报 —— 服务端不做二次校验（至少接口层面看不出来）。

### 6.4 客户端偏好（全在 localStorage，无服务端同步）

`typlingo_practice_settings` 一个 JSON 装下 30+ 项：

- 主题/字号/字体：`theme, fontFamily, fontSize, chineseFontSize, compactLayout, inputStyle(underline), correctDisplayMode(concise)`
- 语音：`voiceType(male), speechRate, autoPlayAudioEnabled, showBlankPhonetic`
- 音效**逐事件可配**：`keyboardSound(sound1) / successSound(bingo) / errorSound(ripple) / recordStartSound(0.35) / questionSound(next)`，每个都有 `Enabled + Id + Volume` 三元组
- 练习行为：`instantWordCheck, puzzleAutoAdvance, segmentPracticeEnabled`
- 沉浸模式：`immersiveMode + immersiveHideFooter/HideSegment/HideModeSwitch`（逐区域隐藏）
- 录屏友好：`greenScreenSafe`（绿幕安全色）
- 快捷键表：`{speak:⌘P, answer:⌘A, prev:⌘←, next:⌘→, bookmark:⌘U, speechEval:Space, continueNext:Enter}`

**这块的完成度明显高于 TypeNow 现有设置面板**，尤其是「音效按事件分别配置」「沉浸模式逐区域隐藏」
「绿幕安全色」「快捷键全可改」四项。

---

## 7. 变现结构

```
free    免费版   30 分钟/天，仅免费课，AI 口语分析 10 次/天
monthly 畅学版   月 29（原 39）/ 季 79（原 117）/ 年 199（原 468）
partner 合伙人版 终身 + 推广返利
```

- `GET /api/membership/plans` 把三档的 `billing_options[]`、`features[{text,included}]` 全部下发给前端渲染，
  而不是硬编码在页面里。
- 支付：`POST /api/membership/orders` → `POST /api/membership/orders/{id}/mock-pay`（**生产包里也有 mock 支付接口**，
  是否被路由层开关控制未知，值得注意）。
- 分销：`/api/partner/{stats,invites,invites/lookup,commissions,withdrawals,withdrawals/{id}/cancel,alipay}`，
  后台配套 `/api/admin/{partners,commissions,commission-orders,withdrawals/{id}/review}` —— 
  提现走支付宝，有审核流。这套和 TypeNow 的 partner 体系思路一致。
- 免费额度是**按时长（秒）**计的：`daily_limit_sec: 1800`，`today_used_sec` 服务端累加。
  比「按句数」更难作弊。

---

## 8. SEO 情况

`sitemap.xml` 只有 10 条 URL，`robots.txt` 把应用路由全 Disallow：

```
Disallow: /admin /login /home /practice /account /statistics /wrong-words
Allow: /
```

但问题是：**sitemap 里那几个营销页（`/word-typing`、`/typing-practice`、`/listening-spelling`）
返回的 HTML 与首页完全一致**，标题、描述、正文全靠 JS 渲染。搜索引擎拿到的是
「打字练单词｜英语单词打字练习与记忆工具 - Typlingo」这一套固定 meta。

也就是说它在**用纯 SPA 做 SEO 落地页**，理论上首屏收录效果很差；如果它排名还行，
说明靠的是外链或百度对 JS 渲染的容忍度，不是技术优势 —— 这点 TypeNow 的 Next.js SSR
是明确的结构性优势，不该学它。

---

## 9. 完整接口清单（176 条）

见文末附录。核心结论：**前台约 70 条、后台约 105 条**。
后台接口全部挂在 `/api/admin/*` 且用独立的 `tl_admin_token`，
说明他们有**独立的管理后台登录体系**（`/api/admin/login`、`/api/admin/me`），
和 C 端 JWT 完全隔离 —— 这点和 TypeNow 的 refine.dev 后台做法相同。

后台最有信息量的一组是 `/api/admin/courses/*`（28 条），暴露了他们的内容生产流水线：

```
ai-generate              整门课 AI 生成
textbook-unit-generate   教材单元生成
generate-cover           封面文生图
illustration-generation  句子插图生成
segment-illustration     分段插图
audio-generation         整课音频
segment-audio-generation 分段音频
teaching-analysis        教学切分生成 / backfill
sentence-analysis/backfill
name-review/scan|save    译文人工复核
health                   课程健康度
merge-split-videos       视频课拆分合并
```

即：**课程 = AI 生成 + 人工复核 + 预生成音频/插图**的流水线，不是一个一个手写。
151 门课 / 10 万句的体量只能这么做。

---

## 10. 对 TypeNow 的结论

值得抄的：

1. `teaching_analysis` 的 **`prompt_version` + `source_hash` + `review_status`** 三件套（缓存失效判定 + 质量追溯）。
2. 练习页设置面板的颗粒度：音效按事件三元组配置、沉浸模式逐区域隐藏、快捷键全可改、绿幕安全色。
3. 免费额度按**秒**而非句数计。
4. 练习断点用 `PUT /api/practice/checkpoint` + `keepalive:true`，并在服务端保存 `current_draft`
   （用户正在输入的半截内容也能恢复）。
5. 会员三档的 `billing_options` 与 `features` 由接口下发，价格调整不用发版。

不该抄的：

1. 纯 SPA 做 SEO 落地页。
2. `is_correct` 由客户端上报（练习成绩可伪造，直接影响排行榜/统计可信度）。
3. `last_login_ip` 回传前端。
4. 生产包里保留 `mock-pay` 路由。

---

## 附录：完整接口清单

**admin/admins** (3)

- `/api/admin/admins`
- `/api/admin/admins/${C}/toggle-status`
- `/api/admin/admins/${p.data.id}`

**admin/commission-orders** (1)

- `/api/admin/commission-orders/${encodeURIComponent`

**admin/commissions** (2)

- `/api/admin/commissions`
- `/api/admin/commissions/manual`

**admin/courses** (28)

- `/api/admin/courses`
- `/api/admin/courses/${B}/audio-generation`
- `/api/admin/courses/${B}/generate-cover`
- `/api/admin/courses/${B}/illustration-generation`
- `/api/admin/courses/${B}/segment-audio-generation`
- `/api/admin/courses/${B}/teaching-analysis`
- `/api/admin/courses/${E.sourceId}/merge-into`
- `/api/admin/courses/${Re.courseId}/audio-summary`
- `/api/admin/courses/${Re.courseId}/lessons`
- `/api/admin/courses/${Re.courseId}/sentences`
- `/api/admin/courses/${e}/lessons/${t}/preview`
- `/api/admin/courses/${e}/preview-detail`
- `/api/admin/courses/${n.course_id}/lessons/${n.lesson_id}/preview`
- `/api/admin/courses/${p.params.id}/lessons/${n}/preview`
- `/api/admin/courses/${p.params.id}/preview-detail`
- `/api/admin/courses/${t.courseId}/health`
- `/api/admin/courses/${t.courseId}/word-import`
- `/api/admin/courses/${t}/preview-detail`
- `/api/admin/courses/${w.id}`
- `/api/admin/courses/${w.id}/generate-cover`
- `/api/admin/courses/${w.id}/merge-split-videos`
- `/api/admin/courses/${w.id}/preview-detail`
- `/api/admin/courses/${w.id}/toggle-status`
- `/api/admin/courses/${w}/lessons`
- `/api/admin/courses/ai-generate`
- `/api/admin/courses/batch-update`
- `/api/admin/courses/sentence-analysis/backfill`
- `/api/admin/courses/textbook-unit-generate`

**admin/dashboard** (1)

- `/api/admin/dashboard`

**admin/feedback** (2)

- `/api/admin/feedback`
- `/api/admin/feedback/${j}`

**admin/learning** (2)

- `/api/admin/learning/${C}`
- `/api/admin/learning/records/export`

**admin/lessons** (6)

- `/api/admin/lessons/${Ne.scopeId}/teaching-analysis`
- `/api/admin/lessons/${je.lessonId}/sentences`
- `/api/admin/lessons/${je.lessonId}/sentences/ai-suggest`
- `/api/admin/lessons/${w.id}`
- `/api/admin/lessons/${w.id}/audio-generation`
- `/api/admin/lessons/${w.id}/move`

**admin/login** (1)

- `/api/admin/login`

**admin/logs** (2)

- `/api/admin/logs`
- `/api/admin/logs/export`

**admin/me** (1)

- `/api/admin/me`

**admin/name-review** (2)

- `/api/admin/name-review/save`
- `/api/admin/name-review/scan`

**admin/orders** (4)

- `/api/admin/orders`
- `/api/admin/orders/${C.value}/flag`
- `/api/admin/orders/${q}`
- `/api/admin/orders/export`

**admin/partners** (2)

- `/api/admin/partners`
- `/api/admin/partners/${F}/detail`

**admin/payments** (2)

- `/api/admin/payments`
- `/api/admin/payments/export`

**admin/sentences** (7)

- `/api/admin/sentences/${B.sentence_id}/english`
- `/api/admin/sentences/${Ne.scopeId}/teaching-analysis/generate`
- `/api/admin/sentences/${w.id}`
- `/api/admin/sentences/${w.id}/illustration`
- `/api/admin/sentences/${w.id}/segment-audio`
- `/api/admin/sentences/${w.id}/segment-illustration`
- `/api/admin/sentences/${w.id}/teaching-analysis`

**admin/settings** (4)

- `/api/admin/settings`
- `/api/admin/settings/banners`
- `/api/admin/settings/banners/${f.id}`
- `/api/admin/settings/banners/${f}`

**admin/speech-eval** (1)

- `/api/admin/speech-eval/stats`

**admin/textbook-filters** (1)

- `/api/admin/textbook-filters`

**admin/users** (12)

- `/api/admin/users`
- `/api/admin/users/${S.userId}/invite-trial-days`
- `/api/admin/users/${b.userId}`
- `/api/admin/users/${h.userId}/super-partner-rates`
- `/api/admin/users/${k.userId}/grant-vip`
- `/api/admin/users/${z}`
- `/api/admin/users/${z}/revoke-partner`
- `/api/admin/users/${z}/revoke-super-partner`
- `/api/admin/users/${z}/revoke-vip`
- `/api/admin/users/${z}/set-partner`
- `/api/admin/users/${z}/set-super-partner`
- `/api/admin/users/${z}/toggle-status`

**admin/video-courses** (4)

- `/api/admin/video-courses`
- `/api/admin/video-courses/${B}/translate-missing`
- `/api/admin/video-courses/${x}/resync-subtitles`
- `/api/admin/video-courses/tasks/${cn.task_id}`

**admin/withdrawals** (2)

- `/api/admin/withdrawals`
- `/api/admin/withdrawals/${F.id}/review`

**admin/wordbooks** (18)

- `/api/admin/wordbooks`
- `/api/admin/wordbooks/${I.id}`
- `/api/admin/wordbooks/${I.id}/retry`
- `/api/admin/wordbooks/${I}`
- `/api/admin/wordbooks/${f.data.id}`
- `/api/admin/wordbooks/${f.data.id}/commit`
- `/api/admin/wordbooks/ai-generate`
- `/api/admin/wordbooks/catalog/${I}`
- `/api/admin/wordbooks/catalog/${k.catalogId}`
- `/api/admin/wordbooks/from-course`
- `/api/admin/wordbooks/textbook`
- `/api/admin/wordbooks/textbook-courses`
- `/api/admin/wordbooks/textbook/${I.id}`
- `/api/admin/wordbooks/textbook/${I}`
- `/api/admin/wordbooks/textbook/${I}/entries/${ne}`
- `/api/admin/wordbooks/textbook/${f.data.id}`
- `/api/admin/wordbooks/textbook/${ne}/entries/${I.id}`
- `/api/admin/wordbooks/textbook/resync`

**admin/words** (8)

- `/api/admin/words`
- `/api/admin/words/${ve.id}/audio`
- `/api/admin/words/${ve.id}/image`
- `/api/admin/words/${ve.id}/phonetic`
- `/api/admin/words/${ve}`
- `/api/admin/words/audio-generation`
- `/api/admin/words/image-generation`
- `/api/admin/words/parse`

**analyze-sentence** (1)

- `/api/analyze-sentence`

**bookmarks** (2)

- `/api/bookmarks/ids`
- `/api/bookmarks/toggle`

**captcha** (2)

- `/api/captcha/puzzle`
- `/api/captcha/verify`

**course-categories** (1)

- `/api/course-categories`

**courses** (6)

- `/api/courses`
- `/api/courses/${e}/lessons/${t}`
- `/api/courses/${h.params.id}/lessons/${o}`
- `/api/courses/${p.params.id}`
- `/api/courses/${p.params.id}/lessons/${n}`
- `/api/courses/${t}`

**dashboard** (1)

- `/api/dashboard/stats`

**feedback** (1)

- `/api/feedback`

**history** (1)

- `/api/history`

**membership** (6)

- `/api/membership/orders`
- `/api/membership/orders/${l}`
- `/api/membership/orders/${m.value}/mock-pay`
- `/api/membership/partner`
- `/api/membership/plans`
- `/api/membership/status`

**partner** (7)

- `/api/partner/alipay`
- `/api/partner/commissions`
- `/api/partner/invites`
- `/api/partner/invites/lookup`
- `/api/partner/stats`
- `/api/partner/withdrawals`
- `/api/partner/withdrawals/${l.id}/cancel`

**phonics** (3)

- `/api/phonics/lessons`
- `/api/phonics/lessons/${encodeURIComponent`
- `/api/phonics/wall`

**practice** (6)

- `/api/practice/checkpoint`
- `/api/practice/end`
- `/api/practice/sessions/${i.value}/items`
- `/api/practice/start`
- `/api/practice/start-course`
- `/api/practice/submit`

**review** (2)

- `/api/review/batch`
- `/api/review/start`

**speech-eval** (2)

- `/api/speech-eval/config`
- `/api/speech-eval/prepare`

**statistics** (1)

- `/api/statistics/overview`

**textbook-filters** (1)

- `/api/textbook-filters`

**user** (5)

- `/api/user/courses/${h.params.id}`
- `/api/user/courses/${l.course.id}`
- `/api/user/courses/${s.value.id}`
- `/api/user/courses/${t.id}`
- `/api/user/courses/overview`

**video-course-categories** (1)

- `/api/video-course-categories`

**video-courses** (3)

- `/api/video-courses`
- `/api/video-courses/${n}`
- `/api/video-courses/${t}`

**word-plans** (4)

- `/api/word-plans`
- `/api/word-plans/${encodeURIComponent`
- `/api/word-plans/books`
- `/api/word-plans/checkins`

**words** (2)

- `/api/words/detail`
- `/api/words/explore`

**wrong-entries** (2)

- `/api/wrong-entries/hub`
- `/api/wrong-entries/summary`

