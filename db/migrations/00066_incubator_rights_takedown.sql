-- 课程孵化间：版权声明 + 下架（2026-11）
--
-- 背景见 docs/incubator-design-2026-11.md §9「版权与合规」：
--   1. 建项目第一步必须勾选「我拥有该素材的版权，或已取得授权」，并填来源
--      （自制 / 授权方 / 公版）；勾选记录进 incubator_projects；
--   2. 用户课默认 noindex，不进 sitemap，不参与视频货架的自然排序；
--   3. 下架通道：后台一键下架，保留审计记录。
--
-- 三样合并成一次 DDL：
--   · rights_basis / rights_claimed_at —— 版权声明（§9.1 的记账位）
--   · taken_down_at / takedown_reason  —— 下架时间与原因（§9.3 的审计位）
--   · status 增加 'archived' —— 下架后的项目状态（与设计稿的状态机对齐）
--
-- 为什么把 'archived' 放进 status 而不是删项目：下架要「保留审计记录」，
-- 删掉那行等于把当初是谁、按什么依据过审的痕迹一并抹掉。
--
-- 手工执行（仓库没有迁移执行器）：
--   mysql -u typenow -p typenow < 00066_incubator_rights_takedown.sql
--
-- ⚠️ 本文件**不可重复执行**：MySQL 8 的 ADD COLUMN 没有 IF NOT EXISTS，
--    重复跑会报 1060 Duplicate column name。重跑前先看 SHOW COLUMNS。

ALTER TABLE `incubator_projects`
  MODIFY COLUMN `status` ENUM('draft','review','approved','rejected','failed','archived')
    NOT NULL DEFAULT 'draft' COMMENT '草稿→待审→通过/驳回；failed=解析失败；archived=已下架',
  ADD COLUMN `rights_basis` ENUM('self','licensed','public-domain') NULL
    COMMENT '建项目时声明的版权依据：自制/已获授权/公版' AFTER `source_name`,
  ADD COLUMN `rights_claimed_at` DATETIME NULL
    COMMENT '勾选版权声明的时间（审计留痕）' AFTER `rights_basis`,
  ADD COLUMN `taken_down_at` DATETIME NULL
    COMMENT '下架时间' AFTER `course_id`,
  ADD COLUMN `takedown_reason` VARCHAR(255) NULL
    COMMENT '下架原因' AFTER `taken_down_at`;

-- 回滚（只在确实要回退时执行；会丢版权与下架痕迹）：
--   ALTER TABLE `incubator_projects`
--     MODIFY COLUMN `status` ENUM('draft','review','approved','rejected','failed')
--       NOT NULL DEFAULT 'draft',
--     DROP COLUMN `rights_basis`,
--     DROP COLUMN `rights_claimed_at`,
--     DROP COLUMN `taken_down_at`,
--     DROP COLUMN `takedown_reason`;
