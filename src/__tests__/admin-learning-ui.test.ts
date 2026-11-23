import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('后台用户学习概况', () => {
  it('用户详情独立展示学习概况', () => {
    const page = readFileSync('src/app/admin/users/[id]/page.tsx', 'utf8')
    expect(page).toContain('<UserLearningOverview')
    const component = readFileSync('src/components/admin/UserLearningOverview.tsx', 'utf8')
    for (const text of ['学习天数', '学习课程数', '练过的不同句子', '练习热力图', '最近练习']) expect(component).toContain(text)
    expect(component).toContain('/learning?year=')
    expect(component).toContain('热力图加载失败')
    expect(component).toContain('学习课程加载失败')
    expect(component).toContain('用户端热力图可能使用金币等其他口径')
    expect(component).toContain('周一至周日')
  })
})
