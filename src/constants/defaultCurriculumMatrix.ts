/**
 * iSEPADU AI — Default Curriculum Allocation Matrix & Class Teachers
 * Complies with KPM Dual-Track (KP2027 & KSSR Semakan) standards.
 * Pre-populated with official SJK (C) Chung Hua Balingian teacher roster.
 */

import { SubjectAllocationRow } from '../components/Timetable/SchoolTimetableMatrix';

export function isGradeKP2027(yearStr: string, grade: number): boolean {
  const year = parseInt(yearStr, 10) || 2027;
  if (year < 2027) return false;
  const maxKP2027Grade = year - 2026;
  return grade <= maxKP2027Grade;
}

export function getDefaultClassTeachers(includeLegacyTeachers: boolean = false): Record<number, string> {
  if (!includeLegacyTeachers) {
    return { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' };
  }
  return {
    1: 'SW',   // Stephanie Wong Eng Hee
    2: 'JW',   // Jenny Wong
    3: 'TKI',  // Tiong Ko Ing
    4: 'NCY',  // Ngu Chui Ying
    5: 'LCI',  // Lai Chin Ing
    6: 'LSC',  // Liew Shiao Ching
  };
}

export function buildDefaultCurriculumMatrix(
  yearStr: string,
  options: { includeLegacyTeachers?: boolean } = {}
): SubjectAllocationRow[] {
  const includeLegacy = Boolean(options.includeLegacyTeachers);
  const t = (map: Record<number, string>): Record<number, string> =>
    includeLegacy ? map : { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' };
  const kp = (g: number) => isGradeKP2027(yearStr, g);

  return [
    // 1. Perhimpunan Rasmi (Tuesday W1)
    {
      id: 'pn',
      category: 'COMMON',
      subjectName: 'PERHIMPUNAN',
      subjectCode: 'PN',
      periods: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 },
      teachers: { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' },
    },
    // 2. Bahasa Cina (BC)
    {
      id: 'bc',
      category: 'COMMON',
      subjectName: 'BAHASA CINA',
      subjectCode: 'BC',
      periods: {
        1: 12,
        2: 12,
        3: kp(3) ? 9 : 12,
        4: kp(4) ? 9 : 10,
        5: kp(5) ? 7 : 10,
        6: kp(6) ? 7 : 10,
      },
      teachers: t({ 1: 'SW', 2: 'LSC', 3: 'LSC', 4: 'TYM', 5: 'LCI', 6: 'LCI' }),
    },
    // 3. Bahasa Melayu (BM)
    {
      id: 'bm',
      category: 'COMMON',
      subjectName: 'BAHASA MELAYU',
      subjectCode: 'BM',
      periods: {
        1: 10,
        2: 10,
        3: kp(3) ? 9 : 10,
        4: kp(4) ? 9 : 8,
        5: kp(5) ? 7 : 8,
        6: kp(6) ? 7 : 8,
      },
      teachers: t({ 1: 'JW', 2: 'LMI', 3: 'LMI', 4: 'LRR', 5: 'LRR', 6: 'KL' }),
    },
    // 4. Bahasa Inggeris (BI)
    {
      id: 'bi',
      category: 'COMMON',
      subjectName: 'BAHASA INGGERIS',
      subjectCode: 'BI',
      periods: {
        1: kp(1) ? 4 : 5,
        2: kp(2) ? 4 : 5,
        3: kp(3) ? 4 : 5,
        4: kp(4) ? 4 : 6,
        5: kp(5) ? 3 : 6,
        6: kp(6) ? 3 : 6,
      },
      teachers: t({ 1: 'DT', 2: 'DT', 3: 'DT', 4: 'DT', 5: 'DT', 6: 'DT' }),
    },
    // 5. Matematik (MT)
    {
      id: 'mt',
      category: 'COMMON',
      subjectName: 'MATEMATIK',
      subjectCode: 'MT',
      periods: {
        1: kp(1) ? 7 : 6,
        2: kp(2) ? 7 : 6,
        3: 6,
        4: 6,
        5: 6,
        6: 6,
      },
      teachers: t({ 1: 'VY', 2: 'VY', 3: 'VY', 4: 'HHH', 5: 'HHH', 6: 'HHH' }),
    },
    // 6. Pendidikan Moral (PM)
    {
      id: 'pm',
      category: 'COMMON',
      subjectName: 'PENDIDIKAN MORAL',
      subjectCode: 'PM',
      periods: {
        1: 4,
        2: 4,
        3: 4,
        4: kp(4) ? 4 : 5,
        5: kp(5) ? 4 : 5,
        6: kp(6) ? 4 : 5,
      },
      teachers: t({ 1: 'SW', 2: 'JW', 3: 'JW', 4: 'KL', 5: 'LCI', 6: 'LSC' }),
    },
    // 7. Pendidikan Islam (PAI) - Ustaz Muhammad Fahim Amar (MFA)
    {
      id: 'pai',
      category: 'COMMON',
      subjectName: 'PENDIDIKAN ISLAM',
      subjectCode: 'PAI',
      periods: {
        1: 4,
        2: 4,
        3: 4,
        4: kp(4) ? 4 : 5,
        5: kp(5) ? 4 : 5,
        6: kp(6) ? 4 : 5,
      },
      teachers: t({ 1: 'MFA', 2: 'MFA', 3: 'MFA', 4: 'MFA', 5: 'MFA', 6: 'MFA' }),
    },
    // 8. Program Tasmik - Ustaz Muhammad Fahim Amar (MFA)
    {
      id: 'tasmik',
      category: 'COMMON',
      subjectName: 'PROGRAM TASMIK (SELEPAS SEKOLAH)',
      subjectCode: 'TASMIK',
      periods: { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 },
      teachers: t({ 1: 'MFA', 2: 'MFA', 3: 'MFA', 4: 'MFA', 5: 'MFA', 6: 'MFA' }),
    },
    // 9. Pendidikan Jasmani (PJ)
    {
      id: 'pj',
      category: 'COMMON',
      subjectName: 'PENDIDIKAN JASMANI',
      subjectCode: 'PJ',
      periods: {
        1: kp(1) ? 3 : 2,
        2: kp(2) ? 3 : 2,
        3: kp(3) ? 4 : 2,
        4: kp(4) ? 4 : 2,
        5: kp(5) ? 4 : 2,
        6: kp(6) ? 4 : 2,
      },
      teachers: t({ 1: 'TKI', 2: 'TKI', 3: 'TKI', 4: 'JW', 5: 'JW', 6: 'JW' }),
    },
    // 10. Alam dan Manusia (AM) - KP2027 Tahap I Co-Teaching (Guru 1 & Guru 2)
    {
      id: 'am',
      category: 'KP2027_ONLY',
      subjectName: 'ALAM DAN MANUSIA: PEMBELAJARAN BERSEPADU',
      subjectCode: 'AM',
      periods: { 1: kp(1) ? 5 : 0, 2: kp(2) ? 3 : 0, 3: 0, 4: 0, 5: 0, 6: 0 },
      teachers: t({ 1: 'NCY', 2: 'NCY', 3: '', 4: '', 5: '', 6: '' }),
      secondaryTeachers: t({ 1: 'VY', 2: 'VY', 3: '', 4: '', 5: '', 6: '' }),
    },
    // 11. Eksplorasi Seni dan Dunia (ESD) - KP2027 Tahap II
    {
      id: 'esd',
      category: 'KP2027_ONLY',
      subjectName: 'EKSPLORASI SENI DAN DUNIA (TAHAP II)',
      subjectCode: 'ESD',
      periods: { 1: 0, 2: 0, 3: kp(3) ? 3 : 0, 4: kp(4) ? 3 : 0, 5: 0, 6: 0 },
      teachers: t({ 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' }),
    },
    // 12. Eksplorasi Sains dan Teknologi (EST) - KP2027 Tahap II
    {
      id: 'est',
      category: 'KP2027_ONLY',
      subjectName: 'EKSPLORASI SAINS DAN TEKNOLOGI (TAHAP II)',
      subjectCode: 'EST',
      periods: { 1: 0, 2: 0, 3: kp(3) ? 3 : 0, 4: kp(4) ? 3 : 0, 5: 0, 6: 0 },
      teachers: t({ 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' }),
    },
    // 13. Teknologi dan Digital (TD) - KP2027 Tahap III
    {
      id: 'td',
      category: 'KP2027_ONLY',
      subjectName: 'TEKNOLOGI DAN DIGITAL (TAHAP III)',
      subjectCode: 'TD',
      periods: { 1: 0, 2: 0, 3: 0, 4: 0, 5: kp(5) ? 2 : 0, 6: kp(6) ? 2 : 0 },
      teachers: t({ 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' }),
    },
    // 14. Sains (SN)
    {
      id: 'sn',
      category: 'KSSR_LEGACY',
      subjectName: 'SAINS',
      subjectCode: 'SN',
      periods: {
        1: kp(1) ? 0 : 3,
        2: kp(2) ? 0 : 3,
        3: kp(3) ? 0 : 3,
        4: kp(4) ? 0 : 4,
        5: 4,
        6: 4,
      },
      teachers: t({ 1: 'NCY', 2: 'NCY', 3: 'NCY', 4: 'NCY', 5: 'NCY', 6: 'NCY' }),
    },
    // 15. Pendidikan Kesihatan (PK)
    {
      id: 'pk',
      category: 'KSSR_LEGACY',
      subjectName: 'PENDIDIKAN KESIHATAN',
      subjectCode: 'PK',
      periods: {
        1: kp(1) ? 0 : 1,
        2: kp(2) ? 0 : 1,
        3: kp(3) ? 0 : 1,
        4: kp(4) ? 0 : 1,
        5: kp(5) ? 0 : 1,
        6: kp(6) ? 0 : 1,
      },
      teachers: t({ 1: 'TKI', 2: 'TKI', 3: 'TKI', 4: 'JW', 5: 'JW', 6: 'JW' }),
    },
    // 16. Seni Visual (PSV)
    {
      id: 'psv',
      category: 'KSSR_LEGACY',
      subjectName: 'PENDIDIKAN SENI VISUAL',
      subjectCode: 'PSV',
      periods: {
        1: kp(1) ? 0 : 2,
        2: kp(2) ? 0 : 2,
        3: kp(3) ? 0 : 2,
        4: kp(4) ? 0 : 2,
        5: 2,
        6: 2,
      },
      teachers: t({ 1: 'NCY', 2: 'NCY', 3: 'NCY', 4: 'KL', 5: 'KL', 6: 'KL' }),
    },
    // 17. Muzik (MZ)
    {
      id: 'mz',
      category: 'KSSR_LEGACY',
      subjectName: 'PENDIDIKAN MUZIK',
      subjectCode: 'MZ',
      periods: {
        1: kp(1) ? 0 : 1,
        2: kp(2) ? 0 : 1,
        3: kp(3) ? 0 : 1,
        4: kp(4) ? 0 : 1,
        5: kp(5) ? 2 : 1,
        6: kp(6) ? 2 : 1,
      },
      teachers: t({ 1: 'LMI', 2: 'LMI', 3: 'LMI', 4: 'LRR', 5: 'LRR', 6: 'LRR' }),
    },
    // 18. Reka Bentuk & Teknologi (RBT)
    {
      id: 'rbt',
      category: 'KSSR_LEGACY',
      subjectName: 'REKA BENTUK & TEKNOLOGI',
      subjectCode: 'RBT',
      periods: {
        1: 0,
        2: 0,
        3: 0,
        4: kp(4) ? 0 : 2,
        5: kp(5) ? 0 : 2,
        6: kp(6) ? 0 : 2,
      },
      teachers: t({ 1: '', 2: '', 3: '', 4: 'VY', 5: 'VY', 6: 'VY' }),
    },
    // 19. Sejarah (SEJ)
    {
      id: 'sej',
      category: 'KSSR_LEGACY',
      subjectName: 'SEJARAH',
      subjectCode: 'SEJ',
      periods: {
        1: 0,
        2: 0,
        3: 0,
        4: kp(4) ? 0 : 2,
        5: 2,
        6: 2,
      },
      teachers: t({ 1: '', 2: '', 3: '', 4: 'LCI', 5: 'LCI', 6: 'LCI' }),
    },
    // 16. Klinik Bahasa & Sains (Tahun 1 – Tahun 3: KLIBM, KLIBI, KLIMT, KLISN, KLIBC)
    // Tahun 1: Setiap Klinik (KLIBM, KLIBI, KLIMT, KLIBC / KLISN) digabung dengan PKAR sebagai 1 waktu berterusan (guru yang sama, tidak dipecahkan)
    // Tahun 2 & 3: 100% waktu Klinik yang ditetapkan (periods[2], periods[3]) dikira ke dalam jumlah waktu kelas & beban guru
    {
      id: 'klibm',
      category: 'COMMON',
      subjectName: 'KLINIK BAHASA MELAYU (T.1: W5 Klinik+PKAR)',
      subjectCode: 'KLIBM',
      periods: { 1: 1, 2: 0.5, 3: 0.5, 4: 0, 5: 0, 6: 0 },
      teachers: t({ 1: 'JW', 2: 'LMI', 3: 'LMI', 4: '', 5: '', 6: '' }),
    },
    {
      id: 'klibi',
      category: 'COMMON',
      subjectName: 'KLINIK BAHASA INGGERIS (T.2–T.3 Sahaja)',
      subjectCode: 'KLIBI',
      periods: { 1: 0, 2: 0.5, 3: 0.5, 4: 0, 5: 0, 6: 0 },
      teachers: t({ 1: '', 2: 'DT', 3: 'DT', 4: '', 5: '', 6: '' }),
    },
    {
      id: 'klimt',
      category: 'COMMON',
      subjectName: 'KLINIK MATEMATIK (T.1: W5 Klinik+PKAR)',
      subjectCode: 'KLIMT',
      periods: { 1: 1, 2: 0.5, 3: 0.5, 4: 0, 5: 0, 6: 0 },
      teachers: t({ 1: 'VY', 2: 'VY', 3: 'VY', 4: '', 5: '', 6: '' }),
    },
    {
      id: 'klisn',
      category: 'COMMON',
      subjectName: 'KLINIK SAINS (T.1: W5 Klinik+PKAR)',
      subjectCode: 'KLISN',
      periods: { 1: 1, 2: 0.5, 3: 0.5, 4: 0, 5: 0, 6: 0 },
      teachers: t({ 1: 'NCY', 2: 'NCY', 3: 'NCY', 4: '', 5: '', 6: '' }),
    },
    {
      id: 'klibc',
      category: 'COMMON',
      subjectName: 'KLINIK BAHASA CINA (T.1: W5 Klinik+PKAR)',
      subjectCode: 'KLIBC',
      periods: { 1: 1, 2: 0.5, 3: 0.5, 4: 0, 5: 0, 6: 0 },
      teachers: t({ 1: 'SW', 2: 'LSC', 3: 'LSC', 4: '', 5: '', 6: '' }),
    },
  ];
}

export function isKlinikSubjectCode(subjectCode?: string): boolean {
  const code = (subjectCode || '').trim().toUpperCase();
  return code === 'KLINIK' || code.startsWith('KLI');
}

/**
 * Canonical period count for a curriculum matrix row in a specific grade:
 * - Tahun 1 (grade === 1) Klinik: each Klinik + PKAR unit counts strictly as 1 period (never split into extra PKAR periods).
 * - Tahun 2 & 3 (grade === 2 || grade === 3) Klinik: 100% of configured periods[2] / periods[3] are counted with zero deduction.
 */
export function getEffectiveMatrixRowPeriods(
  subjectCode: string | undefined,
  grade: number,
  configuredPeriods: number
): number {
  const p = Number(configuredPeriods || 0);
  if (p <= 0) return 0;
  if (isKlinikSubjectCode(subjectCode) && grade === 1) {
    return p < 1 ? 1 : p;
  }
  return p;
}

export function computeMatrixGradeTotals(matrixData: SubjectAllocationRow[]): Record<number, number> {
  const totals: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  matrixData.forEach((row) => {
    const code = (row.subjectCode || '').trim().toUpperCase();
    if (!code || code === 'PAI' || code === 'TASMIK' || code === 'MEMBACA' || code === 'KEROHANIAN' || code.startsWith('PKAR')) {
      return;
    }
    [1, 2, 3, 4, 5, 6].forEach((g) => {
      totals[g] += getEffectiveMatrixRowPeriods(code, g, Number(row.periods?.[g] || 0));
    });
  });
  return totals;
}

export function hasAnyTeacherAssigned(rows: SubjectAllocationRow[]): boolean {
  return rows.some((r) => {
    const code = (r.subjectCode || '').toUpperCase();
    if (code === 'PN' || code.startsWith('PKAR') || code === 'MEMBACA' || code === 'KEROHANIAN') return false;
    return [1, 2, 3, 4, 5, 6].some((g) => Boolean(r.teachers?.[g]?.trim()));
  });
}

export function hydrateMatrixTeachers(
  rows: SubjectAllocationRow[],
  yearStr: string,
  includeLegacyTeachers: boolean = false
): SubjectAllocationRow[] {
  if (!includeLegacyTeachers) return rows;
  const defaults = buildDefaultCurriculumMatrix(yearStr, { includeLegacyTeachers: true });
  const defaultMap = new Map(defaults.map((r) => [r.subjectCode.toUpperCase(), r]));
  const klinikFallbacks: Record<string, Record<number, string>> = {
    KLIBM: { 1: 'JW', 2: 'LMI', 3: 'LMI', 4: 'LRR', 5: 'LRR', 6: 'KL' },
    KLIBI: { 1: 'DT', 2: 'DT', 3: 'DT', 4: 'DT', 5: 'DT', 6: 'DT' },
    KLIBC: { 1: 'SW', 2: 'LSC', 3: 'LSC', 4: 'TYM', 5: 'LCI', 6: 'LCI' },
    KLIMT: { 1: 'VY', 2: 'VY', 3: 'VY', 4: 'HHH', 5: 'HHH', 6: 'HHH' },
    KLISN: { 1: 'NCY', 2: 'NCY', 3: 'NCY', 4: 'NCY', 5: 'NCY', 6: 'NCY' },
  };

  return rows.map((row) => {
    const code = (row.subjectCode || '').toUpperCase();
    const defRow = defaultMap.get(code);
    const kFallback = klinikFallbacks[code];
    const nextTeachers: Record<number, string> = { ...(row.teachers || {}) };
    const nextSecondary: Record<number, string> = { ...(row.secondaryTeachers || {}) };

    [1, 2, 3, 4, 5, 6].forEach((g) => {
      const hasPeriod = Number(row.periods?.[g] || 0) > 0;
      if (hasPeriod && (!nextTeachers[g] || !nextTeachers[g].trim())) {
        if (defRow?.teachers?.[g]) {
          nextTeachers[g] = defRow.teachers[g];
        } else if (kFallback?.[g]) {
          nextTeachers[g] = kFallback[g];
        }
      }
      if (code === 'AM' && hasPeriod && (!nextSecondary[g] || !nextSecondary[g].trim())) {
        if (defRow?.secondaryTeachers?.[g]) {
          nextSecondary[g] = defRow.secondaryTeachers[g];
        }
      }
    });

    return {
      ...row,
      teachers: nextTeachers,
      ...(code === 'AM' ? { secondaryTeachers: nextSecondary } : {}),
    };
  });
}

/**
 * Normalizes saved matrixData loaded from Firestore/localStorage to align with
 * Tahun 1 KP2027 Friday schedule (no Kerohanian/Klinik BI on Tahun 1).
 * Preserves all user-customized Teras period & teacher allocations.
 */
export function normalizeSavedMatrixForKP2027(
  rows: SubjectAllocationRow[],
  yearStr: string,
  includeLegacyTeachers: boolean = false
): SubjectAllocationRow[] {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  const defaults = buildDefaultCurriculumMatrix(yearStr, { includeLegacyTeachers });
  const defaultMap = new Map(defaults.map((r) => [r.subjectCode.toUpperCase(), r]));
  const isT1KP2027 = isGradeKP2027(yearStr, 1);

  const cloned: SubjectAllocationRow[] = rows.map((row) => {
    const code = (row.subjectCode || '').trim().toUpperCase();
    const defRow = defaultMap.get(code);
    const nextRow: SubjectAllocationRow = {
      ...row,
      periods: { ...(row.periods || {}) },
      teachers: { ...(row.teachers || {}) },
      ...(row.secondaryTeachers ? { secondaryTeachers: { ...row.secondaryTeachers } } : {}),
    };
    if (isKlinikSubjectCode(code) && defRow) {
      nextRow.subjectName = defRow.subjectName;
    }
    return nextRow;
  });

  if (isT1KP2027) {
    const klibiRow = cloned.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'KLIBI');
    if (klibiRow && Number(klibiRow.periods?.[1] || 0) > 0) {
      klibiRow.periods[1] = 0;
      klibiRow.teachers[1] = '';

      const activeT1OtherKlinik = cloned
        .filter((r) => {
          const c = (r.subjectCode || '').trim().toUpperCase();
          return c === 'KLIBM' || c === 'KLIBC' || c === 'KLIMT' || c === 'KLISN';
        })
        .reduce((acc, r) => acc + Number(r.periods?.[1] || 0), 0);

      const klimtRow = cloned.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'KLIMT');
      if (activeT1OtherKlinik < 4 && klimtRow && Number(klimtRow.periods?.[1] || 0) === 0) {
        klimtRow.periods[1] = 1;
        if (!klimtRow.teachers?.[1]?.trim()) {
          const mtRow = cloned.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'MT');
          const mtTeacher = (mtRow?.teachers?.[1] || '').trim();
          if (mtTeacher) {
            klimtRow.teachers[1] = mtTeacher;
          } else if (includeLegacyTeachers) {
            klimtRow.teachers[1] = 'VY';
          }
        }
      }
    }
  }

  return cloned;
}
