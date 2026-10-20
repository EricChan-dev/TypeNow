-- TypeNow 课程分类调整 · 线上只读预检（不写库）
-- 由 docs/course-reclassification-candidates.json 生成
-- 候选: MOVE 115 / REVIEW 17 / KEEP 5（共 137 条）
-- 用法: mysql --default-character-set=utf8mb4 -h <host> -u <user> -p typenow < course-reclassification-precheck.sql
-- 预期: 每个 id 只有 1 行；status 出现 DRIFT/DELETED/UNPUBLISHED 的行必须人工确认，禁止带漂移执行迁移。

SET SESSION TRANSACTION READ ONLY;

-- ============ 1. 逐条核验候选（movers 用 to_* 判定，review/keep 用 from_* 作为现状基线） ============
SELECT v.id, c.title AS live_title, v.title AS expected_title, v.action,
       c.category_key AS live_category, v.from_category, v.to_category,
       c.sub_category_key AS live_sub, v.from_sub, v.to_sub,
       c.is_published, c.deleted_at,
       CASE
         WHEN c.id IS NULL THEN 'MISSING'
         WHEN c.deleted_at IS NOT NULL THEN 'DELETED'
         WHEN c.title <> v.title THEN 'TITLE_DRIFT'
         WHEN c.is_published <> 1 THEN 'UNPUBLISHED'
         WHEN v.action = 'MOVE' AND (c.category_key <=> v.to_category) AND (c.sub_category_key <=> v.to_sub) THEN 'ALREADY_APPLIED'
         WHEN v.action = 'MOVE' AND NOT (c.category_key <=> v.from_category) THEN 'CATEGORY_DRIFT'
         WHEN v.action = 'MOVE' AND NOT (c.sub_category_key <=> v.from_sub) THEN 'SUBCATEGORY_DRIFT'
         WHEN v.action IN ('REVIEW','KEEP') AND NOT (c.category_key <=> v.from_category) THEN 'CATEGORY_DRIFT'
         WHEN v.action IN ('REVIEW','KEEP') AND NOT (c.sub_category_key <=> v.from_sub) THEN 'SUBCATEGORY_DRIFT'
         ELSE 'OK'
       END AS status
FROM (
  SELECT 'b97c472a-f2b9-40bc-b654-4de6efc75bb5' AS id, '【BBC】零基础音标入门-【英语发音教程】' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, 'beginner' AS to_category, 'pronunciation' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '89722410-0365-48e9-81e2-5250e4f2f37c' AS id, '人人学音标' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, 'beginner' AS to_category, 'pronunciation' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '4c62cd0e-405f-4071-a83a-6959338bb914' AS id, '小菜自学英语(零基础自学)' AS title, 'practical' AS from_category, 'daily_oral' AS from_sub, 'beginner' AS to_category, 'starter_courses' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '3a7f443d-680f-44f7-b9ca-9e410dfebd7e' AS id, '星荣零基础学英语（new）' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'beginner' AS to_category, 'starter_courses' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '35dc17de-00a1-4ff2-a998-65269ff5844c' AS id, '星荣英语笔记（零基础学英语）' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'beginner' AS to_category, 'starter_courses' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'f64cdd27-9daf-4dd6-a35d-1f3aff53f605' AS id, '赖世雄美语从头学 · 入门篇' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'beginner' AS to_category, 'starter_courses' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'a336c0ba-44ac-45a7-9847-d0cd4308fb94' AS id, '零基础自学英语核心短句 200 句' AS title, 'practical' AS from_category, 'daily_oral' AS from_sub, 'beginner' AS to_category, 'basic_sentences' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'c929c5b1-db1d-4836-8924-1083250df17e' AS id, '2025外研版七下单词' AS title, 'school_sync' AS from_category, 'grade_7' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'fc6b8ceb-f488-4b3e-9057-c078c8cf56b0' AS id, '2026年外研社8下单词和例句' AS title, 'school_sync' AS from_category, NULL AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '1212bc9b-14b9-449d-a9bf-975da615e3b3' AS id, '2026鲁教版五四制7年级下册单词表' AS title, 'school_sync' AS from_category, NULL AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '8bb74b8e-3c8f-4f29-9a5c-fc6bd32e59ba' AS id, '7下人教版单词(含Primary部分)' AS title, 'school_sync' AS from_category, NULL AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'c65ac36f-6b9e-4259-b6d2-3c3e28b964dd' AS id, '中职必备2000以上词汇' AS title, 'school_sync' AS from_category, 'vocational' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '9dc77d33-0d7b-4a3f-aeb4-398cb0261bec' AS id, '五下单词（牛津版）' AS title, 'school_sync' AS from_category, 'grade_5' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'd0bcb7e7-b740-4e4b-ad46-4784090ed6f1' AS id, '五年级英语单词PEP' AS title, 'school_sync' AS from_category, 'grade_5' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'b6c96e97-62f4-4e97-8c35-4261ce300527' AS id, '人教版 八年级上册 课本 单词纯享版' AS title, 'school_sync' AS from_category, 'grade_8' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '4345c5bb-6ec9-4b1b-866b-fcabef0935f6' AS id, '人教版( 新课标) 八下 单词' AS title, 'school_sync' AS from_category, 'grade_8' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '572f5314-dc5d-48a3-9bdd-62015c064421' AS id, '人教版PEP一年级单词（新课标）' AS title, 'school_sync' AS from_category, 'grade_1' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '25240914-fbfe-469c-891a-b48c83476406' AS id, '人教版PEP三年级上册单词' AS title, 'school_sync' AS from_category, 'grade_3' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'a2f8c634-28f6-4c54-af84-205a709dde32' AS id, '人教版PEP二年级单词（新课标）' AS title, 'school_sync' AS from_category, 'grade_2' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '3e152c24-292f-4489-8155-3e582957f7d3' AS id, '人教版高中必修一(单词)' AS title, 'school_sync' AS from_category, 'high_school' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '1329365d-2ed6-4860-9f45-bb5572e58cb9' AS id, '人教版高中必修一(单词)(带例句)' AS title, 'school_sync' AS from_category, 'high_school' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '550d721a-98c9-4351-b067-f1375a9ab026' AS id, '人教版高中必修二(单词)(带例句)' AS title, 'school_sync' AS from_category, 'high_school' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '2db3dc14-0a1f-440a-9d82-f9ca8c7201f3' AS id, '仁爱七年级短语、单词表（下册）' AS title, 'school_sync' AS from_category, 'grade_7' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '0c98882b-3853-4f9d-a36e-84bc70d179fb' AS id, '初中单词学习 七年级 译林' AS title, 'school_sync' AS from_category, 'grade_7' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '041ee745-e3f9-4f93-9a4c-c5af4442a7ce' AS id, '初中英语1674单词' AS title, 'school_sync' AS from_category, NULL AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'bef101f6-0bb1-4cae-a8b6-2a70402c0ae0' AS id, '单词练习八下' AS title, 'school_sync' AS from_category, 'grade_8' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '494647e7-7c92-49dc-9cce-0c6fe3917fd5' AS id, '外研版( 新课标) 八下 单词' AS title, 'school_sync' AS from_category, 'grade_8' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '71cb991d-9972-41f0-a962-778a1e2b2aab' AS id, '外研版九上单词' AS title, 'school_sync' AS from_category, 'grade_9' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '2f6a0185-9c7e-47b4-9527-cea53e60dc60' AS id, '外研版九下单词' AS title, 'school_sync' AS from_category, 'grade_9' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '6afb73fd-5975-40ba-a007-1f29ff580bf3' AS id, '外研社版高中必修一(单词)(带例句)' AS title, 'school_sync' AS from_category, 'high_school' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'fa7dc9a4-0734-42e2-ae9e-ed2c3b0f1462' AS id, '小学英语（外研版）五上单词' AS title, 'school_sync' AS from_category, 'grade_5' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '3a04c51e-1a56-42a0-a0bf-5b31cd3c97bc' AS id, '沪教版六年级上册单词（新版）' AS title, 'school_sync' AS from_category, 'grade_6' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '8d80946f-1846-4134-8c3e-0fab73530b42' AS id, '译林单词九上430' AS title, 'school_sync' AS from_category, 'grade_9' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'f9330b3c-da78-4c2f-9b83-c98fd8c420e8' AS id, '【万唯】中考英语词汇与新考法' AS title, 'exam_prep' AS from_category, 'zhongkao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '8ab4e5eb-b41f-4101-a59e-90707ef52e69' AS id, '【专升本】2025词汇3500个 【 正序记忆版】' AS title, 'exam_prep' AS from_category, 'zhuan_sheng_ben' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '68285fc7-4d9f-431d-a7a1-f4858be2d463' AS id, '【中考】星火英语初中英语词汇' AS title, 'exam_prep' AS from_category, 'zhongkao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'e9d772b2-7cfd-405a-9fa6-466b7955edb8' AS id, '【华研】专八词汇13000' AS title, 'exam_prep' AS from_category, 'tem_4_8' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'e64849b5-08f7-4c91-9165-b2f727187fa0' AS id, '【华研】专四词汇 突破8000' AS title, 'exam_prep' AS from_category, 'tem_4_8' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '78d46084-54eb-43d0-9534-700afd8f79e3' AS id, '【新东方】100个句子记完2000个中考单词' AS title, 'exam_prep' AS from_category, 'zhongkao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '948291cd-e981-4a69-aacb-577859094e4a' AS id, '【新东方】100个句子记完4500个四级单词' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '096094e9-8550-4d8b-8d90-96d4c394dc26' AS id, '【新东方】100个句子记完5500个六级单词' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '85d03d0a-0db9-4e59-b8d5-39503a816493' AS id, '【新东方】100个句子记完5500个考研单词' AS title, 'exam_prep' AS from_category, 'postgraduate' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'e19d4536-dc32-4ac1-bc8f-577d71e6ca57' AS id, '【新东方】100个句子记完7000个雅思单词' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '0f6ce6c4-1fd5-4928-bb03-f0f1d3e061a0' AS id, '【英语六级】核心词汇完整版 【正序版】' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'cee2f4c5-83cd-4668-b4a5-dc88f87a415d' AS id, '【英语六级】核心词汇完整版【乱序版】' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'abc4edd1-cbf0-4286-9c10-87806f45a765' AS id, '【英语四级】核心词汇完整版 【乱序】' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '7c19a741-de6e-4eef-9aaf-52c4e16ac2e8' AS id, '【英语四级】核心词汇完整版 【正序版】' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '3d6997a1-0b19-4623-b7bc-d59b8fef33ee' AS id, '【雅思】核心词汇21天速听速记+听力篇' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '0fb947a3-fe7e-4bfa-bb8d-a0129e92814f' AS id, '【雅思】词汇8000个【乱序版】' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '6ff9e80d-7442-4c92-a986-b1681191d795' AS id, '【雅思】词汇8000个【正序版】' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'd8724aab-2187-4983-b45d-95853b93e883' AS id, '【高考】2025 高考英语 716 个阅读理解高频词汇 - 精编版' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '5291d783-8850-44a9-873f-34598ab070e5' AS id, '【高考】新课标高考英语考纲3500词汇 【核心版】' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '58560958-c208-4d55-b063-f711e138082b' AS id, '【高考3500词汇】你还在背“单”词吗？' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '77429ea0-da00-40a5-917e-fd2090d40795' AS id, '100个句子背完4500个四级单词' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '2e99d547-913d-497e-a43a-f23024445cfc' AS id, '14天攻克KET核心词汇' AS title, 'exam_prep' AS from_category, 'ket' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'a5e1f6d5-3119-499c-9332-3994ad7178c1' AS id, '200天突破雅思词汇' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '11a8cdc9-de5c-4ac5-9b8e-da8d70390bb5' AS id, '2026年四级你还在背单词吗（单词成句，语境记忆法）(就这么失望的看着你）' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '8cbda544-adb9-40cb-a482-ae2bf2f63e2b' AS id, '21天攻克PET核心词汇' AS title, 'exam_prep' AS from_category, 'pet' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'e2a58be5-cff7-4917-8825-94738fa96f44' AS id, '40篇短文搞定高考3500单词' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'ba14d3e7-456e-4e94-a9dd-5477d8de2506' AS id, '63篇短文搞定雅思词汇真经3600词' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'ecbe8c7e-c6fe-4dc7-84ca-71e5d3a533ce' AS id, '80天根据句型牢记中考单词' AS title, 'exam_prep' AS from_category, 'zhongkao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '34798ef8-aed1-43eb-a4fe-b6fbabf2deb0' AS id, 'GRE词汇：高频3000词精讲' AS title, 'exam_prep' AS from_category, 'gre' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '0157fc50-61c0-4374-99ae-28672aeb8817' AS id, 'IELTS-雅思词汇真经' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'e10dff92-b0e0-4d28-a5cc-380748d40263' AS id, 'KET词汇基础：1500核心词' AS title, 'exam_prep' AS from_category, 'ket' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'f0281bd3-2d4e-4837-b19a-8037a2d067a4' AS id, 'PET词汇进阶：2500核心词' AS title, 'exam_prep' AS from_category, 'pet' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '489702e4-5df1-48ea-91fc-681bc1bad2fe' AS id, '专升本写句子背单词' AS title, 'exam_prep' AS from_category, 'zhuan_sheng_ben' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '1e184a63-d2b6-4f6d-ae5b-99eeec006906' AS id, '专升本通用大纲词汇' AS title, 'exam_prep' AS from_category, 'zhuan_sheng_ben' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '1d5337be-87fc-439b-ab9f-c90550d51dc2' AS id, '中考英语：词汇1600精讲' AS title, 'exam_prep' AS from_category, 'zhongkao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '00d401b5-24bb-4cb8-b84b-b6ba6680646a' AS id, '中考英语你还在背单词吗' AS title, 'exam_prep' AS from_category, 'zhongkao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '0b2f5ef7-c550-4909-ac70-e06c8943b01a' AS id, '六级真题核心词汇书' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'f64a1928-d683-495b-a294-c340fdb49ed4' AS id, '六级词汇带句子' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '36def101-3272-45c1-95db-775f17396c4e' AS id, '刘晓燕英语单词' AS title, 'exam_prep' AS from_category, NULL AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'def526eb-c4b7-45f4-b008-d0ba949ebef9' AS id, '四六级英语：核心词汇4500' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'b4de2ccf-d19f-43b3-a741-2f618ac61201' AS id, '四级词汇巧记速记法' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '886fd75f-0000-4df0-9796-2457984aaf33' AS id, '托业TOEIC：商务词汇600' AS title, 'exam_prep' AS from_category, 'toeic' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '1b981eec-280f-431c-9f17-6aed74e3247d' AS id, '晓艳老师英语四级词汇' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '6fa38a40-9404-497c-a0a9-c5935f6b7870' AS id, '浙江专升本核心词汇' AS title, 'exam_prep' AS from_category, 'zhuan_sheng_ben' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '8d0f3b33-e1f2-4b66-9954-193401e70efb' AS id, '考研你还在背单词吗' AS title, 'exam_prep' AS from_category, 'postgraduate' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'ca76071e-587d-4b01-bb06-9d8b3a72ea6e' AS id, '考研英语词汇闪过' AS title, 'exam_prep' AS from_category, 'postgraduate' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '03a32c46-6c3b-4ec1-a1bf-2199937543e5' AS id, '英语六级单词' AS title, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'e002b5bf-02d3-4c21-a770-8d4618e82da6' AS id, '雅思听力考点词汇' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '3492fff1-2a1e-461f-b7dc-bf83c3d1a551' AS id, '雅思听力高频词汇(1)' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '1134046c-ca65-47c3-9608-d7c506be08bf' AS id, '雅思词汇分类记' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'eb5608f4-6102-4684-8cc3-7308ea6b6ff2' AS id, '雅思通用类：热门话题词汇' AS title, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '50601c7c-5ba0-46f7-b5e9-c7ae3f2706f0' AS id, '高考核心高频688词汇' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'de9ac1dd-06f2-49ec-a030-9a95ca0dd384' AS id, '高考核心高频688词汇(带例句)' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '5e5fa476-1cc4-4beb-874c-01f045815902' AS id, '高考英语：核心词汇3500' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '632ca1f5-d606-43e5-9841-1cbf135454d3' AS id, '高考英语688高频词汇' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '7fa9b778-7fd0-439a-a5ef-473ddff1b5c2' AS id, '【星火】初中英语词汇 突破4000' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '9acb693d-91fe-45dd-9118-2ebf27c09f0b' AS id, '0基础-4级词汇' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'd7198ad1-6db3-491e-b01b-2cea9e9ff5ce' AS id, '1000词全4册单词' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '87011e6c-8e69-4e1c-8a0e-7c5b2af0d471' AS id, '15000英语单词轻松背（口袋版）' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '022e04a4-6e51-43fd-8235-94bcd17b4dbc' AS id, '2022全新英语听力单词（造句版）' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '007d696c-960e-4b17-b7a0-d798c772f9ae' AS id, '58篇阅读记完2000个单词' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'bcca1501-008e-4103-afa6-d21ca9118660' AS id, '700个ACCA核心词汇' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'cad7b8bd-cc32-461f-8652-81154476bec8' AS id, '70篇短文 轻松掌握初中1600核心词汇' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '00ea460d-f482-4178-9d93-a375f4a90d87' AS id, '75篇时事小短文记住2000单词' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '4f728334-fd87-428b-85f2-ffbfa4d452f5' AS id, 'CATTI三笔综合能力词汇句子复习' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'b329e284-3d6f-40f1-b40a-c0b0d271a65e' AS id, 'IGCSE经济核心词汇（完整版）' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '7a7cef6a-476e-42b3-9ab9-d6463c47633b' AS id, 'IG经济核心词汇' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'f4084e9c-f631-431f-9e04-abb07f2d1ab8' AS id, 'NGSL 2800+核心词汇' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '4f72f612-04dc-402c-b370-0d3879265d92' AS id, '单词联想记忆法' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '044365b6-6fbc-45d9-b71d-edb1a4f5c51d' AS id, '商务词汇' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '33a1b3fa-befb-4b3e-8bc2-12ba9de89b39' AS id, '实用入门单词1千' AS title, 'practical' AS from_category, 'daily_oral' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '163b1cfc-3e6d-4ba0-8906-d49a41dff395' AS id, '小学英语词汇大满贯' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '0183d99b-4a1d-4f08-9d4d-9e77be987942' AS id, '常用医学词汇（不包含癌症专有名词）' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'e595d419-1733-4601-9e3c-025f9456f4c1' AS id, '常用金融词汇文章学习' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '6391f5ff-7f18-436c-b3af-945a67121fbc' AS id, '延伸造句《800个有趣句子让你记住7000个单词》' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '223304ff-a4dc-4abc-9edb-3932db3e1aa9' AS id, '惊讶! 学会这些 625 单词就可以走遍天下! ' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '942cf382-a7ef-4b74-86b6-4432bdbf3886' AS id, '新概念第三册单词' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '172dba7c-96fc-45f7-9f8b-f22afb780443' AS id, '新概念第四册单词' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '00ec0335-6fc6-4191-b885-3d0cf1c97660' AS id, '牛津词汇技能：基础与进阶' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '972e61b1-aae8-45e0-9c12-73404bb58f4b' AS id, '美国中小学英语词汇《Reading for Vocabulary》' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, 'vocabulary' AS to_category, 'school_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT 'c5d6df6b-9e51-469e-86ae-39e9bf59cb90' AS id, '职场英语高频词汇（带例句，超级实用）' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '726dc455-36d7-415c-9856-da55a0b62e46' AS id, '词汇搭配与语境应用' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub, 'MOVE' AS action
  UNION ALL SELECT '9e5b2eac-133d-44ae-8e88-b742ebbb37ae' AS id, '40篇短文学高中词汇语法' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT 'fe07ea53-ae06-4173-a22c-d77e524d7a90' AS id, 'FCE英语运用：词汇与语法' AS title, 'exam_prep' AS from_category, 'fce' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '75ed37e3-ca04-45ff-a922-c261bbfbfe21' AS id, '专四英语：词汇与语法精讲' AS title, 'exam_prep' AS from_category, 'tem_4_8' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '7583d930-8dc5-4a73-81ae-1fa5ca52e5b4' AS id, '托业TOEIC：语法与词汇' AS title, 'exam_prep' AS from_category, 'toeic' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '05e03f1d-f5a0-4f47-9bd7-e16a6d128868' AS id, 'power up 5 单词本' AS title, 'practical' AS from_category, 'classic_textbooks' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '0c77684a-b7d2-46cb-b12c-6682f4814833' AS id, 'TED演讲词汇与表达' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '0aa78557-441d-467a-8061-82a7dd1db6a4' AS id, '单词拼读' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '2725e229-c485-46b4-b06f-23a9724c320d' AS id, '外贸单词口语大全' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT 'e2adfb1f-a495-44f5-bde5-17c52de8fd2a' AS id, '多邻国听力单词' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT 'fb23e318-c790-4282-938c-432c58988a88' AS id, '英语教程期末考试单词' AS title, 'practical' AS from_category, NULL AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '7a4bd9e9-68b3-4669-a548-dd96b68abdf9' AS id, '音标(单词练习)' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '8dcd8d92-e7f3-40a6-bb93-2bba8544dc1b' AS id, '高级词汇与搭配' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '9b761332-e97c-43bf-849c-2e4d2bc68fd9' AS id, '速记中学小1500词自然拼读' AS title, 'practical' AS from_category, 'grammar_vocab' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '7c3ea1ac-cf78-407d-b99a-3c2eb7100bcd' AS id, '大猫分级：Band 1-2 自然拼读入门' AS title, 'graded_reading' AS from_category, 'big_cat' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '759b3f41-7a96-4be4-ac8c-b25094ba04a1' AS id, '儿童英语启蒙·生活主题系列' AS title, 'school_sync' AS from_category, 'grade_1' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '638bf484-909c-4204-932a-b5bfbc0f11ac' AS id, '幼儿启蒙英语' AS title, 'school_sync' AS from_category, 'grade_1' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT 'bf1e1dcb-b8c2-4c26-8d44-81426acd2259' AS id, '英语启蒙' AS title, 'school_sync' AS from_category, 'grade_1' AS from_sub, NULL AS to_category, NULL AS to_sub, 'REVIEW' AS action
  UNION ALL SELECT '54f9319a-b3b2-45f7-84ea-cad2df8a802e' AS id, 'TED科普-高中版（360单词）' AS title, 'exam_prep' AS from_category, 'gaokao' AS from_sub, NULL AS to_category, NULL AS to_sub, 'KEEP' AS action
  UNION ALL SELECT 'd5785a66-a16b-4186-92f9-49a46374355d' AS id, '500基础单词常用短剧' AS title, 'practical' AS from_category, 'daily_oral' AS from_sub, NULL AS to_category, NULL AS to_sub, 'KEEP' AS action
  UNION ALL SELECT '1d89bd33-1f02-4268-9253-1da6ce5d06eb' AS id, 'TED科普-初中版（280单词）' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, NULL AS to_category, NULL AS to_sub, 'KEEP' AS action
  UNION ALL SELECT '165af856-27f3-4198-a56b-9d894213205d' AS id, 'TED科普-小学版（200单词）' AS title, 'practical' AS from_category, 'listening_speaking' AS from_sub, NULL AS to_category, NULL AS to_sub, 'KEEP' AS action
  UNION ALL SELECT '037db965-5643-4a7d-b4d1-60c0d5213a9f' AS id, '美国家庭万用亲子英文8000句（已完结）含单词' AS title, 'practical' AS from_category, 'daily_oral' AS from_sub, NULL AS to_category, NULL AS to_sub, 'KEEP' AS action
) v LEFT JOIN courses c ON c.id = v.id
ORDER BY FIELD(v.action,'MOVE','REVIEW','KEEP'), v.id;

-- ============ 2. 当前分类总量（迁移前基线，迁移后必须完全一致） ============
SELECT COALESCE(category_key, '<NULL>') AS category_key, COUNT(*) AS cnt
FROM courses WHERE deleted_at IS NULL
GROUP BY category_key ORDER BY cnt DESC;

SELECT COUNT(*) AS live_courses_alive FROM courses WHERE deleted_at IS NULL;
SELECT COUNT(*) AS live_courses_published FROM courses WHERE deleted_at IS NULL AND is_published = 1;

-- ============ 3. 新分类当前是否有课（迁移前应为 0 或仅历史残留） ============
SELECT COALESCE(category_key,'<NULL>') AS category_key, COALESCE(sub_category_key,'<NULL>') AS sub_category_key, COUNT(*) AS cnt
FROM courses WHERE deleted_at IS NULL AND category_key IN ('beginner','vocabulary')
GROUP BY category_key, sub_category_key ORDER BY category_key, sub_category_key;

-- ============ 4. 迁移执行后校验（--apply 成功后运行） ============
-- 4a. 所有 MOVE 目标行必须已落到目标分类；应返回 0 行。
SELECT v.id, c.title, c.category_key, c.sub_category_key
FROM (
  SELECT 'b97c472a-f2b9-40bc-b654-4de6efc75bb5' AS id, 'beginner' AS to_category, 'pronunciation' AS to_sub
  UNION ALL SELECT '89722410-0365-48e9-81e2-5250e4f2f37c' AS id, 'beginner' AS to_category, 'pronunciation' AS to_sub
  UNION ALL SELECT '4c62cd0e-405f-4071-a83a-6959338bb914' AS id, 'beginner' AS to_category, 'starter_courses' AS to_sub
  UNION ALL SELECT '3a7f443d-680f-44f7-b9ca-9e410dfebd7e' AS id, 'beginner' AS to_category, 'starter_courses' AS to_sub
  UNION ALL SELECT '35dc17de-00a1-4ff2-a998-65269ff5844c' AS id, 'beginner' AS to_category, 'starter_courses' AS to_sub
  UNION ALL SELECT 'f64cdd27-9daf-4dd6-a35d-1f3aff53f605' AS id, 'beginner' AS to_category, 'starter_courses' AS to_sub
  UNION ALL SELECT 'a336c0ba-44ac-45a7-9847-d0cd4308fb94' AS id, 'beginner' AS to_category, 'basic_sentences' AS to_sub
  UNION ALL SELECT 'c929c5b1-db1d-4836-8924-1083250df17e' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'fc6b8ceb-f488-4b3e-9057-c078c8cf56b0' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '1212bc9b-14b9-449d-a9bf-975da615e3b3' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '8bb74b8e-3c8f-4f29-9a5c-fc6bd32e59ba' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'c65ac36f-6b9e-4259-b6d2-3c3e28b964dd' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '9dc77d33-0d7b-4a3f-aeb4-398cb0261bec' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'd0bcb7e7-b740-4e4b-ad46-4784090ed6f1' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'b6c96e97-62f4-4e97-8c35-4261ce300527' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '4345c5bb-6ec9-4b1b-866b-fcabef0935f6' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '572f5314-dc5d-48a3-9bdd-62015c064421' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '25240914-fbfe-469c-891a-b48c83476406' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'a2f8c634-28f6-4c54-af84-205a709dde32' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '3e152c24-292f-4489-8155-3e582957f7d3' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '1329365d-2ed6-4860-9f45-bb5572e58cb9' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '550d721a-98c9-4351-b067-f1375a9ab026' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '2db3dc14-0a1f-440a-9d82-f9ca8c7201f3' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '0c98882b-3853-4f9d-a36e-84bc70d179fb' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '041ee745-e3f9-4f93-9a4c-c5af4442a7ce' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'bef101f6-0bb1-4cae-a8b6-2a70402c0ae0' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '494647e7-7c92-49dc-9cce-0c6fe3917fd5' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '71cb991d-9972-41f0-a962-778a1e2b2aab' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '2f6a0185-9c7e-47b4-9527-cea53e60dc60' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '6afb73fd-5975-40ba-a007-1f29ff580bf3' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'fa7dc9a4-0734-42e2-ae9e-ed2c3b0f1462' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '3a04c51e-1a56-42a0-a0bf-5b31cd3c97bc' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '8d80946f-1846-4134-8c3e-0fab73530b42' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'f9330b3c-da78-4c2f-9b83-c98fd8c420e8' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '8ab4e5eb-b41f-4101-a59e-90707ef52e69' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '68285fc7-4d9f-431d-a7a1-f4858be2d463' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'e9d772b2-7cfd-405a-9fa6-466b7955edb8' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'e64849b5-08f7-4c91-9165-b2f727187fa0' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '78d46084-54eb-43d0-9534-700afd8f79e3' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '948291cd-e981-4a69-aacb-577859094e4a' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '096094e9-8550-4d8b-8d90-96d4c394dc26' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '85d03d0a-0db9-4e59-b8d5-39503a816493' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'e19d4536-dc32-4ac1-bc8f-577d71e6ca57' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '0f6ce6c4-1fd5-4928-bb03-f0f1d3e061a0' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'cee2f4c5-83cd-4668-b4a5-dc88f87a415d' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'abc4edd1-cbf0-4286-9c10-87806f45a765' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '7c19a741-de6e-4eef-9aaf-52c4e16ac2e8' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '3d6997a1-0b19-4623-b7bc-d59b8fef33ee' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '0fb947a3-fe7e-4bfa-bb8d-a0129e92814f' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '6ff9e80d-7442-4c92-a986-b1681191d795' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'd8724aab-2187-4983-b45d-95853b93e883' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '5291d783-8850-44a9-873f-34598ab070e5' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '58560958-c208-4d55-b063-f711e138082b' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '77429ea0-da00-40a5-917e-fd2090d40795' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '2e99d547-913d-497e-a43a-f23024445cfc' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'a5e1f6d5-3119-499c-9332-3994ad7178c1' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '11a8cdc9-de5c-4ac5-9b8e-da8d70390bb5' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '8cbda544-adb9-40cb-a482-ae2bf2f63e2b' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'e2a58be5-cff7-4917-8825-94738fa96f44' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'ba14d3e7-456e-4e94-a9dd-5477d8de2506' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'ecbe8c7e-c6fe-4dc7-84ca-71e5d3a533ce' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '34798ef8-aed1-43eb-a4fe-b6fbabf2deb0' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '0157fc50-61c0-4374-99ae-28672aeb8817' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'e10dff92-b0e0-4d28-a5cc-380748d40263' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'f0281bd3-2d4e-4837-b19a-8037a2d067a4' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '489702e4-5df1-48ea-91fc-681bc1bad2fe' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '1e184a63-d2b6-4f6d-ae5b-99eeec006906' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '1d5337be-87fc-439b-ab9f-c90550d51dc2' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '00d401b5-24bb-4cb8-b84b-b6ba6680646a' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '0b2f5ef7-c550-4909-ac70-e06c8943b01a' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'f64a1928-d683-495b-a294-c340fdb49ed4' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '36def101-3272-45c1-95db-775f17396c4e' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'def526eb-c4b7-45f4-b008-d0ba949ebef9' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'b4de2ccf-d19f-43b3-a741-2f618ac61201' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '886fd75f-0000-4df0-9796-2457984aaf33' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '1b981eec-280f-431c-9f17-6aed74e3247d' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '6fa38a40-9404-497c-a0a9-c5935f6b7870' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '8d0f3b33-e1f2-4b66-9954-193401e70efb' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'ca76071e-587d-4b01-bb06-9d8b3a72ea6e' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '03a32c46-6c3b-4ec1-a1bf-2199937543e5' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'e002b5bf-02d3-4c21-a770-8d4618e82da6' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '3492fff1-2a1e-461f-b7dc-bf83c3d1a551' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '1134046c-ca65-47c3-9608-d7c506be08bf' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'eb5608f4-6102-4684-8cc3-7308ea6b6ff2' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '50601c7c-5ba0-46f7-b5e9-c7ae3f2706f0' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'de9ac1dd-06f2-49ec-a030-9a95ca0dd384' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '5e5fa476-1cc4-4beb-874c-01f045815902' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '632ca1f5-d606-43e5-9841-1cbf135454d3' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT '7fa9b778-7fd0-439a-a5ef-473ddff1b5c2' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '9acb693d-91fe-45dd-9118-2ebf27c09f0b' AS id, 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'd7198ad1-6db3-491e-b01b-2cea9e9ff5ce' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '87011e6c-8e69-4e1c-8a0e-7c5b2af0d471' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '022e04a4-6e51-43fd-8235-94bcd17b4dbc' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '007d696c-960e-4b17-b7a0-d798c772f9ae' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'bcca1501-008e-4103-afa6-d21ca9118660' AS id, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'cad7b8bd-cc32-461f-8652-81154476bec8' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '00ea460d-f482-4178-9d93-a375f4a90d87' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '4f728334-fd87-428b-85f2-ffbfa4d452f5' AS id, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'b329e284-3d6f-40f1-b40a-c0b0d271a65e' AS id, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT '7a7cef6a-476e-42b3-9ab9-d6463c47633b' AS id, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'f4084e9c-f631-431f-9e04-abb07f2d1ab8' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '4f72f612-04dc-402c-b370-0d3879265d92' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '044365b6-6fbc-45d9-b71d-edb1a4f5c51d' AS id, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT '33a1b3fa-befb-4b3e-8bc2-12ba9de89b39' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '163b1cfc-3e6d-4ba0-8906-d49a41dff395' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT '0183d99b-4a1d-4f08-9d4d-9e77be987942' AS id, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'e595d419-1733-4601-9e3c-025f9456f4c1' AS id, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT '6391f5ff-7f18-436c-b3af-945a67121fbc' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '223304ff-a4dc-4abc-9edb-3932db3e1aa9' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '942cf382-a7ef-4b74-86b6-4432bdbf3886' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '172dba7c-96fc-45f7-9f8b-f22afb780443' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '00ec0335-6fc6-4191-b885-3d0cf1c97660' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT '972e61b1-aae8-45e0-9c12-73404bb58f4b' AS id, 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'c5d6df6b-9e51-469e-86ae-39e9bf59cb90' AS id, 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT '726dc455-36d7-415c-9856-da55a0b62e46' AS id, 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
) v JOIN courses c ON c.id = v.id
WHERE NOT (c.category_key <=> v.to_category) OR NOT (c.sub_category_key <=> v.to_sub)
   OR c.deleted_at IS NOT NULL;

-- 4b. 零基础/背单词 迁移后分布（期望值 = 下列 to_* 计数）
SELECT category_key, sub_category_key, COUNT(*) AS cnt FROM courses
WHERE deleted_at IS NULL AND category_key IN ('beginner','vocabulary')
GROUP BY category_key, sub_category_key ORDER BY category_key, sub_category_key;

-- 4c. 期望分布（供逐行比对 4b）
SELECT to_category AS category_key, to_sub AS sub_category_key, COUNT(*) AS expected_cnt
FROM (
  SELECT 'beginner' AS to_category, 'pronunciation' AS to_sub
  UNION ALL SELECT 'beginner' AS to_category, 'pronunciation' AS to_sub
  UNION ALL SELECT 'beginner' AS to_category, 'starter_courses' AS to_sub
  UNION ALL SELECT 'beginner' AS to_category, 'starter_courses' AS to_sub
  UNION ALL SELECT 'beginner' AS to_category, 'starter_courses' AS to_sub
  UNION ALL SELECT 'beginner' AS to_category, 'starter_courses' AS to_sub
  UNION ALL SELECT 'beginner' AS to_category, 'basic_sentences' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'exam_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'school_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'practical_vocab' AS to_sub
  UNION ALL SELECT 'vocabulary' AS to_category, 'basic_vocab' AS to_sub
) x GROUP BY to_category, to_sub ORDER BY category_key, sub_category_key;

-- ============ 5. 原始分类不再包含已迁走的课程 ============
-- 5a. 上述 MOVE 行若仍留在原分类，说明迁移漏行；应返回 0 行。
SELECT v.id, c.title, c.category_key, c.sub_category_key
FROM (
  SELECT 'b97c472a-f2b9-40bc-b654-4de6efc75bb5' AS id, 'practical' AS from_category, 'listening_speaking' AS from_sub
  UNION ALL SELECT '89722410-0365-48e9-81e2-5250e4f2f37c' AS id, 'practical' AS from_category, 'listening_speaking' AS from_sub
  UNION ALL SELECT '4c62cd0e-405f-4071-a83a-6959338bb914' AS id, 'practical' AS from_category, 'daily_oral' AS from_sub
  UNION ALL SELECT '3a7f443d-680f-44f7-b9ca-9e410dfebd7e' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT '35dc17de-00a1-4ff2-a998-65269ff5844c' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT 'f64cdd27-9daf-4dd6-a35d-1f3aff53f605' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT 'a336c0ba-44ac-45a7-9847-d0cd4308fb94' AS id, 'practical' AS from_category, 'daily_oral' AS from_sub
  UNION ALL SELECT 'c929c5b1-db1d-4836-8924-1083250df17e' AS id, 'school_sync' AS from_category, 'grade_7' AS from_sub
  UNION ALL SELECT 'fc6b8ceb-f488-4b3e-9057-c078c8cf56b0' AS id, 'school_sync' AS from_category, NULL AS from_sub
  UNION ALL SELECT '1212bc9b-14b9-449d-a9bf-975da615e3b3' AS id, 'school_sync' AS from_category, NULL AS from_sub
  UNION ALL SELECT '8bb74b8e-3c8f-4f29-9a5c-fc6bd32e59ba' AS id, 'school_sync' AS from_category, NULL AS from_sub
  UNION ALL SELECT 'c65ac36f-6b9e-4259-b6d2-3c3e28b964dd' AS id, 'school_sync' AS from_category, 'vocational' AS from_sub
  UNION ALL SELECT '9dc77d33-0d7b-4a3f-aeb4-398cb0261bec' AS id, 'school_sync' AS from_category, 'grade_5' AS from_sub
  UNION ALL SELECT 'd0bcb7e7-b740-4e4b-ad46-4784090ed6f1' AS id, 'school_sync' AS from_category, 'grade_5' AS from_sub
  UNION ALL SELECT 'b6c96e97-62f4-4e97-8c35-4261ce300527' AS id, 'school_sync' AS from_category, 'grade_8' AS from_sub
  UNION ALL SELECT '4345c5bb-6ec9-4b1b-866b-fcabef0935f6' AS id, 'school_sync' AS from_category, 'grade_8' AS from_sub
  UNION ALL SELECT '572f5314-dc5d-48a3-9bdd-62015c064421' AS id, 'school_sync' AS from_category, 'grade_1' AS from_sub
  UNION ALL SELECT '25240914-fbfe-469c-891a-b48c83476406' AS id, 'school_sync' AS from_category, 'grade_3' AS from_sub
  UNION ALL SELECT 'a2f8c634-28f6-4c54-af84-205a709dde32' AS id, 'school_sync' AS from_category, 'grade_2' AS from_sub
  UNION ALL SELECT '3e152c24-292f-4489-8155-3e582957f7d3' AS id, 'school_sync' AS from_category, 'high_school' AS from_sub
  UNION ALL SELECT '1329365d-2ed6-4860-9f45-bb5572e58cb9' AS id, 'school_sync' AS from_category, 'high_school' AS from_sub
  UNION ALL SELECT '550d721a-98c9-4351-b067-f1375a9ab026' AS id, 'school_sync' AS from_category, 'high_school' AS from_sub
  UNION ALL SELECT '2db3dc14-0a1f-440a-9d82-f9ca8c7201f3' AS id, 'school_sync' AS from_category, 'grade_7' AS from_sub
  UNION ALL SELECT '0c98882b-3853-4f9d-a36e-84bc70d179fb' AS id, 'school_sync' AS from_category, 'grade_7' AS from_sub
  UNION ALL SELECT '041ee745-e3f9-4f93-9a4c-c5af4442a7ce' AS id, 'school_sync' AS from_category, NULL AS from_sub
  UNION ALL SELECT 'bef101f6-0bb1-4cae-a8b6-2a70402c0ae0' AS id, 'school_sync' AS from_category, 'grade_8' AS from_sub
  UNION ALL SELECT '494647e7-7c92-49dc-9cce-0c6fe3917fd5' AS id, 'school_sync' AS from_category, 'grade_8' AS from_sub
  UNION ALL SELECT '71cb991d-9972-41f0-a962-778a1e2b2aab' AS id, 'school_sync' AS from_category, 'grade_9' AS from_sub
  UNION ALL SELECT '2f6a0185-9c7e-47b4-9527-cea53e60dc60' AS id, 'school_sync' AS from_category, 'grade_9' AS from_sub
  UNION ALL SELECT '6afb73fd-5975-40ba-a007-1f29ff580bf3' AS id, 'school_sync' AS from_category, 'high_school' AS from_sub
  UNION ALL SELECT 'fa7dc9a4-0734-42e2-ae9e-ed2c3b0f1462' AS id, 'school_sync' AS from_category, 'grade_5' AS from_sub
  UNION ALL SELECT '3a04c51e-1a56-42a0-a0bf-5b31cd3c97bc' AS id, 'school_sync' AS from_category, 'grade_6' AS from_sub
  UNION ALL SELECT '8d80946f-1846-4134-8c3e-0fab73530b42' AS id, 'school_sync' AS from_category, 'grade_9' AS from_sub
  UNION ALL SELECT 'f9330b3c-da78-4c2f-9b83-c98fd8c420e8' AS id, 'exam_prep' AS from_category, 'zhongkao' AS from_sub
  UNION ALL SELECT '8ab4e5eb-b41f-4101-a59e-90707ef52e69' AS id, 'exam_prep' AS from_category, 'zhuan_sheng_ben' AS from_sub
  UNION ALL SELECT '68285fc7-4d9f-431d-a7a1-f4858be2d463' AS id, 'exam_prep' AS from_category, 'zhongkao' AS from_sub
  UNION ALL SELECT 'e9d772b2-7cfd-405a-9fa6-466b7955edb8' AS id, 'exam_prep' AS from_category, 'tem_4_8' AS from_sub
  UNION ALL SELECT 'e64849b5-08f7-4c91-9165-b2f727187fa0' AS id, 'exam_prep' AS from_category, 'tem_4_8' AS from_sub
  UNION ALL SELECT '78d46084-54eb-43d0-9534-700afd8f79e3' AS id, 'exam_prep' AS from_category, 'zhongkao' AS from_sub
  UNION ALL SELECT '948291cd-e981-4a69-aacb-577859094e4a' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '096094e9-8550-4d8b-8d90-96d4c394dc26' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '85d03d0a-0db9-4e59-b8d5-39503a816493' AS id, 'exam_prep' AS from_category, 'postgraduate' AS from_sub
  UNION ALL SELECT 'e19d4536-dc32-4ac1-bc8f-577d71e6ca57' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT '0f6ce6c4-1fd5-4928-bb03-f0f1d3e061a0' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT 'cee2f4c5-83cd-4668-b4a5-dc88f87a415d' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT 'abc4edd1-cbf0-4286-9c10-87806f45a765' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '7c19a741-de6e-4eef-9aaf-52c4e16ac2e8' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '3d6997a1-0b19-4623-b7bc-d59b8fef33ee' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT '0fb947a3-fe7e-4bfa-bb8d-a0129e92814f' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT '6ff9e80d-7442-4c92-a986-b1681191d795' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT 'd8724aab-2187-4983-b45d-95853b93e883' AS id, 'exam_prep' AS from_category, 'gaokao' AS from_sub
  UNION ALL SELECT '5291d783-8850-44a9-873f-34598ab070e5' AS id, 'exam_prep' AS from_category, 'gaokao' AS from_sub
  UNION ALL SELECT '58560958-c208-4d55-b063-f711e138082b' AS id, 'exam_prep' AS from_category, 'gaokao' AS from_sub
  UNION ALL SELECT '77429ea0-da00-40a5-917e-fd2090d40795' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '2e99d547-913d-497e-a43a-f23024445cfc' AS id, 'exam_prep' AS from_category, 'ket' AS from_sub
  UNION ALL SELECT 'a5e1f6d5-3119-499c-9332-3994ad7178c1' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT '11a8cdc9-de5c-4ac5-9b8e-da8d70390bb5' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '8cbda544-adb9-40cb-a482-ae2bf2f63e2b' AS id, 'exam_prep' AS from_category, 'pet' AS from_sub
  UNION ALL SELECT 'e2a58be5-cff7-4917-8825-94738fa96f44' AS id, 'exam_prep' AS from_category, 'gaokao' AS from_sub
  UNION ALL SELECT 'ba14d3e7-456e-4e94-a9dd-5477d8de2506' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT 'ecbe8c7e-c6fe-4dc7-84ca-71e5d3a533ce' AS id, 'exam_prep' AS from_category, 'zhongkao' AS from_sub
  UNION ALL SELECT '34798ef8-aed1-43eb-a4fe-b6fbabf2deb0' AS id, 'exam_prep' AS from_category, 'gre' AS from_sub
  UNION ALL SELECT '0157fc50-61c0-4374-99ae-28672aeb8817' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT 'e10dff92-b0e0-4d28-a5cc-380748d40263' AS id, 'exam_prep' AS from_category, 'ket' AS from_sub
  UNION ALL SELECT 'f0281bd3-2d4e-4837-b19a-8037a2d067a4' AS id, 'exam_prep' AS from_category, 'pet' AS from_sub
  UNION ALL SELECT '489702e4-5df1-48ea-91fc-681bc1bad2fe' AS id, 'exam_prep' AS from_category, 'zhuan_sheng_ben' AS from_sub
  UNION ALL SELECT '1e184a63-d2b6-4f6d-ae5b-99eeec006906' AS id, 'exam_prep' AS from_category, 'zhuan_sheng_ben' AS from_sub
  UNION ALL SELECT '1d5337be-87fc-439b-ab9f-c90550d51dc2' AS id, 'exam_prep' AS from_category, 'zhongkao' AS from_sub
  UNION ALL SELECT '00d401b5-24bb-4cb8-b84b-b6ba6680646a' AS id, 'exam_prep' AS from_category, 'zhongkao' AS from_sub
  UNION ALL SELECT '0b2f5ef7-c550-4909-ac70-e06c8943b01a' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT 'f64a1928-d683-495b-a294-c340fdb49ed4' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '36def101-3272-45c1-95db-775f17396c4e' AS id, 'exam_prep' AS from_category, NULL AS from_sub
  UNION ALL SELECT 'def526eb-c4b7-45f4-b008-d0ba949ebef9' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT 'b4de2ccf-d19f-43b3-a741-2f618ac61201' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '886fd75f-0000-4df0-9796-2457984aaf33' AS id, 'exam_prep' AS from_category, 'toeic' AS from_sub
  UNION ALL SELECT '1b981eec-280f-431c-9f17-6aed74e3247d' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT '6fa38a40-9404-497c-a0a9-c5935f6b7870' AS id, 'exam_prep' AS from_category, 'zhuan_sheng_ben' AS from_sub
  UNION ALL SELECT '8d0f3b33-e1f2-4b66-9954-193401e70efb' AS id, 'exam_prep' AS from_category, 'postgraduate' AS from_sub
  UNION ALL SELECT 'ca76071e-587d-4b01-bb06-9d8b3a72ea6e' AS id, 'exam_prep' AS from_category, 'postgraduate' AS from_sub
  UNION ALL SELECT '03a32c46-6c3b-4ec1-a1bf-2199937543e5' AS id, 'exam_prep' AS from_category, 'cet_4_6' AS from_sub
  UNION ALL SELECT 'e002b5bf-02d3-4c21-a770-8d4618e82da6' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT '3492fff1-2a1e-461f-b7dc-bf83c3d1a551' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT '1134046c-ca65-47c3-9608-d7c506be08bf' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT 'eb5608f4-6102-4684-8cc3-7308ea6b6ff2' AS id, 'exam_prep' AS from_category, 'ielts_toefl' AS from_sub
  UNION ALL SELECT '50601c7c-5ba0-46f7-b5e9-c7ae3f2706f0' AS id, 'exam_prep' AS from_category, 'gaokao' AS from_sub
  UNION ALL SELECT 'de9ac1dd-06f2-49ec-a030-9a95ca0dd384' AS id, 'exam_prep' AS from_category, 'gaokao' AS from_sub
  UNION ALL SELECT '5e5fa476-1cc4-4beb-874c-01f045815902' AS id, 'exam_prep' AS from_category, 'gaokao' AS from_sub
  UNION ALL SELECT '632ca1f5-d606-43e5-9841-1cbf135454d3' AS id, 'exam_prep' AS from_category, 'gaokao' AS from_sub
  UNION ALL SELECT '7fa9b778-7fd0-439a-a5ef-473ddff1b5c2' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '9acb693d-91fe-45dd-9118-2ebf27c09f0b' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT 'd7198ad1-6db3-491e-b01b-2cea9e9ff5ce' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT '87011e6c-8e69-4e1c-8a0e-7c5b2af0d471' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT '022e04a4-6e51-43fd-8235-94bcd17b4dbc' AS id, 'practical' AS from_category, 'listening_speaking' AS from_sub
  UNION ALL SELECT '007d696c-960e-4b17-b7a0-d798c772f9ae' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT 'bcca1501-008e-4103-afa6-d21ca9118660' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT 'cad7b8bd-cc32-461f-8652-81154476bec8' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '00ea460d-f482-4178-9d93-a375f4a90d87' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '4f728334-fd87-428b-85f2-ffbfa4d452f5' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT 'b329e284-3d6f-40f1-b40a-c0b0d271a65e' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '7a7cef6a-476e-42b3-9ab9-d6463c47633b' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT 'f4084e9c-f631-431f-9e04-abb07f2d1ab8' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '4f72f612-04dc-402c-b370-0d3879265d92' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '044365b6-6fbc-45d9-b71d-edb1a4f5c51d' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '33a1b3fa-befb-4b3e-8bc2-12ba9de89b39' AS id, 'practical' AS from_category, 'daily_oral' AS from_sub
  UNION ALL SELECT '163b1cfc-3e6d-4ba0-8906-d49a41dff395' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '0183d99b-4a1d-4f08-9d4d-9e77be987942' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT 'e595d419-1733-4601-9e3c-025f9456f4c1' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '6391f5ff-7f18-436c-b3af-945a67121fbc' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '223304ff-a4dc-4abc-9edb-3932db3e1aa9' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '942cf382-a7ef-4b74-86b6-4432bdbf3886' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT '172dba7c-96fc-45f7-9f8b-f22afb780443' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT '00ec0335-6fc6-4191-b885-3d0cf1c97660' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT '972e61b1-aae8-45e0-9c12-73404bb58f4b' AS id, 'practical' AS from_category, 'classic_textbooks' AS from_sub
  UNION ALL SELECT 'c5d6df6b-9e51-469e-86ae-39e9bf59cb90' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
  UNION ALL SELECT '726dc455-36d7-415c-9856-da55a0b62e46' AS id, 'practical' AS from_category, 'grammar_vocab' AS from_sub
) v JOIN courses c ON c.id = v.id
WHERE (c.category_key <=> v.from_category) AND (c.sub_category_key <=> v.from_sub);

-- 5b. 原分类迁后总量（应与第 2 节对应分类相减后一致）
SELECT COALESCE(category_key,'<NULL>') AS category_key, COUNT(*) AS cnt
FROM courses WHERE deleted_at IS NULL
GROUP BY category_key ORDER BY cnt DESC;
