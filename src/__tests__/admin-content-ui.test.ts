import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('内容分析后台页面', () => {
  it('暴露三个分析区块以及独立错误状态', () => {
    const page = readFileSync('src/app/admin/content-analytics/page.tsx', 'utf8')
    for (const text of ['课程热度', '模块热度', '用户画像', '加载失败', 'includeReview']) expect(page).toContain(text)
    expect(readFileSync('src/lib/refine/resources.tsx','utf8')).toContain('/admin/content-analytics')
    for (const text of ['EChart', '课时排行', '课程趋势', '模块访问趋势']) expect(page).toContain(text)
    expect(page).toContain('其他包含登录、定价等未单独分类的全站页面')
  })
})
