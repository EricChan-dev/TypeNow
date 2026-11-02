/**
 * 图片魔数嗅探（**唯一实现**）。
 *
 * 用途：服务端在落盘前核对"这真的是图片"，不信任客户端声明的 `file.type` ——
 * 声明可以是任何字符串，文件头骗不了人。
 *
 * 为什么抽成共享模块：课程封面上传（api/admin/upload/image）与推广申请附件
 * （api/partner/apply）都要这一份判断。两份拷贝的后果不是"多几行代码"，而是
 * **哪天补了新格式只改了一处**：一个入口能传 WebP、另一个不能，用户看到的是
 * 随机失败。
 *
 * 只认四种位图：JPEG / PNG / GIF / WebP。没加 SVG —— 它是 XML，会带脚本，
 * 放进可被 HTML 上下文渲染的位置就是 XSS。
 */

export type SniffedImageMime = "image/jpeg" | "image/png" | "image/gif" | "image/webp"

/** 返回真实 MIME；无法识别返回 null（调用方应当拒绝）。 */
export function sniffImageType(buf: Buffer): SniffedImageMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg"
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png"
  }
  if (buf.length >= 4 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return "image/gif"
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp"
  }
  return null
}
