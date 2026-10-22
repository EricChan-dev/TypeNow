-- 新版微信商家转账：一笔提现对应一个只含数字/字母的 out_bill_no，状态由查单/回调收口。
ALTER TABLE withdrawal_requests
  ADD COLUMN out_bill_no VARCHAR(32) NULL,
  ADD COLUMN wx_transfer_state VARCHAR(32) NULL,
  ADD COLUMN wx_package_info TEXT NULL,
  ADD UNIQUE INDEX uk_wr_out_bill_no (out_bill_no);
