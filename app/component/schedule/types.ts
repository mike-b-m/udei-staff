export const SCHEDULE_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday'
] as const

export interface CourseScheduleEntry {
  id: number
  faculty: string
  year_study: number
  session: number
  academic_year: string
  course_program_assignment_id: number
  prof_id: string
  teacher_name: string
  day_of_week: number
  hours_per_session: number
  total_sessions: number
  is_retake: boolean
}

export interface CourseResult {
  id: number
  student_id: number
  matiere: string
  faculty: string | null
  year_study: number
  session: number | null
  academic_year: string | null
  final_score: number
  pass_grade: number
  result_status: 'failed' | 'redo' | 'passed'
}

export function subjectKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleLowerCase()
}

export function getLatestResultsBySubject(results: CourseResult[]): CourseResult[] {
  const ordered = [...results].sort((left, right) =>
    right.year_study - left.year_study ||
    (right.session ?? 0) - (left.session ?? 0) ||
    right.id - left.id
  )
  const seen = new Set<string>()

  return ordered.filter(result => {
    const key = subjectKey(result.matiere)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
