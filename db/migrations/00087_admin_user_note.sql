-- 00087: 用户表增加「后台内部备注」列（运营 / 客服便签）。
--
-- 为什么需要：用户管理里此前没有一个地方能写「这个人是谁、为什么特殊」——昵称是
-- 用户自己的、改一次就冲掉，来源字段是机器归因的。结果这类信息只能记在别处，
-- 用户一多就对不上号（2026-11 用户提出）。
--
-- 安全性：纯新增可空列，不参与任何业务判定，用户端接口一律不 select 它，
-- 因此存量行与新注册用户都是 NULL，行为与迁移前完全一致。
--
-- 重复执行：会报 ERROR 1060 Duplicate column name，属预期（已在线上则为空操作）。
-- 回滚：ALTER TABLE `users` DROP COLUMN `admin_note`;
ALTER TABLE `users`
  ADD COLUMN `admin_note` TEXT NULL
  COMMENT '后台内部备注（仅管理端可见，见 src/lib/db/schema.ts 与 00087 注释）';
