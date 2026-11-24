-- SMS 验证码用途隔离；旧记录默认 login，滚动发布兼容旧客户端。
ALTER TABLE verification_codes
  ADD COLUMN purpose VARCHAR(32) NOT NULL DEFAULT 'login' AFTER code;

CREATE INDEX idx_verification_codes_phone_purpose
  ON verification_codes (phone, purpose, created_at);
