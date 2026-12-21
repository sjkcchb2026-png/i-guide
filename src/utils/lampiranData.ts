import { SubjectAllocationRow } from '../components/Timetable/SchoolTimetableMatrix';
import {
  DayOfWeek,
  DAYS_OF_WEEK,
  ScheduleGrid,
  TimetableCell,
  getGradeDaySlots,
  normalizeTasmikTimeForDisplay,
} from '../components/Timetable/types';

export interface TeacherDirectoryEntry {
  id: string;
  num: number;
  code: string;
  name: string;
  role?: string;
  position?: string;
  majorOption?: string;
  isGuruPemulihan?: boolean;
}

export interface OptionAColumnDef {
  colIndex: number; // 0..12 (0 = 07:00-07:15 Membaca/Kerohanian, 1..12 = W1..W5, REHAT, W6..W11)
  slotId: string; // 'MEMBACA', 'W1'..'W5', 'REHAT', 'W6'..'W11'
  headerLabel: string; // e.g. 'MEMBACA / KEROHANIAN', 'W1'..'W11', 'REHAT'
  periodLabel: string;
  t2To6Time: string;
  displayTime: string; // Spaced clock format e.g. '07:15 - 07:45'
  isPreRecess: boolean;
  isRecess: boolean;
  isMorningFixed?: boolean;
  isPKARColumn?: boolean;
  isTasmikColumn?: boolean;
}

export const OPTION_A_COLUMNS: OptionAColumnDef[] = [
  {
    colIndex: 0,
    slotId: 'MEMBACA',
    headerLabel: 'PAGI (07:00)',
    periodLabel: 'PAGI',
    t2To6Time: '07:00-07:15',
    displayTime: '07:00 - 07:15',
    isPreRecess: true,
    isRecess: false,
    isMorningFixed: true,
  },
  {
    colIndex: 1,
    slotId: 'W1',
    headerLabel: 'W1',
    periodLabel: '1',
    t2To6Time: '07:15-07:45',
    displayTime: '07:15 - 07:45',
    isPreRecess: true,
    isRecess: false,
  },
  {
    colIndex: 2,
    slotId: 'W2',
    headerLabel: 'W2',
    periodLabel: '2',
    t2To6Time: '07:45-08:15',
    displayTime: '07:45 - 08:15',
    isPreRecess: true,
    isRecess: false,
  },
  {
    colIndex: 3,
    slotId: 'W3',
    headerLabel: 'W3',
    periodLabel: '3',
    t2To6Time: '08:15-08:45',
    displayTime: '08:15 - 08:45',
    isPreRecess: true,
    isRecess: false,
  },
  {
    colIndex: 4,
    slotId: 'W4',
    headerLabel: 'W4',
    periodLabel: '4',
    t2To6Time: '08:45-09:15',
    displayTime: '08:45 - 09:15',
    isPreRecess: true,
    isRecess: false,
  },
  {
    colIndex: 5,
    slotId: 'W5',
    headerLabel: 'W5',
    periodLabel: '5',
    t2To6Time: '09:15-09:45',
    displayTime: '09:15 - 09:45',
    isPreRecess: true,
    isRecess: false,
    isPKARColumn: true,
  },
  {
    colIndex: 6,
    slotId: 'REHAT',
    headerLabel: 'REHAT',
    periodLabel: 'REHAT',
    t2To6Time: '09:45-10:15',
    displayTime: '09:45 - 10:15',
    isPreRecess: false,
    isRecess: true,
  },
  {
    colIndex: 7,
    slotId: 'W6',
    headerLabel: 'W6',
    periodLabel: '6',
    t2To6Time: '10:15-10:45',
    displayTime: '10:15 - 10:45',
    isPreRecess: false,
    isRecess: false,
  },
  {
    colIndex: 8,
    slotId: 'W7',
    headerLabel: 'W7',
    periodLabel: '7',
    t2To6Time: '10:45-11:15',
    displayTime: '10:45 - 11:15',
    isPreRecess: false,
    isRecess: false,
  },
  {
    colIndex: 9,
    slotId: 'W8',
    headerLabel: 'W8',
    periodLabel: '8',
    t2To6Time: '11:15-11:45',
    displayTime: '11:15 - 11:45',
    isPreRecess: false,
    isRecess: false,
  },
  {
    colIndex: 10,
    slotId: 'W9',
    headerLabel: 'W9',
    periodLabel: '9',
    t2To6Time: '11:45-12:15',
    displayTime: '11:45 - 12:15',
    isPreRecess: false,
    isRecess: false,
  },
  {
    colIndex: 11,
    slotId: 'W10',
    headerLabel: 'W10',
    periodLabel: '10',
    t2To6Time: '12:15-12:45',
    displayTime: '12:15 - 12:45',
    isPreRecess: false,
    isRecess: false,
  },
  {
    colIndex: 12,
    slotId: 'W11',
    headerLabel: 'W11',
    periodLabel: '11',
    t2To6Time: '12:45-13:15',
    displayTime: '12:45 - 13:15',
    isPreRecess: false,
    isRecess: false,
  },
  {
    colIndex: 13,
    slotId: 'TASMIK',
    headerLabel: 'TASMIK',
    periodLabel: 'TAS',
    t2To6Time: '14:30-15:30',
    displayTime: 'Isn-Sel 14:30-15:30\nRab-Kha 14:15-15:15',
    isPreRecess: false,
    isRecess: false,
    isTasmikColumn: true,
  },
];

export const REHAT_VERTICAL_LETTER: Record<DayOfWeek, string> = {
  ISNIN: 'R',
  SELASA: 'E',
  RABU: 'H',
  KHAMIS: 'A',
  JUMAAT: 'T',
};

export const KLINIK_SUBJECT_CODES = ['KLIBM', 'KLIBI', 'KLIMT', 'KLISN', 'KLIBC'] as const;

export const SUBJECT_FULL_NAMES: Record<string, string> = {
  PN: 'PERHIMPUNAN RASMI',
  BC: 'BAHASA CINA',
  BM: 'BAHASA MELAYU',
  BI: 'BAHASA INGGERIS',
  MT: 'MATEMATIK',
  PM: 'PENDIDIKAN MORAL',
  PAI: 'PENDIDIKAN ISLAM',
  'PM/PAI': 'PENDIDIKAN MORAL / ISLAM',
  PJ: 'PENDIDIKAN JASMANI',
  PK: 'PENDIDIKAN KESIHATAN',
  PJPK: 'PENDIDIKAN JASMANI & KESIHATAN',
  SN: 'SAINS',
  SEJ: 'SEJARAH',
  RBT: 'REKA BENTUK & TEKNOLOGI',
  PSV: 'PENDIDIKAN SENI VISUAL',
  MZ: 'PENDIDIKAN MUZIK',
  AM: 'ALAM DAN MANUSIA',
  ESD: 'EKSPLORASI SENI & DUNIA',
  EST: 'EKSPLORASI SAINS & TEKNOLOGI',
  TD: 'TEKNOLOGI & DIGITAL',
  PKAR: 'PROGRAM PEMBENTUKAN KARAKTER',
  MEMBACA: 'PROGRAM MEMBACA',
  KEROHANIAN: 'KELAS KEROHANIAN',
  TASMIK: 'PROGRAM TASMIK',
  PBM: 'PEMULIHAN BAHASA MELAYU',
  PBI: 'PEMULIHAN BAHASA INGGERIS',
  PMT: 'PEMULIHAN MATEMATIK',
  PSN: 'PEMULIHAN SAINS',
  PBC: 'PEMULIHAN BAHASA CINA',
  KLINIK: 'PROGRAM KLINIK',
  KLIBM: 'KLINIK BAHASA MELAYU',
  KLIBI: 'KLINIK BAHASA INGGERIS',
  KLIBC: 'KLINIK BAHASA CINA',
  KLIMT: 'KLINIK MATEMATIK',
  KLISN: 'KLINIK SAINS',
};

export function resolvePemulihanTagFromSubject(subjectCode?: string, pemCode?: string): { code: string; name: string } {
  const explicit = (pemCode || '').trim().toUpperCase();
  if (explicit && SUBJECT_FULL_NAMES[explicit]) {
    return { code: explicit, name: SUBJECT_FULL_NAMES[explicit] };
  }
  const upper = (subjectCode || '').trim().toUpperCase();
  if (upper === 'BI') return { code: 'KLIBI', name: SUBJECT_FULL_NAMES.KLIBI };
  if (upper === 'MT') return { code: 'KLIMT', name: SUBJECT_FULL_NAMES.KLIMT };
  if (upper === 'SN' || upper === 'AM') return { code: 'KLISN', name: SUBJECT_FULL_NAMES.KLISN };
  if (upper === 'BC') return { code: 'KLIBC', name: SUBJECT_FULL_NAMES.KLIBC };
  return { code: 'KLIBM', name: SUBJECT_FULL_NAMES.KLIBM };
}

export function getSubjectFullName(code: string, fallbackName?: string): string {
  const clean = (code || '').trim().toUpperCase();
  if (SUBJECT_FULL_NAMES[clean]) return SUBJECT_FULL_NAMES[clean];
  if (fallbackName && fallbackName.trim()) return fallbackName.trim().toUpperCase();
  return clean || '-';
}

export function formatKemaskiniDate(date: Date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export function formatPenggalSesi(academicYear: string): string {
  const clean = (academicYear || '2027').trim();
  const yr = parseInt(clean, 10);
  if (!isNaN(yr) && clean === '2026') {
    return 'SESI 2026/2027';
  }
  return `SESI ${clean}`;
}

export function parseTeacherCodes(teacherCode?: string | null): string[] {
  if (!teacherCode) return [];
  return teacherCode
    .split(/[/,&+]/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
}

/**
 * Resolves a teacher code (e.g. "SW" or "SW/JW") or name to the teacher's full name
 * with code badge, e.g. "STEPHANIE WONG ENG HEE (SW)".
 */
export function resolveTeacherFullDisplay(
  rawCodeOrName: string | undefined | null,
  teacherList?: TeacherDirectoryEntry[]
): string {
  const raw = (rawCodeOrName || '').trim();
  if (!raw || raw === '-' || raw === 'Belum Ditetapkan') return raw || 'Belum Ditetapkan';
  if (!Array.isArray(teacherList) || teacherList.length === 0) return raw;

  const parts = parseTeacherCodes(raw);
  if (parts.length === 0) return raw;

  return parts
    .map((part) => {
      const upper = part.toUpperCase();
      const byCode = teacherList.find((t) => t.code.toUpperCase() === upper);
      if (byCode) {
        return `${byCode.name} (${byCode.code})`;
      }
      const byName = teacherList.find((t) => t.name.toUpperCase() === upper);
      if (byName) {
        return `${byName.name} (${byName.code})`;
      }
      return part;
    })
    .join(' / ');
}

/**
 * Resolves a teacher code (e.g. "SW" or "SW/JW") to the teacher's full name only
 * (e.g. "STEPHANIE WONG ENG HEE"), for displaying directly inside timetable cells.
 */
export function resolveTeacherNameOnly(
  rawCodeOrName: string | undefined | null,
  teacherList?: TeacherDirectoryEntry[]
): string {
  const raw = (rawCodeOrName || '').trim();
  if (!raw || raw === '-') return '';
  if (!Array.isArray(teacherList) || teacherList.length === 0) return '';

  const parts = parseTeacherCodes(raw);
  if (parts.length === 0) return '';

  const names = parts
    .map((part) => {
      const upper = part.toUpperCase();
      const byCode = teacherList.find((t) => t.code.toUpperCase() === upper);
      if (byCode) return byCode.name;
      const byName = teacherList.find((t) => t.name.toUpperCase() === upper);
      if (byName) return byName.name;
      return '';
    })
    .filter(Boolean);

  return names.join(' / ');
}

export function isPaiOrGpiTeacher(
  teacher?: {
    code?: string;
    name?: string;
    position?: string;
    role?: string;
    majorOption?: string;
  } | null
): boolean {
  if (!teacher) return false;
  const code = (teacher.code || '').trim().toUpperCase();
  const name = (teacher.name || '').trim().toUpperCase();
  const pos = (teacher.position || '').trim().toUpperCase();
  const role = (teacher.role || '').trim().toUpperCase();
  const major = (teacher.majorOption || '').trim().toUpperCase();
  return (
    code === 'MFA' ||
    pos.includes('GPI') ||
    role.includes('GPI') ||
    pos.includes('PENDIDIKAN ISLAM') ||
    major === 'PAI' ||
    name.includes('FAHIM AMAR')
  );
}

export function getDesignatedPemulihanTeacherCode(
  teacherList?: TeacherDirectoryEntry[]
): string {
  if (!Array.isArray(teacherList)) return '';
  const found = teacherList.find(
    (t) => t.isGuruPemulihan === true && !isPaiOrGpiTeacher(t)
  );
  return found ? found.code.trim().toUpperCase() : '';
}

export function resolveCellPemulihanTeacher(
  cell: TimetableCell | null | undefined,
  designatedPemulihanCode?: string
): string {
  if (!cell || !cell.isPemulihan) return '';
  if (cell.pemulihanManualOverride && cell.pemulihanTeacherCode?.trim()) {
    const manualCode = cell.pemulihanTeacherCode.trim().toUpperCase();
    return isPaiOrGpiTeacher({ code: manualCode }) ? '' : manualCode;
  }
  const designated = (designatedPemulihanCode || '').trim().toUpperCase();
  if (designated && !isPaiOrGpiTeacher({ code: designated })) return designated;
  if (designatedPemulihanCode !== undefined) return '';
  const stored = (cell.pemulihanTeacherCode || '').trim().toUpperCase();
  return stored && !isPaiOrGpiTeacher({ code: stored }) ? stored : '';
}

export function getCanonicalCellDisplayTeacherCode(
  cell: TimetableCell | null | undefined
): string {
  if (!cell) return '';
  const primary = parseTeacherCodes(cell.teacherCode);
  const sCode = (cell.subjectCode || '').trim().toUpperCase();
  const allowSecondary =
    Boolean(cell.isCoTeaching) ||
    sCode === 'PM/PAI' ||
    sCode === 'PM' ||
    sCode === 'PAI' ||
    sCode === 'MEMBACA' ||
    sCode === 'KEROHANIAN' ||
    cell.subjectId === 'membaca';
  const secondary = allowSecondary ? parseTeacherCodes(cell.secondaryTeacherCode) : [];
  return Array.from(new Set([...primary, ...secondary]))
    .filter((c) => c && c !== '-')
    .join('/');
}

export function getAllCellTeacherCodes(
  cell: TimetableCell | null | undefined,
  designatedPemulihanCode?: string,
  includePemulihanOverlay: boolean = false
): string[] {
  if (!cell) return [];
  const codes = new Set<string>();
  parseTeacherCodes(getCanonicalCellDisplayTeacherCode(cell)).forEach((c) => {
    if (c && c !== '-') codes.add(c);
  });
  if (Array.isArray(cell.klinikHalfEntries)) {
    cell.klinikHalfEntries.forEach((entry) => {
      parseTeacherCodes(entry.teacherCode).forEach((c) => {
        if (c && c !== '-') codes.add(c);
      });
    });
  }
  if (includePemulihanOverlay || (cell.isPemulihan && cell.pemulihanPeriodLength !== undefined)) {
    const pemCode = resolveCellPemulihanTeacher(cell, designatedPemulihanCode);
    if (pemCode) {
      parseTeacherCodes(pemCode).forEach((c) => {
        if (c && c !== '-' && !isPaiOrGpiTeacher({ code: c })) codes.add(c);
      });
    }
  }
  return Array.from(new Set(codes));
}

export function hydrateSchedulePemulihanLinks(
  grid: ScheduleGrid,
  designatedPemulihanCode?: string
): ScheduleGrid {
  const rawDesignated = (designatedPemulihanCode || '').trim().toUpperCase();
  const designated =
    rawDesignated && !isPaiOrGpiTeacher({ code: rawDesignated }) ? rawDesignated : '';

  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    DAYS_OF_WEEK.forEach((day) => {
      const daySlots = grid[grade]?.[day];
      if (!daySlots) return;
      Object.values(daySlots).forEach((cell) => {
        if (!cell) return;
        const sCode = (cell.subjectCode || '').trim().toUpperCase();
        const isPurePemOrKlinik =
          sCode === 'KLIBM' ||
          sCode === 'KLIBI' ||
          sCode === 'KLIMT' ||
          sCode === 'KLISN' ||
          sCode === 'KLIBC' ||
          sCode === 'PBM' ||
          sCode === 'PMT';

        const isPmPaiSubject =
          sCode === 'PM' ||
          sCode === 'PAI' ||
          sCode === 'PM/PAI';

        const isMembacaSubject =
          sCode === 'MEMBACA' ||
          sCode === 'KEROHANIAN' ||
          cell.subjectId === 'membaca';

        const isKlinikSubjectCell =
          sCode === 'KLIBM' ||
          sCode === 'KLIBI' ||
          sCode === 'KLIMT' ||
          sCode === 'KLISN' ||
          sCode === 'KLIBC' ||
          sCode.endsWith('+PKAR') ||
          (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0);

        const isPaiTeachingSubject =
          isPmPaiSubject ||
          sCode === 'TASMIK' ||
          sCode === 'TAS' ||
          isMembacaSubject;

        if (!isPaiTeachingSubject && !isKlinikSubjectCell) {
          if (cell.secondaryTeacherCode) {
            const cleanedSec = parseTeacherCodes(cell.secondaryTeacherCode)
              .filter((c) => !isPaiOrGpiTeacher({ code: c }))
              .join('/');
            if (cleanedSec) {
              cell.secondaryTeacherCode = cleanedSec;
            } else {
              delete cell.secondaryTeacherCode;
              delete cell.secondaryTeacherId;
            }
          }
          if (cell.teacherCode) {
            const parts = parseTeacherCodes(cell.teacherCode);
            if (parts.some((c) => isPaiOrGpiTeacher({ code: c }))) {
              const nonGpiParts = parts.filter((c) => !isPaiOrGpiTeacher({ code: c }));
              cell.teacherCode = nonGpiParts.join('/');
              if (cell.teacherName && parseTeacherCodes(cell.teacherName).some((c) => isPaiOrGpiTeacher({ code: c }))) {
                cell.teacherName = nonGpiParts.join('/');
              }
            }
          }
          if (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0) {
            cell.klinikHalfEntries.forEach((entry) => {
              if (!entry.teacherCode) return;
              const eParts = parseTeacherCodes(entry.teacherCode);
              if (eParts.some((c) => isPaiOrGpiTeacher({ code: c }))) {
                entry.teacherCode = eParts.filter((c) => !isPaiOrGpiTeacher({ code: c })).join('/');
              }
            });
          }
        }

        const hasKlinikHalves = Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0;
        if (isPmPaiSubject) {
          const combined = Array.from(
            new Set([
              ...parseTeacherCodes(cell.teacherCode),
              ...parseTeacherCodes(cell.secondaryTeacherCode),
            ])
          ).filter((c) => c && c !== '-');
          cell.teacherCode = combined.join('/');
          cell.teacherName = combined.join('/');
          if (combined.length > 1) {
            cell.secondaryTeacherCode = combined.slice(1).join('/');
          } else {
            delete cell.secondaryTeacherCode;
            delete cell.secondaryTeacherId;
          }
          cell.isCoTeaching = false;
        } else if (isMembacaSubject) {
          const combined = Array.from(
            new Set([
              ...parseTeacherCodes(cell.teacherCode),
              ...parseTeacherCodes(cell.secondaryTeacherCode),
            ])
          )
            .filter((c) => c && c !== '-')
            .slice(0, 3);
          cell.teacherCode = combined.join('/');
          cell.teacherName = combined.join('/');
          if (combined[1]) {
            cell.secondaryTeacherCode = combined[1];
          } else {
            delete cell.secondaryTeacherCode;
            delete cell.secondaryTeacherId;
          }
          cell.isCoTeaching = false;
        } else if (hasKlinikHalves) {
          const combined = Array.from(
            new Set(
              cell.klinikHalfEntries!.flatMap((entry) => parseTeacherCodes(entry.teacherCode))
            )
          ).filter((c) => c && c !== '-');
          if (combined.length > 0) {
            cell.teacherCode = combined.join('/');
            cell.teacherName = combined.join('/');
          }
          delete cell.secondaryTeacherCode;
          delete cell.secondaryTeacherId;
          cell.isCoTeaching = false;
        } else if (
          Boolean(cell.isCoTeaching) ||
          (sCode === 'AM' && parseTeacherCodes(cell.teacherCode).length > 1)
        ) {
          const combined = Array.from(
            new Set([
              ...parseTeacherCodes(cell.teacherCode),
              ...parseTeacherCodes(cell.secondaryTeacherCode),
            ])
          ).filter((c) => c && c !== '-' && !isPaiOrGpiTeacher({ code: c }));
          cell.teacherCode = combined.join('/');
          cell.teacherName = combined.join('/');
          if (combined.length >= 2) {
            cell.secondaryTeacherCode = combined.slice(1).join('/');
            cell.isCoTeaching = true;
          } else {
            delete cell.secondaryTeacherCode;
            delete cell.secondaryTeacherId;
            cell.isCoTeaching = false;
          }
        } else {
          const primaryOnly = parseTeacherCodes(cell.teacherCode).filter((c) => c && c !== '-');
          if (cell.teacherCode && primaryOnly.length > 0) {
            const cleanCode = primaryOnly.join('/');
            if (cell.teacherCode !== cleanCode) cell.teacherCode = cleanCode;
          }
          delete cell.secondaryTeacherCode;
          delete cell.secondaryTeacherId;
          cell.isCoTeaching = false;
        }

        delete cell.isPemulihan;
        delete cell.pemulihanSubjectCode;
        delete cell.pemulihanTeacherCode;
        delete cell.pemulihanPeriodLength;
        delete cell.pemulihanManualOverride;

        if (isPurePemOrKlinik && designated && !cell.teacherCode?.trim()) {
          cell.teacherCode = designated;
        }
      });
    });
  });
  return grid;
}

export function isKP2027Year1Active(academicYear?: string): boolean {
  if (!academicYear) return true;
  const yr = parseInt(academicYear, 10);
  return isNaN(yr) || yr >= 2027;
}

export interface OptionACellEntry {
  grade: number;
  gradeLabel?: string;
  subjectCode: string;
  subjectName: string;
  time: string;
  periodLength: number;
  isYear1Morning?: boolean;
  year1ClockBracket?: string;
  isPKAR?: boolean; // W5 on Tahun 1 -> #DCFCE7 (Klinik 15m + PKAR 15m)
  isPN?: boolean;
  isTasmik?: boolean;
  isMorningDuty?: boolean; // 07:00-07:15 Membaca / Kerohanian (0w load)
  isPemulihanSlot?: boolean; // Linked Klinik / Pemulihan slot
  hasMembacaT1?: boolean;
  membacaLabel?: string;
}

export interface LampiranBAnalysisRow {
  bil: number;
  subjectCode: string;
  subjectFullName: string;
  mataPelajaranLabel: string; // e.g. 'BC - BAHASA CINA'
  grade: number;
  kelasLabel: string; // e.g. 'Tahun 1' or 'SEMUA'
  bilWaktu: number;
  minit: number;
}

export interface TeacherTasmikSessionEntry {
  day: DayOfWeek;
  grade: number;
  time: string;
  periodLength: number;
}

export interface TeacherOptionABundle {
  grid: Record<DayOfWeek, Record<string, OptionACellEntry | null>>;
  daily: Record<DayOfWeek, number>;
  totalWaktu: number;
  totalMinit: number;
  subjectCounts: Record<string, number>;
  taughtGradesLabel: string;
  daysOver7: number;
  daysOver8: number;
  analysisRows: LampiranBAnalysisRow[];
  tasmikSessions: TeacherTasmikSessionEntry[];
}

function resolveTeacherSubjectForCell(
  teacherCode: string,
  cellSubjectCode: string,
  cellSubjectName: string,
  cellTeacherCode: string
): { code: string; name: string } {
  const upperCode = (cellSubjectCode || '').trim().toUpperCase();
  if (upperCode === 'PM/PAI') {
    const parts = parseTeacherCodes(cellTeacherCode);
    const idx = parts.indexOf(teacherCode);
    if (teacherCode === 'MFA' || (parts.length >= 2 && idx === 1)) {
      return { code: 'PAI', name: 'PENDIDIKAN ISLAM' };
    }
    if (parts.length >= 2 && idx === 0) {
      return { code: 'PM', name: 'PENDIDIKAN MORAL' };
    }
  }
  return {
    code: upperCode,
    name: getSubjectFullName(upperCode, cellSubjectName),
  };
}

export function doesCellMatchTeacherEntry(
  cell: TimetableCell | null | undefined,
  teacherCode: string,
  teacherEntry?: Pick<TeacherDirectoryEntry, 'id' | 'code' | 'name'>
): boolean {
  if (!cell) return false;
  const tCode = (teacherEntry?.code || teacherCode || '').trim().toUpperCase();
  const tId = (teacherEntry?.id || '').trim().toUpperCase();
  const tName = (teacherEntry?.name || '').trim().toUpperCase();

  const codeTokens = [
    ...parseTeacherCodes(cell.teacherCode),
    ...parseTeacherCodes(cell.secondaryTeacherCode),
    ...(Array.isArray(cell.klinikHalfEntries)
      ? cell.klinikHalfEntries.flatMap((entry) => parseTeacherCodes(entry.teacherCode))
      : []),
  ];
  if (tCode && codeTokens.includes(tCode)) return true;
  if (tId && codeTokens.includes(tId)) return true;
  if (tName && codeTokens.includes(tName)) return true;

  const cellTeacherId = String(cell.teacherId || '').trim().toUpperCase();
  const cellSecTeacherId = String(cell.secondaryTeacherId || '').trim().toUpperCase();
  if (tId && (cellTeacherId === tId || cellSecTeacherId === tId)) return true;
  if (tCode && (cellTeacherId === tCode || cellSecTeacherId === tCode)) return true;

  const cellTeacherName = String(cell.teacherName || '').trim().toUpperCase();
  if (tName && cellTeacherName) {
    if (cellTeacherName === tName) return true;
    const nameTokens = cellTeacherName.split(/[/,&+]/).map((s) => s.trim()).filter(Boolean);
    if (nameTokens.includes(tName)) return true;
  }

  return false;
}

/**
 * Builds the exact Option A Teacher Personal Timetable matrix and Lampiran B Analysis table.
 */
export function buildTeacherOptionAMatrix(
  schedule: ScheduleGrid,
  teacherCode: string,
  academicYear: string = '2027',
  guruPemulihanCode?: string,
  teacherEntry?: Pick<TeacherDirectoryEntry, 'id' | 'code' | 'name'>
): TeacherOptionABundle {
  const tCode = (teacherCode || teacherEntry?.code || '').trim().toUpperCase();
  const isT1Shifted = isKP2027Year1Active(academicYear);

  const grid: Record<DayOfWeek, Record<string, OptionACellEntry | null>> = {
    ISNIN: {},
    SELASA: {},
    RABU: {},
    KHAMIS: {},
    JUMAAT: {},
  };

  const daily: Record<DayOfWeek, number> = {
    ISNIN: 0,
    SELASA: 0,
    RABU: 0,
    KHAMIS: 0,
    JUMAAT: 0,
  };

  const analysisMap = new Map<
    string,
    {
      subjectCode: string;
      subjectFullName: string;
      grade: number;
      kelasLabel: string;
      bilWaktu: number;
    }
  >();

  const recordAnalysis = (
    subjectCode: string,
    subjectFullName: string,
    grade: number,
    kelasLabel: string,
    periodLength: number
  ) => {
    const key = `${grade}__${subjectCode}`;
    const existing = analysisMap.get(key);
    if (existing) {
      existing.bilWaktu += periodLength;
    } else {
      analysisMap.set(key, {
        subjectCode,
        subjectFullName,
        grade,
        kelasLabel,
        bilWaktu: periodLength,
      });
    }
  };

  const taughtGrades = new Set<number>();
  const tasmikSessions: TeacherTasmikSessionEntry[] = [];

  DAYS_OF_WEEK.forEach((day) => {
    // Initialize all unified columns (MEMBACA, W1..W5, W6..W11) cleanly
    OPTION_A_COLUMNS.filter((c) => !c.isRecess).forEach((c) => {
      grid[day][c.slotId] = null;
    });

    if (!tCode) return;

    // 1. Compulsory PN assembly on SELASA W1 (+1.0 period = 30 mins)
    if (day === 'SELASA') {
      grid['SELASA']['W1'] = {
        grade: 0,
        gradeLabel: 'SEMUA',
        subjectCode: 'PN',
        subjectName: 'PERHIMPUNAN RASMI',
        time: '07:15-07:45',
        periodLength: 1,
        isPN: true,
      };
      daily['SELASA'] += 1;
      recordAnalysis('PN', 'PERHIMPUNAN RASMI', 0, 'SEMUA', 1);
    }

    // 2. Check Morning Fixed Slot (07:00-07:15: Program Membaca Mon-Thu / Kelas Kerohanian Fri) across Grades 1..6 (0 regular period load)
    const morningMatchedGrades: number[] = [];
    let morningSubjectCode = day === 'JUMAAT' ? 'KEROHANIAN' : 'MEMBACA';
    let morningSubjectName = day === 'JUMAAT' ? 'KELAS KEROHANIAN' : 'PROGRAM MEMBACA';
    [1, 2, 3, 4, 5, 6].forEach((g) => {
      if (g === 1 && day === 'JUMAAT' && isT1Shifted) return;
      const membCell = schedule[g]?.[day]?.['MEMBACA'];
      if (membCell && doesCellMatchTeacherEntry(membCell, tCode, teacherEntry)) {
        morningMatchedGrades.push(g);
        if (membCell.subjectCode?.trim()) {
          morningSubjectCode = membCell.subjectCode.trim().toUpperCase();
        }
        if (membCell.subjectName?.trim()) {
          morningSubjectName = membCell.subjectName.trim().toUpperCase();
        }
      }
    });
    if (morningMatchedGrades.length > 0) {
      grid[day]['MEMBACA'] = {
        grade: morningMatchedGrades[0],
        gradeLabel:
          morningMatchedGrades.length === 6
            ? 'SEMUA'
            : morningMatchedGrades.map((g) => `T.${g}`).join(','),
        subjectCode: morningSubjectCode,
        subjectName: morningSubjectName,
        time: '07:00-07:15',
        periodLength: 0, // Does NOT count towards weekly teaching periods
        isMorningDuty: true,
      };
    }

    // 3. Scan Grades 1..6 unified slots (direct slotId alignment, 0 offset!)
    const extraTasmikRecordedToday = new Set<string>();

    [1, 2, 3, 4, 5, 6].forEach((grade) => {
      const gradeSlots = getGradeDaySlots(grade, day, academicYear);
      gradeSlots.forEach((gs) => {
        if (gs.isRecess || gs.slotId === 'MEMBACA') return;
        const cell = schedule[grade]?.[day]?.[gs.slotId];
        if (!cell || !cell.subjectCode || cell.subjectCode.toUpperCase() === 'PN') return;

        const mainstreamMatch = doesCellMatchTeacherEntry(cell, tCode, teacherEntry);
        const pemulihanTeacher = resolveCellPemulihanTeacher(cell, guruPemulihanCode);
        const pemulihanMatch = Boolean(cell.isPemulihan && pemulihanTeacher === tCode && !mainstreamMatch);

        if (!mainstreamMatch && !pemulihanMatch) return;

        const baseUpper = (cell.subjectCode || '').trim().toUpperCase();

        // Tahun 1 Isn–Kha W5 (09:15-09:45): Klinik + PKAR digabung menjadi 1 waktu berterusan
        if (grade === 1 && day !== 'JUMAAT' && gs.slotId === 'W5' && (cell.isAutoPKAR || baseUpper.includes('PKAR') || baseUpper.startsWith('KLI'))) {
          const klinikCode = (cell.klinikSubjectCode || baseUpper.split('+')[0] || 'KLINIK').trim().toUpperCase();
          const klinikName = getSubjectFullName(klinikCode, 'PROGRAM KLINIK');
          const totalLen = cell.periodLength && cell.periodLength >= 1 ? cell.periodLength : 1;
          const combinedCode = `${klinikCode}+PKAR`;
          const combinedName = `${klinikName} + PKAR`;
          grid[day]['W5'] = {
            grade: 1,
            gradeLabel: 'T.1',
            subjectCode: combinedCode,
            subjectName: combinedName,
            time: '09:15-09:45',
            periodLength: totalLen,
            isPKAR: true,
          };
          daily[day] += totalLen;
          taughtGrades.add(1);
          recordAnalysis(combinedCode, combinedName, 1, 'Tahun 1', totalLen);
          return;
        }

        // Tahun 1 Jumaat PKAR (09:30-09:45, 15 minit / 0.5 waktu sebelum Rehat)
        if (grade === 1 && day === 'JUMAAT' && gs.slotId === 'PKAR') {
          const pkarLen = cell.periodLength ?? 0.5;
          const existingW5 = grid[day]['W5'];
          if (existingW5 && existingW5.grade === 1) {
            grid[day]['W5'] = {
              ...existingW5,
              subjectCode: `${existingW5.subjectCode}+PKAR`,
              subjectName: `${existingW5.subjectName} + PKAR`,
              time: '09:00-09:45',
              periodLength: (existingW5.periodLength ?? 1) + pkarLen,
              isPKAR: true,
            };
          } else {
            grid[day]['W5'] = {
              grade: 1,
              gradeLabel: 'T.1',
              subjectCode: 'PKAR',
              subjectName: 'PROGRAM PEMBENTUKAN KARAKTER',
              time: '09:30-09:45',
              periodLength: pkarLen,
              isPKAR: true,
            };
          }
          daily[day] += pkarLen;
          taughtGrades.add(1);
          recordAnalysis('PKAR', 'PROGRAM PEMBENTUKAN KARAKTER', 1, 'Tahun 1', pkarLen);
          return;
        }

        // Tahun 2 & 3 paired Klinik (e.g. KLIBM 0.5 + KLIBI 0.5 inside 1 slot)
        if (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0 && mainstreamMatch) {
          const matchingEntries = cell.klinikHalfEntries.filter((entry) =>
            parseTeacherCodes(entry.teacherCode).includes(tCode)
          );
          if (matchingEntries.length > 0) {
            const matchedLen = matchingEntries.reduce((acc, e) => acc + Number(e.len || 0.5), 0);
            const combinedCode = matchingEntries.map((e) => e.code.toUpperCase()).join('+');
            const combinedName = matchingEntries
              .map((e) => e.name || getSubjectFullName(e.code, 'PROGRAM KLINIK'))
              .join(' + ');
            grid[day][gs.slotId] = {
              grade,
              subjectCode: combinedCode,
              subjectName: combinedName,
              time: `${gs.startTime}-${gs.endTime}`,
              periodLength: matchedLen,
              isPemulihanSlot: true,
            };
            daily[day] += matchedLen;
            taughtGrades.add(grade);
            matchingEntries.forEach((e) => {
              const eCode = e.code.toUpperCase();
              recordAnalysis(eCode, e.name || getSubjectFullName(eCode, 'PROGRAM KLINIK'), grade, `Tahun ${grade}`, Number(e.len || 0.5));
            });
            return;
          }
        }

        const { code: subjCode, name: subjName } = pemulihanMatch
          ? resolvePemulihanTagFromSubject(baseUpper, cell.pemulihanSubjectCode)
          : resolveTeacherSubjectForCell(
              tCode,
              cell.subjectCode,
              cell.subjectName,
              cell.teacherCode
            );
        const len = pemulihanMatch
          ? (cell.pemulihanPeriodLength ?? cell.periodLength ?? 1)
          : (cell.periodLength ?? 1);

        // Handle Tasmik (Mon–Tue 14:30–15:30, Wed–Thu 14:15–15:15 post-school slot = 60 mins / 2 waktu by default)
        if (gs.slotId === 'TASMIK' || subjCode === 'TASMIK') {
          const tasmikLen = resolveEffectiveTasmikLength(cell, gs);
          const slotTime = normalizeTasmikTimeForDisplay(cell.customTime, day);
          const tasmikKey = `${day}_${gs.startMinutes}_${subjCode}`;
          if (!extraTasmikRecordedToday.has(tasmikKey)) {
            extraTasmikRecordedToday.add(tasmikKey);
            daily[day] += tasmikLen;
          }
          taughtGrades.add(grade);
          recordAnalysis('TASMIK', 'PROGRAM TASMIK', grade, `Tahun ${grade}`, tasmikLen);
          tasmikSessions.push({
            day,
            grade,
            time: slotTime,
            periodLength: tasmikLen,
          });

          const existingTasmik = grid[day]['TASMIK'];
          if (!existingTasmik) {
            grid[day]['TASMIK'] = {
              grade,
              gradeLabel: `T.${grade}`,
              subjectCode: 'TASMIK',
              subjectName: 'PROGRAM TASMIK',
              time: slotTime,
              periodLength: tasmikLen,
              isTasmik: true,
            };
          } else {
            const labels = new Set(
              String(existingTasmik.gradeLabel || `T.${existingTasmik.grade}`)
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            );
            labels.add(`T.${grade}`);
            existingTasmik.gradeLabel = Array.from(labels).sort().join(', ');
            if (!existingTasmik.time) existingTasmik.time = slotTime;
            existingTasmik.periodLength = Math.max(existingTasmik.periodLength || 0, tasmikLen);
          }
          return;
        }

        const colSlotId = gs.slotId;
        grid[day][colSlotId] = {
          grade,
          subjectCode: subjCode,
          subjectName: subjName,
          time: `${gs.startTime}-${gs.endTime}`,
          periodLength: len,
          isPemulihanSlot: pemulihanMatch || KLINIK_SUBJECT_CODES.includes(subjCode as any) || ['PBM', 'PBI', 'PMT', 'PSN', 'PBC'].includes(subjCode),
        };

        daily[day] += len;
        taughtGrades.add(grade);
        recordAnalysis(subjCode, subjName, grade, `Tahun ${grade}`, len);
      });
    });
  });

  // Summarize weekly totals & subjectCounts
  const subjectCounts: Record<string, number> = {};
  let totalWaktu = 0;
  let totalMinit = 0;

  const analysisRows: LampiranBAnalysisRow[] = Array.from(analysisMap.values())
    .sort((a, b) => {
      if (a.grade !== b.grade) {
        if (a.grade === 0) return 1; // Place PN last or keep neat order
        if (b.grade === 0) return -1;
        return a.grade - b.grade;
      }
      return a.subjectCode.localeCompare(b.subjectCode);
    })
    .map((item, idx) => {
      const roundedWaktu = Math.round(item.bilWaktu * 10) / 10;
      const minit = Math.round(roundedWaktu * 30);
      totalWaktu += roundedWaktu;
      totalMinit += minit;
      subjectCounts[item.subjectCode] = (subjectCounts[item.subjectCode] || 0) + roundedWaktu;

      return {
        bil: idx + 1,
        subjectCode: item.subjectCode,
        subjectFullName: item.subjectFullName,
        mataPelajaranLabel: `${item.subjectCode} - ${item.subjectFullName}`,
        grade: item.grade,
        kelasLabel: item.kelasLabel,
        bilWaktu: roundedWaktu,
        minit,
      };
    });

  const sortedGrades = Array.from(taughtGrades).sort((a, b) => a - b);
  const taughtGradesLabel =
    sortedGrades.length > 0
      ? sortedGrades.map((g) => `Tahun ${g}`).join(', ')
      : '-';

  const daysOver8 = DAYS_OF_WEEK.filter((d) => daily[d] > 8.0 + 1e-6).length;
  const daysOver7 = DAYS_OF_WEEK.filter((d) => daily[d] > 7.0 + 1e-6).length;

  return {
    grid,
    daily,
    totalWaktu: Math.round(totalWaktu * 10) / 10,
    totalMinit,
    subjectCounts,
    taughtGradesLabel,
    daysOver7,
    daysOver8,
    analysisRows,
    tasmikSessions,
  };
}

export interface LampiranAAnalysisRow {
  singkatanNama: string;
  namaGuru: string;
  mp: string;
  bilWaktu: number;
  minit: number;
}

export interface ClassLampiranABundle {
  analysisRows: LampiranAAnalysisRow[];
  totalWaktu: number;
  totalMinit: number;
}

export function resolveEffectiveTasmikLength(
  cell: TimetableCell | null | undefined,
  slot?: { slotId?: string; startMinutes?: number; endMinutes?: number }
): number {
  const rawCustom = (cell?.customTime || '').trim();
  const m = rawCustom.match(/^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/);
  if (m) {
    const startM = Number(m[1]) * 60 + Number(m[2]);
    const endM = Number(m[3]) * 60 + Number(m[4]);
    if (endM > startM) {
      return Math.round(((endM - startM) / 30) * 10) / 10;
    }
  }
  if (cell?.periodLength !== undefined && cell.periodLength >= 2) {
    return cell.periodLength;
  }
  if (
    slot?.slotId === 'TASMIK' ||
    (slot?.startMinutes === 870 && slot?.endMinutes === 930) ||
    (slot?.startMinutes === 855 && slot?.endMinutes === 915) ||
    (slot?.startMinutes === 840 && slot?.endMinutes === 900) ||
    (!slot && (cell?.subjectCode || '').trim().toUpperCase() === 'TASMIK')
  ) {
    return 2;
  }
  return cell?.periodLength ?? 1;
}

function resolveTeacherDisplayAndName(
  rawTeacherCode: string,
  displayMode: 'NUMBER' | 'CODE',
  teacherList: TeacherDirectoryEntry[]
): { singkatan: string; fullName: string } {
  const parts = parseTeacherCodes(rawTeacherCode);
  if (parts.length === 0) {
    return { singkatan: '-', fullName: 'Semua Guru / Belum Ditugaskan' };
  }
  const singkatan = parts
    .map((c) => {
      if (displayMode === 'CODE') return c;
      const found = teacherList.find((t) => t.code === c);
      return found ? String(found.num) : c;
    })
    .join(' / ');

  const fullName = parts
    .map((c) => {
      const found = teacherList.find((t) => t.code === c);
      return found ? found.name : c;
    })
    .join(' / ');

  return { singkatan, fullName };
}

/**
 * Builds the exact Lampiran A (ANALISIS JADUAL WAKTU KELAS) rows for a given grade.
 * Columns: SINGKATAN NAMA | NAMA GURU | M/P | BIL. WAKTU | MINIT (+ JUMLAH)
 */
export function buildClassLampiranAAnalysis(
  schedule: ScheduleGrid,
  grade: number,
  academicYear: string,
  matrixData: SubjectAllocationRow[],
  teacherMapping: { list: TeacherDirectoryEntry[] },
  displayMode: 'NUMBER' | 'CODE' = 'CODE'
): ClassLampiranABundle {
  const isT1Shifted = grade === 1 && isKP2027Year1Active(academicYear);
  const grouped = new Map<
    string,
    {
      rawTeacherCode: string;
      subjectCode: string;
      subjectName: string;
      bilWaktu: number;
    }
  >();

  let hasAnyScheduledRegular = false;

  DAYS_OF_WEEK.forEach((day) => {
    const slots = getGradeDaySlots(grade, day, academicYear);
    slots.forEach((s) => {
      if (s.isRecess || s.slotId === 'MEMBACA') return;
      const cell = schedule[grade]?.[day]?.[s.slotId];
      if (!cell || !cell.subjectCode) return;
      const sCode = cell.subjectCode.trim().toUpperCase();

      // Tahun 1 Isn–Kha W5 (Klinik + PKAR) -> 1 unified period (Jumaat W5 = BI biasa)
      if (grade === 1 && day !== 'JUMAAT' && s.slotId === 'W5' && (cell.isAutoPKAR || sCode.includes('PKAR') || sCode.startsWith('KLI'))) {
        hasAnyScheduledRegular = true;
        const klinikCode = (cell.klinikSubjectCode || sCode.split('+')[0] || 'KLINIK').trim().toUpperCase();
        const combinedCode = `${klinikCode}+PKAR`;
        const combinedName = `${getSubjectFullName(klinikCode, 'PROGRAM KLINIK')} + PKAR`;
        const tCode = (cell.teacherCode || '').trim();
        const w5Len = cell.periodLength && cell.periodLength >= 1 ? cell.periodLength : 1;
        const key = `${combinedCode}__${tCode}`;
        const ex = grouped.get(key);
        if (ex) ex.bilWaktu += w5Len;
        else grouped.set(key, { rawTeacherCode: tCode, subjectCode: combinedCode, subjectName: combinedName, bilWaktu: w5Len });
        return;
      }

      if ((s.slotId === 'TASMIK' || sCode === 'TASMIK') && !cell.teacherCode?.trim()) {
        return;
      }

      if (sCode !== 'PN' && s.slotId !== 'TASMIK') {
        hasAnyScheduledRegular = true;
      }

      // Paired Tahun 2-3 Klinik (0.5 + 0.5 inside 1 slot)
      if (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0) {
        cell.klinikHalfEntries.forEach((entry) => {
          const eCode = entry.code.trim().toUpperCase();
          const eTeacher = (entry.teacherCode || '').trim();
          const eLen = Number(entry.len || 0.5);
          const eKey = `${eCode}__${eTeacher}`;
          const eName = entry.name || getSubjectFullName(eCode, 'PROGRAM KLINIK');
          const ex = grouped.get(eKey);
          if (ex) ex.bilWaktu += eLen;
          else grouped.set(eKey, { rawTeacherCode: eTeacher, subjectCode: eCode, subjectName: eName, bilWaktu: eLen });
        });
        return;
      }

      const tCode = sCode === 'PN' ? '' : (cell.teacherCode || '').trim();
      const len =
        s.slotId === 'TASMIK' || sCode === 'TASMIK'
          ? resolveEffectiveTasmikLength(cell, s)
          : (cell.periodLength ?? 1);
      const key = `${sCode}__${tCode}`;
      const resolvedSubjName = getSubjectFullName(sCode, cell.subjectName);

      const existing = grouped.get(key);
      if (existing) {
        existing.bilWaktu += len;
      } else {
        grouped.set(key, {
          rawTeacherCode: tCode,
          subjectCode: sCode,
          subjectName: resolvedSubjName,
          bilWaktu: len,
        });
      }

      // Also include attached Tahun 2-3 Klinik / Pemulihan in class analysis so 100% of Klinik periods are accounted for
      if (cell.isPemulihan && cell.pemulihanSubjectCode) {
        const pemTag = resolvePemulihanTagFromSubject(sCode, cell.pemulihanSubjectCode);
        const pemT = resolveCellPemulihanTeacher(cell);
        const pemLen = cell.pemulihanPeriodLength ?? 0.5;
        const pKey = `${pemTag.code}__${pemT}`;
        const pEx = grouped.get(pKey);
        if (pEx) pEx.bilWaktu += pemLen;
        else grouped.set(pKey, { rawTeacherCode: pemT, subjectCode: pemTag.code, subjectName: pemTag.name, bilWaktu: pemLen });
      }
    });
  });

  // Fallback to matrixData if schedule grid has not been generated yet
  if (!hasAnyScheduledRegular && matrixData.length > 0) {
    grouped.clear();
    const pmRow = matrixData.find((r) => r.subjectCode.toUpperCase() === 'PM');
    const paiRow = matrixData.find((r) => r.subjectCode.toUpperCase() === 'PAI');
    const pmPeriods = Number(pmRow?.periods?.[grade] || 0);
    const paiPeriods = Number(paiRow?.periods?.[grade] || 0);

    matrixData.forEach((r) => {
      const code = r.subjectCode.toUpperCase();
      const pCount = Number(r.periods?.[grade] || 0);
      if (pCount <= 0) return;

      if (code === 'PAI' && pmPeriods > 0) return; // Combined with PM/PAI
      if (code === 'MEMBACA' || code === 'KEROHANIAN' || code.startsWith('PKAR')) return;
      if (isT1Shifted && grade === 1 && code === 'KLIBI') return;
      if (code === 'TASMIK' && !r.teachers?.[grade]?.trim()) return;

      if (code === 'PM' && paiPeriods > 0) {
        const combinedTeacher = [pmRow?.teachers?.[grade] || '', paiRow?.teachers?.[grade] || '']
          .map((t) => t.trim())
          .filter(Boolean)
          .join('/');
        grouped.set(`PM/PAI__${combinedTeacher}`, {
          rawTeacherCode: combinedTeacher,
          subjectCode: 'PM/PAI',
          subjectName: getSubjectFullName('PM/PAI'),
          bilWaktu: Math.max(pmPeriods, paiPeriods),
        });
        return;
      }

      const t1 = r.teachers?.[grade]?.trim() || '';
      const t2 = r.secondaryTeachers?.[grade]?.trim() || '';
      const combined = code === 'AM' && t2 ? `${t1}/${t2}` : t1;

      // Tahun 1 Isn-Kha Klinik + PKAR counts strictly as 1 unified period per unit
      if (grade === 1 && code.startsWith('KLI')) {
        const combinedCode = `${code}+PKAR`;
        const combinedName = `${getSubjectFullName(code, r.subjectName)} + PKAR`;
        const unifiedLen = pCount < 1 ? 1 : pCount;
        const key = `${combinedCode}__${combined}`;
        const existing = grouped.get(key);
        if (existing) existing.bilWaktu += unifiedLen;
        else grouped.set(key, { rawTeacherCode: combined, subjectCode: combinedCode, subjectName: combinedName, bilWaktu: unifiedLen });
        return;
      }

      const key = `${code}__${combined}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.bilWaktu += pCount;
      } else {
        grouped.set(key, {
          rawTeacherCode: code === 'PN' ? '' : combined,
          subjectCode: code,
          subjectName: getSubjectFullName(code, r.subjectName),
          bilWaktu: pCount,
        });
      }
    });

    if (isT1Shifted && grade === 1) {
      const pkarRow = matrixData.find((r) => r.subjectCode.toUpperCase() === 'PKAR');
      const pkarTeacher = pkarRow?.teachers?.[1]?.trim() || 'JW';
      grouped.set(`PKAR__${pkarTeacher}`, {
        rawTeacherCode: pkarTeacher,
        subjectCode: 'PKAR',
        subjectName: 'PROGRAM PEMBENTUKAN KARAKTER',
        bilWaktu: 0.5,
      });
    }
  }

  let totalWaktu = 0;
  let totalMinit = 0;

  const analysisRows: LampiranAAnalysisRow[] = Array.from(grouped.values())
    .sort((a, b) => {
      if (a.subjectCode === 'PN') return -1;
      if (b.subjectCode === 'PN') return 1;
      if (a.subjectCode === 'PKAR') return 1;
      if (b.subjectCode === 'PKAR') return -1;
      return a.subjectCode.localeCompare(b.subjectCode);
    })
    .map((entry) => {
      const roundedWaktu = Math.round(entry.bilWaktu * 10) / 10;
      const minit = Math.round(roundedWaktu * 30);
      totalWaktu += roundedWaktu;
      totalMinit += minit;

      const resolved =
        entry.subjectCode === 'PN'
          ? { singkatan: '-', fullName: 'SEMUA GURU (PERHIMPUNAN)' }
          : resolveTeacherDisplayAndName(entry.rawTeacherCode, displayMode, teacherMapping.list);

      return {
        singkatanNama: resolved.singkatan,
        namaGuru: resolved.fullName,
        mp: `${entry.subjectCode} - ${entry.subjectName}`,
        bilWaktu: roundedWaktu,
        minit,
      };
    });

  return {
    analysisRows,
    totalWaktu: Math.round(totalWaktu * 10) / 10,
    totalMinit,
  };
}
