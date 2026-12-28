'use client'
import { supabase } from "@/app/component/db"
import { useState, useEffect, useCallback } from "react"
import { useFaculties } from "@/app/component/student-infos/useFaculties"
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts'
import jsPDF from 'jspdf'

interface FacultyStats {
  faculty: string
  students: number
  paid: number
  unpaid: number
  revenue: number
}

interface PaymentReportRow {
  id: number
  created_at: string
  amount: number | string | null
  balance: number | string | null
  level: number | string | null
  academic_year?: string | null
  student_id: number | null
  insert_by: string | null
  studentName: string
  faculty: string
  insertedBy: string
  method?: string | null
}

const formatPaymentYear = (payment: Pick<PaymentReportRow, 'level' | 'academic_year'>) =>
  `${payment.level ?? '-'}${payment.academic_year ? ` · ${payment.academic_year}` : ''}`

type ReportPeriod = 'day' | 'week' | 'month' | 'custom'

const toLocalDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

const getPeriodBounds = (dateValue: string, period: ReportPeriod) => {
  const start = toLocalDate(dateValue)
  if (period === 'week') {
    const dayOffset = (start.getDay() + 6) % 7
    start.setDate(start.getDate() - dayOffset)
  } else if (period === 'month') {
    start.setDate(1)
  }

  const end = new Date(start)
  if (period === 'day') end.setDate(end.getDate() + 1)
  if (period === 'week') end.setDate(end.getDate() + 7)
  if (period === 'month') end.setMonth(end.getMonth() + 1)
  return { start, end }
}

const localDateValue = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const fetchReportLogo = async () => {
  const response = await fetch('/image/h.png')
  if (!response.ok) throw new Error('Impossible de charger le logo de l’université.')
  const blob = await response.blob()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Impossible de lire le logo de l’université.'))
    }
    reader.onerror = () => reject(new Error('Impossible de lire le logo de l’université.'))
    reader.readAsDataURL(blob)
  })
}

export default function ReportsPage() {
  const { facultyNames } = useFaculties()
  const [facultyStats, setFacultyStats] = useState<FacultyStats[]>([])
  const [paymentRows, setPaymentRows] = useState<PaymentReportRow[]>([])
  const [activeStudentIds, setActiveStudentIds] = useState<Set<number>>(() => new Set())
  const [totalStudents, setTotalStudents] = useState(0)
  const [totalRevenue, setTotalRevenue] = useState(0)
  const [totalSpend, setTotalSpend] = useState(0)
  const [loading, setLoading] = useState(true)
  const [reportError, setReportError] = useState('')
  const [period, setPeriod] = useState<ReportPeriod>('day')
  const [selectedDate, setSelectedDate] = useState(() => localDateValue(new Date()))
  const [rangeStartDate, setRangeStartDate] = useState(() => localDateValue(new Date()))
  const [rangeEndDate, setRangeEndDate] = useState(() => localDateValue(new Date()))
  const [selectedFaculty, setSelectedFaculty] = useState('')
  const [activeChart, setActiveChart] = useState<'enrollment' | 'revenue' | 'balance'>('enrollment')

  const fetchReportData = useCallback(async () => {
    const [studentsRes, paymentsRes, spendRes, statusRes, studentPaymentsRes] = await Promise.all([
      supabase.from('student').select('id, first_name, last_name, faculty'),
      supabase.from('payment_history').select('id, created_at, amount, balance, student_id, insert_by, level, academic_year, method').order('created_at', { ascending: false }),
      supabase.from('spent_in_company').select('amount'),
      supabase.from('student_status').select('id, student_id, year_study, academic_year, is_active').order('id', { ascending: false }),
      supabase.from('student_payment').select('id, student_id, balance, year_study, academic_year').order('id', { ascending: false }),
    ])

    if (studentsRes.error || paymentsRes.error || spendRes.error || statusRes.error || studentPaymentsRes.error) {
      setReportError(studentsRes.error?.message || paymentsRes.error?.message || spendRes.error?.message || statusRes.error?.message || studentPaymentsRes.error?.message || 'Erreur de chargement des rapports')
      setLoading(false)
      return
    }

    const students = studentsRes.data || []
    const payments = paymentsRes.data || []
    const spends = spendRes.data || []
    const latestStatusByStudentId = new Map<number, { year_study: number | null; academic_year: string | null; is_active: boolean | null }>()
    for (const status of statusRes.data || []) {
      if (status.student_id !== null && !latestStatusByStudentId.has(status.student_id)) {
        latestStatusByStudentId.set(status.student_id, { year_study: status.year_study, academic_year: status.academic_year, is_active: status.is_active })
      }
    }
    const latestBalanceByStudentId = new Map<number, number | string | null>()
    const currentBalanceMatched = new Set<number>()
    for (const payment of studentPaymentsRes.data || []) {
      if (payment.student_id === null) continue
      const status = latestStatusByStudentId.get(payment.student_id)
      const isCurrent = status
        && Number(payment.year_study) === Number(status.year_study)
        && payment.academic_year === status.academic_year
      if ((isCurrent && !currentBalanceMatched.has(payment.student_id)) || !latestBalanceByStudentId.has(payment.student_id)) {
        latestBalanceByStudentId.set(payment.student_id, payment.balance)
        if (isCurrent) currentBalanceMatched.add(payment.student_id)
      }
    }
    const profileIds = [...new Set(payments.map(payment => payment.insert_by).filter((id): id is string => Boolean(id)))]
    const { data: profiles, error: profilesError } = profileIds.length
      ? await supabase.from('profiles').select('id, full_name, email').in('id', profileIds)
      : { data: [], error: null }

    if (profilesError) {
      setReportError(profilesError.message)
      setLoading(false)
      return
    }

    setReportError('')
    const studentById = new Map(students.map(student => [student.id, student]))
    const profileById = new Map((profiles || []).map(profile => [profile.id, profile]))
    const activeStudents = students.filter(student => latestStatusByStudentId.get(student.id)?.is_active !== false)
    const activeIds = new Set(activeStudents.map(student => student.id))
    setActiveStudentIds(activeIds)
    const reportRows: PaymentReportRow[] = payments.map(payment => {
      const student = studentById.get(payment.student_id)
      const profile = payment.insert_by ? profileById.get(payment.insert_by) : null
      return {
        ...payment,
        level: payment.level ?? latestStatusByStudentId.get(payment.student_id ?? -1)?.year_study ?? null,
        academic_year: payment.academic_year,
        studentName: student ? `${student.first_name || ''} ${student.last_name || ''}`.trim() || `Étudiant #${student.id}` : `Étudiant #${payment.student_id ?? 'inconnu'}`,
        faculty: student?.faculty || 'Non renseignée',
        insertedBy: profile?.full_name || profile?.email || 'Non renseigné',
      }
    })
    setPaymentRows(reportRows)

    setTotalStudents(students.length)

    const totalRev = payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
    setTotalRevenue(totalRev)

    const totalSp = spends.reduce((sum, s) => sum + (Number(s.amount) || 0), 0)
    setTotalSpend(totalSp)

    // Build per-faculty stats
    const faculties = [...new Set(activeStudents.map(student => student.faculty).filter((faculty): faculty is string => Boolean(faculty)))]
    const stats: FacultyStats[] = faculties.map(faculty => {
      const facultyStudents = activeStudents.filter(s => s.faculty === faculty)
      const studentIds = new Set(facultyStudents.map(s => s.id))
      const facultyPayments = payments.filter(p => studentIds.has(p.student_id))
      const paidStudentIds = new Set(facultyStudents
        .filter(student => Number(latestBalanceByStudentId.get(student.id)) === 0)
        .map(student => student.id))
      const revenue = facultyPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)

      return {
        faculty,
        students: facultyStudents.length,
        paid: paidStudentIds.size,
        unpaid: facultyStudents.length - paidStudentIds.size,
        revenue,
      }
    }).filter(s => s.students > 0)

    setFacultyStats(stats)
    setLoading(false)
  }, [])

  useEffect(() => {
    void Promise.resolve().then(fetchReportData)
  }, [fetchReportData])

  const rangeStart = toLocalDate(rangeStartDate || selectedDate)
  const rangeEnd = toLocalDate(rangeEndDate || selectedDate)
  const isValidCustomRange = rangeStartDate !== '' && rangeEndDate !== '' && rangeStart <= rangeEnd
  const { start: periodStart, end: periodEnd } = period === 'custom'
    ? (() => {
        const start = isValidCustomRange ? rangeStart : toLocalDate(selectedDate)
        const end = isValidCustomRange ? new Date(rangeEnd) : new Date(start)
        end.setDate(end.getDate() + 1)
        return { start, end }
      })()
    : getPeriodBounds(selectedDate, period)
  const periodPayments = paymentRows.filter(payment => {
    const paymentDate = new Date(payment.created_at)
    return (period !== 'custom' || isValidCustomRange) &&
      paymentDate >= periodStart &&
      paymentDate < periodEnd &&
      (!selectedFaculty || payment.faculty === selectedFaculty)
  })
  const periodTotal = periodPayments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const periodFacultyStats = (period !== 'custom' || isValidCustomRange ? facultyStats : [])
    .filter(stat => !selectedFaculty || stat.faculty === selectedFaculty)
    .map(stat => ({
      ...stat,
      revenue: periodPayments
        .filter(payment => activeStudentIds.has(payment.student_id ?? -1) && payment.faculty === stat.faculty)
        .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0),
    }))
  const chartFacultyStats = periodFacultyStats.filter(stat => stat.faculty.trim() && stat.revenue > 0)
  const showFacultyChart = (period === 'month' || period === 'custom') && chartFacultyStats.length > 0
  const periodLabel = period === 'day' ? 'Jour' : period === 'week' ? 'Semaine' : period === 'month' ? 'Mois' : 'Intervalle personnalisé'
  const periodDateLabel = period === 'month'
    ? periodStart.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
    : `${periodStart.toLocaleDateString('fr-FR')} - ${new Date(periodEnd.getTime() - 1).toLocaleDateString('fr-FR')}`

  const reportTitle = `Rapport des paiements - ${periodDateLabel}`
  const reportFaculty = selectedFaculty || 'Toutes les facultés'
  const safeFilename = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  const downloadPaymentPDF = async () => {
    try {
      const logoDataUrl = await fetchReportLogo()
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      const pageWidth = pdf.internal.pageSize.getWidth()
      const pageHeight = pdf.internal.pageSize.getHeight()
      const margin = 12
      const contentWidth = pageWidth - margin * 2

      const drawPageHeader = () => {
        pdf.addImage(logoDataUrl, 'PNG', margin, 5, 48, 15)
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(15)
        pdf.setTextColor(31, 41, 55)
        pdf.text('Rapport des paiements', margin + 54, 11)
        pdf.setFont('helvetica', 'normal')
        pdf.setFontSize(8)
        pdf.text('Université d’Études Internationales · Tél: 48-809-772 · udelformationuniversitaire@gmail.com', margin + 54, 16)
        pdf.setFontSize(9)
        pdf.text(`Période : ${periodLabel} | ${periodDateLabel} · Faculté : ${reportFaculty}`, margin + 54, 22)
        pdf.text(`Total payé : $${periodTotal.toLocaleString()} HT · Transactions : ${periodPayments.length}`, margin + 54, 27)
      }

      drawPageHeader()
      let y = 37
      if (showFacultyChart) {
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(9)
        pdf.setTextColor(31, 41, 55)
        pdf.text('Revenus par faculté', margin, y)
        y += 6

        const labelWidth = 62
        const barX = margin + labelWidth
        const barWidth = contentWidth - labelWidth - 24
        const maxAmount = Math.max(...chartFacultyStats.map(stat => stat.revenue))
        chartFacultyStats.forEach(stat => {
          if (y > pageHeight - 18) {
            pdf.addPage()
            drawPageHeader()
            y = 37
          }
          const label = pdf.splitTextToSize(stat.faculty, labelWidth - 3)[0] || ''
          pdf.setFont('helvetica', 'normal')
          pdf.setFontSize(7)
          pdf.setTextColor(75, 85, 99)
          pdf.text(label, margin, y)
          pdf.setFillColor(5, 150, 105)
          pdf.rect(barX, y - 3, barWidth * (stat.revenue / maxAmount), 3, 'F')
          pdf.setTextColor(31, 41, 55)
          pdf.text(`$${stat.revenue.toLocaleString()}`, pageWidth - margin, y, { align: 'right' })
          y += 7
        })
        y += 4
      }

      const transactionColumns = [
        { label: 'Date', width: 30 },
        { label: 'Étudiant', width: 42 },
        { label: 'Faculté', width: 35 },
        { label: 'Niveau', width: 19 },
        { label: 'Montant payé', width: 31 },
        { label: 'Solde après', width: 30 },
        { label: 'Mode de paiement', width: 39 },
        { label: 'Enregistré par', width: contentWidth - 226 },
      ]
      y = 37
      const drawTransactionTableHeader = () => {
        pdf.setFillColor(243, 244, 246)
        pdf.rect(margin, y - 5, contentWidth, 8, 'F')
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(7)
        pdf.setTextColor(31, 41, 55)
        let x = margin + 1
        transactionColumns.forEach(column => {
          pdf.text(column.label, x, y)
          x += column.width
        })
        y += 5
      }
      if (y > pageHeight - 18) {
        pdf.addPage()
        drawPageHeader()
        y = 37
      }
      drawTransactionTableHeader()
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(7)
      periodPayments.forEach(payment => {
        if (y > pageHeight - 12) {
          pdf.addPage()
          drawPageHeader()
          y = 37
          drawTransactionTableHeader()
          pdf.setFont('helvetica', 'normal')
          pdf.setFontSize(7)
        }
        const values = [
          new Date(payment.created_at).toLocaleString('fr-FR'),
          payment.studentName,
          payment.faculty,
          formatPaymentYear(payment),
          `$${(Number(payment.amount) || 0).toLocaleString()} HT`,
          `$${(Number(payment.balance) || 0).toLocaleString()} HT`,
          payment.method || '-',
          payment.insertedBy,
        ]
        let x = margin + 1
        values.forEach((value, index) => {
          pdf.text(pdf.splitTextToSize(value, transactionColumns[index].width - 2)[0] || '', x, y)
          x += transactionColumns[index].width
        })
        pdf.setDrawColor(229, 231, 235)
        pdf.line(margin, y + 2, pageWidth - margin, y + 2)
        y += 7
      })

      const facultyColumns = [
        { label: 'Faculté', width: 93 },
        { label: 'Étudiants actifs', width: 42 },
        { label: 'Payés', width: 32 },
        { label: 'Non payés', width: 40 },
        { label: 'Revenus période', width: contentWidth - 207 },
      ]
      const drawFacultyTableHeader = () => {
        pdf.setFillColor(243, 244, 246)
        pdf.rect(margin, y - 5, contentWidth, 8, 'F')
        pdf.setFont('helvetica', 'bold')
        pdf.setFontSize(7)
        pdf.setTextColor(31, 41, 55)
        let x = margin + 1
        facultyColumns.forEach(column => {
          pdf.text(column.label, x, y)
          x += column.width
        })
        y += 5
      }
      y += 8
      if (y > pageHeight - 25) {
        pdf.addPage()
        drawPageHeader()
        y = 37
      }
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(10)
      pdf.setTextColor(31, 41, 55)
      pdf.text('Détail par faculté · période sélectionnée', margin, y)
      y += 7
      drawFacultyTableHeader()
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(7)
      if (periodFacultyStats.length === 0) {
        pdf.text('Aucune donnée disponible', margin + 1, y)
        y += 7
      }
      periodFacultyStats.forEach(stat => {
        if (y > pageHeight - 12) {
          pdf.addPage()
          drawPageHeader()
          y = 37
          pdf.setFont('helvetica', 'bold')
          pdf.setFontSize(10)
          pdf.text('Détail par faculté · période sélectionnée', margin, y)
          y += 7
          drawFacultyTableHeader()
          pdf.setFont('helvetica', 'normal')
          pdf.setFontSize(7)
        }
        let x = margin + 1
        const values = [stat.faculty, String(stat.students), String(stat.paid), String(stat.unpaid), `$${stat.revenue.toLocaleString()} HT`]
        values.forEach((value, index) => {
          pdf.text(pdf.splitTextToSize(value, facultyColumns[index].width - 2)[0] || '', x, y)
          x += facultyColumns[index].width
        })
        pdf.setDrawColor(229, 231, 235)
        pdf.line(margin, y + 2, pageWidth - margin, y + 2)
        y += 7
      })

      pdf.save(`rapport-paiements-${period}-${localDateValue(periodStart)}-${safeFilename(reportFaculty)}.pdf`)
      setReportError('')
    } catch (error) {
      setReportError(error instanceof Error ? error.message : 'Impossible de générer le rapport PDF.')
    }
  }

  const printPaymentReport = () => {
    const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character] || character)
    const maxAmount = Math.max(...chartFacultyStats.map(stat => stat.revenue), 1)
    const chartRows = chartFacultyStats.map(stat => {
      const barWidth = (stat.revenue / maxAmount) * 100
      return `<div class="chart-row"><span class="chart-faculty" title="${escapeHtml(stat.faculty)}">${escapeHtml(stat.faculty)}</span><div class="chart-bar-track"><div class="chart-bar" style="width:${barWidth}%"></div></div><span class="chart-value">$${stat.revenue.toLocaleString()}</span></div>`
    }).join('')
    const chartSection = showFacultyChart
      ? `<section class="chart-section"><h2>Revenus par faculté</h2><div class="chart">${chartRows}</div></section>`
      : ''
    const facultyRows = periodFacultyStats.map(stat => `<tr><td>${escapeHtml(stat.faculty)}</td><td class="number">${stat.students}</td><td class="number">${stat.paid}</td><td class="number">${stat.unpaid}</td><td class="number">$${stat.revenue.toLocaleString()} HT</td></tr>`).join('')
    const tableRows = periodPayments.map(payment => `<tr><td>${escapeHtml(new Date(payment.created_at).toLocaleString('fr-FR'))}</td><td>${escapeHtml(payment.studentName)}</td><td>${escapeHtml(payment.faculty)}</td><td>${escapeHtml(formatPaymentYear(payment))}</td><td class="number">$${(Number(payment.amount) || 0).toLocaleString()} HT</td><td class="number">$${(Number(payment.balance) || 0).toLocaleString()} HT</td><td>${escapeHtml(payment.method)}</td><td>${escapeHtml(payment.insertedBy)}</td></tr>`).join('')
    const printWindow = window.open('', '_blank', 'width=1100,height=800')
    if (!printWindow) return
    printWindow.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(reportTitle)}</title><style>
      *{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#1f2937;margin:24px}.export-header{text-align:center;border-bottom:3px solid #d32f2f;padding-bottom:8px;margin-bottom:16px}.logo{width:180px;height:60px;object-fit:contain}.university-info{font-size:10px;margin:4px 0}h1{font-size:22px;margin:0 0 8px}h2{font-size:15px;margin:20px 0 8px}p{margin:4px 0}.summary{display:flex;gap:24px;margin:16px 0}.chart-section{max-width:760px;margin:14px 0 22px}.chart{margin:8px 0}.chart-row{display:grid;grid-template-columns:minmax(100px,1fr) 3fr auto;align-items:center;gap:8px;margin:4px 0;min-height:14px}.chart-faculty{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#4b5563}.chart-bar-track{height:8px;background:#e5e7eb;border-radius:4px;overflow:hidden}.chart-bar{height:100%;background:#059669;border-radius:4px}.chart-value{min-width:64px;text-align:right;font-size:10px}table{width:100%;border-collapse:collapse;font-size:10px;margin-bottom:18px}th{background:#065f46;color:#fff;text-align:left}th,td{border:1px solid #d1d5db;padding:7px}.number{text-align:right;white-space:nowrap}tbody tr:nth-child(even){background:#f9fafb}@page{size:landscape;margin:12mm}@media print{body{margin:0}.chart-section{break-inside:avoid}thead{display:table-header-group}tr{break-inside:avoid}}
      </style></head><body><header class="export-header"><img class="logo" src="${window.location.origin}/image/h.png" alt="Logo de l’UDEI"><p class="university-info">Université d’Études Internationales</p><p class="university-info">Tél: 48-809-772 | Email: udelformationuniversitaire@gmail.com</p></header><h1>Rapport des paiements</h1><p><strong>Période :</strong> ${escapeHtml(periodLabel)} | ${escapeHtml(periodDateLabel)}</p><p><strong>Faculté :</strong> ${escapeHtml(reportFaculty)}</p><div class="summary"><p><strong>Total payé :</strong> $${periodTotal.toLocaleString()} HT</p><p><strong>Transactions :</strong> ${periodPayments.length}</p></div>${chartSection}<h2>Transactions</h2><table><thead><tr><th>Date</th><th>Étudiant</th><th>Faculté</th><th>Niveau / Année</th><th>Montant payé</th><th>Solde après paiement</th><th>Mode de paiement</th><th>Enregistré par</th></tr></thead><tbody>${tableRows || '<tr><td colspan="8">Aucun paiement pour cette sélection</td></tr>'}</tbody></table><h2>Détail par faculté</h2><table><thead><tr><th>Faculté</th><th>Étudiants actifs</th><th>Payés</th><th>Non payés</th><th>Revenus de la période</th></tr></thead><tbody>${facultyRows || '<tr><td colspan="5">Aucune donnée disponible</td></tr>'}</tbody></table><script>window.addEventListener('load',()=>window.print())</script></body></html>`)
    printWindow.document.close()
  }

  const downloadPaymentReport = () => {
    const escapeCsv = (value: unknown) => {
      const text = String(value ?? '')
      const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
      return `"${safeText.replace(/"/g, '""')}"`
    }
    const csvRows = [
      ['Université d’Études Internationales (UDEI)'],
      ['Tél: 48-809-772', 'Email: udelformationuniversitaire@gmail.com'],
      ['Rapport des paiements'],
      ['Période', periodLabel, periodDateLabel],
      ['Faculté', selectedFaculty || 'Toutes les facultés'],
      ['Total payé', periodTotal],
      [],
      ...(showFacultyChart ? [
        ['Revenus par faculté'],
        ['Faculté', 'Revenus de la période'],
        ...chartFacultyStats.map(stat => [stat.faculty, stat.revenue]),
        [],
      ] : []),
      ['Transactions'],
      ['Date', 'Étudiant', 'Faculté', 'Niveau / Année', 'Montant payé', 'Solde après paiement','Mode de paiement', 'Enregistré par'],
      ...periodPayments.map(payment => [
        new Date(payment.created_at).toLocaleString('fr-FR'),
        payment.studentName,
        payment.faculty,
        formatPaymentYear(payment),
        Number(payment.amount) || 0,
        Number(payment.balance) || 0,
        payment.method,
        payment.insertedBy,
      ]),
      [],
      ['Détail par faculté'],
      ['Faculté', 'Étudiants actifs', 'Payés', 'Non payés', 'Revenus de la période'],
      ...periodFacultyStats.map(stat => [stat.faculty, stat.students, stat.paid, stat.unpaid, stat.revenue]),
    ]
    const csvContent = `\uFEFF${csvRows.map(row => row.map(escapeCsv).join(';')).join('\r\n')}`
    const fileUrl = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    const facultyFilename = (selectedFaculty || 'toutes-les-facultes')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    link.href = fileUrl
    link.download = `rapport-paiements-${period}-${localDateValue(periodStart)}-${facultyFilename}.csv`
    link.click()
    URL.revokeObjectURL(fileUrl)
  }

  const COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#06B6D4', '#F97316']

  const pieData = facultyStats.map(s => ({
    name: s.faculty.length > 15 ? s.faculty.substring(0, 15) + '...' : s.faculty,
    value: s.students
  }))

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-96 py-12">
        <div className="text-center space-y-4">
          <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto"></div>
          <p className="text-gray-600">Chargement des rapports...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Rapports & Statistiques</h1>
        <p className="text-gray-600">Vue d&apos;ensemble des données de l&apos;université</p>
      </div>

      {reportError && (
        <div role="alert" className="mb-6 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Erreur du rapport : {reportError}
        </div>
      )}

      <section className="mb-8 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm" aria-labelledby="payment-report-title">
        <div className="border-b border-gray-200 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 id="payment-report-title" className="text-xl font-bold text-gray-900">Rapport des paiements</h2>
              <p className="mt-1 text-sm text-gray-600">Transactions enregistrées par période et par faculté</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-sm font-medium text-gray-700">
                Période
                <select value={period} onChange={event => setPeriod(event.target.value as ReportPeriod)} className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900">
                  <option value="day">Jour</option>
                  <option value="week">Semaine</option>
                  <option value="month">Mois</option>
                  <option value="custom">Intervalle personnalisé</option>
                </select>
              </label>
              {period === 'custom' ? (
                <>
                  <label className="text-sm font-medium text-gray-700">
                    Date de début
                    <input
                      type="date"
                      value={rangeStartDate}
                      max={rangeEndDate || undefined}
                      onChange={event => setRangeStartDate(event.target.value)}
                      className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900"
                    />
                  </label>
                  <label className="text-sm font-medium text-gray-700">
                    Date de fin
                    <input
                      type="date"
                      value={rangeEndDate}
                      min={rangeStartDate || undefined}
                      onChange={event => setRangeEndDate(event.target.value)}
                      className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900"
                    />
                  </label>
                </>
              ) : (
                <label className="text-sm font-medium text-gray-700">
                  {period === 'month' ? 'Mois' : period === 'week' ? 'Date de la semaine' : 'Date'}
                  <input type={period === 'month' ? 'month' : 'date'} value={period === 'month' ? selectedDate.slice(0, 7) : selectedDate} onChange={event => setSelectedDate(period === 'month' ? `${event.target.value}-01` : event.target.value)} className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900" />
                </label>
              )}
              <label className="text-sm font-medium text-gray-700">
                Faculté
                <select value={selectedFaculty} onChange={event => setSelectedFaculty(event.target.value)} className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900">
                  <option value="">Toutes les facultés</option>
                  {facultyNames.map(faculty => <option key={faculty} value={faculty}>{faculty}</option>)}
                </select>
              </label>
            </div>
          </div>
          {period === 'custom' && !isValidCustomRange && (
            <p role="alert" className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Choisissez une période valide : la date de début doit être antérieure ou égale à la date de fin.
            </p>
          )}
        </div>

        <div className="grid gap-px bg-gray-200 sm:grid-cols-3">
          <div className="bg-white px-5 py-4 sm:px-6">
            <p className="text-sm font-medium text-gray-600">Total payé · {periodLabel}</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700">${periodTotal.toLocaleString()} HT</p>
          </div>
          <div className="bg-white px-5 py-4 sm:px-6">
            <p className="text-sm font-medium text-gray-600">Transactions</p>
            <p className="mt-1 text-2xl font-bold text-gray-900">{periodPayments.length}</p>
          </div>
          <div className="bg-white px-5 py-4 sm:px-6">
            <p className="text-sm font-medium text-gray-600">Période sélectionnée</p>
            <p className="mt-1 text-base font-semibold text-gray-900">{periodDateLabel}</p>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-b border-gray-200 bg-gray-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h3 className="font-semibold text-gray-900">Exporter le rapport</h3>
            <p className="mt-1 text-sm text-gray-600">Le graphique par faculté est inclus uniquement pour les rapports mensuels et les intervalles personnalisés. Le détail par faculté apparaît à la fin de chaque export.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={downloadPaymentReport}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2"
            >
              <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M7 10l5 5m0 0l5-5m-5 5V4" />
              </svg>
              CSV
            </button>
            <button
              type="button"
              onClick={downloadPaymentPDF}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-800 focus:outline-none focus:ring-2 focus:ring-rose-600 focus:ring-offset-2"
            >
              <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5A3.375 3.375 0 0010.125 2.25H5.625A1.125 1.125 0 004.5 3.375v17.25a1.125 1.125 0 001.125 1.125h12.75a1.125 1.125 0 001.125-1.125V14.25z" />
              </svg>
              PDF
            </button>
            <button
              type="button"
              onClick={printPaymentReport}
              className="inline-flex items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2"
            >
              <svg aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2m-12-4h12v8H6v-8z" />
              </svg>
              Imprimer
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-190 text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Date</th>
                <th className="px-5 py-3 font-semibold">Étudiant</th>
                <th className="px-5 py-3 font-semibold">Faculté</th>
                <th className="px-5 py-3 text-center font-semibold">Niveau / Année</th>
                <th className="px-5 py-3 text-right font-semibold">Montant payé</th>
                <th className="px-5 py-3 text-right font-semibold">Solde après paiement</th>
                <th className="px-5 py-3 font-semibold">Mode de Paiement</th>
                <th className="px-5 py-3 font-semibold">Enregistré par</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {periodPayments.map(payment => (
                <tr key={payment.id} className="hover:bg-gray-50">
                  <td className="whitespace-nowrap px-5 py-3 text-gray-600">{new Date(payment.created_at).toLocaleString('fr-FR')}</td>
                  <td className="px-5 py-3 font-medium text-gray-900">{payment.studentName}</td>
                  <td className="px-5 py-3 text-gray-700">{payment.faculty}</td>
                  <td className="px-5 py-3 text-center text-gray-700">{formatPaymentYear(payment)}</td>
                  <td className="whitespace-nowrap px-5 py-3 text-right font-semibold text-emerald-700">${(Number(payment.amount) || 0).toLocaleString()} HT</td>
                  <td className="whitespace-nowrap px-5 py-3 text-right text-gray-700">${(Number(payment.balance) || 0).toLocaleString()} HT</td>
                  <td className="px-5 py-3 text-gray-700">{payment.method}</td>
                   <td className="px-5 py-3 text-gray-700">{payment.insertedBy}</td>
                </tr>
              ))}
              {periodPayments.length === 0 && (
                <tr><td colSpan={8} className="px-5 py-10 text-center text-gray-500">Aucun paiement pour cette sélection</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-linear-to-br from-blue-500 to-blue-600 rounded-xl shadow-lg p-6 text-white">
          <p className="text-sm opacity-80 font-semibold">Total Étudiants</p>
          <p className="text-3xl font-bold mt-1">{totalStudents}</p>
        </div>
        <div className="bg-linear-to-br from-green-500 to-green-600 rounded-xl shadow-lg p-6 text-white">
          <p className="text-sm opacity-80 font-semibold">Revenus</p>
          <p className="text-3xl font-bold mt-1">${totalRevenue.toLocaleString()}</p>
        </div>
        <div className="bg-linear-to-br from-red-500 to-red-600 rounded-xl shadow-lg p-6 text-white">
          <p className="text-sm opacity-80 font-semibold">Dépenses</p>
          <p className="text-3xl font-bold mt-1">${totalSpend.toLocaleString()}</p>
        </div>
        <div className="bg-linear-to-br from-purple-500 to-purple-600 rounded-xl shadow-lg p-6 text-white">
          <p className="text-sm opacity-80 font-semibold">Solde Net</p>
          <p className="text-3xl font-bold mt-1">${(totalRevenue - totalSpend).toLocaleString()}</p>
        </div>
      </div>

      {/* Chart Tabs */}
      <div className="flex gap-2 mb-6">
        {[
          { key: 'enrollment', label: 'Inscriptions' },
          { key: 'revenue', label: 'Revenus' },
          { key: 'balance', label: 'Distribution' },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveChart(tab.key as typeof activeChart)}
            className={`px-5 py-2 rounded-lg font-semibold transition-all text-sm ${
              activeChart === tab.key
                ? 'bg-blue-600 text-white shadow-lg'
                : 'bg-white text-gray-700 hover:bg-gray-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Chart Area */}
      <div className="bg-white rounded-xl shadow-md p-6 mb-8">
        {activeChart === 'enrollment' && (
          <>
            <h3 className="font-bold text-gray-900 mb-4">Étudiants par Faculté</h3>
            <ResponsiveContainer width="100%" height={400}>
              <BarChart data={facultyStats}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="faculty" tick={{ fontSize: 11 }} angle={-20} textAnchor="end" height={80} />
                <YAxis />
                <Tooltip />
                <Bar dataKey="students" fill="#3B82F6" name="Étudiants" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </>
        )}

        {activeChart === 'revenue' && (
          <>
            <h3 className="font-bold text-gray-900 mb-4">Revenus par Faculté ($)</h3>
            <ResponsiveContainer width="100%" height={400}>
              <BarChart data={facultyStats}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="faculty" tick={{ fontSize: 11 }} angle={-20} textAnchor="end" height={80} />
                <YAxis />
                <Tooltip formatter={value => `$${Number(value).toLocaleString()}`} />
                <Bar dataKey="revenue" fill="#10B981" name="Revenus" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </>
        )}

        {activeChart === 'balance' && (
          <>
            <h3 className="font-bold text-gray-900 mb-4">Distribution des Étudiants</h3>
            <ResponsiveContainer width="100%" height={400}>
              <PieChart>
                <Pie data={pieData} cx="50%" cy="50%" outerRadius={150} dataKey="value" label>
                  {pieData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </>
        )}
      </div>

      {/* Faculty Detail Table */}
      <div className="bg-white rounded-xl shadow-md overflow-hidden">
        <div className="p-6 border-b border-gray-200">
          <h3 className="font-bold text-gray-900">Détail par Faculté</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-6 py-4 text-left text-xs font-bold text-gray-600 uppercase">Faculté</th>
                <th className="px-6 py-4 text-center text-xs font-bold text-gray-600 uppercase">Étudiants actifs</th>
                <th className="px-6 py-4 text-center text-xs font-bold text-gray-600 uppercase">Payés</th>
                <th className="px-6 py-4 text-center text-xs font-bold text-gray-600 uppercase">Non Payés</th>
                <th className="px-6 py-4 text-right text-xs font-bold text-gray-600 uppercase">Revenus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {facultyStats.map(stat => (
                <tr key={stat.faculty} className="hover:bg-gray-50">
                  <td className="px-6 py-4 font-medium text-gray-900 text-sm">{stat.faculty}</td>
                  <td className="px-6 py-4 text-center text-sm">{stat.students}</td>
                  <td className="px-6 py-4 text-center">
                    <span className="px-2 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-full">{stat.paid}</span>
                  </td>
                  <td className="px-6 py-4 text-center">
                    <span className="px-2 py-1 bg-red-100 text-red-700 text-xs font-bold rounded-full">{stat.unpaid}</span>
                  </td>
                  <td className="px-6 py-4 text-right font-semibold text-sm">${stat.revenue.toLocaleString()}</td>
                </tr>
              ))}
              {facultyStats.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-gray-500">Aucune donnée disponible</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
