// 外部课程包来源的站点配置：不写进仓库，放在 .pack-source.json（已 gitignore）或环境变量里。
import fs from "node:fs";

let file = {};
try { file = JSON.parse(fs.readFileSync(".pack-source.json", "utf8")); } catch {}

export const SITE = process.env.PACK_SITE || file.site || "";
export const API = process.env.PACK_API || file.api || "";
export const COOKIE_NAME = process.env.PACK_COOKIE_NAME || file.cookieName || "";
export const COOKIE_VALUE = process.env.PACK_COOKIE || file.cookie || "";
export const ASSET_HOST = process.env.PACK_ASSET_HOST || file.assetHost || "";
