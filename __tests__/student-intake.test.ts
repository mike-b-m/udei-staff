import { describe, expect, it } from 'vitest'
import {
  getAcademicStartYear,
  getAcademicYearLabel,
  normalizeStudentText
} from '../app/lib/student-intake'

describe('student intake formatting', () => {
  it('normalizes spaces and formats names and text fields', () => {
    expect(normalizeStudentText('last_name', '  jean   pierre ')).toBe('JEAN PIERRE')
    expect(normalizeStudentText('first_name', '  mARIE   cLaIRE ')).toBe('Marie Claire')
    expect(normalizeStudentText('adress', '  rue   du   port ')).toBe('Rue Du Port')
    expect(normalizeStudentText('email', '  USER@EXAMPLE.COM ')).toBe('user@example.com')
  })
})

describe('student academic years', () => {
  it('uses September as the academic-year rollover', () => {
    expect(getAcademicStartYear(new Date(2026, 7, 31))).toBe(2025)
    expect(getAcademicStartYear(new Date(2026, 8, 1))).toBe(2026)
  })

  it('labels each study year using the faculty program duration', () => {
    expect(getAcademicYearLabel(2026, 1, 4)).toBe('2026-2030')
    expect(getAcademicYearLabel(2026, 2, 4)).toBe('2025-2029')
    expect(getAcademicYearLabel(2026, 3, 4)).toBe('2024-2028')
    expect(getAcademicYearLabel(2026, 5, 4)).toBeNull()
  })
})
