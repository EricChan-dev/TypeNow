-- 00079_media_links.sql
-- 后台素材库：只登记外部图片/视频链接，不存文件本体。
--
-- 背景（2026-11-20 实测这台生产机）：
--   · 公网出口 3 Mbps（固定带宽），全站共享 —— 一个 10MB 视频独占出口约 27 秒；
--   · 40G 系统盘剩 22G，MySQL 与站点同盘，盘满即全站宕机；
--   · 现有 public/uploads 是给课程封面用的站内文件，部署时受保护
--     （scripts/deploy_artifacts.py 的 PROTECTED），不适合塞运营素材。
-- 所以素材本体放对象存储 / B 站 / 其他 CDN，这里只留一行访问地址。
--
-- 字段取舍：
--   · kind 只有 image / video 两种，用 varchar(16) 而不是 ENUM —— 以后加
--     audio/pdf 不用改表结构（ENUM 改值要 DDL，历史上被这个坑过）；
--   · url 给到 1024：B 站、公众号素材库的分享链接常带几百字符参数；
--   · note 500：写用途 / 来源 / 授权说明；
--   · deletedAt 软删：外链可能已被别的页面引用，留痕才能追溯谁在什么时候加的。
--
-- 索引：
--   · (kind)：列表按类型筛选；
--   · (created_at)：默认按添加时间倒序。
--   两个都是小表上的普通索引，写入成本可以忽略（预计几百到几千行）。
--
-- 是否需要手动执行：需要。仓库没有迁移执行器（见 db/README.md）。

CREATE TABLE IF NOT EXISTS `media_links` (
  `id` varchar(36) NOT NULL DEFAULT (UUID()),
  `kind` varchar(16) NOT NULL,
  `url` varchar(1024) NOT NULL,
  `title` varchar(128) NOT NULL,
  `note` varchar(500) DEFAULT NULL,
  `sort_order` int NOT NULL DEFAULT 0,
  `created_by` varchar(36) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_media_links_kind` (`kind`),
  KEY `idx_media_links_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
