-- 00070: 支付宝支付 + 分账（2026-11-07）
--
-- 背景：微信 H5 支付需要「企业」主体，本账号是个体工商户，开不出来。
-- 于是手机浏览器（非微信）这条流量此前只能看到一张扫不了的二维码。
-- 用户决策：手机浏览器走支付宝 H5（wap），微信内继续 JSAPI；
-- 佣金改「支付当场分账」，直接打给合伙人支付宝。
--
-- 三张表各加一组列，全部可空/有默认值，**不需要回填**：
--   users.alipay_*          合伙人收款账户与分账关系状态
--   payment_orders.provider/pay_url/alipay_* 渠道与跳转地址
--   partner_commissions.settle_no/settled_at/settled 状态
--
-- 执行顺序：**必须先执行本迁移，再部署代码**。
-- 代码上线后会 select 这些列，列不存在会让下单、佣金、推广中心同时报错。
--
-- 回滚（不推荐，会丢分账记录）：DROP COLUMN 即可；payment_channel 的
-- 扩值无法简单回滚（MySQL 不支持收缩 enum），但旧值不受影响。

ALTER TABLE `users`
  ADD COLUMN `alipay_account` varchar(100) DEFAULT NULL COMMENT '合伙人支付宝收款账号（手机号/邮箱）' AFTER `partner_agreed_at`,
  ADD COLUMN `alipay_real_name` varchar(32) DEFAULT NULL COMMENT '支付宝实名姓名，分账校验用' AFTER `alipay_account`,
  ADD COLUMN `alipay_bound_at` datetime DEFAULT NULL AFTER `alipay_real_name`,
  ADD COLUMN `alipay_relation_bound` tinyint(1) NOT NULL DEFAULT 0 COMMENT '分账关系是否已在支付宝侧绑定成功' AFTER `alipay_bound_at`;

ALTER TABLE `payment_orders`
  MODIFY COLUMN `payment_channel` enum('native','jsapi','h5','alipay_wap','alipay_page') NOT NULL DEFAULT 'native',
  ADD COLUMN `provider` varchar(16) NOT NULL DEFAULT 'wechat' COMMENT 'wechat / alipay' AFTER `payment_channel`,
  ADD COLUMN `pay_url` text COMMENT '支付宝网关闭包后的跳转地址' AFTER `provider`;

ALTER TABLE `partner_commissions`
  MODIFY COLUMN `status` enum('cooling','available','withdrawn','clawed_back','redeemed','settled') NOT NULL DEFAULT 'available',
  ADD COLUMN `settle_no` varchar(64) DEFAULT NULL COMMENT '支付宝分账单号（幂等键）' AFTER `status`,
  ADD COLUMN `settled_at` datetime DEFAULT NULL AFTER `settle_no`;
