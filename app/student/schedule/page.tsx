'use client'

import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/app/component/db'
import {
  getLatestResultsBySubject,
  SCHEDULE_DAYS,
  subjectKey,
  type CourseResult,
  type CourseScheduleEntry
} from '@/app/component/schedule/types'

interface StudentStatus {
  id: number
  faculty: string
  year_study: number
  academic_year: string
}

interface CourseRow {
  id: number
  courses: string
}

export default function StudentSchedulePage() {
  const [schedule, setSchedule] = useState<CourseScheduleEntry[]>([])
  const [results, setResults] = useState<CourseResult[]>([])
  const [courseNames, setCourseNames] = useState<Record<number, string>>({})
  const [status, setStatus] = useState<StudentStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    const loadSchedule = async () => {
      setLoading(true)
      setError('')

      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser()
        if (userError) throw userError
        if (!user?.email) throw new Error('Connectez-vous avec votre compte étudiant pour voir votre horaire.')

        const { data: student, error: studentError } = await supabase
          .from('student')
          .select('id, faculty')
          .eq('email', user.email)
          .maybeSingle()
        if (studentError) throw studentError
        if (!student) throw new Error('Aucun dossier étudiant n’est associé à ce compte.')

        const { data: currentStatus, error: statusError } = await supabase
          .from('student_status')
          .select('id, faculty, year_study, academic_year')
          .eq('student_id', student.id)
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (statusError) throw statusError
        if (!currentStatus) {
          if (active) setStatus(null)
          return
        }

        const [scheduleResult, courseResult, gradeResult] = await Promise.all([
          supabase
            .from('course_schedule')
            .select('*')
            .eq('faculty', currentStatus.faculty)
            .eq('year_study', currentStatus.year_study)
            .eq('academic_year', currentStatus.academic_year)
            .order('day_of_week')
            .order('session'),
          supabase
            .from('course_program_catalog')
            .select('id, courses')
            .eq('faculty', currentStatus.faculty),
          supabase
            .from('student_course_results')
            .select('*')
            .eq('student_id', student.id)
            .eq('faculty', currentStatus.faculty)
        ])

        if (scheduleResult.error) throw scheduleResult.error
        if (courseResult.error) throw courseResult.error
        if (gradeResult.error) throw gradeResult.error
        if (!active) return

        const names: Record<number, string> = {}
        for (const course of (courseResult.data ?? []) as CourseRow[]) {
          names[course.id] = course.courses
        }

        setStatus(currentStatus as StudentStatus)
        setSchedule((scheduleResult.data ?? []) as CourseScheduleEntry[])
        setCourseNames(names)
        setResults((gradeResult.data ?? []) as CourseResult[])
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Impossible de charger votre horaire.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadSchedule()
    return () => {
      active = false
    }
  }, [])

  const latestResults = useMemo(() => getLatestResultsBySubject(results), [results])
  const priorResults = useMemo(
    () => latestResults.filter(result => status && result.year_study < status.year_study),
    [latestResults, status]
  )
  const failedCourses = priorResults.filter(result => result.result_status === 'failed')
  const passedCourses = priorResults.filter(result => result.result_status === 'passed')
  const examRedoCourses = priorResults.filter(result => result.result_status === 'redo')

  const visibleSchedule = schedule.filter(entry => {
    if (!entry.is_retake) return true
    const courseName = courseNames[entry.course_program_assignment_id]
    return failedCourses.some(result => subjectKey(result.matiere) === subjectKey(courseName || ''))
  })
  const scheduledRetakes = new Set(
    visibleSchedule
      .filter(entry => entry.is_retake)
      .map(entry => subjectKey(courseNames[entry.course_program_assignment_id] || ''))
  )
  const unscheduledFailures = failedCourses.filter(
    result => !scheduledRetakes.has(subjectKey(result.matiere))
  )

  if (loading) {
    return <div className="mx-auto max-w-5xl p-6 text-center text-slate-600">Loading your schedule…</div>
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <header className="rounded-2xl bg-gradient-to-r from-blue-700 to-indigo-600 p-6 text-white shadow-lg">
        <h1 className="text-2xl font-bold sm:text-3xl">My Schedule</h1>
        <p className="mt-2 text-sm text-blue-100">
          {status
            ? `${status.faculty} · Study year ${status.year_study} · ${status.academic_year}`
            : 'Your current enrollment schedule'}
        </p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error}</p>}

      {!error && !status && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
          Your enrollment year is not set yet. Please contact the school office.
        </p>
      )}

      {status && (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4">
              <h2 className="text-xl font-bold text-slate-900">Current timetable</h2>
              <p className="text-sm text-slate-500">Retake courses appear here only when staff has added them to this year’s schedule.</p>
            </div>
            {visibleSchedule.length === 0 ? (
              <p className="rounded-lg bg-slate-50 p-4 text-slate-600">No schedule has been published for your class yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Subject</th>
                      <th className="px-4 py-3">Teacher</th>
                      <th className="px-4 py-3">Day</th>
                      <th className="px-4 py-3">Hours / session</th>
                      <th className="px-4 py-3">Total sessions</th>
                      <th className="px-4 py-3">Session</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleSchedule.map(entry => (
                      <tr key={entry.id}>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {courseNames[entry.course_program_assignment_id] || 'Course'}
                          {entry.is_retake && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Retake</span>}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{entry.teacher_name}</td>
                        <td className="px-4 py-3 text-slate-700">{SCHEDULE_DAYS[entry.day_of_week - 1]}</td>
                        <td className="px-4 py-3 text-slate-700">{entry.hours_per_session}</td>
                        <td className="px-4 py-3 text-slate-700">{entry.total_sessions}</td>
                        <td className="px-4 py-3 text-slate-700">{entry.session}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {unscheduledFailures.length > 0 && (
            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <h2 className="font-bold text-amber-950">Courses to retake</h2>
              <p className="mt-1 text-sm text-amber-900">These courses are failed, but do not have a retake timetable entry yet.</p>
              <ul className="mt-3 list-inside list-disc text-sm text-amber-950">
                {unscheduledFailures.map(result => (
                  <li key={`${result.id}-${result.matiere}`}>{result.matiere} · score {result.final_score}</li>
                ))}
              </ul>
            </section>
          )}

          {examRedoCourses.length > 0 && (
            <section className="rounded-2xl border border-blue-200 bg-blue-50 p-5">
              <h2 className="font-bold text-blue-950">Exams to redo</h2>
              <ul className="mt-3 list-inside list-disc text-sm text-blue-900">
                {examRedoCourses.map(result => (
                  <li key={`${result.id}-${result.matiere}`}>{result.matiere} · score {result.final_score} (pass grade {result.pass_grade})</li>
                ))}
              </ul>
            </section>
          )}

          {passedCourses.length > 0 && (
            <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
              <h2 className="font-bold text-emerald-900">Previously passed courses</h2>
              <ul className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
                {passedCourses.map(result => (
                  <li key={`${result.id}-${result.matiere}`} className="rounded-lg bg-emerald-50 px-3 py-2">
                    {result.matiere} · study year {result.year_study} · {result.final_score}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}
