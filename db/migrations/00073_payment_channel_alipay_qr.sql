-- 收银台改版（2026-11）：PC 端支付宝改成「当面付预下单 + 本站画二维码」
--
-- `payment_channel` 是 MySQL ENUM，取值集合在 00070 里被收窄为
-- ('native','jsapi','h5','alipay_wap','alipay_page')。新增的 alipay_qr
-- 必须同步改列定义，否则 ORDER 写入直接报 "Data truncated for column"。
--
-- 与 00070 一样**手工执行**（本仓库迁移不进自动流水线）：
--   mysql -u root -p typenow < db/migrations/00073_payment_channel_alipay_qr.sql
--
-- 回滚：把 enum 改回 ('native','jsapi','h5','alipay_wap','alipay_page') 即可，
-- 但需先确认没有 alipay_qr 的历史行（`SELECT COUNT(*) FROM payment_orders WHERE payment_channel='alipay_qr'`），
-- 否则回滚会把那些行截断成空值报错。

ALTER TABLE `payment_orders`
  MODIFY COLUMN `payment_channel` enum('native','jsapi','h5','alipay_qr','alipay_wap','alipay_page') NOT NULL DEFAULT 'native';
