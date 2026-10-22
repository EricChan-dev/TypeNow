-- 微信支付渠道：JSAPI / H5 支付及同应用 openid 校验所需字段。
ALTER TABLE users
  ADD COLUMN wechat_openid_appid VARCHAR(64) NULL AFTER wechat_openid;

ALTER TABLE payment_orders
  ADD COLUMN payment_channel ENUM('native', 'jsapi', 'h5') NOT NULL DEFAULT 'native' AFTER code_url,
  ADD COLUMN h5_url TEXT NULL AFTER payment_channel,
  ADD COLUMN payer_openid VARCHAR(100) NULL AFTER h5_url;
