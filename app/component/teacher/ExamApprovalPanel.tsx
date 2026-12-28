'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../db'

interface GradeSubmission {
    id: number
    student_id: number
    first_name: string | null
    last_name: string | null
    matiere: string
    faculty: string
    year_study: number
    session: number
    academic_year: string | null
    homework_score: number | null
    intra_score: number | null
    final_score: number | null
    total_score: number | null
    pass_grade: number | null
}

interface ExamApprovalPanelProps {
    faculty: string
    year: string
    session: string
}

export default function ExamApprovalPanel({ faculty, year, session }: ExamApprovalPanelProps) {
    const [rows, setRows] = useState<GradeSubmission[]>([])
    const [loading, setLoading] = useState(true)
    const [workingId, setWorkingId] = useState<number | null>(null)
    const [approvingAll, setApprovingAll] = useState(false)
    const [errorMessage, setErrorMessage] = useState('')
    const [notice, setNotice] = useState('')

    const fetchSubmissions = useCallback(async () => {
        let query = supabase
            .from('exam_grade_submissions')
            .select('*')
            .eq('is_verified', false)
            .order('last_name')
        if (faculty) query = query.eq('faculty', faculty)
        if (year) query = query.eq('year_study', Number(year))
        if (session) query = query.eq('session', Number(session))

        const { data, error } = await query
        return { data, error }
    }, [faculty, session, year])

    const refreshSubmissions = useCallback(async () => {
        setLoading(true)
        setErrorMessage('')
        try {
            const { data, error } = await fetchSubmissions()
            if (error) setErrorMessage(error.message)
            else setRows((data ?? []) as GradeSubmission[])
        } catch (error) {
            setErrorMessage(error instanceof Error ? error.message : 'Impossible de charger les notes.')
        } finally {
            setLoading(false)
        }
    }, [fetchSubmissions])

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            try {
                const { data, error } = await fetchSubmissions()
                if (cancelled) return
                if (error) setErrorMessage(error.message)
                else setRows((data ?? []) as GradeSubmission[])
            } catch (error) {
                if (!cancelled) setErrorMessage(error instanceof Error ? error.message : 'Impossible de charger les notes.')
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        void load()
        return () => {
            cancelled = true
        }
    }, [fetchSubmissions])

    const approveOne = async (row: GradeSubmission) => {
        setWorkingId(row.id)
        setErrorMessage('')
        setNotice('')
        try {
            const { error } = await supabase.rpc('approve_exam_grade', { p_exam_id: row.id })
            if (error) setErrorMessage(error.message)
            else {
                setNotice(`Note de ${row.last_name ?? ''} ${row.first_name ?? ''} confirmée.`)
                await refreshSubmissions()
            }
        } catch (error) {
            setErrorMessage(error instanceof Error ? error.message : 'La confirmation a échoué.')
        } finally {
            setWorkingId(null)
        }
    }

    const approveAll = async () => {
        if (!faculty || !year || !session) return
        if (!window.confirm(`Confirmer toutes les notes en attente pour ${faculty}, année ${year}, session ${session} ?`)) return

        setApprovingAll(true)
        setErrorMessage('')
        setNotice('')
        try {
            const { data, error } = await supabase.rpc('approve_exam_grades', {
                p_faculty: faculty,
                p_year: Number(year),
                p_session: Number(session)
            })
            if (error) setErrorMessage(error.message)
            else setNotice(`${data ?? 0} note(s) confirmée(s).`)
            await refreshSubmissions()
        } catch (error) {
            setErrorMessage(error instanceof Error ? error.message : 'La confirmation groupée a échoué.')
        } finally {
            setApprovingAll(false)
        }
    }

    return (
        <section className="rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-gray-100 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h2 className="text-lg font-semibold text-gray-900">Vérification des notes</h2>
                    <p className="mt-1 text-sm text-gray-600">Les notes confirmées sont verrouillées pour les enseignants.</p>
                </div>
                <button
                    type="button"
                    onClick={approveAll}
                    disabled={!faculty || !year || !session || rows.length === 0 || approvingAll || loading}
                    className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-gray-300"
                >
                    {approvingAll ? 'Confirmation...' : 'Confirmer toutes les notes'}
                </button>
            </div>

            {(errorMessage || notice) && (
                <p role={errorMessage ? 'alert' : 'status'} className={`mx-5 mt-4 rounded-lg px-4 py-3 text-sm ${errorMessage ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>
                    {errorMessage || notice}
                </p>
            )}

            {loading ? (
                <p className="p-6 text-sm text-gray-500">Chargement des notes en attente...</p>
            ) : rows.length === 0 ? (
                <p className="p-6 text-sm text-gray-500">Aucune note en attente pour les filtres sélectionnés.</p>
            ) : (
                <div className="divide-y divide-gray-100">
                    {rows.map((row) => (
                        <article key={row.id} className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0">
                                <h3 className="font-semibold text-gray-900">{row.last_name} {row.first_name}</h3>
                                <p className="text-sm text-gray-600">
                                    {row.matiere} · {row.faculty} · Année {row.year_study} · Session {row.session}
                                    {row.academic_year ? ` · ${row.academic_year}` : ''}
                                </p>
                                <p className="mt-2 text-sm text-gray-700">
                                    Devoir: {row.homework_score ?? '—'}/10 · Intra: {row.intra_score ?? '—'}/45 · Final: {row.final_score ?? '—'}/45
                                    {' · Total: '}{row.total_score ?? '—'}/100
                                </p>
                                {row.pass_grade === null && (
                                    <p className="mt-1 text-sm text-red-700">Le seuil de réussite n’est pas configuré pour cette matière.</p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => void approveOne(row)}
                                disabled={workingId !== null || approvingAll || row.total_score === null || row.pass_grade === null}
                                className="shrink-0 rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"
                            >
                                {workingId === row.id ? 'Confirmation...' : 'Confirmer cette note'}
                            </button>
                        </article>
                    ))}
                </div>
            )}
        </section>
    )
}
