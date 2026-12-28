const TITLE_CASE_FIELDS = new Set([
  'first_name',
  'place_of_birth',
  'adress',
  'mother_name',
  'mother_birth',
  'mother_residence',
  'mother_profesion',
  'father_name',
  'father_birth',
  'father_residence',
  'father_profesion',
  'seen_by'
])

export function normalizeStudentText(field: string, value: string): string {
  const normalized = value.replace(/\s+/g, ' ').trim()

  if (field === 'last_name' || field === 'nif_cin') {
    return normalized.toLocaleUpperCase()
  }

  if (field === 'email') {
    return normalized.toLocaleLowerCase()
  }

  if (field === 'first_name' || TITLE_CASE_FIELDS.has(field)) {
    return normalized
      .split(' ')
      .map(word => word.charAt(0).toLocaleUpperCase() + word.slice(1).toLocaleLowerCase())
      .join(' ')
  }

  return normalized
}

export function getAcademicStartYear(date: Date): number {
  return date.getFullYear() - (date.getMonth() < 8 ? 1 : 0)
}

export function getAcademicYearLabel(
  academicStartYear: number,
  studyYear: number,
  durationYears: number
): string | null {
  if (
    !Number.isInteger(academicStartYear) ||
    !Number.isInteger(studyYear) ||
    !Number.isInteger(durationYears) ||
    studyYear < 1 ||
    durationYears < 1 ||
    studyYear > durationYears
  ) {
    return null
  }

  const startYear = academicStartYear - studyYear + 1
  return `${startYear}-${startYear + durationYears}`
}
