import { describe, expect, it } from 'vitest'
import { parseLearningYear, calendarCells } from '../lib/admin-learning-stats'

describe('用户学习概况年份', () => {
  it('接受有效年份并拒绝越界及非整数', () => {
    expect(parseLearningYear('2024', 2026)).toBe(2024)
    expect(parseLearningYear('1999', 2026)).toBeNull()
    expect(parseLearningYear('2027', 2026)).toBeNull()
    expect(parseLearningYear('2024.5', 2026)).toBeNull()
  })
  it('缺少年份时默认当前年', () => expect(parseLearningYear(null, 2026)).toBe(2026))
  it('按周一至周日对齐年份并覆盖闰年', () => {
    const cells = calendarCells(2023, [])
    expect(cells.slice(0, 6)).toEqual(Array(6).fill(null))
    expect(cells[6]).toEqual({date:'2023-01-01',count:0})
    expect(calendarCells(2024, [{date:'2024-02-29',count:3}])).toContainEqual({date:'2024-02-29',count:3})
  })
})
