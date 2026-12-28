'use client'
import { supabase } from "../db";
import { useState, useEffect } from "react";
import { exportToCSV, printHTML, generateBulletinHTML } from "../export/exportUtils";
import { useAuth } from "../provider/AuthProvider";

interface TeacherInputProps {
    session: number | string | null 
    name: string | number | any
    matiere: string | null
    year: number | string | null
    id: number 
    faculty: string | null
    academicYear?: string | null
}

interface TeacherInputWithPassgradeProps extends TeacherInputProps {
    passgrade?: number | string | null
}

const rowColors = [
  "bg-blue-50 hover:bg-blue-100",
  "bg-white hover:bg-blue-50"
]

const TABLE_HEADER_CLASS = "bg-linear-to-r from-blue-600 to-blue-500 text-white font-semibold";

// Reprise Modal Component
interface RepriseModalProps {
    isOpen: boolean
    onClose: () => void
    studentName: string
    matiere: string
    currentScore: number
    repriseType: 'intra' | 'final' | 'session'
    onSave: (value: number) => Promise<void>
}

function RepriseModal({ isOpen, onClose, studentName, matiere, currentScore, repriseType, onSave }: RepriseModalProps) {
    const [repriseScore, setRepriseScore] = useState('')
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState('')

    const handleSave = async () => {
        if (repriseScore === '') {
            setError('Veuillez entrer une note valide');
            return;
        }

        const score = parseFloat(repriseScore);
        const maximum = repriseType === 'session' ? 100 : 45;
        if (!Number.isFinite(score) || score < 0 || score > maximum) {
            setError(`La note doit être entre 0 et ${maximum}`);
            return;
        }

        setIsLoading(true);
        setError('');
        try {
            await onSave(score);
            setRepriseScore('');
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde');
        } finally {
            setIsLoading(false);
        }
    }

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-8 animate-in">
                {/* Header */}
                <div className="mb-6">
                    <h2 className="text-2xl font-bold text-gray-900 mb-2">
                        Reprise - {repriseType === 'intra' ? 'Note Intra' : 'Note Finale'}
                    </h2>
                    <div className="h-1 w-16 bg-linear-to-r from-blue-600 to-blue-500 rounded-full"></div>
                </div>

                {/* Student Info */}
                <div className="bg-blue-50 rounded-lg p-4 mb-6 border border-blue-200">
                    <p className="text-sm text-gray-600 mb-1">Étudiant</p>
                    <p className="font-semibold text-gray-900">{studentName}</p>
                    <p className="text-sm text-gray-600 mt-2">Matière: <span className="font-medium">{matiere}</span></p>
                    <p className="text-sm text-gray-600">Note actuelle: <span className="font-bold text-blue-600">{currentScore}/100</span></p>
                </div>

                {/* Error Message */}
                {error && (
                    <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg mb-4">
                        {error}
                    </div>
                )}

                {/* Input */}
                <div className="mb-6">
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                        Nouvelle note ({repriseType === 'intra' ? 'Reprise Intra' : 'Reprise Finale'})
                    </label>
                    <input
                        type="number"
                        value={repriseScore}
                        onChange={(e) => setRepriseScore(e.target.value)}
                        onKeyPress={(e) => e.key === 'Enter' && handleSave()}
                        placeholder="Ex: 75"
                        min={0}
                        max={repriseType === 'session' ? 100 : 45}
                        className="w-full px-4 py-3 border-2 border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200 transition text-lg"
                        autoFocus
                    />
                    <p className="text-xs text-gray-500 mt-1">Note: Entrez une valeur entre 0 et {repriseType === 'session' ? 100 : 45}</p>
                </div>

                {/* Action Buttons */}
                <div className="flex gap-3">
                    <button
                        onClick={onClose}
                        disabled={isLoading}
                        className="flex-1 px-4 py-3 border-2 border-gray-300 text-gray-700 font-semibold rounded-lg hover:bg-gray-50 transition disabled:bg-gray-100"
                    >
                        Annuler
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={isLoading}
                        className="flex-1 px-4 py-3 bg-linear-to-r from-blue-600 to-blue-500 text-white font-semibold rounded-lg hover:from-blue-700 hover:to-blue-600 transition disabled:from-gray-400 disabled:to-gray-400 flex items-center justify-center gap-2"
                    >
                        {isLoading ? (
                            <>
                                <span className="inline-block animate-spin">⟳</span>
                                Enregistrement...
                            </>
                        ) : (
                            'Enregistrer'
                        )}
                    </button>
                </div>
            </div>
        </div>
    )
}

// Reprise Button Component
interface RepriseButtonProps {
    score: number | null
    repriseScore: number 
    studentName: string
    matiere: string
    repriseType: 'intra' | 'final' | 'session'
    examId: number
    studentId: number
    session: number | string | null
    year: number | string | null
    tabl: string | null
    onSuccess?: () => void
}

function RepriseButton({ 
    score, 
    repriseScore, 
    studentName, 
    matiere, 
    repriseType, 
    examId,
    studentId,
    session,
    year,
    tabl,
    onSuccess 
}: RepriseButtonProps) {
    const [isModalOpen, setIsModalOpen] = useState(false)

    const shouldShow = score !== null && (
        repriseType === 'session'
            ? score < repriseScore
            : repriseScore === 0
    );

    const handleSaveReprise = async (value: number) => {
        const { error } = tabl === 'exam_1'
            ? await supabase.rpc('update_exam_1_retake', {
                p_exam_id: examId,
                p_score: value
            })
            : await supabase.rpc('update_approved_exam_retake', {
                p_exam_id: examId,
                p_score: value,
                p_retake_type: repriseType
            });

        if (error) {
            throw new Error(error.message);
        }
        
        if (onSuccess) {
            onSuccess();
        }
    }

    if (!shouldShow) {
        return null;
    }

    return (
        <>
            <button
                onClick={() => setIsModalOpen(true)}
                className="px-3 py-2 bg-red-100 text-red-700 font-semibold rounded-lg hover:bg-red-200 transition whitespace-nowrap"
            >
                + Ajouter Reprise
            </button>
            <RepriseModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                studentName={studentName}
                matiere={matiere}
                currentScore={score || 0}
                repriseType={repriseType}
                onSave={handleSaveReprise}
            />
        </>
    )
}
//----- insert intra ---------
export default function TeacherInput({session, name, matiere, id, year, faculty, academicYear }: TeacherInputWithPassgradeProps) {
    const [note, setNote] = useState<number | null>(null)
    const [intra,setIntra] = useState<number | null>(null)
    const [final,setFinal] = useState<number | null>(null)
    const [fullname, setFullname] = useState<any[]>([])
    const [isLoading, setIsLoading] = useState(false)
    const [isVerified, setIsVerified] = useState(false)
    const [loadError, setLoadError] = useState('')
    const [saveError, setSaveError] = useState('')

    useEffect(() => {
            const getData = async () => {
                setLoadError('')
                setIsVerified(false)
                setNote(null)
                setIntra(null)
                setFinal(null)
            const { data: stud, error: second } = await supabase.from('student')
                .select('id,last_name,first_name').eq('id', id);
                if (second) {
                    setLoadError(second.message)
                    return
                }
                setFullname(stud ?? [])

            const { data, error } = await supabase.from('exam')
                    .select('note,intra,final,is_verified')
                    .eq('student_id', id)
                    .eq('faculty', faculty)
                    .eq('matiere', matiere)
                    .eq('session', session)
                    .eq('year', year)
                    .filter('academic_year', academicYear === null || academicYear === undefined ? 'is' : 'eq', academicYear ?? 'null')
                    .order('id', { ascending: false })
                    .limit(1)
                    .maybeSingle()
                if (error) {
                    setLoadError(error.message)
                    return
            }
                setNote(data?.note ?? null)
                setIntra(data?.intra ?? null)
                setFinal(data?.final ?? null)
                setIsVerified(Boolean(data?.is_verified))
        }
        getData()
    }, [academicYear, faculty, id, matiere, session, year])

    const handleSave = async () => {
            if (!faculty || !matiere || year === null || session === null) {
                setSaveError('La faculté, la matière, l’année et la session sont obligatoires.')
                return
            }
            if (note === null || intra === null || final === null) {
                setSaveError('Veuillez saisir les trois composantes de la note.')
                return
        }

        setIsLoading(true);
            setSaveError('')
        try {
                const { error } = await supabase.rpc('save_teacher_exam_grade', {
                    p_student_id: id,
                    p_faculty: faculty,
                    p_matiere: matiere,
                    p_year: Number(year),
                    p_session: Number(session),
                    p_academic_year: academicYear ?? null,
                    p_homework: note,
                    p_intra: intra,
                    p_final: final
                })
                if (error) {
                    setSaveError(error.message)
                } else {
                    setSaveError('Note enregistrée en attente de vérification.')
            }
            } catch (error) {
                setSaveError(error instanceof Error ? error.message : 'Erreur lors de la sauvegarde')
            } finally {
                setIsLoading(false);
            }
    }

    return (
        <div className="w-full">
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4 p-4 bg-gray-50 rounded-lg font-semibold text-gray-700">
                        <div className="flex-1 text-sm font-medium">{fullname[0]?.last_name} {fullname[0]?.first_name || name}</div>
                    <input 
                        type="number" 
                            value={note ?? ''}
                        max={10} 
                        min={0}
                            step="0.01"
                            disabled={isVerified}
                            aria-label="Homework / devoir sur 10"
                        className="w-20 px-2 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent" 
                            onChange={(e) => setNote(e.target.value === '' ? null : parseFloat(e.target.value))}
                    />
                    <input 
                        type="number" 
                            value={intra ?? ''}
                        max={45} 
                        min={0}
                            step="0.01"
                            disabled={isVerified}
                            aria-label="Examen intra sur 45"
                        className="w-20 px-2 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent" 
                            onChange={(e) => setIntra(e.target.value === '' ? null : parseFloat(e.target.value))}
                    />
                    <input 
                        type="number" 
                            value={final ?? ''}
                        max={45} 
                        min={0}
                            step="0.01"
                            disabled={isVerified}
                            aria-label="Examen final sur 45"
                        className="w-20 px-2 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent" 
                            onChange={(e) => setFinal(e.target.value === '' ? null : parseFloat(e.target.value))}
                    />
                    <button 
                        onClick={handleSave}
                            disabled={isLoading || isVerified}
                            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 transition"
                    >
                            {isVerified ? 'Note vérifiée' : isLoading ? 'Enregistrement...' : 'Enregistrer'}
                    </button>
                </div>
                {loadError && <p role="alert" className="px-4 pt-2 text-sm text-red-700">{loadError}</p>}
                {saveError && <p role="status" className="px-4 pt-2 text-sm text-blue-800">{saveError}</p>}
        </div>
    )
}

//====== insert session ========
export function TeacherSession({session, name, matiere, id, year, faculty}: TeacherInputProps) {
    const [note, setNote] = useState('')
    const [read, setRead] = useState(false)
    const [fullname, setFullname] = useState<any[]>([])
    const [isLoading, setIsLoading] = useState(false)
    const academicYear = Array.isArray(name) ? String(name[0] ?? '') : String(name ?? '')

    useEffect(() => {
        const getData = async () => {
            const { data: stud, error: second } = await supabase.from('student')
                .select('id,last_name,first_name,student_code').eq('id', id);
            if (second) console.error(second.message)
            else setFullname(stud)
        }
        getData()
    }, [id])

    useEffect(() => {
        const getData = async () => {
            const { data: stud, error: second } = await supabase.from('student')
                .select('id,last_name,first_name,student_code').eq('id', id);
            if (second) console.error(second.message)
            else setFullname(stud)

            const { data, error } = await supabase.from('exam_1')
                .select('*')
                .eq('student_id', id)
                .eq('faculty', faculty)
                .eq('matiere', matiere)
                .eq('session', session)
                .eq('year', year)
                .filter('academic_year', academicYear ? 'eq' : 'is', academicYear || 'null')
                .maybeSingle();
            if (data?.matiere === matiere) {
                setRead(false)
            }
            else if (matiere) setRead(true)
            if (error) {
                console.error(error.message)
            }
        }
        getData()
    }, [academicYear, faculty, matiere, id, session, year])

    const handleSave = async () => {
        if (note === '') {
            alert('Veuillez entrer une note');
            return;
        }
        const score = Number(note)
        if (!faculty || !matiere || !Number.isFinite(score) || score < 0 || score > 100) {
            alert('Veuillez entrer une note entre 0 et 100 et vérifier la matière sélectionnée.')
            return
        }

        setIsLoading(true);
        try {
            const { error } = await supabase.rpc('save_exam_1_grade', {
                p_student_id: id,
                p_faculty: faculty,
                p_matiere: matiere,
                p_year: Number(year),
                p_session: Number(session),
                p_academic_year: academicYear || null,
                p_score: score
            })
            if (error) throw error
            setNote('')
            setRead(false)
        } catch (error) {
            console.error(error)
            alert(error instanceof Error ? error.message : 'Erreur lors de la sauvegarde')
        } finally {
            setIsLoading(false);
        }
    }

    return (
        <div className="w-full">
            {read ? (
                <div className="flex items-center gap-3 p-3">
                    <div className="flex-1 text-sm font-medium">{fullname[0]?.last_name} {fullname[0]?.first_name}</div>
                    <input 
                        type="number" 
                        value={note} 
                        max={100} 
                        min={0}
                        placeholder="0"
                        className="w-20 px-2 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent" 
                        onChange={(e) => setNote(e.target.value)}
                    />
                    <button 
                        onClick={handleSave}
                        disabled={isLoading}
                        className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 transition"
                    >
                        {isLoading ? 'Saving...' : 'Enregistrer'}
                    </button>
                </div>
            ) : null}
        </div>
    )
}

export const TeacherInput2 = TeacherInput

export function Readsession({ session, year, id, faculty, academicYear }: TeacherInputProps) {
    const [note, setNote] = useState<any[]>([])
    const [fullname, setFullname] = useState<any[]>([])
    const [refreshTrigger, setRefreshTrigger] = useState(0)
    const [role, setRole] = useState<string | null>(null)
    const [f,setF] =useState<any[]>([])
    const [editingNoteId, setEditingNoteId] = useState<number | null>(null)
    const [editNote, setEditNote] = useState('')
    const [editRepriNote, setEditRepriNote] = useState('')
    const [savingNoteId, setSavingNoteId] = useState<number | null>(null)
    const [editError, setEditError] = useState('')

     useEffect(() => {
        const getData = async () => {
            // IMPORTANT: Do not remove this — it refreshes the auth token
  const { data: { user } } = await supabase.auth.getUser()
            const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user?.id)
      .single()
      setRole(profile?.role || null)
        }
        getData()
    }, [id])
    useEffect(() => {
        const getData = async () => {
            const { data: stud, error: second } = await supabase.from('student')
                .select('id,last_name,first_name,student_code,faculty').eq('id',id);
                if (!stud || stud.length === 0) {
  console.error("Student not found");
  return; // or handle appropriately
}
                const { data: st, error: se } = await supabase.from('faculty_price')
                .select('*').eq('faculty', stud[0]?.faculty);
            if (second) console.error(second)
            else setFullname(stud)
        if (se) console.error(se.message)
            else setF(st)
        }
        getData()
    }, [id])

    useEffect(() => {
        const getData = async () => {
            const { data, error } = await supabase.from('exam_1')
                .select('*')
                .eq('student_id', id)
                .eq('faculty', faculty)
                .eq('session', session)
                .eq('year', year)
                .filter('academic_year', academicYear === null || academicYear === undefined ? 'is' : 'eq', academicYear ?? 'null')
            if (error) console.error(error.message)
            else setNote(data || [])
        }
        getData()
    }, [academicYear, faculty, id, session, year, refreshTrigger])

    const handleRepriseSuccess = () => {
        // Refetch the data after a reprise is saved
        setRefreshTrigger(prev => prev + 1);
    }

    const startEditingNote = (item: any) => {
        setEditingNoteId(item.id)
        setEditNote(item.note == null ? '' : String(item.note))
        setEditRepriNote(item.repri_note == null ? '' : String(item.repri_note))
        setEditError('')
    }

    const saveEditedNote = async (item: any) => {
        const parsedNote = editNote.trim() === '' ? null : Number(editNote)
        const parsedRepriNote = editRepriNote.trim() === '' ? null : Number(editRepriNote)
        const invalidScore = [parsedNote, parsedRepriNote].some(
            score => score !== null && (!Number.isFinite(score) || score < 0 || score > 100)
        )

        if (invalidScore) {
            setEditError('Les notes doivent être comprises entre 0 et 100.')
            return
        }

        if (!window.confirm(`Confirmer la modification des notes de ${item.matiere} ?`)) return

        setSavingNoteId(item.id)
        setEditError('')
        const { data: resultStatus, error } = await supabase.rpc('update_exam_1_grade', {
            p_exam_id: item.id,
            p_note: parsedNote,
            p_reprise_note: parsedRepriNote
        })

        if (error) {
            console.error('Error updating session notes:', error.message)
            setEditError('La sauvegarde a échoué. Veuillez réessayer.')
            setSavingNoteId(null)
            return
        }

        setEditingNoteId(null)
        setSavingNoteId(null)
        setNote(current => current.map(row =>
            row.id === item.id ? { ...row, note: parsedNote, repri_note: parsedRepriNote, result_status: resultStatus } : row
        ))
        setRefreshTrigger(prev => prev + 1)
    }

    return (
        <div className="w-full bg-white p-4 rounded-2xl">
            {/* Student Header */}
            <div className={`${TABLE_HEADER_CLASS} rounded-xl p-4 mb-4`}>
                <h3 className="text-lg font-bold">
                    {fullname[0]?.last_name} {fullname[0]?.first_name}
                </h3>
                <div className="text-sm mt-2 space-y-1">
                    <p>Année: <span className="font-semibold">{year}</span></p>
                    <p>Session: <span className="font-semibold">{session}</span></p>
                    <p>Faculté: <span className="font-semibold">{fullname[0]?.faculty || 'N/A'}</span></p>
                    <p>Code Étudiant: <span className="font-semibold">{fullname[0]?.student_code || 'N/A'}</span></p>
                    <p>Periode Académique: <span className="font-semibold">{note[0]?.academic_year || 'N/A'}</span></p>
                </div>
            </div>

            {/* Export Buttons */}
            {note.length > 0 && (role ==='admin' || role === 'editor' || role === 'administration' || role === 'prof') ? (
                <div className="flex flex-wrap gap-2 mb-4">
                    <button
                        onClick={() => {
                            const studentName = `${fullname[0]?.last_name || ''} ${fullname[0]?.first_name || ''}`
                            const tableHTML = `
                                <table>
                                    <thead><tr><th><strong>Matière</strong></th><th><strong>Session ordinaire</strong></th><th><strong>Session extraordinaire</strong></th><th><strong>Résultat</strong></th></tr></thead>
                                    <tbody>
                                        ${note.map((n: any) => {
                                            return `<tr><td>${n.matiere}</td><td>${n.note ?? '-'}</td><td>${n.repri_note ?? '-'}</td><td>${n.result_status}</td></tr>`
                                        }).join('')}
                                    </tbody>
                                </table>
                            `
                            const html = generateBulletinHTML(studentName, fullname[0]?.faculty || 'N/A', fullname[0]?.student_code || '', note[0]?.academic_year || '', tableHTML, `BULLETIN - Session ${session}`,note[0]?.year || '',f[0]?.categorie,f[0]?.symbol)
                            printHTML(`Bulletin - ${studentName}`, html)
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-700 border border-red-200 rounded-lg hover:bg-red-100 transition text-sm font-medium"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                        PDF
                    </button>
                    <button
                        onClick={() => {
                            const headers = ['Matière', 'Note Session', 'Reprise', 'Résultat']
                            const rows = note.map((n: any) => [
                                n.matiere || '',
                                String(n.note ?? '-'),
                                String(n.repri_note ?? '-'),
                                String(n.result_status ?? ''),
                            ])
                            const studentName = `${fullname[0]?.last_name || ''}_${fullname[0]?.first_name || ''}`
                            exportToCSV(headers, rows, `notes_session_${studentName}_s${session}_y${year}`)
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-green-50 text-green-700 border border-green-200 rounded-lg hover:bg-green-100 transition text-sm font-medium"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3M3 17V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></svg>
                        Excel
                    </button>
                    <button
                        onClick={() => {
                            const studentName = `${fullname[0]?.last_name || ''} ${fullname[0]?.first_name || ''}`
                            const title = `Notes - ${studentName} - Session ${session} - Année ${year}`
                            const html = `
                                <h2>${title}</h2>
                                <div class="info">
                                    <p><strong>Faculté:</strong> ${note[0]?.faculty || 'N/A'}</p>
                                    <p><strong>Date:</strong> ${new Date().toLocaleDateString('fr-FR')}</p>
                                </div>
                                <table>
                                    <thead><tr><th>Matière</th><th>Session ${session}</th><th>Reprise</th><th>Résultat</th></tr></thead>
                                    <tbody>
                                        ${note.map((n: any) => `<tr><td>${n.matiere}</td><td>${n.note ?? '-'}</td><td>${n.repri_note ?? '-'}</td><td>${n.result_status}</td></tr>`).join('')}
                                    </tbody>
                                </table>
                            `
                            printHTML(title, html)
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-100 transition text-sm font-medium"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                        Imprimer
                    </button>
                </div>
            ): null}

            {/* Notes Table */}
            {editError ? <p role="alert" className="mb-3 text-sm text-red-700">{editError}</p> : null}
            {note.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-gray-200">
                    <table className="w-full">
                        <thead>
                            <tr className={TABLE_HEADER_CLASS}>
                                <th className="px-4 py-3 text-left">Matière</th>
                                <th className="px-4 py-3 text-center">Session {session}</th>
                                <th className="px-4 py-3 text-center">Reprise {session}</th>
                                <th className="px-4 py-3 text-center">Résultat</th>
                                {role ==='admin' || role === 'editor' || role === 'administration' || role === 'prof' ? (
                                    <th className="px-4 py-3 text-center"></th>
                                ) : null}
                            </tr>
                        </thead>
                        <tbody>
                            {note.map((not, index) => {
                                const resultStyles = not.result_status === 'passed'
                                    ? 'bg-green-50 text-green-700'
                                    : not.result_status === 'redo'
                                        ? 'bg-amber-50 text-amber-700'
                                        : 'bg-red-50 text-red-700'
                                const resultLabel = not.result_status === 'passed'
                                    ? 'Réussi'
                                    : not.result_status === 'redo'
                                        ? 'À refaire'
                                        : 'Échec'

                                return (
                                    <tr
                                        key={not.id}
                                        className={`${rowColors[index % rowColors.length]} border-t border-gray-200 transition hover:shadow-md`}
                                    >
                                        <td className={`px-4 py-3 font-medium text-gray-800`}>{not.matiere}</td>
                                        <td className="px-4 py-3 text-center">
                                            {role === 'admin' && editingNoteId === not.id ? (
                                                <input
                                                    aria-label={`Note de session pour ${not.matiere}`}
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    step="0.01"
                                                    value={editNote}
                                                    onChange={event => setEditNote(event.target.value)}
                                                    className="w-24 rounded border border-gray-300 px-2 py-1 text-center text-gray-900"
                                                />
                                            ) : (
                                                <span className={`inline-block font-semibold px-3 py-1 rounded-full ${resultStyles}`}>
                                                    {not.note ?? '-'}
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            {role === 'admin' && editingNoteId === not.id ? (
                                                <input
                                                    aria-label={`Note de reprise pour ${not.matiere}`}
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    step="0.01"
                                                    value={editRepriNote}
                                                    onChange={event => setEditRepriNote(event.target.value)}
                                                    className="w-24 rounded border border-gray-300 px-2 py-1 text-center text-gray-900"
                                                />
                                            ) : (
                                                <span className={`inline-block font-semibold px-3 py-1 rounded-full ${resultStyles}`}>
                                                    {not.repri_note ?? '-'}
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            <span className={`inline-block font-semibold px-3 py-1 rounded-full ${resultStyles}`}>
                                                {resultLabel}
                                            </span>
                                        </td>
                                            {role ==='admin' || role === 'editor' || role === 'administration' || role === 'prof' ? (
                                                <td className="px-4 py-3 text-center">
                                                    {role === 'admin' && editingNoteId === not.id ? (
                                                    <div className="flex justify-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => saveEditedNote(not)}
                                                            disabled={savingNoteId === not.id}
                                                            className="rounded bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                                                        >
                                                            {savingNoteId === not.id ? 'Sauvegarde...' : 'Enregistrer'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingNoteId(null)
                                                                setEditError('')
                                                            }}
                                                            disabled={savingNoteId === not.id}
                                                            className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-50"
                                                        >
                                                            Annuler
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <>
                                                        {role === 'admin' ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => startEditingNote(not)}
                                                                className="mb-2 rounded border border-blue-200 px-3 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50"
                                                            >
                                                                Modifier
                                                            </button>
                                                        ) : null}
                                                        {not.result_status === 'passed' ? (
                                                            <span className="inline-block bg-orange-100 text-orange-900 font-semibold px-3 py-1 rounded-full">
                                                                {not.repri_note}
                                                            </span>
                                                        ) : (
                                                            <RepriseButton
                                                                score={not.note}
                                                                repriseScore={not.pass_grade}
                                                                studentName={`${fullname[0]?.last_name} ${fullname[0]?.first_name}`}
                                                                matiere={not.matiere}
                                                                repriseType="session"
                                                                examId={not.id}
                                                                studentId={id}
                                                                session={not.session}
                                                                year={not.year}
                                                                tabl="exam_1"
                                                                onSuccess={handleRepriseSuccess}
                                                            />
                                                        )}
                                                    </>
                                                    )}
                                                </td>
                                            ) : null}
                                       
                                        {/* <td className={`px-4 py-3 text-center`}>
                                            <span className={`inline-block ${statusColor} ${statusText} font-bold px-3 py-1 rounded-full`}>
                                                {moyenne}
                                            </span>
                                        </td> */}
                                    </tr>
                                );
                            })}
                            {/* Totals Row */}
                            {/* <tr className="bg-blue-600 text-white font-bold">
                                <td className="px-4 py-3">Total</td>
                                <td className="px-4 py-3 text-center">{totalSession}</td>
                                {(role ==='admin' || role === 'editor' || role === 'administration' || role === 'prof') && (
                                    <td className="px-4 py-3 text-center">-</td>
                                )}
                            </tr> */}
                        </tbody>
                    </table>
                </div>
            ) : (
                <div className="text-center py-8 text-gray-500">
                    <p className="text-lg">Aucune note disponible pour cet étudiant</p>
                </div>
            )}
        </div>
    )
}

//----- read session -----
export function ReadNote({ session, year, id, faculty, academicYear }: TeacherInputProps) {
    const [note, setNote] = useState<any[]>([])
    const [fullname, setFullname] = useState<any[]>([])
    const [refreshTrigger, setRefreshTrigger] = useState(0)
    const { role } = useAuth()

    useEffect(() => {
        const getData = async () => {
            const { data: stud, error: second } = await supabase.from('student')
                .select('id,last_name,first_name').eq('id', id);
            if (second) console.error(second.message)
            else setFullname(stud)
        }
        getData()
    }, [id])

    useEffect(() => {
        const getData = async () => {
            const { data, error } = await supabase.from('exam_final')
                .select('*')
                .eq('student_id', id).eq('session', session).eq('year_study', year)
                .filter('academic_year', academicYear === null || academicYear === undefined ? 'is' : 'eq', academicYear ?? 'null')
                .eq('faculty', faculty)
            if (error) console.error(error.message)
            else setNote(data || [])
        }
        getData()
    }, [academicYear, faculty, id, session, year, refreshTrigger])

    const handleRepriseSuccess = () => {
        // Refetch the data after a reprise is saved
        setRefreshTrigger(prev => prev + 1);
    }

    const totalIntra = note?.reduce((acc: number, item: any) => acc + Number(item.intra || 0), 0) || 0;
    const totalFinal = note?.reduce((acc: number, item: any) => acc + Number(item.final || 0), 0) || 0;

    return (
        <div className="w-full bg-white p-4 rounded-2xl">
            {/* Student Header */}
            <div className={`${TABLE_HEADER_CLASS} rounded-xl p-4 mb-4`}>
                <h3 className="text-lg font-bold">
                    {fullname[0]?.last_name} {fullname[0]?.first_name}
                </h3>
                <div className="text-sm mt-2 space-y-1">
                    <p>Année: <span className="font-semibold">{year}</span></p>
                    <p>Session: <span className="font-semibold">{session}</span></p>
                    <p>Faculté: <span className="font-semibold">{note[0]?.faculty || 'N/A'}</span></p>
                </div>
            </div>

            {/* Export Buttons */}
            {note.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-4">
                    <button
                        onClick={() => {
                            const studentName = `${fullname[0]?.last_name || ''} ${fullname[0]?.first_name || ''}`
                            const title = `Notes - ${studentName} - Session ${session} - Année ${year}`
                            const html = `
                                <h2>${title}</h2>
                                <div class="info">
                                    <p><strong>Faculté:</strong> ${note[0]?.faculty || 'N/A'}</p>
                                    <p><strong>Date:</strong> ${new Date().toLocaleDateString('fr-FR')}</p>
                                </div>
                                <table>
                                    <thead><tr><th>Matière</th><th>Note Intra</th><th>Reprise Intra</th><th>Note Finale</th><th>Reprise Finale</th><th>Total</th><th>Résultat</th></tr></thead>
                                    <tbody>
                                        ${note.map((n: any) => `<tr><td>${n.matiere}</td><td>${n.intra ?? '-'}</td><td>${n.repri_intra ?? '-'}</td><td>${n.final ?? '-'}</td><td>${n.repri_final ?? '-'}</td><td>${n.final_score}</td><td>${n.result_status}</td></tr>`).join('')}
                                    </tbody>
                                </table>
                            `
                            printHTML(title, html)
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-700 border border-red-200 rounded-lg hover:bg-red-100 transition text-sm font-medium"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
                        PDF
                    </button>
                    <button
                        onClick={() => {
                            const headers = ['Matière', 'Note Intra', 'Reprise Intra', 'Note Finale', 'Reprise Finale', 'Total', 'Résultat']
                            const rows = note.map((n: any) => [
                                n.matiere || '',
                                String(n.intra || '-'),
                                String(n.repri_intra || '-'),
                                String(n.final || '-'),
                                String(n.repri_final || '-'),
                                String(n.final_score ?? 0),
                                String(n.result_status ?? ''),
                            ])
                            const studentName = `${fullname[0]?.last_name || ''}_${fullname[0]?.first_name || ''}`
                            exportToCSV(headers, rows, `notes_${studentName}_s${session}_y${year}`)
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-green-50 text-green-700 border border-green-200 rounded-lg hover:bg-green-100 transition text-sm font-medium"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3M3 17V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></svg>
                        Excel
                    </button>
                    <button
                        onClick={() => {
                            const studentName = `${fullname[0]?.last_name || ''} ${fullname[0]?.first_name || ''}`
                            const title = `Notes - ${studentName} - Session ${session} - Année ${year}`
                            const html = `
                                <h2>${title}</h2>
                                <div class="info">
                                    <p><strong>Faculté:</strong> ${note[0]?.faculty || 'N/A'}</p>
                                    <p><strong>Date:</strong> ${new Date().toLocaleDateString('fr-FR')}</p>
                                </div>
                                <table>
                                    <thead><tr><th>Matière</th><th>Note Intra</th><th>Reprise Intra</th><th>Note Finale</th><th>Reprise Finale</th><th>Total</th><th>Résultat</th></tr></thead>
                                    <tbody>
                                        ${note.map((n: any) => `<tr><td>${n.matiere}</td><td>${n.intra ?? '-'}</td><td>${n.repri_intra ?? '-'}</td><td>${n.final ?? '-'}</td><td>${n.repri_final ?? '-'}</td><td>${n.final_score}</td><td>${n.result_status}</td></tr>`).join('')}
                                    </tbody>
                                </table>
                            `
                            printHTML(title, html)
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-100 transition text-sm font-medium"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                        Imprimer
                    </button>
                </div>
            )}

            {/* Notes Table */}
            {note.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-gray-200">
                    <table className="w-full">
                        <thead>
                            <tr className={TABLE_HEADER_CLASS}>
                                <th className="px-4 py-3 text-left">Matière</th>
                                <th className="px-4 py-3 text-center">Note Intra</th>
                                <th className="px-4 py-3 text-center">Reprise Intra</th>
                                <th className="px-4 py-3 text-center">Note Finale</th>
                                <th className="px-4 py-3 text-center">Reprise Finale</th>
                                <th className="px-4 py-3 text-center">Total / 100</th>
                                <th className="px-4 py-3 text-center">Résultat</th>
                            </tr>
                        </thead>
                        <tbody>
                            {note.map((not, index) => {
                                const statusColor = not.result_status === 'passed'
                                    ? 'bg-green-50 text-green-700'
                                    : not.result_status === 'redo'
                                        ? 'bg-amber-50 text-amber-700'
                                        : 'bg-red-50 text-red-700'

                                return (
                                    <tr
                                        key={not.id}
                                        className={`${rowColors[index % rowColors.length]} border-t border-gray-200 transition hover:shadow-md`}
                                    >
                                        <td className="px-4 py-3 font-medium text-gray-800">{not.matiere}</td>
                                        <td className="px-4 py-3 text-center">
                                            <span className="inline-block bg-blue-100 text-blue-900 font-semibold px-3 py-1 rounded-full">
                                                {not.intra ?? '-'}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            {role !== 'admin' && role !== 'administration' ? (
                                                <span>{not.repri_intra ?? '-'}</span>
                                            ) : not.repri_intra !== null && not.repri_intra !== undefined ? (
                                                <span className="inline-block bg-orange-100 text-orange-900 font-semibold px-3 py-1 rounded-full">
                                                    {not.repri_intra}
                                                </span>
                                            ) : not.result_status !== 'passed' ? (
                                                <RepriseButton
                                                    score={not.intra}
                                                    repriseScore={not.repri_intra ?? 0}
                                                    studentName={`${fullname[0]?.last_name} ${fullname[0]?.first_name}`}
                                                    matiere={not.matiere}
                                                    repriseType="intra"
                                                    examId={not.source_exam_id}
                                                    studentId={id}
                                                    session={not.session}
                                                    year={not.year_study}
                                                    tabl="exam"
                                                    onSuccess={handleRepriseSuccess}
                                                />
                                            ) : <span>-</span>}
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            <span className="inline-block bg-blue-100 text-blue-900 font-semibold px-3 py-1 rounded-full">
                                                {not.final ?? '-'}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            {role !== 'admin' && role !== 'administration' ? (
                                                <span>{not.repri_final ?? '-'}</span>
                                            ) : not.repri_final !== null && not.repri_final !== undefined ? (
                                                <span className="inline-block bg-orange-100 text-orange-900 font-semibold px-3 py-1 rounded-full">
                                                    {not.repri_final}
                                                </span>
                                            ) : not.result_status !== 'passed' ? (
                                                <RepriseButton
                                                    score={not.final}
                                                    repriseScore={not.repri_final ?? 0}
                                                    studentName={`${fullname[0]?.last_name} ${fullname[0]?.first_name}`}
                                                    matiere={not.matiere}
                                                    repriseType="final"
                                                    examId={not.source_exam_id}
                                                    studentId={id}
                                                    session={not.session}
                                                    year={not.year_study}
                                                    tabl="exam"
                                                    onSuccess={handleRepriseSuccess}
                                                />
                                            ) : <span>-</span>}
                                        </td>
                                        <td className={`px-4 py-3 text-center`}>
                                            <span className={`inline-block font-bold px-3 py-1 rounded-full ${statusColor}`}>
                                                {not.final_score}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            <span className={`inline-block font-semibold px-3 py-1 rounded-full ${statusColor}`}>
                                                {not.result_status === 'passed' ? 'Réussi' : not.result_status === 'redo' ? 'À refaire' : 'Échec'}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                            {/* Totals Row */}
                            <tr className="bg-blue-600 text-white font-bold">
                                <td className="px-4 py-3">Total</td>
                                <td className="px-4 py-3 text-center">{totalIntra}</td>
                                <td className="px-4 py-3 text-center">-</td>
                                <td className="px-4 py-3 text-center">{totalFinal}</td>
                                <td className="px-4 py-3 text-center">-</td>
                                <td className="px-4 py-3 text-center" colSpan={2}>
                                    Résultats confirmés: {note.length}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            ) : (
                <div className="text-center py-8 text-gray-500">
                    <p className="text-lg">Aucune note disponible pour cet étudiant</p>
                </div>
            )}
        </div>
    )
}

// Backward compatibility exports
export const TheacherInput = TeacherInput;
export const TheacherInput2 = TeacherInput2;