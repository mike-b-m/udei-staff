import { describe, expect, it } from 'vitest'
import { getLatestResultsBySubject, subjectKey, type CourseResult } from '../app/component/schedule/types'

const result = (id: number, matiere: string, year: number, status: CourseResult['result_status']): CourseResult => ({
  id,
  student_id: 1,
  matiere,
  faculty: 'Science',
  year_study: year,
  session: 1,
  academic_year: null,
  final_score: 60,
  pass_grade: 50,
  result_status: status
})

describe('schedule course history', () => {
  it('matches course names regardless of accents and case', () => {
    expect(subjectKey('  ÉCONOMIE  ')).toBe('economie')
  })

  it('keeps only the latest result for each course', () => {
    const latest = getLatestResultsBySubject([
      result(4, 'Algebra', 2, 'failed'),
      result(3, 'Biology', 1, 'passed'),
      result(2, 'ALGEBRA', 1, 'passed')
    ])

    expect(latest.map(item => [item.matiere, item.year_study])).toEqual([
      ['Algebra', 2],
      ['Biology', 1]
    ])
  })
})
