/**
 * 知识库后台写入侧的两个小工具（slug 规范化与 tags 解析）。
 *
 * 单独成文件的原因很实际：Next.js 的 route.ts 只允许导出路由处理器
 * （GET/POST/PUT/DELETE 等），把工具函数塞进去会直接构建报错；
 * 而列表路由与单条路由两处都要用同一套规范化口径，所以抽出来共用。
 */

/**
 * slug 规范化：小写、非字母数字转连字符、去首尾与重复连字符、截断 128。
 *
 * 不做音译：中文标题转出来的 slug 会变成空串，此时由调用方报错让人显式填写
 * （猜出来的拼音 slug 一旦定了就是永久 URL，猜错比要求填写更糟）。
 */
export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128)
}

/**
 * tags 解析：接受数组（脚本/JSON 提交）或逗号分隔字符串（表单输入），
 * 中英文逗号与顿号都当分隔符，最多 12 个，空则返回 null（列可空）。
 */
export function parseKnowledgeTags(raw: unknown): string[] | null {
  if (Array.isArray(raw)) {
    const tags = raw.map((t) => String(t ?? "").trim()).filter(Boolean)
    return tags.length > 0 ? tags.slice(0, 12) : null
  }
  if (typeof raw === "string") {
    const tags = raw
      .split(/[,，、]/)
      .map((t) => t.trim())
      .filter(Boolean)
    return tags.length > 0 ? tags.slice(0, 12) : null
  }
  return null
}
