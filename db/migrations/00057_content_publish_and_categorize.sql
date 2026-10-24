-- ═══════════════════════════════════════════════════════════════════════════
-- 00057: 内容发布与课程归类（**纯数据迁移，无结构变更**）
--
-- 为什么会有这个文件：
--   2026-10-24 的运营动作直接改在生产库上（知识库 53 篇 draft → published，
--   58 门零使用课 + 1 门垃圾课下线，10 门课补分类）。这些改动**不进迁移文件**
--   的话，从 schema-snapshot 重建出来的库就是另一幅样子 —— 目录少几十门课、
--   知识库空着。本文件把那一次的状态变更固化成可重放的 DML。
--
-- 幂等性：三条 UPDATE 都点名具体行（id / slug），不按条件扫全表。
--   · 第 1、2 条重复执行 affected = 0；
--   · 第 3 条是多表 UPDATE，MySQL 的 affectedRows 按 **matched rows** 计数，
--     重放会报 affected = 10，但 `Info` 行里 changed = 0 —— 数据不变。
--   **已在生产执行过**，此处仅作记录与重建用。
--
-- 回滚：文件末尾是逐条逆操作（注释形式），需要时手工挑。
--
-- ⚠️ 与 DDL 迁移的区别：这些语句改的是**数据**，不是结构。
--   e2e 用 `drizzle-kit push` 从 schema.ts 建库、不读 migrations/，
--   所以本文件不影响 e2e；它只在「手工重建线上库」时有用。
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. 知识库：53 篇历史草稿发布 ─────────────────────────────────────────────
-- 按 slug 逐个点名，而不是 `WHERE status='draft'` 一把梭：
-- 后者会在将来任何一次重建时把**新的**草稿也一起发布，而草稿本该人工过一眼。
-- 这 53 篇是 2026-10-24 之前由 kb:generate 生成、已确认过的那一批。
UPDATE knowledge_lessons
SET status = 'published'
WHERE status = 'draft'
  AND slug IN (
    'affect-vs-effect-difference',
    'affect-vs-effect-grammar-role',
    'affect-vs-effect-grammar-usage',
    'affect-vs-effect-usage',
    'also-too-as-well-either-usage',
    'coffee-shop-custom-order',
    'coffee-shop-order-like-a-regular',
    'coffee-shop-ordering-conversation',
    'coffee-shop-ordering-custom-drink',
    'coffee-shop-ordering-customization',
    'coffee-shop-ordering-daily-english',
    'coffee-shop-ordering-dialogue',
    'coffee-shop-ordering-english',
    'coffee-shop-ordering-essential-english',
    'coffee-shop-ordering-essentials',
    'coffee-shop-ordering-natural-english',
    'coffee-shop-ordering-phrases',
    'coffee-shop-ordering-real-english',
    'economy-economic-economical-difference',
    'i-am-not-sure-i-agree-pattern',
    'i-was-wondering-if-polite-openers',
    'i-was-wondering-if-polite-phrase',
    'i-was-wondering-if-polite-requests',
    'it-is-not-that-but-that-phrase',
    'it-is-not-that-clarifying-misconception',
    'it-is-not-that-it-is-just-that-phrase',
    'it-is-not-that-just-that-phrase',
    'it-is-that-cleft-sentence',
    'it-is-worth-doing-phrase',
    'it-seems-that-hedging-phrase',
    'not-a-but-b-sentence-pattern',
    'ordering-coffee-natural-english',
    'ordering-coffee-shop-daily-english',
    'ordering-coffee-shop-english',
    'phrasal-verbs-turn-on-off-up-down',
    'prepositional-phrase-adverbial-position',
    'prepositional-phrase-placement-meaning',
    'prepositional-phrase-postmodifier-order',
    'present-perfect-no-specific-past-time',
    'present-perfect-vs-finished-past-time',
    'present-perfect-vs-past-simple-boundary',
    'present-perfect-vs-past-simple-time-markers',
    'present-perfect-vs-past-time',
    'present-perfect-vs-simple-past',
    'say-tell-speak-talk-collocations',
    'say-tell-speak-talk-difference',
    'say-tell-speak-talk-differences',
    'say-tell-speak-talk-transitivity',
    'say-tell-speak-talk-usage',
    'subject-as-topic-not-doer',
    'subject-verb-agreement-hidden-head',
    'subject-verb-agreement-hidden-subject',
    'whatever-whoever-whichever-usage'
  );

-- ── 2. 课程下线：58 门零使用 + 1 门内容不是英语 ──────────────────────────────
-- 口径：learner_count = 0 且 practice_records = 0 且 user_course_progress = 0。
-- 特例：`aa`（c99dd782…）有 200 learner_count，但内容是 `global` / `Headers` /
-- `Backtrace` 这类程序日志，不是英语句子 —— 练习记录与进度均为 0，故一并下线。
--
-- 只置 is_published=0，**不删数据**：句子、课节、历史记录都还在，随时可恢复。
-- 这也意味着它们仍会出现在 admin 后台的课程列表里。
UPDATE courses
SET is_published = 0
WHERE is_published = 1
  AND id IN (
    '0c38aed9-e99d-49a6-bc05-afb8c1d8b6af',
    '0c4b2eb6-a7af-45d6-9614-c4b3824d3d81',
    '1a3b1ee1-3ae6-4b96-a9dd-37261f9fcfdb',
    '205b4029-01f9-448e-afe2-5d72bb3a53f9',
    '21badff1-6e8f-42e1-b74b-6be31abadab2',
    '253f6c4c-603a-4b5c-a925-d42da8bcb9c9',
    '29139cc4-1c6c-4ab3-857c-b4c6364cee98',
    '374a98f2-9b87-48ed-9113-edce9ec5bf41',
    '3960a73c-dc2e-48e1-90a3-9a912ce600fc',
    '4110ba3a-581e-4d23-b795-30e923f03c51',
    '43b35656-5016-4bd0-929a-fe77ae3d3992',
    '45604011-4aee-4494-add8-14704e495e52',
    '47df8d19-f998-43d1-9c5b-00703798c315',
    '47fc6e6d-54b7-4e6a-a780-9b432da0cd36',
    '4b4c8a02-d790-4c2b-8d8c-68696dbd98b7',
    '4cab5ae8-9fac-4cdc-ab4c-17f68eecc420',
    '4eb21a12-0af5-437b-9f52-0d1680ff364e',
    '4f2152ed-6716-4c7d-8ee9-ec3a9b229c9f',
    '50af7cc8-f78b-45bd-ac12-0efc6b8ba33d',
    '5b6815d2-0167-4b32-9a59-d1db1f965020',
    '5d9a2eb6-0695-4ead-b637-c952061a0b72',
    '615eb322-7e54-4a49-bb2f-2ae773dabf71',
    '69dae2b7-190e-4725-b559-94394c4077ce',
    '6cd9f247-9642-4350-9b58-4b465669a1b4',
    '6fd0e534-de97-4dea-a2b6-d222db631790',
    '710e775f-5e8a-4e30-8045-5a7736e8469f',
    '71f7f444-bdf3-4c93-942f-c91b8ab83d7b',
    '7d0b8b6f-da94-42a9-85cb-53546a8fc1d0',
    '7f0a6f1c-ff71-4ae5-a1d1-759838acc3f9',
    '832e5874-8fbe-4843-8fcc-703213b1f663',
    '856942e0-4289-4fb3-b364-fa3260a8eb21',
    '8a96fdde-cf7e-4efb-b26b-df90e5bed5be',
    '8be9f077-e7e3-4f59-aee1-b7a0520230cc',
    '905772df-c50c-4226-a8c6-c1e7bfac8cb6',
    '9308eb9d-7892-46b9-8607-790d7af845a8',
    '93fe3685-3128-445f-b040-2375b2f5085d',
    '9a33dda7-7ee2-43a9-9fc5-3aa3cffbb28d',
    '9d3ba96a-c86a-438f-b8af-3a66955d5e71',
    '9f798359-994b-4c38-af1f-aa5c7f0874dc',
    'a4570a96-a9a1-4b95-ad85-9f5b495cb2ce',
    'a461ea85-2a86-46bf-adb2-1c33fd0ab39e',
    'a5dc8a68-69c9-4d9c-9a9c-8675cb592812',
    'aadddc6c-52cb-4b3e-8666-1085a96c1fcb',
    'ac36b967-9476-4841-bd87-70f06cddbd3c',
    'af09a91f-40be-4999-89ac-67aa82ff04aa',
    'affdeae1-767c-4ac0-b889-50db7294dfec',
    'b10a15a2-f46e-403e-b777-1e498c655cca',
    'b153e0bd-3e49-4307-bed4-acf07e0fffe6',
    'b95d1643-baba-4460-a312-28f145e88639',
    'bf4c26c4-550f-49f1-97f0-58dbb9c0eb26',
    'c2d73899-b665-4218-805e-ed8133bd95f4',
    'ceb87ca6-2a51-4fee-b3e4-d10d8007ff23',
    'e06bd65d-8b07-46da-aa9c-c47b975390cd',
    'f757a1d9-f715-443c-ac61-dd51b615ecb4',
    'f9139021-b0f6-4bdc-a1aa-18b44e776f3b',
    'f97dc6b2-5688-42b8-b27d-7b47ad35751d',
    'ffafef71-d8a5-4caa-a56d-35c6389720bb',
    'ffebded8-066b-4da0-b84a-0ec01213d980',
    'c99dd782-8228-405f-9be3-5d96821f0f86'
  );

-- ── 3. 课程归类：10 门此前 category_key 为 NULL 的在用课程 ───────────────────
-- 判定依据是课程标题 + 前 3 句样本（详见 docs/content-data-backlog.md §6）。
-- 拿不准具体子类的只给大类（NULL 子类），不猜 —— 已发布课里本来就有 39 门
-- 只有大类没有子类，列表与筛选都支持这种状态。
--
-- 用 UNION ALL 派生表而不是 10 条独立 UPDATE：
-- 少写 10 次 WHERE，也不会因为中途报错只改了一半（整条语句要么全成要么全败）。
UPDATE courses AS c
JOIN (
  SELECT '44808c78-0bf1-4074-906e-9a7125738369' AS id, 'practical'  AS category_key, 'daily_oral'      AS sub_category_key
  UNION ALL SELECT '47d36871-e05b-493a-b45c-cc3273eb5559', 'exam_prep',  NULL
  UNION ALL SELECT '5e680580-1383-4e11-b368-42b3a894b4dd', 'exam_prep',  'pte'
  UNION ALL SELECT 'c7b8c0f4-6659-48e8-abb5-fb4ed7d66220', 'beginner',   'basic_sentences'
  UNION ALL SELECT 'cbc55907-67e0-42f5-8ff3-204f2157a25b', 'graded_reading', NULL
  UNION ALL SELECT 'd384fb50-a3e9-40cf-8b4a-564d38bad1f4', 'vocabulary', 'basic_vocab'
  UNION ALL SELECT 'e835feb6-8da6-40e3-9ff5-8e64510ba853', 'exam_prep',  'cet_4_6'
  UNION ALL SELECT 'f04a3d2f-e1f4-41d7-a414-97840252980f', 'vocabulary', 'practical_vocab'
  UNION ALL SELECT 'f28aa77a-5555-4364-8cc0-8649a62fd1ac', 'vocabulary', 'basic_vocab'
  UNION ALL SELECT 'f4e2e580-c386-47dd-a841-29c19042cf1d', 'vocabulary', 'basic_vocab'
) AS v ON v.id = c.id
SET c.category_key = v.category_key,
    c.sub_category_key = v.sub_category_key;

-- ── 4. 执行后自检 ────────────────────────────────────────────────────────────
-- SELECT status, COUNT(*) FROM knowledge_lessons GROUP BY status;
--   → published 53（若之后又新增草稿，会更多）
-- SELECT COUNT(*) FROM courses WHERE is_published=1;                        -- 938
-- SELECT COUNT(*) FROM courses WHERE is_published=1
--   AND (category_key IS NULL OR TRIM(category_key)='');                   -- 0
-- SELECT COUNT(*) FROM courses WHERE is_published=1
--   AND (cover_url IS NULL OR TRIM(cover_url)='');                         -- 10（有学员，未处理）

-- ── 5. 回滚（按需手工执行）───────────────────────────────────────────────────
-- 知识库（同上面 53 个 slug）：
--   UPDATE knowledge_lessons SET status='draft' WHERE slug IN (...);
-- 课程下线（同上面 59 个 id）：
--   UPDATE courses SET is_published=1 WHERE id IN (...);
-- 分类：
--   UPDATE courses SET category_key=NULL, sub_category_key=NULL
--   WHERE id IN (
--     '44808c78-0bf1-4074-906e-9a7125738369','47d36871-e05b-493a-b45c-cc3273eb5559',
--     '5e680580-1383-4e11-b368-42b3a894b4dd','c7b8c0f4-6659-48e8-abb5-fb4ed7d66220',
--     'cbc55907-67e0-42f5-8ff3-204f2157a25b','d384fb50-a3e9-40cf-8b4a-564d38bad1f4',
--     'e835feb6-8da6-40e3-9ff5-8e64510ba853','f04a3d2f-e1f4-41d7-a414-97840252980f',
--     'f28aa77a-5555-4364-8cc0-8649a62fd1ac','f4e2e580-c386-47dd-a841-29c19042cf1d'
--   );
