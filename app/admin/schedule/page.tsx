'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/app/component/db'
import { useFaculties } from '@/app/component/student-infos/useFaculties'
import {
  getLatestResultsBySubject,
  SCHEDULE_DAYS,
  subjectKey,
  type CourseResult,
  type CourseScheduleEntry
} from '@/app/component/schedule/types'
import { getAcademicStartYear, getAcademicYearLabel } from '@/app/lib/student-intake'

interface CourseOption {
  id: number
  courses: string
  year: number
  session: number
  pass_grade: number | null
  hour_session: number | null
  session_subjet: number | null
}

interface ProfessorOption {
  id: number
  prof_id: string
  matiere: string
  year_study: number
  session: number
  full_name: string
}

interface StudentStatusRow {
  id: number
  student_id: number
  year_study: number
  academic_year: string
}

interface StudentRow {
  id: number
  first_name: string
  last_name: string
  email: string | null
  phone_number: string | null
  student_code: string | null
}

interface MessageDraft {
  student: StudentRow
  subject: string
  body: string
}

interface ProfileRow {
  id: string
  full_name: string | null
  email: string | null
}

function getWhatsAppNumber(phone: string | null): string {
  const digits = (phone || '').replace(/\D/g, '')
  return digits.length === 8 ? `509${digits}` : digits
}

function buildEmailHref(email: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export default function ScheduleManagementPage() {
  const { faculties, facultyNames } = useFaculties()
  const [faculty, setFaculty] = useState('')
  const [yearStudy, setYearStudy] = useState('1')
  const [session, setSession] = useState('1')
  const [academicYear, setAcademicYear] = useState('')
  const [userRole, setUserRole] = useState<string | null>(null)
  const [schedule, setSchedule] = useState<CourseScheduleEntry[]>([])
  const [courses, setCourses] = useState<CourseOption[]>([])
  const [professors, setProfessors] = useState<ProfessorOption[]>([])
  const [students, setStudents] = useState<StudentRow[]>([])
  const [results, setResults] = useState<CourseResult[]>([])
  const [courseId, setCourseId] = useState('')
  const [professorAssignmentId, setProfessorAssignmentId] = useState('')
  const [dayOfWeek, setDayOfWeek] = useState('1')
  const [hoursPerSession, setHoursPerSession] = useState('')
  const [totalSessions, setTotalSessions] = useState('')
  const [isRetake, setIsRetake] = useState(false)
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([])
  const [drafts, setDrafts] = useState<MessageDraft[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const selectedFaculty = faculties.find(item => item.faculty === faculty)
  const durationYears = selectedFaculty?.duration_years ?? null
  const availableYears = durationYears
    ? Array.from({ length: durationYears }, (_, index) => index + 1)
    : [1, 2, 3, 4, 5]
  const selectedCourse = courses.find(course => course.id === Number(courseId))
  const availableProfessors = selectedCourse
    ? professors.filter(professor => subjectKey(professor.matiere) === subjectKey(selectedCourse.courses))
    : []
  const canManage = ['admin', 'administration'].includes(userRole || '')
  const courseNameById = useMemo(
    () => new Map(courses.map(course => [course.id, course.courses])),
    [courses]
  )

  useEffect(() => {
    let active = true
    const loadRole = async () => {
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError) {
        if (active) setError(userError.message)
        return
      }
      if (!user) return
      const { data, error: profileError } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle()
      if (profileError) {
        if (active) setError(profileError.message)
        return
      }
      if (active) setUserRole(data?.role ?? null)
    }

    void loadRole()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!faculty || !yearStudy || !durationYears) {
      setAcademicYear('')
      return
    }
    const suggestedYear = getAcademicYearLabel(
      getAcademicStartYear(new Date()),
      Number(yearStudy),
      durationYears
    )
    setAcademicYear(suggestedYear || '')
  }, [faculty, yearStudy, durationYears])

  useEffect(() => {
    let active = true

    const load = async () => {
      if (!faculty || !yearStudy || !session || !academicYear) {
        setSchedule([])
        setCourses([])
        setProfessors([])
        setStudents([])
        setResults([])
        setLoading(false)
        return
      }

      setLoading(true)
      setError('')
      try {
        const [scheduleResult, courseResult, assignmentResult, statusResult] = await Promise.all([
          supabase
            .from('course_schedule')
            .select('*')
            .eq('faculty', faculty)
            .eq('year_study', Number(yearStudy))
            .eq('session', Number(session))
            .eq('academic_year', academicYear)
            .order('day_of_week'),
          supabase
            .from('course_program_catalog')
            .select('id, courses, year, session, pass_grade, hour_session, session_subjet')
            .eq('faculty', faculty)
            .order('year')
            .order('courses'),
          supabase
            .from('prof_assignment')
            .select('id, prof_id, matiere, year_study, session')
            .eq('faculty', faculty),
          supabase
            .from('student_status')
            .select('id, student_id, year_study, academic_year')
            .eq('faculty', faculty)
            .eq('year_study', Number(yearStudy))
            .eq('academic_year', academicYear)
            .order('id', { ascending: false })
        ])

        const queryError = scheduleResult.error || courseResult.error || assignmentResult.error || statusResult.error
        if (queryError) throw queryError
        if (!active) return

        const courseRows = (courseResult.data ?? []) as CourseOption[]
        const assignmentRows = assignmentResult.data ?? []
        const statusRows = (statusResult.data ?? []) as StudentStatusRow[]
        const profIds = [...new Set(assignmentRows.map(row => row.prof_id as string))]

        const [profileResult, studentResult] = await Promise.all([
          profIds.length > 0
            ? supabase.from('profiles').select('id, full_name, email').in('id', profIds)
            : Promise.resolve({ data: [], error: null }),
          statusRows.length > 0
            ? supabase
                .from('student')
                .select('id, first_name, last_name, email, phone_number, student_code')
                .in('id', [...new Set(statusRows.map(row => row.student_id))])
                .order('last_name')
            : Promise.resolve({ data: [], error: null })
        ])
        if (profileResult.error) throw profileResult.error
        if (studentResult.error) throw studentResult.error
        if (!active) return

        const profileById = new Map(
          ((profileResult.data ?? []) as ProfileRow[]).map(profile => [
            profile.id,
            profile.full_name || profile.email || profile.id
          ])
        )
        const professorOptions = assignmentRows.map(row => ({
          id: row.id as number,
          prof_id: row.prof_id as string,
          matiere: row.matiere as string,
          year_study: Number(row.year_study),
          session: Number(row.session),
          full_name: profileById.get(row.prof_id as string) || 'Teacher'
        }))
        const studentsById = new Map<number, StudentRow>()
        for (const student of (studentResult.data ?? []) as StudentRow[]) {
          studentsById.set(student.id, student)
        }

        const studentIds = [...studentsById.keys()]
        const resultQuery = studentIds.length > 0
          ? await supabase
              .from('student_course_results')
              .select('*')
              .eq('faculty', faculty)
              .in('student_id', studentIds)
          : { data: [], error: null }
        if (resultQuery.error) throw resultQuery.error
        if (!active) return

        setSchedule((scheduleResult.data ?? []) as CourseScheduleEntry[])
        setCourses(courseRows)
        setProfessors(professorOptions)
        setStudents([...studentsById.values()])
        setResults((resultQuery.data ?? []) as CourseResult[])
        setSelectedStudentIds([])
        setDrafts([])
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load schedules.')
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    return () => {
      active = false
    }
  }, [faculty, yearStudy, session, academicYear])

  const handleFacultyChange = (value: string) => {
    setFaculty(value)
    setYearStudy('1')
    setSession('1')
    setCourseId('')
    setProfessorAssignmentId('')
  }

  const handleAddSchedule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canManage || !selectedCourse || !professorAssignmentId || !academicYear) {
      setError('Select a course, teacher, faculty, study year, and academic year.')
      return
    }

    const teacher = availableProfessors.find(item => item.id === Number(professorAssignmentId))
    const hours = Number(hoursPerSession)
    const sessions = Number(totalSessions)
    if (!teacher || !Number.isFinite(hours) || hours <= 0 || !Number.isInteger(sessions) || sessions <= 0) {
      setError('Enter a valid teacher, positive hours, and a positive whole number of sessions.')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')
    const { data: { user } } = await supabase.auth.getUser()
    const { error: insertError } = await supabase.from('course_schedule').insert({
      faculty,
      year_study: Number(yearStudy),
      session: Number(session),
      academic_year: academicYear,
      course_program_assignment_id: selectedCourse.id,
      prof_id: teacher.prof_id,
      teacher_name: teacher.full_name,
      day_of_week: Number(dayOfWeek),
      hours_per_session: hours,
      total_sessions: sessions,
      is_retake: isRetake,
      created_by: user?.id ?? null
    })

    if (insertError) {
      setError(insertError.message)
    } else {
      setMessage('Schedule entry added.')
      setCourseId('')
      setProfessorAssignmentId('')
      setHoursPerSession('')
      setTotalSessions('')
      setIsRetake(false)
      const { data, error: refreshError } = await supabase
        .from('course_schedule')
        .select('*')
        .eq('faculty', faculty)
        .eq('year_study', Number(yearStudy))
        .eq('session', Number(session))
        .eq('academic_year', academicYear)
        .order('day_of_week')
      if (refreshError) setError(refreshError.message)
      else setSchedule((data ?? []) as CourseScheduleEntry[])
    }
    setSaving(false)
  }

  const handleDeleteSchedule = async (id: number) => {
    if (!canManage || !window.confirm('Remove this timetable entry?')) return
    setDeletingId(id)
    setError('')
    const { error: deleteError } = await supabase.from('course_schedule').delete().eq('id', id)
    if (deleteError) setError(deleteError.message)
    else setSchedule(current => current.filter(entry => entry.id !== id))
    setDeletingId(null)
  }

  const toggleStudent = (id: number) => {
    setSelectedStudentIds(current =>
      current.includes(id) ? current.filter(studentId => studentId !== id) : [...current, id]
    )
    setDrafts([])
  }

  const toggleAllStudents = () => {
    const allSelected = students.length > 0 && students.every(student => selectedStudentIds.includes(student.id))
    setSelectedStudentIds(allSelected ? [] : students.map(student => student.id))
    setDrafts([])
  }

  const prepareDrafts = () => {
    const selectedStudents = students.filter(student => selectedStudentIds.includes(student.id))
    const nextDrafts = selectedStudents.map(student => {
      const previousResults = getLatestResultsBySubject(
        results.filter(result => result.student_id === student.id && result.year_study < Number(yearStudy))
      )
      const failedSubjects = new Set(
        previousResults
          .filter(result => result.result_status === 'failed')
          .map(result => subjectKey(result.matiere))
      )
      const studentSchedule = schedule.filter(entry =>
        !entry.is_retake ||
        failedSubjects.has(subjectKey(courseNameById.get(entry.course_program_assignment_id) || ''))
      )
      const scheduledRetakes = new Set(
        studentSchedule
          .filter(entry => entry.is_retake)
          .map(entry => subjectKey(courseNameById.get(entry.course_program_assignment_id) || ''))
      )
      const unscheduledFailures = previousResults.filter(result =>
        result.result_status === 'failed' && !scheduledRetakes.has(subjectKey(result.matiere))
      )
      const lines = studentSchedule.map(entry => {
        const courseName = courseNameById.get(entry.course_program_assignment_id) || 'Course'
        const label = entry.is_retake ? `Retake: ${courseName}` : courseName
        return `- ${label} — ${SCHEDULE_DAYS[entry.day_of_week - 1]}, ${entry.hours_per_session} hours/session, ${entry.total_sessions} sessions, session ${entry.session}, teacher: ${entry.teacher_name}`
      })
      if (unscheduledFailures.length > 0) {
        lines.push(
          ...unscheduledFailures.map(result => `- Retake needed: ${result.matiere} (timetable not published yet)`)
        )
      }

      const body = [
        `Hello ${student.first_name},`,
        '',
        `Your schedule for ${faculty}, study year ${yearStudy}, ${academicYear}:`,
        '',
        ...(lines.length > 0 ? lines : ['No schedule entries have been published yet.']),
        '',
        'Please contact the school office if you have questions.'
      ].join('\n')

      return {
        student,
        subject: `UDEI schedule — ${faculty} — ${academicYear}`,
        body
      }
    })
    setDrafts(nextDrafts)
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 p-4 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="rounded-2xl bg-gradient-to-r from-slate-900 to-blue-900 p-6 text-white shadow-xl">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold sm:text-3xl">Student schedules</h1>
              <p className="mt-2 max-w-2xl text-sm text-blue-100">
                Manage weekly subject schedules and prepare individual email or WhatsApp drafts for a class.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-sm">
              <Link href="/admin/program" className="rounded-lg bg-white/10 px-4 py-2 font-semibold hover:bg-white/20">Manage subjects</Link>
              <Link href="/admin/manage" className="rounded-lg bg-white/10 px-4 py-2 font-semibold hover:bg-white/20">Assign teachers</Link>
            </div>
          </div>
        </header>

        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
        {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{message}</p>}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-bold text-slate-900">Class and academic year</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-semibold text-slate-700">
              Faculty
              <select value={faculty} onChange={event => handleFacultyChange(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                <option value="">Select faculty</option>
                {facultyNames.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Study year
              <select value={yearStudy} onChange={event => setYearStudy(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                {availableYears.map(year => <option key={year} value={year}>Year {year}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Session
              <select value={session} onChange={event => setSession(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                <option value="1">Session 1</option>
                <option value="2">Session 2</option>
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Academic year
              <input value={academicYear} onChange={event => setAcademicYear(event.target.value)} placeholder="e.g. 2026-2030" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </label>
          </div>
          {faculty && !durationYears && <p className="mt-3 text-sm text-amber-700">Set this faculty’s completion duration in Payment → Tarification to get the study-year options.</p>}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Add schedule entry</h2>
              <p className="text-sm text-slate-500">Subjects and teachers come from the program and professor assignments.</p>
            </div>
          </div>
          {canManage ? (
            <form onSubmit={handleAddSchedule} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-sm font-semibold text-slate-700 lg:col-span-2">
                Subject
                <select value={courseId} onChange={event => {
                  const nextId = event.target.value
                  const nextCourse = courses.find(course => course.id === Number(nextId))
                  setCourseId(nextId)
                  setProfessorAssignmentId('')
                  setHoursPerSession(nextCourse?.hour_session?.toString() || '')
                  setTotalSessions(nextCourse?.session_subjet?.toString() || '')
                }} required className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                  <option value="">Select subject</option>
                  {courses.map(course => (
                    <option key={course.id} value={course.id}>
                      {course.courses} · program year {course.year} · session {course.session}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-semibold text-slate-700 lg:col-span-2">
                Teacher
                <select value={professorAssignmentId} onChange={event => setProfessorAssignmentId(event.target.value)} required disabled={!selectedCourse} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 disabled:bg-slate-100">
                  <option value="">Select assigned teacher</option>
                  {availableProfessors.map(professor => (
                    <option key={professor.id} value={professor.id}>
                      {professor.full_name} · year {professor.year_study} · session {professor.session}
                    </option>
                  ))}
                </select>
                {selectedCourse && availableProfessors.length === 0 && (
                  <span className="mt-1 block text-xs font-normal text-amber-700">Assign a teacher to this subject in Academic Management first.</span>
                )}
              </label>
              <label className="text-sm font-semibold text-slate-700">
                Day
                <select value={dayOfWeek} onChange={event => setDayOfWeek(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                  {SCHEDULE_DAYS.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}
                </select>
              </label>
              <label className="text-sm font-semibold text-slate-700">
                Hours per session
                <input type="number" min="0.25" step="0.25" required value={hoursPerSession} onChange={event => setHoursPerSession(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
              </label>
              <label className="text-sm font-semibold text-slate-700">
                Total sessions
                <input type="number" min="1" step="1" required value={totalSessions} onChange={event => setTotalSessions(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
              </label>
              <label className="flex items-center gap-2 self-end rounded-lg bg-amber-50 px-3 py-3 text-sm font-semibold text-amber-900">
                <input type="checkbox" checked={isRetake} onChange={event => setIsRetake(event.target.checked)} className="h-4 w-4 accent-amber-600" />
                Retake schedule only
              </label>
              <div className="sm:col-span-2 lg:col-span-4">
                <button type="submit" disabled={saving || !faculty || !academicYear} className="min-h-11 rounded-lg bg-blue-700 px-5 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                  {saving ? 'Saving…' : 'Add schedule entry'}
                </button>
              </div>
            </form>
          ) : (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">Your role can view schedules but cannot change them.</p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Published schedule</h2>
              <p className="text-sm text-slate-500">{faculty || 'Select a faculty'} · Year {yearStudy} · {academicYear || 'Academic year not set'}</p>
            </div>
            {loading && <span className="text-sm text-slate-500">Loading…</span>}
          </div>
          {schedule.length === 0 && !loading ? (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">No entries for this class and session yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Teacher</th>
                    <th className="px-4 py-3">Day</th>
                    <th className="px-4 py-3">Hours</th>
                    <th className="px-4 py-3">Total sessions</th>
                    <th className="px-4 py-3">Type</th>
                    {canManage && <th className="px-4 py-3">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {schedule.map(entry => (
                    <tr key={entry.id}>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {courseNameById.get(entry.course_program_assignment_id) || 'Course'}
                        {entry.is_retake && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Retake</span>}
                      </td>
                      <td className="px-4 py-3">{entry.teacher_name}</td>
                      <td className="px-4 py-3">{SCHEDULE_DAYS[entry.day_of_week - 1]}</td>
                      <td className="px-4 py-3">{entry.hours_per_session} / session</td>
                      <td className="px-4 py-3">{entry.total_sessions}</td>
                      <td className="px-4 py-3">Session {entry.session}</td>
                      {canManage && (
                        <td className="px-4 py-3">
                          <button onClick={() => void handleDeleteSchedule(entry.id)} disabled={deletingId === entry.id} className="rounded-md bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50">
                            {deletingId === entry.id ? 'Removing…' : 'Remove'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Share schedules</h2>
              <p className="text-sm text-slate-500">Select individual students or everyone in this class. Each recipient gets a separate, prefilled draft.</p>
            </div>
            <button type="button" onClick={toggleAllStudents} disabled={students.length === 0} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {students.length > 0 && students.every(student => selectedStudentIds.includes(student.id)) ? 'Clear selection' : 'Select all'}
            </button>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="w-12 px-4 py-3">Select</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map(student => (
                  <tr key={student.id}>
                    <td className="px-4 py-3">
                      <input type="checkbox" checked={selectedStudentIds.includes(student.id)} onChange={() => toggleStudent(student.id)} aria-label={`Select ${student.first_name} ${student.last_name}`} className="h-4 w-4 accent-blue-700" />
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{student.last_name} {student.first_name}</td>
                    <td className="px-4 py-3 text-slate-600">{student.email || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{student.phone_number || '—'}</td>
                  </tr>
                ))}
                {students.length === 0 && !loading && (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No students enrolled in this class and academic year.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={prepareDrafts} disabled={selectedStudentIds.length === 0} className="mt-4 min-h-11 rounded-lg bg-emerald-700 px-5 py-2.5 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
            Prepare messages for selected ({selectedStudentIds.length})
          </button>

          {drafts.length > 0 && (
            <div className="mt-5 space-y-3">
              {drafts.map(draft => {
                const phone = getWhatsAppNumber(draft.student.phone_number)
                return (
                  <div key={draft.student.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold text-slate-900">{draft.student.last_name} {draft.student.first_name}</p>
                      <p className="text-xs text-slate-500">{draft.student.student_code || draft.student.email || 'Student'}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {draft.student.email ? (
                        <a href={buildEmailHref(draft.student.email, draft.subject, draft.body)} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
                          Open email draft
                        </a>
                      ) : (
                        <span className="rounded-lg bg-slate-100 px-4 py-2 text-sm text-slate-500">No email</span>
                      )}
                      {phone ? (
                        <a href={`https://wa.me/${phone}?text=${encodeURIComponent(draft.body)}`} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800">
                          Open WhatsApp draft
                        </a>
                      ) : (
                        <span className="rounded-lg bg-slate-100 px-4 py-2 text-sm text-slate-500">No phone</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
