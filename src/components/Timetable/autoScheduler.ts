// iSEPADU AI — Human 4-Step Auto-Scheduling Engine (< 800 Lines)
import { SubjectAllocationRow } from './SchoolTimetableMatrix';
import {
  DayOfWeek,
  DAYS_OF_WEEK,
  ScheduleGrid,
  SlotTimeInfo,
  TimetableCell,
  TimetableClash,
  checkIntervalOverlap,
  getGradeDaySlots,
} from './types';
import {
  isPJConsecutiveDayViolated,
  getMaxSubjectsPerDay,
  getMaxDailyPeriodsForSubject,
  normalizeDistinctSubjectGroup,
  decomposeSubjectCompactly,
  getMaxConsecutiveTeachingStreakInHalfDay,
  computeScheduleSignature,
  isSignificantlyDifferentFromPrevious,
  getPreviousScheduleSignature,
  setPreviousScheduleSignature,
  resetScheduleSignature,
} from '../../utils/timetableEngine';
import {
  getAllCellTeacherCodes,
  resolveCellPemulihanTeacher,
  getSubjectFullName,
  isPaiOrGpiTeacher,
} from '../../utils/lampiranData';
import { OFFICIAL_TEACHERS } from '../../constants/officialRoster';
import { getEffectiveMatrixRowPeriods } from '../../constants/defaultCurriculumMatrix';

export {
  computeScheduleSignature,
  isSignificantlyDifferentFromPrevious,
  getPreviousScheduleSignature,
  setPreviousScheduleSignature,
  resetScheduleSignature,
};

export interface TimeInterval {
  day: string;
  startMinutes: number;
  endMinutes: number;
  classId: string;
  slotId?: string;
  subjectCode: string;
}

export interface TeacherWorkloadSummary {
  teacherCode: string;
  daily: Record<DayOfWeek, number>;
  weeklyTotal: number;
  maxDaily: number;
  minDaily: number;
  daysOver7: number;
  daysOver8: number;
}

export interface ScheduleAuditReport {
  teachers: Record<string, TeacherWorkloadSummary>;
  teachersOver8: number;
  teachersExceedingOver7Limit: number;
  totalDaysOver7: number;
  pjConsecutiveViolations: number;
  pjSlotViolations: number;
  pjW2Count: number;
  pkNotSameDayAsPjViolations: number;
  pmPaiBlockViolations: number;
  pmPaiCrossRecessCount: number;
  crossRecessViolations: number;
  nonContiguousSameDayViolations: number;
  consecutive5PlusViolations: number;
  consecutive5OnlyViolations: number;
  consecutive6PlusViolations: number;
  tahap1SubjectExcessDays: number;
  tahap1Over5Days: number;
  tahap2SubjectCapViolations: number;
  subjectDailyPeriodCapViolations: number;
  fragmentedSubjectViolations: number;
  totalDistinctSubjectDays: number;
  middleGaps: number;
  spreadPenalty: number;
  intactBlockBonus: number;
  isValidWorkload: boolean;
  violations: string[];
}

export interface TimetableValidationReport {
  isValid: boolean;
  clashCount: number;
  clashes: TimetableClash[];
  consecutive5PlusCount: number;
  consecutive5OnlyCount: number;
  consecutive6PlusCount: number;
  consecutive5PlusViolations: string[];
  maxConsecutivePreRecess: number;
  maxConsecutivePostRecess: number;
  crossRecessCount: number;
  emptyRegularSlots: Array<{ grade: number; day: DayOfWeek; slotId: string; label: string }>;
  emptyRegularSlotKeys: Set<string>;
  summaryText: string;
}

type AdminRoleTier = 'PRINCIPAL' | 'VICE_PRINCIPAL' | 'REGULAR';

interface SchedBlock {
  id: string;
  grade: number;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherCode: string;
  teacherName: string;
  secondaryTeacherCode?: string;
  hasPemulihan?: boolean;
  pemulihanSubjectCode?: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
  pemulihanTeacherCode?: string;
  pemulihanPeriodLength?: number;
  periodLength?: number;
  klinikHalfEntries?: Array<{
    code: string;
    name?: string;
    teacherCode: string;
    len: number;
  }>;
  length: number;
  adminTier: AdminRoleTier;
  teacherWeeklyLoad: number;
  fromSplit?: boolean;
}

const CORE_SUBJECTS = new Set(['BC', 'BM', 'BI', 'MT', 'SN', 'AM']);
const EXCLUDED_STREAK_SUBJECTS = new Set(['PN', 'MEMBACA', 'KEROHANIAN', 'TASMIK', 'TAS']);
const KLINIK_CODES = new Set(['KLIBM', 'KLIBI', 'KLIMT', 'KLISN', 'KLIBC']);

/**
 * Automatically identifies administrator tier (Principal GB vs Vice Principals PK1/PK HEM/PK KK vs Regular Teacher)
 */
export function getTeacherAdminTier(rawTeacherCode: string): AdminRoleTier {
  const code = (rawTeacherCode || '').trim().toUpperCase();
  if (!code) return 'REGULAR';

  // Direct role/position keywords
  if (
    code === 'GB' ||
    code === 'GURU BESAR' ||
    code === 'GURU_BESAR' ||
    code === 'PRINCIPAL' ||
    code === 'PENGETUA'
  ) {
    return 'PRINCIPAL';
  }
  if (
    code === 'PK1' ||
    code === 'PK 1' ||
    code === 'GPK1' ||
    code === 'GPK 1' ||
    code === 'PK HEM' ||
    code === 'PKHEM' ||
    code === 'GPK HEM' ||
    code === 'PK KK' ||
    code === 'PKKK' ||
    code === 'PK KOKO' ||
    code === 'GPK KK' ||
    code === 'GPK KOKO'
  ) {
    return 'VICE_PRINCIPAL';
  }

  // Match against OFFICIAL_TEACHERS by code, numeric index, or full name
  const official = OFFICIAL_TEACHERS.find(
    (t) =>
      t.code.toUpperCase() === code ||
      String(t.num) === code ||
      t.name.toUpperCase() === code
  );
  if (official) {
    const pos = (official.position || '').trim().toUpperCase();
    const role = (official.role || '').trim().toUpperCase();
    if (pos === 'GB' || role === 'PRINCIPAL' || pos.includes('GURU BESAR')) {
      return 'PRINCIPAL';
    }
    if (pos.startsWith('PK') || pos.startsWith('GPK')) {
      return 'VICE_PRINCIPAL';
    }
  }

  return 'REGULAR';
}

export function scoreDoubleSlotCandidate(p1: number, p2: number, recessAfterPeriod: number = 5): number {
  return p1 <= recessAfterPeriod && p2 > recessAfterPeriod ? -999999 : 100;
}

export function isTeacherBusyInTimeRange(
  intervals: TimeInterval[],
  day: string,
  targetStartMin: number,
  targetEndMin: number,
  candidateSubjectCode: string
): boolean {
  const candUp = (candidateSubjectCode || '').toUpperCase();
  for (const iv of intervals) {
    if (iv.day !== day) continue;
    if (Math.max(iv.startMinutes, targetStartMin) < Math.min(iv.endMinutes, targetEndMin)) {
      if (
        (iv.subjectCode === 'TASMIK' || iv.subjectCode === 'TAS') &&
        (candUp === 'TASMIK' || candUp === 'TAS')
      ) {
        continue;
      }
      return true;
    }
  }
  return false;
}

export function doesSlotsCrossRecess(slots: SlotTimeInfo[]): boolean {
  if (slots.length <= 1) return false;
  if (slots.some((s) => s.endMinutes <= 585) && slots.some((s) => s.startMinutes >= 615)) return true;
  const sorted = [...slots].sort((a, b) => a.startMinutes - b.startMinutes);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startMinutes - sorted[i - 1].endMinutes > 5) return true;
  }
  return false;
}

const sanitizePemulihanCode = (code?: string): string | undefined => {
  const cleaned = code?.trim().toUpperCase() || '';
  if (!cleaned || isPaiOrGpiTeacher({ code: cleaned })) return undefined;
  return cleaned;
};

const T1_DAILY_KLINIK_PLAN: Array<{ day: DayOfWeek; code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC'; name: string }> = [
  { day: 'ISNIN', code: 'KLIBM', name: 'KLINIK BAHASA MELAYU' },
  { day: 'SELASA', code: 'KLIBI', name: 'KLINIK BAHASA INGGERIS' },
  { day: 'RABU', code: 'KLIMT', name: 'KLINIK MATEMATIK' },
  { day: 'KHAMIS', code: 'KLISN', name: 'KLINIK SAINS' },
  { day: 'JUMAAT', code: 'KLIBC', name: 'KLINIK BAHASA CINA' },
];

export function autoPairPKARInGrid(
  grid: ScheduleGrid,
  _academicYear: string = '2027',
  matrixData?: SubjectAllocationRow[]
): void {
  // Clean up any legacy separate 'PKAR' slot keys across all grades
  [1, 2, 3, 4, 5, 6].forEach((g) =>
    DAYS_OF_WEEK.forEach((d) => {
      if (grid[g]?.[d]?.['PKAR']) delete grid[g][d]['PKAR'];
    })
  );

  if (!grid[1]) grid[1] = {} as any;
  const activeT1Pool: Array<{ code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC'; name: string; teacher: string; rem: number }> = [];
  (matrixData || [])
    .filter((r) => KLINIK_CODES.has((r.subjectCode || '').toUpperCase()))
    .forEach((r) => {
      const code = (r.subjectCode || '').toUpperCase() as 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
      const p = Number(r.periods?.[1] || 0);
      const teacher = (r.teachers?.[1] || '').trim();
      if (p > 0) {
        const planMeta = T1_DAILY_KLINIK_PLAN.find((x) => x.code === code);
        activeT1Pool.push({
          code,
          name: planMeta?.name || getSubjectFullName(code, 'PROGRAM KLINIK'),
          teacher,
          rem: Math.max(1, Math.round(p)),
        });
      }
    });

  // Pass 1: Match each canonical day if active in matrixData (or no matrixData supplied)
  const dayAssignments: Record<DayOfWeek, { code: string; name: string; teacher: string } | null> = {
    ISNIN: null,
    SELASA: null,
    RABU: null,
    KHAMIS: null,
    JUMAAT: null,
  };

  T1_DAILY_KLINIK_PLAN.forEach(({ day, code, name }) => {
    if (!matrixData) {
      dayAssignments[day] = { code, name, teacher: '' };
      return;
    }
    const poolItem = activeT1Pool.find((x) => x.code === code && x.rem > 0);
    if (poolItem) {
      poolItem.rem -= 1;
      dayAssignments[day] = { code: poolItem.code, name: poolItem.name, teacher: poolItem.teacher };
    }
  });

  // Pass 2: Any remaining W5 day (e.g. if KLISN = 0 and KLIBM = 2 or only 4 Klinik rows active) picks from remaining pool
  T1_DAILY_KLINIK_PLAN.forEach(({ day, code, name }) => {
    if (dayAssignments[day]) return;
    const remItem = activeT1Pool.find((x) => x.rem > 0) || activeT1Pool.find((x) => Boolean(x.teacher)) || activeT1Pool[0];
    if (remItem) {
      if (remItem.rem > 0) remItem.rem -= 1;
      dayAssignments[day] = { code: remItem.code, name: remItem.name, teacher: remItem.teacher };
    } else {
      dayAssignments[day] = { code, name, teacher: '' };
    }
  });

  T1_DAILY_KLINIK_PLAN.forEach(({ day, code, name }) => {
    if (!grid[1][day]) grid[1][day] = {};
    const existingW5 = grid[1][day]['W5'];
    const picked = dayAssignments[day] || { code, name, teacher: '' };

    let chosenCode = picked.code;
    let chosenName = picked.name;
    let chosenTeacher = picked.teacher;

    if (!chosenTeacher && existingW5?.isAutoPKAR && existingW5.teacherCode?.trim()) {
      chosenTeacher = existingW5.teacherCode.trim();
      if (existingW5.klinikSubjectCode) {
        chosenCode = existingW5.klinikSubjectCode;
        chosenName = T1_DAILY_KLINIK_PLAN.find((p) => p.code === chosenCode)?.name || getSubjectFullName(chosenCode, 'PROGRAM KLINIK');
      }
    }

    if (!chosenTeacher) {
      const preCell = grid[1][day]['W4'];
      if (preCell && preCell.subjectCode?.toUpperCase() !== 'PN' && preCell.teacherCode?.trim()) {
        const nonPaiParts = preCell.teacherCode
          .split('/')
          .map((c) => c.trim())
          .filter((c) => Boolean(c) && !isPaiOrGpiTeacher({ code: c }));
        if (nonPaiParts.length > 0) {
          chosenTeacher = nonPaiParts[0];
        }
      }
    }

    grid[1][day]['W5'] = {
      subjectId: `klinik_pkar_${chosenCode.toLowerCase()}`,
      subjectCode: `${chosenCode}+PKAR`,
      subjectName: `${chosenName} + PKAR`,
      teacherCode: chosenTeacher,
      teacherName: chosenTeacher,
      periodLength: 1,
      isLocked: true,
      isAutoPKAR: true,
      klinikSubjectCode: chosenCode,
    };
  });
}

export function createEmptyScheduleGrid(academicYear: string = '2027'): ScheduleGrid {
  const grid: ScheduleGrid = {};
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    grid[grade] = { ISNIN: {}, SELASA: {}, RABU: {}, KHAMIS: {}, JUMAAT: {} };
    DAYS_OF_WEEK.forEach((day) => {
      getGradeDaySlots(grade, day, academicYear).forEach((s) => {
        if (s.slotId === 'MEMBACA') {
          const isFri = day === 'JUMAAT';
          grid[grade][day][s.slotId] = {
            subjectId: isFri ? `kerohanian_${grade}_${day}` : `membaca_${grade}_${day}`,
            subjectCode: isFri ? 'KEROHANIAN' : 'MEMBACA',
            subjectName: isFri ? 'Kelas Kerohanian' : 'Program Membaca',
            teacherCode: '',
            teacherName: 'Klik untuk pilih guru',
            periodLength: 0,
            isLocked: false,
            isManualSlot: true,
          };
        } else if (s.slotId === 'TASMIK') {
          grid[grade][day][s.slotId] = {
            subjectId: `manual_tasmik_${grade}_${day}`,
            subjectCode: 'TASMIK',
            subjectName: 'Slot Khas Tasmik (Selepas Sekolah)',
            teacherCode: '',
            teacherName: 'Klik untuk pilih Ustaz/Ustazah',
            periodLength: 1,
            isLocked: false,
            isManualSlot: true,
          };
        } else {
          grid[grade][day][s.slotId] = null;
        }
      });
    });
  });
  return grid;
}

export function detectScheduleClashes(
  grid: ScheduleGrid,
  academicYear: string = '2027',
  guruPemulihanCode?: string
): TimetableClash[] {
  const normalizedPemCode = sanitizePemulihanCode(guruPemulihanCode);
  const clashes: TimetableClash[] = [];
  DAYS_OF_WEEK.forEach((day) => {
    const list: Array<{
      teachers: string[];
      subjectCode: string;
      grade: number;
      slotId: string;
      startMin: number;
      endMin: number;
      timeStr: string;
    }> = [];
    [1, 2, 3, 4, 5, 6].forEach((grade) => {
      getGradeDaySlots(grade, day, academicYear).forEach((s) => {
        if (s.isRecess) return;
        const cell = grid[grade]?.[day]?.[s.slotId];
        if (!cell) return;
        const teachers = getAllCellTeacherCodes(cell, normalizedPemCode);
        if (teachers.length > 0) {
          list.push({
            teachers,
            subjectCode: (cell.subjectCode || '').toUpperCase(),
            grade,
            slotId: s.slotId,
            startMin: s.startMinutes,
            endMin: s.endMinutes,
            timeStr: `${s.startTime}-${s.endTime}`,
          });
        }
      });
    });
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i],
          b = list[j];
        if (a.grade === b.grade || a.subjectCode === 'PN' || b.subjectCode === 'PN') continue;
        if (a.slotId === 'MEMBACA' || b.slotId === 'MEMBACA') continue;
        if (
          (a.subjectCode === 'TASMIK' || a.subjectCode === 'TAS' || a.slotId === 'TASMIK') &&
          (b.subjectCode === 'TASMIK' || b.subjectCode === 'TAS' || b.slotId === 'TASMIK')
        )
          continue;
        const shared = a.teachers.find((t) => b.teachers.includes(t));
        if (shared && checkIntervalOverlap(a.startMin, a.endMin, b.startMin, b.endMin)) {
          clashes.push({
            teacherCode: shared,
            day,
            gradeA: a.grade,
            slotA: a.slotId,
            timeA: a.timeStr,
            gradeB: b.grade,
            slotB: b.slotId,
            timeB: b.timeStr,
            message: `Guru [${shared}] bertembung pada hari ${day}: T.${a.grade} (${a.slotId} ${a.timeStr}) & T.${b.grade} (${b.slotId} ${b.timeStr})`,
          });
        }
      }
    }
  });
  return clashes;
}

function getTeacherBalanceDeficit(weeklyTotal: number, daily: Record<DayOfWeek, number>): number {
  if (weeklyTotal < 24 - 1e-6) return 0;
  const vals = DAYS_OF_WEEK.map((d) => daily[d] || 0);
  const hasFractional = vals.some((v) => Math.abs(v - Math.round(v)) > 1e-6);
  const minAcceptable = Math.floor(weeklyTotal / 5) - (hasFractional && weeklyTotal <= 30.5 ? 1.5 : 1);
  const minDaily = Math.min(...vals);
  const maxDaily = Math.max(...vals);
  const deficitMin = minDaily < minAcceptable - 1e-6 ? minAcceptable - minDaily : 0;
  const deficitRange = maxDaily - minDaily > 3 + 1e-6 ? maxDaily - minDaily - 3 : 0;
  return deficitMin + deficitRange;
}

export function auditScheduleWorkload(
  grid: ScheduleGrid,
  extraTeachers: string[] = [],
  academicYear: string = '2027',
  guruPemulihanCode?: string
): ScheduleAuditReport {
  const safePemCode = sanitizePemulihanCode(guruPemulihanCode);
  const teacherSet = new Set<string>(extraTeachers.filter(Boolean));
  if (safePemCode) teacherSet.add(safePemCode);
  [1, 2, 3, 4, 5, 6].forEach((g) =>
    DAYS_OF_WEEK.forEach((d) => {
      Object.values(grid[g]?.[d] || {}).forEach((cell) => {
        getAllCellTeacherCodes(cell, safePemCode).forEach((t) => teacherSet.add(t));
      });
    })
  );
  const dailyMap: Record<string, Record<DayOfWeek, number>> = {};
  teacherSet.forEach((t) => {
    dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
  });
  const teacherDayIvs = new Map<string, Array<{ startMinutes: number; endMinutes: number; subjectCode: string }>>();
  let pjConsecutiveViolations = 0,
    pjSlotViolations = 0,
    pjW2Count = 0,
    pkNotSameDayAsPjViolations = 0;
  let pmPaiBlockViolations = 0,
    pmPaiCrossRecessCount = 0;
  let crossRecessViolations = 0,
    nonContiguousSameDayViolations = 0,
    consecutive5OnlyViolations = 0,
    consecutive6PlusViolations = 0,
    tahap1SubjectExcessDays = 0;
  let tahap1Over5Days = 0,
    tahap2SubjectCapViolations = 0,
    subjectDailyPeriodCapViolations = 0;
  let totalDistinctSubjectDays = 0,
    middleGaps = 0,
    intactBlockBonus = 0;
  const violations: string[] = [];
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const pjDays: string[] = [],
      pkDays: string[] = [];
    DAYS_OF_WEEK.forEach((day) => {
      const regSlots = getGradeDaySlots(grade, day, academicYear).filter(
        (s) =>
          !s.isRecess &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(grade === 1 && s.slotId === 'W5')
      );
      const daySubPos = new Map<string, SlotTimeInfo[]>();
      let seenEmpty = false;
      regSlots.forEach((s) => {
        const cell = grid[grade]?.[day]?.[s.slotId];
        if (!cell) {
          seenEmpty = true;
          return;
        }
        if (seenEmpty) middleGaps++;
        const sc = (cell.subjectCode || '').toUpperCase();
        if (sc === 'PJ') {
          if (!pjDays.includes(day)) pjDays.push(day);
          if (s.slotId !== 'W1' && s.slotId !== 'W2') pjSlotViolations++;
          if (s.slotId === 'W2') pjW2Count++;
        }
        if (sc === 'PK' && !pkDays.includes(day)) pkDays.push(day);
        if (!EXCLUDED_STREAK_SUBJECTS.has(sc)) {
          const arr = daySubPos.get(sc) || [];
          arr.push(s);
          daySubPos.set(sc, arr);
        }
        if (sc === 'PN') return;
        const addWorkloadForTeacher = (rawTeacher: string | undefined, weight: number, intervalSc: string) => {
          if (!rawTeacher || weight <= 0) return;
          Array.from(
            new Set(
              rawTeacher
                .split(/[\/,&+]/)
                .map((t) => t.trim().toUpperCase())
                .filter((t) => Boolean(t) && t !== '-')
            )
          ).forEach((t) => {
            if (!dailyMap[t]) dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
            dailyMap[t][day] += weight;
            if (!EXCLUDED_STREAK_SUBJECTS.has(intervalSc)) {
              const key = `${t}__${day}`;
              const list = teacherDayIvs.get(key) || [];
              list.push({ startMinutes: s.startMinutes, endMinutes: s.endMinutes, subjectCode: intervalSc });
              teacherDayIvs.set(key, list);
            }
          });
        };

        if (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0) {
          cell.klinikHalfEntries.forEach((entry) => {
            addWorkloadForTeacher(entry.teacherCode, Number(entry.len || 0.5), entry.code.toUpperCase());
          });
        } else {
          const len = cell.periodLength ?? 1;
          addWorkloadForTeacher(cell.teacherCode, len, sc);
          if (cell.secondaryTeacherCode) {
            const primarySet = new Set(
              (cell.teacherCode || '')
                .split(/[\/,&+]/)
                .map((x) => x.trim().toUpperCase())
                .filter(Boolean)
            );
            Array.from(
              new Set(
                cell.secondaryTeacherCode
                  .split(/[\/,&+]/)
                  .map((x) => x.trim().toUpperCase())
                  .filter((x) => Boolean(x) && x !== '-' && !primarySet.has(x))
              )
            ).forEach((secT) => addWorkloadForTeacher(secT, len, sc));
          }
          if (cell.isPemulihan) {
            const pemT = resolveCellPemulihanTeacher(cell, safePemCode);
            const pemLen = cell.pemulihanPeriodLength ?? cell.periodLength ?? 1;
            const pemSc = (cell.pemulihanSubjectCode || 'KLINIK').toUpperCase();
            if (pemT) addWorkloadForTeacher(pemT, pemLen, pemSc);
          }
        }
      });
      // Tahun 1 W5 (09:15–09:45 Klinik + PKAR = 1.0 waktu, guru yang sama)
      if (grade === 1) {
        const t1W5 = grid[1]?.[day]?.['W5'];
        if (t1W5?.teacherCode) {
          const w5Len = t1W5.periodLength && t1W5.periodLength >= 1 ? t1W5.periodLength : 1;
          getAllCellTeacherCodes(t1W5, safePemCode).forEach((t) => {
            if (!dailyMap[t]) dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
            dailyMap[t][day] += w5Len;
            const key = `${t}__${day}`;
            const list = teacherDayIvs.get(key) || [];
            list.push({ startMinutes: 555, endMinutes: 585, subjectCode: t1W5.subjectCode || 'KLINIK+PKAR' });
            teacherDayIvs.set(key, list);
          });
        }
      }
      daySubPos.forEach((subSlots, sc) => {
        const isPmPai = sc === 'PM/PAI' || sc === 'PM' || sc === 'PAI';
        if (subSlots.length >= 2) {
          if (doesSlotsCrossRecess(subSlots)) {
            crossRecessViolations++;
            if (isPmPai) {
              pmPaiCrossRecessCount++;
              pmPaiBlockViolations++;
            }
          } else {
            const indices = subSlots
              .map((sl) => regSlots.findIndex((r) => r.slotId === sl.slotId))
              .sort((a, b) => a - b);
            const isContig = indices.every((pos, k) => k === 0 || pos - indices[k - 1] === 1);
            if (!isContig) {
              nonContiguousSameDayViolations++;
              if (isPmPai) pmPaiBlockViolations++;
            } else {
              intactBlockBonus += subSlots.length === 3 ? 300 : 120;
            }
          }
        }
        if (subSlots.length > getMaxDailyPeriodsForSubject(sc)) subjectDailyPeriodCapViolations++;
      });
      const distinctCount = new Set(Array.from(daySubPos.keys()).map((k) => normalizeDistinctSubjectGroup(k))).size;
      totalDistinctSubjectDays += distinctCount;
      const cap = getMaxSubjectsPerDay(grade);
      if (grade <= 3) {
        if (distinctCount > cap) tahap1SubjectExcessDays++;
        if (distinctCount > 5) tahap1Over5Days++;
      } else if (distinctCount > cap) {
        tahap2SubjectCapViolations++;
      }
    });
    if (pjDays.some((d, idx) => isPJConsecutiveDayViolated(grade, pjDays.slice(0, idx), d)))
      pjConsecutiveViolations++;
    pkDays.forEach((d) => {
      if (!pjDays.includes(d)) pkNotSameDayAsPjViolations++;
    });
  });
  teacherDayIvs.forEach((ivs, key) => {
    const [t, d] = key.split('__');
    const seenSlot = new Set<string>();
    const dedupedIvs = ivs.filter((iv) => {
      const slotKey = `${d}_${iv.startMinutes}_${iv.endMinutes}`;
      if (seenSlot.has(slotKey)) return false;
      seenSlot.add(slotKey);
      return true;
    });
    const pre = getMaxConsecutiveTeachingStreakInHalfDay(dedupedIvs.filter((i) => i.endMinutes <= 585));
    const post = getMaxConsecutiveTeachingStreakInHalfDay(dedupedIvs.filter((i) => i.startMinutes >= 615));
    if (pre >= 6) {
      consecutive6PlusViolations++;
      violations.push(`Guru ${t} (${d} Sebelum Rehat): ${pre} waktu berturut-turut (Melebihi had maks 5)`);
    } else if (pre === 5) {
      consecutive5OnlyViolations++;
      violations.push(`Guru ${t} (${d} Sebelum Rehat): 5 waktu berturut-turut (Had maks 5)`);
    }
    if (post >= 6) {
      consecutive6PlusViolations++;
      violations.push(`Guru ${t} (${d} Selepas Rehat): ${post} waktu berturut-turut (Melebihi had maks 5)`);
    } else if (post === 5) {
      consecutive5OnlyViolations++;
      violations.push(`Guru ${t} (${d} Selepas Rehat): 5 waktu berturut-turut (Had maks 5)`);
    }
  });
  const consecutive5PlusViolations = consecutive5OnlyViolations + consecutive6PlusViolations;
  const teachers: Record<string, TeacherWorkloadSummary> = {};
  let teachersOver8 = 0,
    teachersExceedingOver7Limit = 0,
    totalDaysOver7 = 0,
    spreadPenalty = 0;
  Object.entries(dailyMap).forEach(([t, dMap]) => {
    const vals = DAYS_OF_WEEK.map((d) => dMap[d]);
    const weeklyTotal = vals.reduce((a, b) => a + b, 0);
    const maxDaily = Math.max(...vals),
      minDaily = Math.min(...vals);
    const daysOver7 = vals.filter((v) => v > 7.0).length;
    const daysOver8 = vals.filter((v) => v > 8.0).length;
    if (daysOver8 > 0) teachersOver8 += daysOver8;
    if (daysOver7 > 2) teachersExceedingOver7Limit += daysOver7 - 2;
    totalDaysOver7 += daysOver7;
    spreadPenalty += Math.round((maxDaily - minDaily) * 100);
    teachers[t] = { teacherCode: t, daily: dMap, weeklyTotal, maxDaily, minDaily, daysOver7, daysOver8 };
  });
  return {
    teachers,
    teachersOver8,
    teachersExceedingOver7Limit,
    totalDaysOver7,
    pjConsecutiveViolations,
    pjSlotViolations,
    pjW2Count,
    pkNotSameDayAsPjViolations,
    pmPaiBlockViolations,
    pmPaiCrossRecessCount,
    crossRecessViolations,
    nonContiguousSameDayViolations,
    consecutive5PlusViolations,
    consecutive5OnlyViolations,
    consecutive6PlusViolations,
    tahap1SubjectExcessDays,
    tahap1Over5Days,
    tahap2SubjectCapViolations,
    subjectDailyPeriodCapViolations,
    fragmentedSubjectViolations: 0,
    totalDistinctSubjectDays,
    middleGaps,
    spreadPenalty,
    intactBlockBonus,
    isValidWorkload: teachersOver8 === 0 && consecutive6PlusViolations === 0 && pkNotSameDayAsPjViolations === 0,
    violations,
  };
}

function createPrng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function shuffleWithPrng<T>(arr: T[], rand: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildCellFromBlock(b: SchedBlock): TimetableCell {
  const combinedCode =
    b.secondaryTeacherCode && !b.teacherCode.includes('/')
      ? `${b.teacherCode}/${b.secondaryTeacherCode}`
      : b.teacherCode;
  const cell: TimetableCell = {
    subjectId: b.subjectId,
    subjectCode: b.subjectCode,
    subjectName: b.subjectName,
    teacherCode: combinedCode,
    teacherName: combinedCode,
    isCoTeaching: Boolean(b.secondaryTeacherCode && b.subjectCode === 'AM'),
    periodLength: b.periodLength ?? 1,
  };
  if (b.secondaryTeacherCode) cell.secondaryTeacherCode = b.secondaryTeacherCode;
  if (b.hasPemulihan) {
    cell.isPemulihan = true;
    if (b.pemulihanSubjectCode) cell.pemulihanSubjectCode = b.pemulihanSubjectCode;
    if (b.pemulihanTeacherCode) cell.pemulihanTeacherCode = b.pemulihanTeacherCode;
    if (b.pemulihanPeriodLength !== undefined) cell.pemulihanPeriodLength = b.pemulihanPeriodLength;
  }
  if (b.klinikHalfEntries) cell.klinikHalfEntries = b.klinikHalfEntries;
  return cell;
}

function getSlotTeacherWeightsForCell(cell: TimetableCell, normalizedPemCode?: string): Array<{ teacher: string; weight: number }> {
  const sc = (cell.subjectCode || '').toUpperCase();
  if (sc === 'PN') return [];
  const weights: Array<{ teacher: string; weight: number }> = [];
  const addForRaw = (rawTeacher: string | undefined, weight: number) => {
    if (!rawTeacher || weight <= 0) return;
    Array.from(
      new Set(
        rawTeacher
          .split(/[\/,&+]/)
          .map((t) => t.trim().toUpperCase())
          .filter((t) => Boolean(t) && t !== '-')
      )
    ).forEach((t) => weights.push({ teacher: t, weight }));
  };

  if (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0) {
    cell.klinikHalfEntries.forEach((entry) => addForRaw(entry.teacherCode, Number(entry.len || 0.5)));
    return weights;
  }

  const len = cell.periodLength ?? 1;
  addForRaw(cell.teacherCode, len);
  if (cell.secondaryTeacherCode) {
    const primarySet = new Set(
      (cell.teacherCode || '')
        .split(/[\/,&+]/)
        .map((x) => x.trim().toUpperCase())
        .filter(Boolean)
    );
    Array.from(
      new Set(
        cell.secondaryTeacherCode
          .split(/[\/,&+]/)
          .map((x) => x.trim().toUpperCase())
          .filter((x) => Boolean(x) && x !== '-' && !primarySet.has(x))
      )
    ).forEach((secT) => addForRaw(secT, len));
  }
  if (cell.isPemulihan) {
    const pemT = resolveCellPemulihanTeacher(cell, normalizedPemCode);
    const pemLen = cell.pemulihanPeriodLength ?? cell.periodLength ?? 1;
    if (pemT) addForRaw(pemT, pemLen);
  }
  return weights;
}

function runSingleScheduleAttempt(
  matrixData: SubjectAllocationRow[],
  classTeachers: Record<number, string>,
  academicYear: string,
  seed: number,
  normalizedPemCode?: string
): { grid: ScheduleGrid; clashes: TimetableClash[]; unplaced: string[]; audit: ScheduleAuditReport } {
  const rand = createPrng(seed);
  const grid = createEmptyScheduleGrid(academicYear);
  const teacherIntervals: Record<string, Record<DayOfWeek, TimeInterval[]>> = {};
  const teacherDailyLoad: Record<string, Record<DayOfWeek, number>> = {};

  const ensureTeacherDay = (t: string, d: DayOfWeek): TimeInterval[] => {
    if (!teacherIntervals[t]) {
      teacherIntervals[t] = { ISNIN: [], SELASA: [], RABU: [], KHAMIS: [], JUMAAT: [] };
    }
    return teacherIntervals[t][d];
  };

  const getTeacherDayLoad = (t: string, d: DayOfWeek): number => {
    if (!teacherDailyLoad[t]) {
      teacherDailyLoad[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
    }
    return teacherDailyLoad[t][d];
  };

  const addTeacherDayLoad = (t: string, d: DayOfWeek, delta: number) => {
    if (!teacherDailyLoad[t]) {
      teacherDailyLoad[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
    }
    teacherDailyLoad[t][d] = Math.max(0, Math.round((teacherDailyLoad[t][d] + delta) * 100) / 100);
  };

  const regSlotsCache: Record<string, SlotTimeInfo[]> = {};
  const getRegSlots = (grade: number, day: DayOfWeek): SlotTimeInfo[] => {
    const k = `${grade}_${day}`;
    if (!regSlotsCache[k]) {
      regSlotsCache[k] = getGradeDaySlots(grade, day, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(grade === 1 && s.slotId === 'W5')
      );
    }
    return regSlotsCache[k];
  };

  const bookSlots = (grade: number, day: DayOfWeek, slots: SlotTimeInfo[], cell: TimetableCell) => {
    const sc = (cell.subjectCode || '').toUpperCase();
    slots.forEach((s, idx) => {
      let slotCell: TimetableCell;
      if (cell.isPemulihan && slots.length > 1 && idx > 0 && (cell.pemulihanPeriodLength ?? 1) <= 1) {
        const clone = { ...cell };
        delete clone.isPemulihan;
        delete clone.pemulihanSubjectCode;
        delete clone.pemulihanTeacherCode;
        delete clone.pemulihanPeriodLength;
        slotCell = clone;
      } else {
        slotCell = { ...cell };
      }
      grid[grade][day][s.slotId] = slotCell;
      if (sc !== 'PN') {
        for (const t of getAllCellTeacherCodes(slotCell, normalizedPemCode)) {
          ensureTeacherDay(t, day).push({
            day,
            startMinutes: s.startMinutes,
            endMinutes: s.endMinutes,
            classId: `T${grade}`,
            slotId: s.slotId,
            subjectCode: sc,
          });
        }
        for (const { teacher, weight } of getSlotTeacherWeightsForCell(slotCell, normalizedPemCode)) {
          addTeacherDayLoad(teacher, day, weight);
        }
      }
    });
  };

  const unbookSlots = (grade: number, day: DayOfWeek, slots: SlotTimeInfo[]) => {
    for (const s of slots) {
      const existing = grid[grade]?.[day]?.[s.slotId];
      if (!existing) continue;
      for (const t of getAllCellTeacherCodes(existing, normalizedPemCode)) {
        teacherIntervals[t][day] = ensureTeacherDay(t, day).filter(
          (iv) => !(iv.classId === `T${grade}` && iv.slotId === s.slotId)
        );
      }
      for (const { teacher, weight } of getSlotTeacherWeightsForCell(existing, normalizedPemCode)) {
        addTeacherDayLoad(teacher, day, -weight);
      }
      grid[grade][day][s.slotId] = null;
    }
  };

  const getScheduledPJDays = (grade: number, excludeDay?: DayOfWeek): DayOfWeek[] => {
    const days: DayOfWeek[] = [];
    for (const d of DAYS_OF_WEEK) {
      if (d === excludeDay) continue;
      if (getRegSlots(grade, d).some((s) => (grid[grade]?.[d]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PJ')) {
        days.push(d);
      }
    }
    return days;
  };

  const wouldViolatePJRules = (
    grade: number,
    day: DayOfWeek,
    slot: SlotTimeInfo,
    subjectCode: string
  ): boolean => {
    if ((subjectCode || '').toUpperCase() !== 'PJ') return false;
    if (slot.slotId !== 'W1' && slot.slotId !== 'W2') return true;
    const pjDays = getScheduledPJDays(grade);
    return isPJConsecutiveDayViolated(grade, pjDays, day);
  };

  /**
   * HARD & BOTTOM-LINE CONSTRAINTS:
   * 1. Real clock minutes 0 overlap across T1–T6 (including secondary teacher, Pemulihan/Klinik, and pre-booked T1 W5 Klinik+PKAR 09:15-09:45).
   * 2. Pre-Recess (<=585) and Post-Recess (>=615) consecutive teaching streak:
   *    - streakLimit = 4 (default): avoid 5 consecutive periods whenever possible.
   *    - streakLimit = 5: max 5 consecutive periods allowed when needed to prevent empty slots (slot kosong).
   *    - streakLimit = 99: emergency last-resort 0-clash fill so 0 slot kosong is guaranteed.
   * 3. Multi-period blocks never cross Recess (585..615).
   * 4. Teacher daily workload hard cap <= 8.0 periods/day (relaxed to 99 only as emergency last-resort).
   */
  const getSimulatedMaxHalfDayStreak = (
    day: DayOfWeek,
    slots: SlotTimeInfo[],
    cell: TimetableCell
  ): number => {
    const sc = (cell.subjectCode || '').toUpperCase();
    if (sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return 0;
    let highest = 0;
    for (const t of getAllCellTeacherCodes(cell, normalizedPemCode)) {
      const ivs = ensureTeacherDay(t, day);
      const simIvs = [
        ...ivs.filter((iv) => !EXCLUDED_STREAK_SUBJECTS.has(iv.subjectCode)),
        ...slots.map((s) => ({ startMinutes: s.startMinutes, endMinutes: s.endMinutes, subjectCode: sc })),
      ];
      const pre = getMaxConsecutiveTeachingStreakInHalfDay(simIvs.filter((iv) => iv.endMinutes <= 585));
      const post = getMaxConsecutiveTeachingStreakInHalfDay(simIvs.filter((iv) => iv.startMinutes >= 615));
      if (pre > highest) highest = pre;
      if (post > highest) highest = post;
    }
    return highest;
  };

  const canPlaceAt = (
    grade: number,
    day: DayOfWeek,
    slots: SlotTimeInfo[],
    cell: TimetableCell,
    allowStreak5Fallback: boolean | number = false,
    maxTeacherDailyLoad: number = 8.0
  ): boolean => {
    if (slots.length === 0 || slots.some((s) => grid[grade]?.[day]?.[s.slotId] !== null)) return false;
    if (slots.length > 1 && doesSlotsCrossRecess(slots)) return false;
    const sc = (cell.subjectCode || '').toUpperCase();
    if (sc === 'PN') return true;
    if (sc === 'PJ' && (slots.length !== 1 || wouldViolatePJRules(grade, day, slots[0], sc))) {
      return false;
    }

    const streakLimit =
      typeof allowStreak5Fallback === 'number'
        ? allowStreak5Fallback
        : allowStreak5Fallback
        ? 99
        : 4;

    if (maxTeacherDailyLoad < 90) {
      const addedByTeacher = new Map<string, number>();
      slots.forEach((s, idx) => {
        const slotCell: TimetableCell =
          cell.isPemulihan && slots.length > 1 && idx > 0 && (cell.pemulihanPeriodLength ?? 1) <= 1
            ? { ...cell, isPemulihan: undefined, pemulihanTeacherCode: undefined, pemulihanPeriodLength: undefined }
            : cell;
        for (const { teacher, weight } of getSlotTeacherWeightsForCell(slotCell, normalizedPemCode)) {
          addedByTeacher.set(teacher, (addedByTeacher.get(teacher) || 0) + weight);
        }
      });
      for (const [t, addW] of addedByTeacher.entries()) {
        if (getTeacherDayLoad(t, day) + addW > maxTeacherDailyLoad + 1e-6) {
          return false;
        }
      }
    }

    for (const t of getAllCellTeacherCodes(cell, normalizedPemCode)) {
      const ivs = ensureTeacherDay(t, day);
      for (const s of slots) {
        if (isTeacherBusyInTimeRange(ivs, day, s.startMinutes, s.endMinutes, sc)) return false;
      }
      if (streakLimit < 99 && !EXCLUDED_STREAK_SUBJECTS.has(sc)) {
        const simIvs = [
          ...ivs.filter((iv) => !EXCLUDED_STREAK_SUBJECTS.has(iv.subjectCode)),
          ...slots.map((s) => ({ startMinutes: s.startMinutes, endMinutes: s.endMinutes, subjectCode: sc })),
        ];
        if (getMaxConsecutiveTeachingStreakInHalfDay(simIvs.filter((iv) => iv.endMinutes <= 585)) > streakLimit)
          return false;
        if (getMaxConsecutiveTeachingStreakInHalfDay(simIvs.filter((iv) => iv.startMinutes >= 615)) > streakLimit)
          return false;
      }
    }
    return true;
  };

  // Pre-Lock SELASA W1 PN (Perhimpunan) across T1-T6
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const pnRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'PN');
    const tCode = pnRow?.teachers?.[grade]?.trim() || classTeachers[grade]?.trim() || '';
    const w1 = getRegSlots(grade, 'SELASA').find((s) => s.slotId === 'W1');
    if (w1 && (pnRow?.periods?.[grade] || 1) > 0) {
      bookSlots(grade, 'SELASA', [w1], {
        subjectId: pnRow?.id || 'pn',
        subjectCode: 'PN',
        subjectName: pnRow?.subjectName || 'Perhimpunan',
        teacherCode: tCode,
        teacherName: tCode,
        periodLength: 1,
        isLocked: true,
      });
    }
  });

  // Pre-Book Tahun 1 W5 (09:15–09:45) Klinik (15m) + PKAR (15m) BEFORE Step 0/1 so the assigned Klinik teacher cannot clash with T2–T6 W5
  autoPairPKARInGrid(grid, academicYear, matrixData);
  DAYS_OF_WEEK.forEach((day) => {
    const t1W5 = grid[1]?.[day]?.['W5'];
    if (t1W5?.teacherCode?.trim()) {
      const w5Len = t1W5.periodLength && t1W5.periodLength >= 1 ? t1W5.periodLength : 1;
      getAllCellTeacherCodes(t1W5, normalizedPemCode).forEach((t) => {
        ensureTeacherDay(t, day).push({
          day,
          startMinutes: 555,
          endMinutes: 585,
          classId: 'T1',
          slotId: 'W5',
          subjectCode: t1W5.subjectCode || 'KLINIK+PKAR',
        });
        addTeacherDayLoad(t, day, w5Len);
      });
    }
  });

  // Compute each teacher's total weekly periods across the entire school
  const teacherWeeklyLoadMap: Record<string, number> = {};
  const addTeacherLoad = (rawCode: string | undefined, periods: number) => {
    if (!rawCode || periods <= 0) return;
    rawCode
      .split(/[\/,&+]/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .forEach((code) => {
        teacherWeeklyLoadMap[code] = (teacherWeeklyLoadMap[code] || 0) + periods;
      });
  };
  matrixData.forEach((row) => {
    const sc = (row.subjectCode || '').trim().toUpperCase();
    if (!sc || ['PN', 'MEMBACA', 'KEROHANIAN', 'TASMIK'].includes(sc) || sc.startsWith('PKAR')) return;
    [1, 2, 3, 4, 5, 6].forEach((grade) => {
      const p = Number(row.periods?.[grade] || 0);
      if (p <= 0) return;
      const effectiveP = getEffectiveMatrixRowPeriods(sc, grade, p);
      addTeacherLoad(row.teachers?.[grade], effectiveP);
      addTeacherLoad(row.secondaryTeachers?.[grade], effectiveP);
    });
  });
  const getPrimaryTeacherLoad = (rawCode: string): number => {
    const codes = (rawCode || '')
      .split(/[\/,&+]/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (codes.length === 0) return 0;
    return Math.max(...codes.map((c) => teacherWeeklyLoadMap[c] || 0));
  };

  // Build all scheduling blocks
  const allBlocks: SchedBlock[] = [];
  const pmpaiRows = matrixData.filter((r) => ['PM', 'PAI', 'PM/PAI'].includes((r.subjectCode || '').toUpperCase()));
  const handledRowIds = new Set<string>();
  pmpaiRows.forEach((r) => handledRowIds.add(r.id));

  // Track overflow Klinik (only when Tahun 2/3 regular + Klinik exceeds 49 weekly class slots)
  interface PendingOverflowKlinik {
    code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
    teacherCode: string;
    len: number;
  }
  const overflowKlinikByGrade: Record<number, PendingOverflowKlinik[]> = { 2: [], 3: [] };

  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const activePmPai = pmpaiRows.filter((r) => (r.periods?.[grade] || 0) > 0);
    if (activePmPai.length === 0) return;
    const totalP = Math.max(...activePmPai.map((r) => r.periods?.[grade] || 0));
    const uniquePmPaiTeachers: string[] = [];
    pmpaiRows.forEach((r) => {
      [r.teachers?.[grade], r.secondaryTeachers?.[grade]].forEach((raw) => {
        (raw || '')
          .split(/[\/,&+]/)
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean)
          .forEach((c) => {
            if (!uniquePmPaiTeachers.includes(c)) uniquePmPaiTeachers.push(c);
          });
      });
    });
    const t1 = uniquePmPaiTeachers[0] || '';
    const t2 = uniquePmPaiTeachers.slice(1).join('/') || undefined;
    const primaryRow = activePmPai[0];
    decomposeSubjectCompactly('PM/PAI', totalP, grade).forEach((len, idx) => {
      allBlocks.push({
        id: `pmpai_${grade}_${idx}`,
        grade,
        subjectId: primaryRow.id,
        subjectCode: 'PM/PAI',
        subjectName: 'Pendidikan Moral / Pendidikan Islam',
        teacherCode: t1,
        teacherName: t1,
        secondaryTeacherCode: t2 && t2 !== t1 ? t2 : undefined,
        length: len,
        adminTier: getTeacherAdminTier(t1),
        teacherWeeklyLoad: Math.max(getPrimaryTeacherLoad(t1), getPrimaryTeacherLoad(t2 || '')),
      });
    });
  });

  // Tahun 2 & 3 Klinik scheduling:
  // 100% of configured periods[2] and periods[3] MUST count into class schedule & teacher workload!
  // Fill free class slots first (pairing 0.5 + 0.5 into 1-slot units or placing 1-period Klinik blocks).
  // Only if total class periods exceed available weekly slots (> 49) does the excess attach cleanly onto a different teacher's lesson with exact pemulihanPeriodLength.
  [2, 3].forEach((grade) => {
    const totalOpenClassSlots = DAYS_OF_WEEK.reduce((acc, d) => acc + getRegSlots(grade, d).length, 0) - 1; // minus SELASA W1 PN
    let nonKlinikPeriods = 0;
    const activePmPai = pmpaiRows.filter((r) => (r.periods?.[grade] || 0) > 0);
    if (activePmPai.length > 0) {
      nonKlinikPeriods += Math.max(...activePmPai.map((r) => Number(r.periods?.[grade] || 0)));
    }
    matrixData.forEach((row) => {
      if (handledRowIds.has(row.id)) return;
      const sc = (row.subjectCode || '').trim().toUpperCase();
      if (!sc || ['PN', 'MEMBACA', 'KEROHANIAN', 'TASMIK'].includes(sc) || KLINIK_CODES.has(sc) || sc.startsWith('PKAR')) return;
      nonKlinikPeriods += Number(row.periods?.[grade] || 0);
    });

    let freeSlotsRemaining = Math.max(0, totalOpenClassSlots - nonKlinikPeriods);
    const fullUnits: Array<{ code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC'; name: string; teacherCode: string; rowId: string }> = [];
    const halfUnits: Array<{ code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC'; name: string; teacherCode: string; rowId: string; len: number }> = [];

    matrixData.forEach((row) => {
      const sc = (row.subjectCode || '').trim().toUpperCase();
      if (!KLINIK_CODES.has(sc)) return;
      const p = Number(row.periods?.[grade] || 0);
      if (p <= 0) return;
      const kCode = sc as 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
      const tCode = (row.teachers?.[grade] || normalizedPemCode || '').trim().toUpperCase();
      const kName = getSubjectFullName(kCode, row.subjectName);
      const wholeCount = Math.floor(p + 1e-6);
      const frac = Math.round((p - wholeCount) * 10) / 10;
      for (let i = 0; i < wholeCount; i++) {
        fullUnits.push({ code: kCode, name: kName, teacherCode: tCode, rowId: row.id });
      }
      if (frac >= 0.25) {
        halfUnits.push({ code: kCode, name: kName, teacherCode: tCode, rowId: row.id, len: frac });
      }
    });

    // Pair half-units (0.5 + 0.5) into 1-slot blocks first so class slots stay integer & tidy
    const pairedBlocks: SchedBlock[] = [];
    for (let i = 0; i + 1 < halfUnits.length; i += 2) {
      const a = halfUnits[i];
      const b = halfUnits[i + 1];
      const sameTeacher = a.teacherCode && a.teacherCode === b.teacherCode;
      const combinedTeacher = sameTeacher
        ? a.teacherCode
        : [a.teacherCode, b.teacherCode].filter(Boolean).join('/');
      pairedBlocks.push({
        id: `klinik_pair_${grade}_${a.code}_${b.code}_${i}`,
        grade,
        subjectId: `${a.rowId}_${b.rowId}`,
        subjectCode: `${a.code}+${b.code}`,
        subjectName: `${a.name} + ${b.name}`,
        teacherCode: combinedTeacher,
        teacherName: combinedTeacher,
        length: 1,
        periodLength: Number((a.len + b.len).toFixed(2)),
        klinikHalfEntries: [
          { code: a.code, name: a.name, teacherCode: a.teacherCode, len: a.len },
          { code: b.code, name: b.name, teacherCode: b.teacherCode, len: b.len },
        ],
        adminTier: 'REGULAR',
        teacherWeeklyLoad: Math.max(getPrimaryTeacherLoad(a.teacherCode), getPrimaryTeacherLoad(b.teacherCode)),
      });
    }
    const oddHalf = halfUnits.length % 2 === 1 ? halfUnits[halfUnits.length - 1] : null;

    // Schedule standalone full Klinik units first, then paired 0.5+0.5 blocks, then odd half into free class slots
    fullUnits.forEach((u, idx) => {
      if (freeSlotsRemaining >= 1) {
        freeSlotsRemaining -= 1;
        allBlocks.push({
          id: `klinik_${u.code}_${grade}_${idx}`,
          grade,
          subjectId: u.rowId,
          subjectCode: u.code,
          subjectName: u.name,
          teacherCode: u.teacherCode,
          teacherName: u.teacherCode,
          length: 1,
          periodLength: 1,
          adminTier: getTeacherAdminTier(u.teacherCode),
          teacherWeeklyLoad: getPrimaryTeacherLoad(u.teacherCode),
        });
      } else {
        overflowKlinikByGrade[grade].push({ code: u.code, teacherCode: u.teacherCode, len: 1 });
      }
    });

    pairedBlocks.forEach((pb) => {
      if (freeSlotsRemaining >= 1) {
        freeSlotsRemaining -= 1;
        allBlocks.push(pb);
      } else if (pb.klinikHalfEntries) {
        pb.klinikHalfEntries.forEach((e) => {
          overflowKlinikByGrade[grade].push({
            code: e.code as any,
            teacherCode: e.teacherCode,
            len: e.len,
          });
        });
      }
    });

    if (oddHalf) {
      if (freeSlotsRemaining >= 1) {
        freeSlotsRemaining -= 1;
        allBlocks.push({
          id: `klinik_half_${oddHalf.code}_${grade}`,
          grade,
          subjectId: oddHalf.rowId,
          subjectCode: oddHalf.code,
          subjectName: oddHalf.name,
          teacherCode: oddHalf.teacherCode,
          teacherName: oddHalf.teacherCode,
          length: 1,
          periodLength: oddHalf.len,
          adminTier: getTeacherAdminTier(oddHalf.teacherCode),
          teacherWeeklyLoad: getPrimaryTeacherLoad(oddHalf.teacherCode),
        });
      } else {
        overflowKlinikByGrade[grade].push({ code: oddHalf.code, teacherCode: oddHalf.teacherCode, len: oddHalf.len });
      }
    }
  });

  matrixData.forEach((row) => {
    if (handledRowIds.has(row.id)) return;
    const sc = (row.subjectCode || '').trim().toUpperCase();
    if (!sc || ['PN', 'MEMBACA', 'KEROHANIAN', 'TASMIK'].includes(sc) || KLINIK_CODES.has(sc) || sc.startsWith('PKAR')) return;
    [1, 2, 3, 4, 5, 6].forEach((grade) => {
      const totalP = row.periods?.[grade] || 0;
      if (totalP <= 0) return;
      const tCode = (row.teachers?.[grade] || '').trim();
      const secCode = (row.secondaryTeachers?.[grade] || '').trim();

      decomposeSubjectCompactly(sc, totalP, grade).forEach((len, idx) => {
        allBlocks.push({
          id: `${sc}_${grade}_${idx}`,
          grade,
          subjectId: row.id,
          subjectCode: sc,
          subjectName: row.subjectName,
          teacherCode: tCode,
          teacherName: tCode,
          secondaryTeacherCode: secCode || undefined,
          length: len,
          adminTier: getTeacherAdminTier(tCode),
          teacherWeeklyLoad: Math.max(getPrimaryTeacherLoad(tCode), getPrimaryTeacherLoad(secCode)),
        });
      });
    });
  });

  // Attach any overflow Klinik (only when regular + Klinik > 49 slots in T2/T3) onto a different teacher's block so 100% is preserved
  [2, 3].forEach((grade) => {
    const queue = overflowKlinikByGrade[grade] || [];
    queue.forEach((ov) => {
      if (!ov.teacherCode) return;
      const candidateBlocks = allBlocks.filter(
        (b) =>
          b.grade === grade &&
          !b.hasPemulihan &&
          !KLINIK_CODES.has(b.subjectCode) &&
          !b.subjectCode.includes('+') &&
          b.subjectCode !== 'PM/PAI' &&
          b.subjectCode !== 'PJ'
      );
      const diffTeacherBlock = candidateBlocks.find(
        (b) => b.teacherCode.toUpperCase() !== ov.teacherCode && b.secondaryTeacherCode?.toUpperCase() !== ov.teacherCode
      );
      const targetBlock = diffTeacherBlock || candidateBlocks[0];
      if (targetBlock) {
        targetBlock.hasPemulihan = true;
        targetBlock.pemulihanSubjectCode = ov.code;
        targetBlock.pemulihanTeacherCode = ov.teacherCode;
        targetBlock.pemulihanPeriodLength = ov.len;
      }
    });
  });

  // ============================================================================
  // PARTITION INTO HUMAN 5-STEP SCHEDULING ORDER (Jadual waktu 2027_261123_V3.0)
  // ============================================================================
  // Pre-locked above: P (PN / Perhimpunan) & Tahun 1 W5 Klinik+PKAR (+ MEMBACA, TASMIK).
  // Step 0: School-wide T.1–T.6 PM/PAI parallel synchronized blocks (2p -> 1p, 0 clashes for MFA & PM teachers, no cross-recess, <=4 consecutive).
  // Step 1: Most weekly periods regular teachers + core multi-period blocks (BC, BM, BI, MT, SN, AM: 3p / 2p).
  // Step 2: Vice Principals / Admin teachers' core multi-period subjects.
  // Step 3: Remaining 2-period subjects (SEJ, RBT, PSV, etc.) + Principal (GB) teaching blocks.
  // Step 4: All 1-period single subjects & gap filling (PJ early morning & non-consecutive days for Tahap 2, PK, MZ, and remaining 1p singles).

  const step0PmPaiBlocks: SchedBlock[] = [];
  const step1RegularCoreBlocks: SchedBlock[] = [];
  const step2VPBlocks: SchedBlock[] = [];
  const step3TwoPeriodAndPrincipalBlocks: SchedBlock[] = [];
  const step4SingleBlocks: SchedBlock[] = [];

  allBlocks.forEach((b) => {
    const sc = b.subjectCode;
    if (sc === 'PM/PAI') {
      step0PmPaiBlocks.push(b);
      return;
    }
    if (sc === 'PJ' || sc === 'PK' || sc === 'MZ') {
      step4SingleBlocks.push(b);
      return;
    }
    if (b.adminTier === 'PRINCIPAL') {
      if (b.length === 1) step4SingleBlocks.push(b);
      else step3TwoPeriodAndPrincipalBlocks.push(b);
      return;
    }
    if (CORE_SUBJECTS.has(sc)) {
      if (b.length === 1) {
        step4SingleBlocks.push(b);
      } else if (b.adminTier === 'VICE_PRINCIPAL') {
        step2VPBlocks.push(b);
      } else {
        step1RegularCoreBlocks.push(b);
      }
      return;
    }
    // Non-core 2-period subjects (SEJ, RBT, PSV, etc.) or VP non-core multi-period subjects
    if (b.length >= 2) {
      step3TwoPeriodAndPrincipalBlocks.push(b);
    } else {
      step4SingleBlocks.push(b);
    }
  });

  // Sort Step 0: PM/PAI parallel blocks across T.1–T.6 (2p -> 1p, then weekly load DESC, grade ASC)
  step0PmPaiBlocks.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    if (b.teacherWeeklyLoad !== a.teacherWeeklyLoad) return b.teacherWeeklyLoad - a.teacherWeeklyLoad;
    return a.grade - b.grade;
  });

  // Sort Step 1: Dual-teacher co-taught blocks (e.g. AM) & highest weekly load teachers first, then 3p -> 2p
  const teacherJitter: Record<string, number> = {};
  Object.keys(teacherWeeklyLoadMap).forEach((t) => {
    teacherJitter[t] = rand() * 0.4;
  });
  step1RegularCoreBlocks.sort((a, b) => {
    const aDual = a.secondaryTeacherCode ? 1 : 0;
    const bDual = b.secondaryTeacherCode ? 1 : 0;
    if (bDual !== aDual) return bDual - aDual;
    const loadDiff =
      b.teacherWeeklyLoad + (teacherJitter[b.teacherCode] || 0) -
      (a.teacherWeeklyLoad + (teacherJitter[a.teacherCode] || 0));
    if (Math.abs(loadDiff) > 0.5) return loadDiff;
    if (b.length !== a.length) return b.length - a.length;
    return a.grade - b.grade;
  });

  // Sort Step 2: Vice Principals' core subjects by length DESC, weekly load DESC
  step2VPBlocks.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    if (b.teacherWeeklyLoad !== a.teacherWeeklyLoad) return b.teacherWeeklyLoad - a.teacherWeeklyLoad;
    return a.grade - b.grade;
  });

  // Sort Step 3: Remaining 2-period subjects (SEJ, RBT, PSV) & Principal (GB) subjects by length DESC, load DESC
  step3TwoPeriodAndPrincipalBlocks.sort((a, b) => {
    const aIsPrincipal = a.adminTier === 'PRINCIPAL' ? 1 : 0;
    const bIsPrincipal = b.adminTier === 'PRINCIPAL' ? 1 : 0;
    if (bIsPrincipal !== aIsPrincipal) return bIsPrincipal - aIsPrincipal;
    if (b.length !== a.length) return b.length - a.length;
    return b.teacherWeeklyLoad - a.teacherWeeklyLoad;
  });

  const getExistingSubjectSlotsOnDay = (grade: number, day: DayOfWeek, subjectCode: string): SlotTimeInfo[] => {
    const sc = subjectCode.toUpperCase();
    return getRegSlots(grade, day).filter(
      (s) => (grid[grade]?.[day]?.[s.slotId]?.subjectCode || '').toUpperCase() === sc
    );
  };

  const countSubjectPeriodsOnDay = (grade: number, day: DayOfWeek, subjectCode: string): number => {
    return getExistingSubjectSlotsOnDay(grade, day, subjectCode).length;
  };

  const wouldCreateCrossRecessSplit = (
    grade: number,
    day: DayOfWeek,
    candidateSlots: SlotTimeInfo[],
    subjectCode: string
  ): boolean => {
    const sc = (subjectCode || '').toUpperCase();
    if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return false;
    const existing = getExistingSubjectSlotsOnDay(grade, day, sc);
    if (existing.length === 0) return false;
    return doesSlotsCrossRecess([...existing, ...candidateSlots]);
  };

  const wouldViolateSameDaySubjectRules = (
    grade: number,
    day: DayOfWeek,
    candidateSlots: SlotTimeInfo[],
    subjectCode: string,
    bypassDailyCap = false,
    forbidCrossRecess = true,
    requireContiguousSameDay = true
  ): boolean => {
    const sc = (subjectCode || '').toUpperCase();
    if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return false;
    const existing = getExistingSubjectSlotsOnDay(grade, day, sc);
    const combined = [...existing, ...candidateSlots];
    if (!bypassDailyCap && combined.length > getMaxDailyPeriodsForSubject(sc)) {
      return true;
    }
    if (combined.length <= 1) return false;
    if (forbidCrossRecess && doesSlotsCrossRecess(combined)) {
      return true;
    }
    if (requireContiguousSameDay && existing.length > 0 && !doesSlotsCrossRecess(combined)) {
      const reg = getRegSlots(grade, day);
      const indices = combined
        .map((sl) => reg.findIndex((r) => r.slotId === sl.slotId))
        .filter((idx) => idx >= 0)
        .sort((a, b) => a - b);
      for (let k = 1; k < indices.length; k++) {
        if (indices[k] - indices[k - 1] !== 1) return true;
      }
    }
    return false;
  };

  const pjCountNeededByGrade: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const pjTeachersSet = new Set<string>();
  const pjSlotsNeededByTeacher: Record<string, number> = {};
  allBlocks.forEach((b) => {
    if (b.subjectCode === 'PJ') {
      pjCountNeededByGrade[b.grade] += b.length;
      if (b.teacherCode) {
        const tU = b.teacherCode.trim().toUpperCase();
        pjTeachersSet.add(tU);
        pjSlotsNeededByTeacher[tU] = (pjSlotsNeededByTeacher[tU] || 0) + b.length;
      }
      if (b.secondaryTeacherCode) {
        const tU2 = b.secondaryTeacherCode.trim().toUpperCase();
        pjTeachersSet.add(tU2);
        pjSlotsNeededByTeacher[tU2] = (pjSlotsNeededByTeacher[tU2] || 0) + b.length;
      }
    }
  });

  const countTeacherFreeW1W2Slots = (teacher: string): number => {
    let free = 0;
    for (const d of DAYS_OF_WEEK) {
      const ivs = ensureTeacherDay(teacher, d);
      if (d !== 'SELASA' && !isTeacherBusyInTimeRange(ivs, d, 435, 465, 'PJ')) free++;
      if (!isTeacherBusyInTimeRange(ivs, d, 465, 495, 'PJ')) free++;
    }
    return free;
  };

  const wouldBreakPjMorningFeasibility = (
    teachers: string[],
    day: DayOfWeek,
    candSlots: SlotTimeInfo[]
  ): boolean => {
    const takesW1 = day !== 'SELASA' && candSlots.some((s) => s.slotId === 'W1');
    const takesW2 = candSlots.some((s) => s.slotId === 'W2');
    const usedCount = (takesW1 ? 1 : 0) + (takesW2 ? 1 : 0);
    if (usedCount === 0) return false;
    for (const t of teachers) {
      const needed = pjSlotsNeededByTeacher[t] || 0;
      if (needed <= 0) continue;
      const freeNow = countTeacherFreeW1W2Slots(t);
      if (freeNow - usedCount < needed) return true;
    }
    return false;
  };

  const tryPlaceBlockIntact = (
    block: SchedBlock,
    preferredDays?: DayOfWeek[],
    allowSameDayDuplicate = false,
    allowStreak5Fallback: boolean | number = false,
    bypassDailySubjectCap = false,
    forbidCrossRecessSameDay = true,
    maxTeacherDailyLoad = 8.0
  ): boolean => {
    const cell = buildCellFromBlock(block);
    const daysOrder = preferredDays || shuffleWithPrng([...DAYS_OF_WEEK], rand);
    let bestCand: { day: DayOfWeek; slots: SlotTimeInfo[]; score: number } | null = null;
    const cellTeacherWeights = getSlotTeacherWeightsForCell(cell, normalizedPemCode);

    for (const day of daysOrder) {
      const existingSameSub = countSubjectPeriodsOnDay(block.grade, day, block.subjectCode);
      if (!allowSameDayDuplicate && existingSameSub > 0) continue;
      if (!bypassDailySubjectCap && existingSameSub + block.length > getMaxDailyPeriodsForSubject(block.subjectCode))
        continue;

      const regSlots = getRegSlots(block.grade, day);
      const halfSessions = [
        regSlots.filter((s) => s.endMinutes <= 585),
        regSlots.filter((s) => s.startMinutes >= 615),
      ];

      // Count open W1/W2 slots for PJ preservation in this grade
      const openW1DaysCount = DAYS_OF_WEEK.filter(
        (d) =>
          d !== 'SELASA' &&
          grid[block.grade]?.[d]?.['W1'] === null
      ).length;
      const openW2DaysCount = DAYS_OF_WEEK.filter((d) => grid[block.grade]?.[d]?.['W2'] === null).length;

      for (let hIdx = 0; hIdx < halfSessions.length; hIdx++) {
        const half = halfSessions[hIdx];
        for (let i = 0; i + block.length <= half.length; i++) {
          const candSlots = half.slice(i, i + block.length);
          if (
            wouldViolateSameDaySubjectRules(
              block.grade,
              day,
              candSlots,
              block.subjectCode,
              bypassDailySubjectCap,
              forbidCrossRecessSameDay,
              forbidCrossRecessSameDay
            )
          ) {
            continue;
          }
          if (!canPlaceAt(block.grade, day, candSlots, cell, allowStreak5Fallback, maxTeacherDailyLoad)) continue;

          const prevOccupied = i === 0 || grid[block.grade]?.[day]?.[half[i - 1].slotId] !== null;
          let score = prevOccupied ? 3000 - i * 80 : 500 - i * 150;
          if (hIdx === 0) score += 120;
          if (existingSameSub > 0) {
            score -= wouldCreateCrossRecessSplit(block.grade, day, candSlots, block.subjectCode) ? 100000 : 4000;
          }

          const simStreak = getSimulatedMaxHalfDayStreak(day, candSlots, cell);
          if (simStreak >= 6) score -= 45000;
          else if (simStreak === 5) score -= 18000;

          // Keep valid non-consecutive W1/W2 days open for Step 4 PJ placement
          const pjNeeded = pjCountNeededByGrade[block.grade] || 0;
          if (block.subjectCode !== 'PJ' && pjNeeded > 0) {
            const usesW1 = candSlots.some((s) => s.slotId === 'W1');
            const usesW2 = candSlots.some((s) => s.slotId === 'W2');
            if (usesW1 || usesW2) {
              const candIndices = DAYS_OF_WEEK.reduce<number[]>((acc, d, dIdx) => {
                const w1Open =
                  d !== 'SELASA' &&
                  grid[block.grade]?.[d]?.['W1'] === null &&
                  !(d === day && usesW1);
                const w2Open =
                  grid[block.grade]?.[d]?.['W2'] === null && !(d === day && usesW2);
                if (w1Open || w2Open) acc.push(dIdx);
                return acc;
              }, []);
              let maxNonConsecOpen = 0;
              if (block.grade >= 2) {
                // DP for max independent set on day indices with gap >= 2
                let prev2 = 0;
                let prev1 = 0;
                for (let dIdx = 0; dIdx < 5; dIdx++) {
                  const has = candIndices.includes(dIdx) ? 1 : 0;
                  const cur = Math.max(prev1, prev2 + has);
                  prev2 = prev1;
                  prev1 = cur;
                }
                maxNonConsecOpen = prev1;
              } else {
                maxNonConsecOpen = candIndices.length;
              }
              if (maxNonConsecOpen < pjNeeded) {
                score -= 45000;
              } else if (usesW1 && openW1DaysCount <= pjNeeded + 1) {
                score -= 4800;
              } else if (usesW1) {
                score -= 1200;
              } else if (usesW2 && openW1DaysCount + openW2DaysCount <= pjNeeded + 2) {
                score -= 2200;
              } else if (usesW2) {
                score -= 500;
              }
            }
          }

          // Protect PJ teachers' 07:15-08:15 (W1/W2) availability across grades so Step 4 PJ never collides
          if (block.subjectCode !== 'PJ' && pjTeachersSet.size > 0) {
            const pjWeights = cellTeacherWeights.filter(({ teacher }) => pjTeachersSet.has(teacher));
            if (pjWeights.length > 0 && candSlots.some((s) => s.slotId === 'W1' || s.slotId === 'W2')) {
              const pjTeacherCodes = pjWeights.map((w) => w.teacher);
              if (wouldBreakPjMorningFeasibility(pjTeacherCodes, day, candSlots)) {
                if (!allowStreak5Fallback) continue;
                score -= 220000;
              } else {
                score -= block.grade === 1 ? 14000 : 10000;
              }
            }
          }

          if (candSlots.some((s) => s.slotId === 'W10' || (block.grade === 1 && s.slotId === 'W9'))) {
            score -= 220;
          }

          // Teacher daily load balance & soft <=7.0 target (eliminates >8.0 days, uneven spreads & Friday starvation)
          for (const { teacher, weight } of cellTeacherWeights) {
            const curLoad = getTeacherDayLoad(teacher, day);
            const projLoad = curLoad + weight * candSlots.length;
            const daysOver7Other = DAYS_OF_WEEK.filter(
              (d) => d !== day && getTeacherDayLoad(teacher, d) > 7.0 + 1e-6
            ).length;
            if (projLoad > 7.0 + 1e-6) {
              score -= daysOver7Other >= 1 ? 26000 : 9500;
            }
            if (projLoad > 7.5 + 1e-6) {
              score -= 6000;
            }
            score -= Math.round(curLoad * 1400);

            const estWeeklyTotal = (teacherWeeklyLoadMap[teacher] || 0) + 1;
            if (estWeeklyTotal >= 24) {
              const targetFloor = Math.floor(estWeeklyTotal / 5);
              const minOtherLoad = Math.min(
                ...DAYS_OF_WEEK.filter((d) => d !== day).map((d) => getTeacherDayLoad(teacher, d))
              );
              if (projLoad - minOtherLoad > 2.5 + 1e-6) {
                score -= Math.round((projLoad - minOtherLoad - 2.5) * 2400);
              }
              if (projLoad > targetFloor + 0.5 + 1e-6 && minOtherLoad < targetFloor - 0.5) {
                score -= 3400;
              }
              if (curLoad < targetFloor - 0.5) {
                score += Math.round((targetFloor - curLoad) * 2000);
              }
              if (day === 'JUMAAT' && curLoad < targetFloor) {
                score += 4200;
              }
            } else if (estWeeklyTotal < 22 && day === 'JUMAAT') {
              // Reserve scarce Friday (44-slot) capacity for heavy teachers
              score -= 2400;
            }
          }

          if (!bestCand || score > bestCand.score) {
            bestCand = { day, slots: candSlots, score };
          }
        }
      }
    }

    if (bestCand) {
      bookSlots(block.grade, bestCand.day, bestCand.slots, cell);
      return true;
    }
    return false;
  };

  // Transactional 1-Hop intra-grade safe swap helper (never causes teacher clashes or cross-recess splits)
  const tryPlaceWithOneHopSwap = (
    block: SchedBlock,
    allowSameDayDuplicate = false,
    allowSplittingExistingBlock = false,
    allowStreak5Fallback: boolean | number = false,
    bypassDailySubjectCap = false,
    forbidCrossRecessSameDay = true,
    maxTeacherDailyLoad = 8.0
  ): boolean => {
    const cell = buildCellFromBlock(block);
    const grade = block.grade;
    const allEmptyWindows: Array<{ day: DayOfWeek; slots: SlotTimeInfo[] }> = [];

    for (const d of DAYS_OF_WEEK) {
      const reg = getRegSlots(grade, d);
      for (const half of [reg.filter((s) => s.endMinutes <= 585), reg.filter((s) => s.startMinutes >= 615)]) {
        for (let i = 0; i + block.length <= half.length; i++) {
          const w = half.slice(i, i + block.length);
          if (w.every((s) => grid[grade]?.[d]?.[s.slotId] === null)) {
            allEmptyWindows.push({ day: d, slots: w });
          }
        }
      }
    }

    for (const d1 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
      const exSame = countSubjectPeriodsOnDay(grade, d1, block.subjectCode);
      if (!allowSameDayDuplicate && exSame > 0) continue;
      if (!bypassDailySubjectCap && exSame + block.length > getMaxDailyPeriodsForSubject(block.subjectCode)) continue;
      const reg1 = getRegSlots(grade, d1);
      for (const half1 of [reg1.filter((s) => s.endMinutes <= 585), reg1.filter((s) => s.startMinutes >= 615)]) {
        for (let i = 0; i + block.length <= half1.length; i++) {
          const targetSlots = half1.slice(i, i + block.length);
          if (
            wouldViolateSameDaySubjectRules(
              grade,
              d1,
              targetSlots,
              block.subjectCode,
              bypassDailySubjectCap,
              forbidCrossRecessSameDay,
              forbidCrossRecessSameDay
            )
          ) {
            continue;
          }
          const existingCells = targetSlots.map((s) => grid[grade]?.[d1]?.[s.slotId]);
          if (existingCells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ')) {
            continue;
          }
          const firstSub = existingCells[0]!.subjectCode;
          if (!existingCells.every((c) => c!.subjectCode === firstSub)) continue;

          if (!allowSplittingExistingBlock) {
            if (i > 0 && grid[grade]?.[d1]?.[half1[i - 1].slotId]?.subjectCode === firstSub) continue;
            if (
              i + block.length < half1.length &&
              grid[grade]?.[d1]?.[half1[i + block.length].slotId]?.subjectCode === firstSub
            ) {
              continue;
            }
          }

          const displacedCell = existingCells[0]!;
          for (const emptyWin of allEmptyWindows) {
            if (emptyWin.day === d1 && emptyWin.slots.some((s) => targetSlots.some((ts) => ts.slotId === s.slotId)))
              continue;
            if (
              !allowSameDayDuplicate &&
              emptyWin.day !== d1 &&
              countSubjectPeriodsOnDay(grade, emptyWin.day, displacedCell.subjectCode) > 0
            ) {
              continue;
            }
            unbookSlots(grade, d1, targetSlots);
            const displacedViolates = wouldViolateSameDaySubjectRules(
              grade,
              emptyWin.day,
              emptyWin.slots,
              displacedCell.subjectCode,
              bypassDailySubjectCap,
              forbidCrossRecessSameDay,
              forbidCrossRecessSameDay
            );
            const candViolates = wouldViolateSameDaySubjectRules(
              grade,
              d1,
              targetSlots,
              block.subjectCode,
              bypassDailySubjectCap,
              forbidCrossRecessSameDay,
              forbidCrossRecessSameDay
            );
            if (
              !allowStreak5Fallback &&
              block.subjectCode !== 'PJ' &&
              wouldBreakPjMorningFeasibility(getAllCellTeacherCodes(cell, normalizedPemCode), d1, targetSlots)
            ) {
              bookSlots(grade, d1, targetSlots, displacedCell);
              continue;
            }
            if (
              !displacedViolates &&
              !candViolates &&
              canPlaceAt(grade, emptyWin.day, emptyWin.slots, displacedCell, allowStreak5Fallback, maxTeacherDailyLoad) &&
              canPlaceAt(grade, d1, targetSlots, cell, allowStreak5Fallback, maxTeacherDailyLoad)
            ) {
              bookSlots(grade, emptyWin.day, emptyWin.slots, displacedCell);
              bookSlots(grade, d1, targetSlots, cell);
              return true;
            }
            bookSlots(grade, d1, targetSlots, displacedCell);
          }
        }
      }
    }
    return false;
  };

  /**
   * Zero-Slot-Kosong Deep Repair (for length === 1 singles):
   * 1) 2-hop intra-grade chain: E <- C2 <- C1 <- single
   * 2) Cross-grade Teacher Liberation on an empty slot E in `block.grade`:
   *    Either moves the conflicting teacher's lesson in `otherGrade` to an empty slot in `otherGrade`,
   *    OR swaps it inside `otherGrade` with a non-conflicting teacher's lesson so E is freed with 0 clashes!
   */
  const tryPlaceWithChainOrCrossGradeSwap = (
    block: SchedBlock,
    streakLimit: boolean | number,
    allowSameDayDuplicate = false,
    bypassDailySubjectCap = false,
    forbidCrossRecessSameDay = true,
    maxTeacherDailyLoad = 8.0
  ): boolean => {
    if (block.length !== 1) return false;
    const cell = buildCellFromBlock(block);
    const grade = block.grade;
    const emptySlotsInGrade: Array<{ day: DayOfWeek; slot: SlotTimeInfo }> = [];

    for (const d of DAYS_OF_WEEK) {
      for (const s of getRegSlots(grade, d)) {
        if (grid[grade]?.[d]?.[s.slotId] === null) {
          emptySlotsInGrade.push({ day: d, slot: s });
        }
      }
    }
    if (emptySlotsInGrade.length === 0) return false;

    const isMovableCell = (c: TimetableCell | null | undefined, allowPj = false): c is TimetableCell =>
      Boolean(
        c &&
          !c.isLocked &&
          c.subjectCode !== 'PN' &&
          c.subjectCode !== 'PK' &&
          (allowPj || c.subjectCode !== 'PJ')
      );

    const isSafeToVacateSingle = (g: number, d: DayOfWeek, sl: SlotTimeInfo, scRaw: string): boolean => {
      const sc = (scRaw || '').toUpperCase();
      if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return true;
      const same = getExistingSubjectSlotsOnDay(g, d, sc).filter((x) => x.slotId !== sl.slotId);
      if (same.length <= 1) return true;
      if (doesSlotsCrossRecess(same)) return false;
      const reg = getRegSlots(g, d);
      const idxs = same.map((x) => reg.findIndex((r) => r.slotId === x.slotId)).sort((a, b) => a - b);
      return idxs.every((pos, k) => k === 0 || pos - idxs[k - 1] === 1);
    };

    // Strategy A: 2-hop intra-grade chain (E <- C2 <- C1 <- block) with bounded search budget
    let chainOps = 0;
    const MAX_CHAIN_OPS = 2500;
    for (const e of emptySlotsInGrade) {
      if (chainOps >= MAX_CHAIN_OPS) break;
      for (const d2 of DAYS_OF_WEEK) {
        if (chainOps >= MAX_CHAIN_OPS) break;
        for (const s2 of getRegSlots(grade, d2)) {
          if (++chainOps > MAX_CHAIN_OPS) break;
          const c2 = grid[grade]?.[d2]?.[s2.slotId];
          if (!isMovableCell(c2)) continue;
          if (!isSafeToVacateSingle(grade, d2, s2, c2.subjectCode)) continue;
          if (!allowSameDayDuplicate && d2 !== e.day && countSubjectPeriodsOnDay(grade, e.day, c2.subjectCode) > 0)
            continue;

          unbookSlots(grade, d2, [s2]);
          if (
            wouldViolateSameDaySubjectRules(
              grade,
              e.day,
              [e.slot],
              c2.subjectCode,
              bypassDailySubjectCap,
              forbidCrossRecessSameDay,
              forbidCrossRecessSameDay
            ) ||
            !canPlaceAt(grade, e.day, [e.slot], c2, streakLimit, maxTeacherDailyLoad)
          ) {
            bookSlots(grade, d2, [s2], c2);
            continue;
          }
          bookSlots(grade, e.day, [e.slot], c2);

          let placedVia2Hop = false;
          for (const d1 of DAYS_OF_WEEK) {
            if (placedVia2Hop || chainOps >= MAX_CHAIN_OPS) break;
            const exSame = countSubjectPeriodsOnDay(grade, d1, block.subjectCode);
            if (!allowSameDayDuplicate && exSame > 0) continue;
            if (!bypassDailySubjectCap && exSame + 1 > getMaxDailyPeriodsForSubject(block.subjectCode)) continue;

            for (const s1 of getRegSlots(grade, d1)) {
              if (++chainOps > MAX_CHAIN_OPS) break;
              if (d1 === d2 && s1.slotId === s2.slotId) continue;
              if (d1 === e.day && s1.slotId === e.slot.slotId) continue;
              const c1 = grid[grade]?.[d1]?.[s1.slotId];
              if (!isMovableCell(c1)) continue;
              if (!isSafeToVacateSingle(grade, d1, s1, c1.subjectCode)) continue;

              unbookSlots(grade, d1, [s1]);
              if (
                !wouldViolateSameDaySubjectRules(
                  grade,
                  d2,
                  [s2],
                  c1.subjectCode,
                  bypassDailySubjectCap,
                  forbidCrossRecessSameDay,
                  forbidCrossRecessSameDay
                ) &&
                !wouldViolateSameDaySubjectRules(
                  grade,
                  d1,
                  [s1],
                  cell.subjectCode,
                  bypassDailySubjectCap,
                  forbidCrossRecessSameDay,
                  forbidCrossRecessSameDay
                ) &&
                canPlaceAt(grade, d2, [s2], c1, streakLimit, maxTeacherDailyLoad) &&
                canPlaceAt(grade, d1, [s1], cell, streakLimit, maxTeacherDailyLoad)
              ) {
                bookSlots(grade, d2, [s2], c1);
                bookSlots(grade, d1, [s1], cell);
                placedVia2Hop = true;
                break;
              }
              bookSlots(grade, d1, [s1], c1);
            }
          }

          if (placedVia2Hop) return true;
          unbookSlots(grade, e.day, [e.slot]);
          bookSlots(grade, d2, [s2], c2);
        }
      }
    }

    // Strategy B: Cross-grade Teacher Liberation on an empty slot E in `grade`
    const cellTeachers = new Set(getAllCellTeacherCodes(cell, normalizedPemCode));
    let libOps = 0;
    const MAX_LIB_OPS = 1500;
    for (const e of emptySlotsInGrade) {
      if (libOps >= MAX_LIB_OPS) break;
      const exSame = countSubjectPeriodsOnDay(grade, e.day, block.subjectCode);
      if (!allowSameDayDuplicate && exSame > 0) continue;
      if (!bypassDailySubjectCap && exSame + 1 > getMaxDailyPeriodsForSubject(block.subjectCode)) continue;
      if (
        wouldViolateSameDaySubjectRules(
          grade,
          e.day,
          [e.slot],
          block.subjectCode,
          bypassDailySubjectCap,
          forbidCrossRecessSameDay,
          forbidCrossRecessSameDay
        )
      )
        continue;
      if (block.subjectCode === 'PJ' && wouldViolatePJRules(grade, e.day, e.slot, 'PJ')) continue;

      const blockers: Array<{ otherGrade: number; slot: SlotTimeInfo; cell: TimetableCell }> = [];
      for (let og = 1; og <= 6; og++) {
        if (og === grade) continue;
        for (const os of getRegSlots(og, e.day)) {
          if (Math.max(os.startMinutes, e.slot.startMinutes) >= Math.min(os.endMinutes, e.slot.endMinutes)) continue;
          const oc = grid[og]?.[e.day]?.[os.slotId];
          if (!oc) continue;
          const oTeachers = getAllCellTeacherCodes(oc, normalizedPemCode);
          if (oTeachers.some((t) => cellTeachers.has(t))) {
            blockers.push({ otherGrade: og, slot: os, cell: oc });
          }
        }
      }

      if (blockers.length !== 1) continue;
      const b = blockers[0];
      if (!isMovableCell(b.cell)) continue;

      unbookSlots(b.otherGrade, e.day, [b.slot]);

      let liberated = false;
      for (const dAlt of DAYS_OF_WEEK) {
        if (liberated || libOps >= MAX_LIB_OPS) break;
        for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
          if (++libOps > MAX_LIB_OPS) break;
          if (dAlt === e.day && sAlt.slotId === b.slot.slotId) continue;
          if (grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId] !== null) continue;
          if (
            !wouldViolateSameDaySubjectRules(
              b.otherGrade,
              dAlt,
              [sAlt],
              b.cell.subjectCode,
              false,
              true,
              true
            ) &&
            canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit, maxTeacherDailyLoad) &&
            canPlaceAt(grade, e.day, [e.slot], cell, streakLimit, maxTeacherDailyLoad)
          ) {
            bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
            bookSlots(grade, e.day, [e.slot], cell);
            liberated = true;
            break;
          }
        }
      }
      if (liberated) return true;

      for (const dAlt of DAYS_OF_WEEK) {
        if (liberated || libOps >= MAX_LIB_OPS) break;
        for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
          if (++libOps > MAX_LIB_OPS) break;
          if (dAlt === e.day && sAlt.slotId === b.slot.slotId) continue;
          const swapCell = grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId];
          if (!isMovableCell(swapCell)) continue;
          const swapTeachers = getAllCellTeacherCodes(swapCell, normalizedPemCode);
          if (swapTeachers.some((t) => cellTeachers.has(t))) continue;

          unbookSlots(b.otherGrade, dAlt, [sAlt]);
          if (
            !wouldViolateSameDaySubjectRules(
              b.otherGrade,
              dAlt,
              [sAlt],
              b.cell.subjectCode,
              false,
              true,
              true
            ) &&
            !wouldViolateSameDaySubjectRules(
              b.otherGrade,
              e.day,
              [b.slot],
              swapCell.subjectCode,
              false,
              true,
              true
            ) &&
            canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit, maxTeacherDailyLoad) &&
            canPlaceAt(b.otherGrade, e.day, [b.slot], swapCell, streakLimit, maxTeacherDailyLoad) &&
            canPlaceAt(grade, e.day, [e.slot], cell, streakLimit, maxTeacherDailyLoad)
          ) {
            bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
            bookSlots(b.otherGrade, e.day, [b.slot], swapCell);
            bookSlots(grade, e.day, [e.slot], cell);
            liberated = true;
            break;
          }
          bookSlots(b.otherGrade, dAlt, [sAlt], swapCell);
        }
      }
      if (liberated) return true;

      bookSlots(b.otherGrade, e.day, [b.slot], b.cell);
    }

    return false;
  };

  /**
   * Places a block intact if possible; if no conflict-free intact window exists,
   * automatically splits 3p -> [2, 1] or 2p -> [1, 1] and places parts with safe intra-grade swaps.
   */
  const placeBlockWithElasticSplit = (block: SchedBlock, deferredSingles: SchedBlock[]) => {
    if (
      tryPlaceBlockIntact(block, undefined, false, false, false, true, 8.0) ||
      tryPlaceWithOneHopSwap(block, false, false, false, false, true, 8.0) ||
      tryPlaceBlockIntact(block, undefined, true, false, false, true, 8.0) ||
      tryPlaceWithOneHopSwap(block, true, false, false, false, true, 8.0)
    ) {
      return;
    }

    if (block.length === 3) {
      const part2: SchedBlock = { ...block, id: `${block.id}_split2`, length: 2, fromSplit: true };
      const part1: SchedBlock = { ...block, id: `${block.id}_split1`, length: 1, fromSplit: true };
      placeBlockWithElasticSplit(part2, deferredSingles);
      deferredSingles.push(part1);
      return;
    }

    if (block.length === 2) {
      deferredSingles.push(
        { ...block, id: `${block.id}_s1`, length: 1, fromSplit: true },
        { ...block, id: `${block.id}_s2`, length: 1, fromSplit: true }
      );
      return;
    }

    deferredSingles.push(block);
  };

  const placeSingleWithZeroSlotGuarantee = (
    single: SchedBlock,
    preferredDays?: DayOfWeek[],
    maxTeacherDailyLoad = 8.0
  ): boolean => {
    const zeroSameSubDays = DAYS_OF_WEEK.filter(
      (d) => countSubjectPeriodsOnDay(single.grade, d, single.subjectCode) === 0
    );
    const diffDaysPref =
      preferredDays || (zeroSameSubDays.length > 0 ? shuffleWithPrng(zeroSameSubDays, rand) : undefined);

    // 1. STRICT DIFFERENT-DAY PRIORITY (<= 4 consecutive, NO same-day duplicate -> avoids Rentas Rehat W1,W2+W10)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 4, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, false, false, 4, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 4, false, false, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    // 2. STRICT DIFFERENT-DAY PRIORITY (<= 5 consecutive, STILL NO same-day duplicate)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 5, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, false, true, 5, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 5, false, false, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    // 3. STRICT DIFFERENT-DAY PRIORITY with relaxed streakLimit = 99 (STILL NO same-day duplicate & 0 clashes)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 99, true, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, false, true, 99, true, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 99, false, true, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    // 4. Same-day merge ONLY inside the SAME half-day & contiguous (forbidCrossRecessSameDay = true)
    if (
      tryPlaceBlockIntact(single, preferredDays, true, 4, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, true, false, 4, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 4, true, false, true, maxTeacherDailyLoad) ||
      tryPlaceBlockIntact(single, preferredDays, true, 5, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, true, true, 5, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 5, true, false, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    // 5. Bypass daily subject cap on same half-day contiguous (strictly NO cross-recess!)
    if (
      tryPlaceBlockIntact(single, preferredDays, true, 5, true, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, true, true, 5, true, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 5, true, true, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    // 6. Absolute 0-clash, 0-slot-kosong, 0-Rentas-Rehat emergency placement (tryCrossGradeUnblock runs after this)
    return (
      tryPlaceBlockIntact(single, preferredDays, true, 99, true, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, true, true, 99, true, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 99, true, true, true, maxTeacherDailyLoad)
    );
  };

  // Cross-Grade Unblock: Before ever touching forceFillEmptySlotEvenWithClash, if an empty slot (grade, day, slot)
  // conflicts because teacher(s) are busy in other grade(s), swap/relocate the blocker(s) in `otherGrade`
  // (or slide a cell inside `grade` first) to achieve 0 clashes and 0 Rentas Rehat.
  const tryCrossGradeUnblock = (
    single: SchedBlock,
    maxTeacherDailyLoad = 8.0,
    allowedDays?: DayOfWeek[],
    allowedSlotIds?: string[]
  ): boolean => {
    const cell = buildCellFromBlock(single);
    const grade = single.grade;
    const cellTeachers = new Set(getAllCellTeacherCodes(cell, normalizedPemCode));
    const emptySlots: Array<{ day: DayOfWeek; slot: SlotTimeInfo; sameSubCount: number }> = [];

    for (const day of DAYS_OF_WEEK) {
      const sameSubCount = countSubjectPeriodsOnDay(grade, day, single.subjectCode);
      for (const slot of getRegSlots(grade, day)) {
        if (grid[grade]?.[day]?.[slot.slotId] === null) {
          emptySlots.push({ day, slot, sameSubCount });
        }
      }
    }
    if (emptySlots.length === 0) return false;

    // Sort empty slots: days with 0 periods of this subject first (never Rentas Rehat), then contiguous same-half-day
    emptySlots.sort((a, b) => {
      const aCross = wouldCreateCrossRecessSplit(grade, a.day, [a.slot], single.subjectCode) ? 1 : 0;
      const bCross = wouldCreateCrossRecessSplit(grade, b.day, [b.slot], single.subjectCode) ? 1 : 0;
      if (aCross !== bCross) return aCross - bCross;
      if (a.sameSubCount !== b.sameSubCount) return a.sameSubCount - b.sameSubCount;
      return 0;
    });

    const isMovable = (c: TimetableCell | null | undefined, allowPj = true): c is TimetableCell =>
      Boolean(c && !c.isLocked && c.subjectCode !== 'PN' && (allowPj || c.subjectCode !== 'PJ'));

    const tryFreeBlockerAt = (
      b: { otherGrade: number; slot: SlotTimeInfo; cell: TimetableCell },
      day: DayOfWeek,
      strictLayout: boolean,
      streakLimit: number,
      dailyLoadCap: number,
      opBudget: { count: number; max: number }
    ): (() => void) | null => {
      if (!isMovable(b.cell, true)) return null;
      unbookSlots(b.otherGrade, day, [b.slot]);

      // Pass A: Move blocker to an empty slot in `b.otherGrade`
      for (const dAlt of DAYS_OF_WEEK) {
        for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
          if (++opBudget.count > opBudget.max) break;
          if (dAlt === day && sAlt.slotId === b.slot.slotId) continue;
          if (grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId] !== null) continue;
          if (wouldViolatePJRules(b.otherGrade, dAlt, sAlt, b.cell.subjectCode)) continue;
          if (
            wouldViolateSameDaySubjectRules(
              b.otherGrade,
              dAlt,
              [sAlt],
              b.cell.subjectCode,
              !strictLayout,
              true,
              true
            )
          ) {
            continue;
          }
          if (canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit, dailyLoadCap)) {
            bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
            return () => {
              unbookSlots(b.otherGrade, dAlt, [sAlt]);
              bookSlots(b.otherGrade, day, [b.slot], b.cell);
            };
          }
        }
        if (opBudget.count > opBudget.max) break;
      }

      // Pass B: Swap `b.cell` with another legal cell `swapCell` inside `b.otherGrade`
      for (const dAlt of DAYS_OF_WEEK) {
        for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
          if (++opBudget.count > opBudget.max) break;
          if (dAlt === day && sAlt.slotId === b.slot.slotId) continue;
          const swapCell = grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId];
          if (!isMovable(swapCell, true)) continue;
          const swapTeachers = getAllCellTeacherCodes(swapCell, normalizedPemCode);
          if (swapTeachers.some((t) => cellTeachers.has(t))) continue;

          unbookSlots(b.otherGrade, dAlt, [sAlt]);
          const pjOk =
            !wouldViolatePJRules(b.otherGrade, dAlt, sAlt, b.cell.subjectCode) &&
            !wouldViolatePJRules(b.otherGrade, day, b.slot, swapCell.subjectCode);
          const layoutSafe =
            !wouldViolateSameDaySubjectRules(b.otherGrade, dAlt, [sAlt], b.cell.subjectCode, !strictLayout, true, true) &&
            !wouldViolateSameDaySubjectRules(b.otherGrade, day, [b.slot], swapCell.subjectCode, !strictLayout, true, true);
          if (
            pjOk &&
            layoutSafe &&
            canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit, dailyLoadCap) &&
            canPlaceAt(b.otherGrade, day, [b.slot], swapCell, streakLimit, dailyLoadCap)
          ) {
            bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
            bookSlots(b.otherGrade, day, [b.slot], swapCell);
            return () => {
              unbookSlots(b.otherGrade, dAlt, [sAlt]);
              unbookSlots(b.otherGrade, day, [b.slot]);
              bookSlots(b.otherGrade, dAlt, [sAlt], swapCell);
              bookSlots(b.otherGrade, day, [b.slot], b.cell);
            };
          }
          bookSlots(b.otherGrade, dAlt, [sAlt], swapCell);
        }
        if (opBudget.count > opBudget.max) break;
      }

      bookSlots(b.otherGrade, day, [b.slot], b.cell);
      return null;
    };

    const tryAttemptUnblockAtSlot = (
      targetDay: DayOfWeek,
      targetSlot: SlotTimeInfo,
      strictLayout: boolean,
      streakLimit: number,
      dailyLoadCap: number
    ): boolean => {
      if (single.subjectCode === 'PJ' && wouldViolatePJRules(grade, targetDay, targetSlot, 'PJ')) {
        return false;
      }
      if (
        wouldViolateSameDaySubjectRules(
          grade,
          targetDay,
          [targetSlot],
          single.subjectCode,
          !strictLayout,
          single.fromSplit ? true : strictLayout,
          single.fromSplit ? true : strictLayout
        )
      ) {
        return false;
      }

      if (canPlaceAt(grade, targetDay, [targetSlot], cell, streakLimit, dailyLoadCap)) {
        bookSlots(grade, targetDay, [targetSlot], cell);
        return true;
      }

      const blockers: Array<{ otherGrade: number; slot: SlotTimeInfo; cell: TimetableCell }> = [];
      for (let og = 1; og <= 6; og++) {
        if (og === grade) continue;
        for (const os of getRegSlots(og, targetDay)) {
          if (Math.max(os.startMinutes, targetSlot.startMinutes) >= Math.min(os.endMinutes, targetSlot.endMinutes))
            continue;
          const oc = grid[og]?.[targetDay]?.[os.slotId];
          if (!oc) continue;
          const oTeachers = getAllCellTeacherCodes(oc, normalizedPemCode);
          if (oTeachers.some((t) => cellTeachers.has(t))) {
            blockers.push({ otherGrade: og, slot: os, cell: oc });
          }
        }
      }

      if (blockers.length === 0 || blockers.some((b) => !isMovable(b.cell, true))) {
        return false;
      }

      const rollbacks: Array<() => void> = [];
      const budget = { count: 0, max: 1800 };
      let allFreed = true;
      for (const b of blockers) {
        const rb = tryFreeBlockerAt(b, targetDay, strictLayout, streakLimit, dailyLoadCap, budget);
        if (!rb) {
          allFreed = false;
          break;
        }
        rollbacks.push(rb);
      }

      if (allFreed && canPlaceAt(grade, targetDay, [targetSlot], cell, streakLimit, dailyLoadCap)) {
        bookSlots(grade, targetDay, [targetSlot], cell);
        return true;
      }

      for (let i = rollbacks.length - 1; i >= 0; i--) {
        rollbacks[i]();
      }
      return false;
    };

    for (const dailyLoadCap of [maxTeacherDailyLoad, 99]) {
      for (const strictLayout of [true, false]) {
        for (const streakLimit of [5, 99]) {
          // Direct Cross-Grade Unblock at current empty slots (supports single & multi-blocker liberation)
          for (const e of emptySlots) {
            if (allowedDays && !allowedDays.includes(e.day)) continue;
            if (allowedSlotIds && !allowedSlotIds.includes(e.slot.slotId)) continue;
            if (tryAttemptUnblockAtSlot(e.day, e.slot, strictLayout, streakLimit, dailyLoadCap)) {
              return true;
            }
          }

          // Pass C & D: Slide a movable cell `cMove` inside `grade` into an empty slot `e`
          // (liberating a locked blocker slot like T1 W5 or a zero-Rentas-Rehat day for `fromSplit`),
          // then place `single` directly or via Cross-Grade Unblock into `cMove`'s vacated slot!
          for (const e of emptySlots) {
            for (const dMove of DAYS_OF_WEEK) {
              if (allowedDays && !allowedDays.includes(dMove)) continue;
              if (single.subjectCode === 'PJ' && dMove === 'SELASA') continue;
              const moveSubCount = countSubjectPeriodsOnDay(grade, dMove, single.subjectCode);
              if (single.fromSplit && moveSubCount > 0) continue;
              for (const sMove of getRegSlots(grade, dMove)) {
                if (allowedSlotIds && !allowedSlotIds.includes(sMove.slotId)) continue;
                if (dMove === e.day && sMove.slotId === e.slot.slotId) continue;
                const cMove = grid[grade]?.[dMove]?.[sMove.slotId];
                if (!isMovable(cMove, true)) continue;
                if (cMove.subjectCode === 'PK') continue;
                if (cMove.subjectCode === single.subjectCode) continue;
                if (countSubjectPeriodsOnDay(grade, dMove, cMove.subjectCode) > 1) continue;

                unbookSlots(grade, dMove, [sMove]);
                const pjMoveOk = !wouldViolatePJRules(grade, e.day, e.slot, cMove.subjectCode);
                const layoutMoveOk = !wouldViolateSameDaySubjectRules(
                  grade,
                  e.day,
                  [e.slot],
                  cMove.subjectCode,
                  !strictLayout,
                  true,
                  true
                );
                if (
                  pjMoveOk &&
                  layoutMoveOk &&
                  canPlaceAt(grade, e.day, [e.slot], cMove, streakLimit, dailyLoadCap)
                ) {
                  bookSlots(grade, e.day, [e.slot], cMove);
                  if (tryAttemptUnblockAtSlot(dMove, sMove, strictLayout, streakLimit, dailyLoadCap)) {
                    return true;
                  }
                  unbookSlots(grade, e.day, [e.slot]);
                }
                bookSlots(grade, dMove, [sMove], cMove);
              }
            }
          }
        }
      }
    }
    return false;
  };

  // EXECUTE STEP 0: School-wide T.1–T.6 PM/PAI Parallel Synchronized Blocks (2p -> 1p, 0 clashes, no cross-recess)
  // Resolve EVERY PM/PAI block right here in Step 0 before Step 1 begins!
  const deferredFromSteps1To3: SchedBlock[] = [];
  const deferredStep0PmPai: SchedBlock[] = [];
  for (const b of step0PmPaiBlocks) {
    placeBlockWithElasticSplit(b, deferredStep0PmPai);
  }
  for (const s of deferredStep0PmPai) {
    if (!placeSingleWithZeroSlotGuarantee(s, undefined, 8.0) && !tryCrossGradeUnblock(s, 8.0)) {
      if (!placeSingleWithZeroSlotGuarantee(s, undefined, 99) && !tryCrossGradeUnblock(s, 99)) {
        // Should never happen in Step 0, but keep safe fallback
        deferredFromSteps1To3.push(s);
      }
    }
  }

  // EXECUTE STEP 1: Regular Teachers' Core Multi-Period Subjects (Most Weekly Periods First, 3p -> 2p)
  for (const b of step1RegularCoreBlocks) {
    placeBlockWithElasticSplit(b, deferredFromSteps1To3);
  }

  // EXECUTE STEP 2: Vice Principals' Core Subjects
  for (const b of step2VPBlocks) {
    placeBlockWithElasticSplit(b, deferredFromSteps1To3);
  }

  // EXECUTE STEP 3: Remaining 2-Period Subjects (SEJ, RBT, PSV) & Principal (GB) Subjects
  for (const b of step3TwoPeriodAndPrincipalBlocks) {
    placeBlockWithElasticSplit(b, deferredFromSteps1To3);
  }

  // EXECUTE STEP 4: All 1-Period Single Subjects & Gap Filling (PJ, PK, MZ, and remaining 1p singles)
  const allStep4Singles = [...step4SingleBlocks, ...deferredFromSteps1To3];
  const pjBlocks = allStep4Singles.filter((b) => b.subjectCode === 'PJ');
  const pkBlocks = allStep4Singles.filter((b) => b.subjectCode === 'PK');
  // Prioritize split singles (fromSplit) first so they claim days without that subject before standalone singles fill slots!
  const otherSingles = allStep4Singles
    .filter((b) => b.subjectCode !== 'PJ' && b.subjectCode !== 'PK')
    .sort((a, b) => {
      const aSplit = a.fromSplit ? 1 : 0;
      const bSplit = b.fromSplit ? 1 : 0;
      if (bSplit !== aSplit) return bSplit - aSplit;
      return b.teacherWeeklyLoad - a.teacherWeeklyLoad;
    });

  const pjDaysByGrade: Record<number, DayOfWeek[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

  // Helper to place PJ into W1 or W2 (displaces W1/W2 occupant to an open slot OR swaps with W3..W11 OR shifts W1-W2 -> W2-W3)
  const tryPlacePJInSlot = (
    pj: SchedBlock,
    targetSlotId: 'W1' | 'W2',
    forcedDay?: DayOfWeek
  ): DayOfWeek | null => {
    const cell = buildCellFromBlock(pj);
    const grade = pj.grade;
    const days = forcedDay ? [forcedDay] : shuffleWithPrng([...DAYS_OF_WEEK], rand);

    for (const streakLimit of [4, 5, 99]) {
      // 1. Direct empty W1/W2 placement
      for (const day of days) {
        if (pjDaysByGrade[grade].includes(day)) continue;
        if (grade >= 2 && isPJConsecutiveDayViolated(grade, pjDaysByGrade[grade], day)) continue;
        const slot = getRegSlots(grade, day).find((s) => s.slotId === targetSlotId);
        if (slot && canPlaceAt(grade, day, [slot], cell, streakLimit, 8.0)) {
          bookSlots(grade, day, [slot], cell);
          return day;
        }
      }

      // 2. Displace movable W1/W2 occupant block into an open window OR swap with W3..W11 OR shift W1-W2 -> W2-W3
      for (const day of days) {
        if (pjDaysByGrade[grade].includes(day)) continue;
        if (grade >= 2 && isPJConsecutiveDayViolated(grade, pjDaysByGrade[grade], day)) continue;
        const reg = getRegSlots(grade, day);
        const slot = reg.find((s) => s.slotId === targetSlotId);
        if (!slot) continue;
        const occ = grid[grade]?.[day]?.[slot.slotId];
        if (!occ || occ.isLocked || occ.subjectCode === 'PN' || occ.subjectCode === 'PJ') continue;

        const preHalf = reg.filter((s) => s.endMinutes <= 585);
        const occSlots = preHalf.filter(
          (s) => grid[grade]?.[day]?.[s.slotId]?.subjectCode === occ.subjectCode
        );
        if (occSlots.length === 0) continue;

        const len = occSlots.length;
        unbookSlots(grade, day, occSlots);
        if (canPlaceAt(grade, day, [slot], cell, streakLimit, 8.0)) {
          bookSlots(grade, day, [slot], cell);
          const vacatedLeft = occSlots.filter((s) => s.slotId !== slot.slotId);
          let relocated = false;

          // Try relocating occ (len=1) to any empty window in `grade`
          if (vacatedLeft.length === 0) {
            for (const d2 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
              if (relocated || d2 === day) continue;
              const reg2 = getRegSlots(grade, d2);
              for (const half2 of [reg2.filter((s) => s.endMinutes <= 585), reg2.filter((s) => s.startMinutes >= 615)]) {
                for (let k = 0; k + len <= half2.length; k++) {
                  const win = half2.slice(k, k + len);
                  if (
                    !wouldViolateSameDaySubjectRules(grade, d2, win, occ.subjectCode, false, true, true) &&
                    canPlaceAt(grade, d2, win, occ, streakLimit, 8.0)
                  ) {
                    bookSlots(grade, d2, win, occ);
                    relocated = true;
                    break;
                  }
                }
                if (relocated) break;
              }
            }
          }

          // If occ was length 1 and couldn't move to empty slot, swap occ with another non-PJ 1-period cell on W3..W11
          if (!relocated && len === 1) {
            for (const d2 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
              if (relocated) break;
              for (const s2 of getRegSlots(grade, d2)) {
                if (s2.slotId === 'W1' || s2.slotId === 'W2') continue;
                const c2 = grid[grade]?.[d2]?.[s2.slotId];
                if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ') continue;
                unbookSlots(grade, d2, [s2]);
                if (
                  !wouldViolateSameDaySubjectRules(grade, d2, [s2], occ.subjectCode, false, true, true) &&
                  canPlaceAt(grade, d2, [s2], occ, streakLimit, 8.0)
                ) {
                  for (const dEmpty of DAYS_OF_WEEK) {
                    if (relocated) break;
                    for (const sEmpty of getRegSlots(grade, dEmpty)) {
                      if (dEmpty === d2 && sEmpty.slotId === s2.slotId) continue;
                      if (grid[grade]?.[dEmpty]?.[sEmpty.slotId] !== null) continue;
                      if (
                        !wouldViolateSameDaySubjectRules(grade, dEmpty, [sEmpty], c2.subjectCode, false, true, true) &&
                        canPlaceAt(grade, dEmpty, [sEmpty], c2, streakLimit, 8.0)
                      ) {
                        bookSlots(grade, dEmpty, [sEmpty], c2);
                        bookSlots(grade, d2, [s2], occ);
                        relocated = true;
                        break;
                      }
                    }
                  }
                }
                if (relocated) break;
                bookSlots(grade, d2, [s2], c2);
              }
            }
          }

          // If occ was length 2 (e.g., occupied W1-W2), try shifting occ to W2-W3 on the SAME day (moving any 1p W3 cell to an empty slot)
          if (!relocated && len === 2 && targetSlotId === 'W1') {
            const w2 = reg.find((s) => s.slotId === 'W2');
            const w3 = reg.find((s) => s.slotId === 'W3');
            if (w2 && w3) {
              const win23 = [w2, w3];
              const w3Cell = grid[grade]?.[day]?.['W3'];
              if (w3Cell === null) {
                if (
                  !wouldViolateSameDaySubjectRules(grade, day, win23, occ.subjectCode, false, true, true) &&
                  canPlaceAt(grade, day, win23, occ, streakLimit, 8.0)
                ) {
                  bookSlots(grade, day, win23, occ);
                  relocated = true;
                }
              } else if (
                w3Cell &&
                !w3Cell.isLocked &&
                w3Cell.subjectCode !== 'PN' &&
                w3Cell.subjectCode !== 'PJ'
              ) {
                const w3SameSlots = preHalf.filter(
                  (s) => grid[grade]?.[day]?.[s.slotId]?.subjectCode === w3Cell.subjectCode
                );
                if (w3SameSlots.length === 1) {
                  unbookSlots(grade, day, [w3]);
                  for (const dEmpty of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
                    if (relocated) break;
                    for (const sEmpty of getRegSlots(grade, dEmpty)) {
                      if (dEmpty === day && (sEmpty.slotId === 'W2' || sEmpty.slotId === 'W3' || sEmpty.slotId === 'W1'))
                        continue;
                      if (grid[grade]?.[dEmpty]?.[sEmpty.slotId] !== null) continue;
                      if (
                        !wouldViolateSameDaySubjectRules(grade, dEmpty, [sEmpty], w3Cell.subjectCode, false, true, true) &&
                        canPlaceAt(grade, dEmpty, [sEmpty], w3Cell, streakLimit, 8.0) &&
                        !wouldViolateSameDaySubjectRules(grade, day, win23, occ.subjectCode, false, true, true) &&
                        canPlaceAt(grade, day, win23, occ, streakLimit, 8.0)
                      ) {
                        bookSlots(grade, dEmpty, [sEmpty], w3Cell);
                        bookSlots(grade, day, win23, occ);
                        relocated = true;
                        break;
                      }
                    }
                  }
                  if (!relocated) {
                    bookSlots(grade, day, [w3], w3Cell);
                  }
                } else if (
                  grade >= 2 &&
                  w3SameSlots.length === 2 &&
                  w3SameSlots.every((s) => s.slotId === 'W3' || s.slotId === 'W4')
                ) {
                  // Cascade pre-recess shift: [W1,W2]+[W3,W4] -> [W2,W3]+[W4,W5] when W5 is null OR movable 1p!
                  const w4 = reg.find((s) => s.slotId === 'W4');
                  const w5 = reg.find((s) => s.slotId === 'W5');
                  if (w4 && w5) {
                    const win45 = [w4, w5];
                    const w5Cell = grid[grade]?.[day]?.['W5'];
                    if (w5Cell === null) {
                      unbookSlots(grade, day, w3SameSlots);
                      if (
                        !wouldViolateSameDaySubjectRules(grade, day, win45, w3Cell.subjectCode, false, true, true) &&
                        canPlaceAt(grade, day, win45, w3Cell, streakLimit, 8.0) &&
                        !wouldViolateSameDaySubjectRules(grade, day, win23, occ.subjectCode, false, true, true) &&
                        canPlaceAt(grade, day, win23, occ, streakLimit, 8.0)
                      ) {
                        bookSlots(grade, day, win45, w3Cell);
                        bookSlots(grade, day, win23, occ);
                        relocated = true;
                      } else {
                        bookSlots(grade, day, w3SameSlots, w3Cell);
                      }
                    } else if (
                      w5Cell &&
                      !w5Cell.isLocked &&
                      w5Cell.subjectCode !== 'PN' &&
                      w5Cell.subjectCode !== 'PJ' &&
                      preHalf.filter((s) => grid[grade]?.[day]?.[s.slotId]?.subjectCode === w5Cell.subjectCode).length === 1
                    ) {
                      unbookSlots(grade, day, [w5]);
                      unbookSlots(grade, day, w3SameSlots);
                      for (const dEmpty of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
                        if (relocated) break;
                        for (const sEmpty of getRegSlots(grade, dEmpty)) {
                          if (
                            dEmpty === day &&
                            (sEmpty.slotId === 'W1' ||
                              sEmpty.slotId === 'W2' ||
                              sEmpty.slotId === 'W3' ||
                              sEmpty.slotId === 'W4' ||
                              sEmpty.slotId === 'W5')
                          ) {
                            continue;
                          }
                          if (grid[grade]?.[dEmpty]?.[sEmpty.slotId] !== null) continue;
                          if (
                            !wouldViolateSameDaySubjectRules(grade, dEmpty, [sEmpty], w5Cell.subjectCode, false, true, true) &&
                            canPlaceAt(grade, dEmpty, [sEmpty], w5Cell, streakLimit, 8.0) &&
                            !wouldViolateSameDaySubjectRules(grade, day, win45, w3Cell.subjectCode, false, true, true) &&
                            canPlaceAt(grade, day, win45, w3Cell, streakLimit, 8.0) &&
                            !wouldViolateSameDaySubjectRules(grade, day, win23, occ.subjectCode, false, true, true) &&
                            canPlaceAt(grade, day, win23, occ, streakLimit, 8.0)
                          ) {
                            bookSlots(grade, dEmpty, [sEmpty], w5Cell);
                            bookSlots(grade, day, win45, w3Cell);
                            bookSlots(grade, day, win23, occ);
                            relocated = true;
                            break;
                          }
                        }
                      }
                      if (!relocated) {
                        bookSlots(grade, day, w3SameSlots, w3Cell);
                        bookSlots(grade, day, [w5], w5Cell);
                      }
                    }
                  }
                }
              }
            }
          }

          // If occ was length 2 on W2-W3 (e.g., SELASA W2 placement), shift occ to W3-W4 when W4 is empty or movable 1p
          if (!relocated && len === 2 && targetSlotId === 'W2' && occSlots.every((s) => s.slotId === 'W2' || s.slotId === 'W3')) {
            const w3 = reg.find((s) => s.slotId === 'W3');
            const w4 = reg.find((s) => s.slotId === 'W4');
            if (w3 && w4) {
              const win34 = [w3, w4];
              const w4Cell = grid[grade]?.[day]?.['W4'];
              if (w4Cell === null) {
                if (
                  !wouldViolateSameDaySubjectRules(grade, day, win34, occ.subjectCode, false, true, true) &&
                  canPlaceAt(grade, day, win34, occ, streakLimit, 8.0)
                ) {
                  bookSlots(grade, day, win34, occ);
                  relocated = true;
                }
              } else if (
                w4Cell &&
                !w4Cell.isLocked &&
                w4Cell.subjectCode !== 'PN' &&
                w4Cell.subjectCode !== 'PJ' &&
                preHalf.filter((s) => grid[grade]?.[day]?.[s.slotId]?.subjectCode === w4Cell.subjectCode).length === 1
              ) {
                unbookSlots(grade, day, [w4]);
                for (const dEmpty of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
                  if (relocated) break;
                  for (const sEmpty of getRegSlots(grade, dEmpty)) {
                    if (dEmpty === day && (sEmpty.slotId === 'W2' || sEmpty.slotId === 'W3' || sEmpty.slotId === 'W4'))
                      continue;
                    if (grid[grade]?.[dEmpty]?.[sEmpty.slotId] !== null) continue;
                    if (
                      !wouldViolateSameDaySubjectRules(grade, dEmpty, [sEmpty], w4Cell.subjectCode, false, true, true) &&
                      canPlaceAt(grade, dEmpty, [sEmpty], w4Cell, streakLimit, 8.0) &&
                      !wouldViolateSameDaySubjectRules(grade, day, win34, occ.subjectCode, false, true, true) &&
                      canPlaceAt(grade, day, win34, occ, streakLimit, 8.0)
                    ) {
                      bookSlots(grade, dEmpty, [sEmpty], w4Cell);
                      bookSlots(grade, day, win34, occ);
                      relocated = true;
                      break;
                    }
                  }
                }
                if (!relocated) bookSlots(grade, day, [w4], w4Cell);
              }
            }
          }

          // If occ was length 3 on W1-W2-W3 when placing PJ at W1, shift occ to W2-W3-W4 if W4 is empty or movable 1p
          if (
            !relocated &&
            len === 3 &&
            targetSlotId === 'W1' &&
            occSlots.every((s) => s.slotId === 'W1' || s.slotId === 'W2' || s.slotId === 'W3')
          ) {
            const w2 = reg.find((s) => s.slotId === 'W2');
            const w3 = reg.find((s) => s.slotId === 'W3');
            const w4 = reg.find((s) => s.slotId === 'W4');
            if (w2 && w3 && w4) {
              const win234 = [w2, w3, w4];
              const w4Cell = grid[grade]?.[day]?.['W4'];
              if (w4Cell === null) {
                if (
                  !wouldViolateSameDaySubjectRules(grade, day, win234, occ.subjectCode, false, true, true) &&
                  canPlaceAt(grade, day, win234, occ, streakLimit, 8.0)
                ) {
                  bookSlots(grade, day, win234, occ);
                  relocated = true;
                }
              } else if (
                w4Cell &&
                !w4Cell.isLocked &&
                w4Cell.subjectCode !== 'PN' &&
                w4Cell.subjectCode !== 'PJ' &&
                preHalf.filter((s) => grid[grade]?.[day]?.[s.slotId]?.subjectCode === w4Cell.subjectCode).length === 1
              ) {
                unbookSlots(grade, day, [w4]);
                for (const dEmpty of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
                  if (relocated) break;
                  for (const sEmpty of getRegSlots(grade, dEmpty)) {
                    if (
                      dEmpty === day &&
                      (sEmpty.slotId === 'W1' || sEmpty.slotId === 'W2' || sEmpty.slotId === 'W3' || sEmpty.slotId === 'W4')
                    ) {
                      continue;
                    }
                    if (grid[grade]?.[dEmpty]?.[sEmpty.slotId] !== null) continue;
                    if (
                      !wouldViolateSameDaySubjectRules(grade, dEmpty, [sEmpty], w4Cell.subjectCode, false, true, true) &&
                      canPlaceAt(grade, dEmpty, [sEmpty], w4Cell, streakLimit, 8.0) &&
                      !wouldViolateSameDaySubjectRules(grade, day, win234, occ.subjectCode, false, true, true) &&
                      canPlaceAt(grade, day, win234, occ, streakLimit, 8.0)
                    ) {
                      bookSlots(grade, dEmpty, [sEmpty], w4Cell);
                      bookSlots(grade, day, win234, occ);
                      relocated = true;
                      break;
                    }
                  }
                }
                if (!relocated) bookSlots(grade, day, [w4], w4Cell);
              }
            }
          }

          // Also if occ was length 2 on W1-W2 and W2 isn't needed right away, allow moving occ to an empty 2p window if an empty 2p window exists & vacated W2 stays empty for remaining singles
          if (!relocated && len === 2) {
            for (const d2 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
              if (relocated || d2 === day) continue;
              const reg2 = getRegSlots(grade, d2);
              for (const half2 of [reg2.filter((s) => s.endMinutes <= 585), reg2.filter((s) => s.startMinutes >= 615)]) {
                for (let k = 0; k + 2 <= half2.length; k++) {
                  const win = half2.slice(k, k + 2);
                  if (
                    !wouldViolateSameDaySubjectRules(grade, d2, win, occ.subjectCode, false, true, true) &&
                    canPlaceAt(grade, d2, win, occ, streakLimit, 8.0)
                  ) {
                    bookSlots(grade, d2, win, occ);
                    relocated = true;
                    break;
                  }
                }
                if (relocated) break;
              }
            }
          }

          if (relocated) return day;
          unbookSlots(grade, day, [slot]);
        }
        bookSlots(grade, day, occSlots, occ);
      }
    }
    return null;
  };

  const unplacedSingles: SchedBlock[] = [];

  // Place PJ in Step 4 per grade so multi-day PJ (e.g. Tahap 2: 2 days) tries non-consecutive pairs cleanly
  const pjByGradeMap = new Map<number, SchedBlock[]>();
  for (const pj of pjBlocks) {
    const arr = pjByGradeMap.get(pj.grade) || [];
    arr.push(pj);
    pjByGradeMap.set(pj.grade, arr);
  }
  const NON_CONSEC_PAIRS: Array<[DayOfWeek, DayOfWeek]> = [
    ['ISNIN', 'RABU'],
    ['ISNIN', 'KHAMIS'],
    ['ISNIN', 'JUMAAT'],
    ['SELASA', 'KHAMIS'],
    ['SELASA', 'JUMAAT'],
    ['RABU', 'JUMAAT'],
  ];

  for (const g of [...shuffleWithPrng([2, 3, 4, 5, 6], rand), 1]) {
    const gPjs = pjByGradeMap.get(g) || [];
    if (gPjs.length === 0) continue;
    if (g >= 2 && gPjs.length === 2) {
      let pairPlaced = false;
      for (const pair of shuffleWithPrng([...NON_CONSEC_PAIRS], rand)) {
        const [dA, dB] = pair;
        const pjA = gPjs[0];
        const pjB = gPjs[1];
        const placedA = tryPlacePJInSlot(pjA, 'W1', dA) || tryPlacePJInSlot(pjA, 'W2', dA);
        if (!placedA) continue;
        pjDaysByGrade[g].push(placedA);
        const placedB = tryPlacePJInSlot(pjB, 'W1', dB) || tryPlacePJInSlot(pjB, 'W2', dB);
        if (placedB) {
          pjDaysByGrade[g].push(placedB);
          pairPlaced = true;
          break;
        }
        // Backtrack pjA so another pair can succeed
        const slotA = getRegSlots(g, placedA).find(
          (s) => (grid[g]?.[placedA]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PJ'
        );
        if (slotA) unbookSlots(g, placedA, [slotA]);
        pjDaysByGrade[g] = [];
      }
      if (pairPlaced) continue;
    }
    for (const pj of shuffleWithPrng(gPjs, rand)) {
      const placedDay = tryPlacePJInSlot(pj, 'W1') || tryPlacePJInSlot(pj, 'W2');
      if (placedDay) {
        pjDaysByGrade[g].push(placedDay);
        continue;
      }
      const validPjDays = DAYS_OF_WEEK.filter(
        (d) =>
          !pjDaysByGrade[g].includes(d) &&
          !(g >= 2 && isPJConsecutiveDayViolated(g, pjDaysByGrade[g], d))
      );
      if (
        (validPjDays.length > 0 && tryCrossGradeUnblock(pj, 8.0, validPjDays, ['W1', 'W2'])) ||
        tryCrossGradeUnblock(pj, 8.0, undefined, ['W1', 'W2']) ||
        placeSingleWithZeroSlotGuarantee(pj, undefined, 8.0) ||
        tryCrossGradeUnblock(pj, 8.0)
      ) {
        pjDaysByGrade[g] = getScheduledPJDays(g);
      } else {
        unplacedSingles.push(pj);
      }
    }
  }

  // Place PK strictly on one of the grade's PJ days in Step 4 (relocating 1p/2p occupants off PJ days or cross-grade unblocking if needed)
  const placePKOnPJDay = (pk: SchedBlock, pjDays: DayOfWeek[]): boolean => {
    if (pjDays.length === 0) return false;
    const pkCell = buildCellFromBlock(pk);
    const grade = pk.grade;

    for (const bypassCap of [false, true]) {
      for (const sLim of [4, 5, 99]) {
        if (tryPlaceBlockIntact(pk, pjDays, false, sLim, bypassCap, true, 8.0)) return true;
      }
    }
    if (tryCrossGradeUnblock(pk, 8.0, pjDays)) return true;

    // Relocate a movable 1p occupant or 2p half-day block from a PJ day to any free slot/window so PK takes that PJ-day slot
    for (const sLim of [4, 5, 99]) {
      for (const dPj of shuffleWithPrng([...pjDays], rand)) {
        const regPj = getRegSlots(grade, dPj);
        for (const sPj of regPj) {
          const occ = grid[grade]?.[dPj]?.[sPj.slotId];
          if (!occ || occ.isLocked || occ.subjectCode === 'PN' || occ.subjectCode === 'PJ') continue;
          const sameHalf =
            sPj.endMinutes <= 585
              ? regPj.filter((s) => s.endMinutes <= 585)
              : regPj.filter((s) => s.startMinutes >= 615);
          const occSlots = sameHalf.filter((s) => grid[grade]?.[dPj]?.[s.slotId]?.subjectCode === occ.subjectCode);
          if (occSlots.length === 1) {
            unbookSlots(grade, dPj, [sPj]);
            if (
              !wouldViolateSameDaySubjectRules(grade, dPj, [sPj], pk.subjectCode, true, true, true) &&
              canPlaceAt(grade, dPj, [sPj], pkCell, sLim, 8.0)
            ) {
              bookSlots(grade, dPj, [sPj], pkCell);
              for (const dEmpty of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
                if (dEmpty === dPj) continue;
                for (const sEmpty of getRegSlots(grade, dEmpty)) {
                  if (grid[grade]?.[dEmpty]?.[sEmpty.slotId] !== null) continue;
                  if (
                    !wouldViolateSameDaySubjectRules(grade, dEmpty, [sEmpty], occ.subjectCode, false, true, true) &&
                    canPlaceAt(grade, dEmpty, [sEmpty], occ, sLim, 8.0)
                  ) {
                    bookSlots(grade, dEmpty, [sEmpty], occ);
                    return true;
                  }
                }
              }
              unbookSlots(grade, dPj, [sPj]);
            }
            bookSlots(grade, dPj, [sPj], occ);
          } else if (occSlots.length === 2) {
            unbookSlots(grade, dPj, occSlots);
            const pkCanSitDirectly =
              !wouldViolateSameDaySubjectRules(grade, dPj, [sPj], pk.subjectCode, true, true, true) &&
              canPlaceAt(grade, dPj, [sPj], pkCell, sLim, 8.0);
            if (pkCanSitDirectly) {
              for (const dOther of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
                if (dOther === dPj) continue;
                const regOther = getRegSlots(grade, dOther);
                for (const halfOther of [
                  regOther.filter((s) => s.endMinutes <= 585),
                  regOther.filter((s) => s.startMinutes >= 615),
                ]) {
                  for (let k = 0; k + 2 <= halfOther.length; k++) {
                    const win2 = halfOther.slice(k, k + 2);
                    if (
                      !wouldViolateSameDaySubjectRules(grade, dOther, win2, occ.subjectCode, false, true, true) &&
                      canPlaceAt(grade, dOther, win2, occ, sLim, 8.0)
                    ) {
                      bookSlots(grade, dOther, win2, occ);
                      bookSlots(grade, dPj, [sPj], pkCell);
                      return true;
                    }
                  }
                }
              }
            }
            bookSlots(grade, dPj, occSlots, occ);
          }
        }
      }
    }

    return tryCrossGradeUnblock(pk, 99, pjDays);
  };

  for (const pk of shuffleWithPrng(pkBlocks, rand)) {
    const pjDays = pjDaysByGrade[pk.grade];
    if (placePKOnPJDay(pk, pjDays)) continue;
    if (
      !placeSingleWithZeroSlotGuarantee(pk, pjDays.length > 0 ? pjDays : undefined, 8.0) &&
      !tryCrossGradeUnblock(pk, 8.0)
    ) {
      unplacedSingles.push(pk);
    }
  }

  // Place split singles first, then MZ and all remaining 1-period singles (try Cross-Grade Unblock before deferring)
  for (const single of otherSingles) {
    if (!placeSingleWithZeroSlotGuarantee(single, undefined, 8.0) && !tryCrossGradeUnblock(single, 8.0)) {
      unplacedSingles.push(single);
    }
  }

  // Left-Shift Session Compaction: Ensure contiguous packing with 0 middle gaps & 0 cross-recess splits
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    DAYS_OF_WEEK.forEach((day) => {
      const reg = getRegSlots(grade, day);
      let moved = true;
      let iter = 0;
      while (moved && iter++ < 30) {
        moved = false;
        for (let i = 0; i < reg.length - 1; i++) {
          if (grid[grade]?.[day]?.[reg[i].slotId] !== null) continue;
          const nextCell = grid[grade]?.[day]?.[reg[i + 1].slotId];
          if (!nextCell || nextCell.isLocked || nextCell.subjectCode === 'PN') continue;
          if (nextCell.subjectCode === 'PJ' && reg[i].slotId !== 'W1' && reg[i].slotId !== 'W2') continue;
          // Shift the entire contiguous same-subject block starting at i+1 left by 1 slot
          const nextSc = (nextCell.subjectCode || '').toUpperCase();
          const groupSlots: SlotTimeInfo[] = [reg[i + 1]];
          let k = i + 2;
          while (
            k < reg.length &&
            grid[grade]?.[day]?.[reg[k].slotId] &&
            !grid[grade]?.[day]?.[reg[k].slotId]!.isLocked &&
            (grid[grade]?.[day]?.[reg[k].slotId]!.subjectCode || '').toUpperCase() === nextSc &&
            ((reg[k].endMinutes <= 585) === (reg[i].endMinutes <= 585))
          ) {
            groupSlots.push(reg[k]);
            k++;
          }
          const targetGroupSlots = reg.slice(i, i + groupSlots.length);
          const templateCell = { ...nextCell };
          unbookSlots(grade, day, groupSlots);
          if (
            !wouldViolateSameDaySubjectRules(grade, day, targetGroupSlots, nextCell.subjectCode, true, true, true) &&
            (canPlaceAt(grade, day, targetGroupSlots, templateCell, 4, 8.0) ||
              canPlaceAt(grade, day, targetGroupSlots, templateCell, 5, 8.0) ||
              canPlaceAt(grade, day, targetGroupSlots, templateCell, 99, 99))
          ) {
            bookSlots(grade, day, targetGroupSlots, templateCell);
            moved = true;
          } else {
            bookSlots(grade, day, groupSlots, templateCell);
          }
        }
      }
      for (let i = 0; i < reg.length - 1; i++) {
        if (grid[grade]?.[day]?.[reg[i].slotId] !== null) continue;
        if (!reg.slice(i + 1).some((s) => grid[grade]?.[day]?.[s.slotId] !== null)) break;
        for (const donorDay of DAYS_OF_WEEK) {
          if (donorDay === day) continue;
          const donorReg = getRegSlots(grade, donorDay);
          let lastOccIdx = -1;
          for (let k = donorReg.length - 1; k >= 0; k--) {
            if (grid[grade]?.[donorDay]?.[donorReg[k].slotId] !== null) {
              lastOccIdx = k;
              break;
            }
          }
          if (lastOccIdx <= 0) continue;
          const donorSlot = donorReg[lastOccIdx],
            donorCell = grid[grade]?.[donorDay]?.[donorSlot.slotId];
          if (
            !donorCell ||
            donorCell.isLocked ||
            donorCell.subjectCode === 'PN' ||
            donorCell.subjectCode === 'PJ' ||
            donorCell.subjectCode === 'PK'
          )
            continue;
          if (countSubjectPeriodsOnDay(grade, donorDay, donorCell.subjectCode) > 1) continue;
          if (wouldViolateSameDaySubjectRules(grade, day, [reg[i]], donorCell.subjectCode, false, true, true)) continue;
          unbookSlots(grade, donorDay, [donorSlot]);
          if (
            canPlaceAt(grade, day, [reg[i]], donorCell, 4, 8.0) ||
            canPlaceAt(grade, day, [reg[i]], donorCell, 5, 8.0) ||
            canPlaceAt(grade, day, [reg[i]], donorCell, 99, 99)
          ) {
            bookSlots(grade, day, [reg[i]], donorCell);
            break;
          } else {
            bookSlots(grade, donorDay, [donorSlot], donorCell);
          }
        }
      }
    });
  });

  // Guaranteed Fill (0 Slot Kosong Fallback):
  // Strictly avoids clashing slots (clashCount dominates by 1,000,000x), respects Rentas Rehat (500,000x for fromSplit), & daily<=8
  const forceFillEmptySlotEvenWithClash = (single: SchedBlock): boolean => {
    const cell = buildCellFromBlock(single);
    const grade = single.grade;
    const cellTeachers = getAllCellTeacherCodes(cell, normalizedPemCode);
    const cellWeights = getSlotTeacherWeightsForCell(cell, normalizedPemCode);
    let bestEmpty: { day: DayOfWeek; slot: SlotTimeInfo; cost: number } | null = null;

    for (const day of DAYS_OF_WEEK) {
      for (const s of getRegSlots(grade, day)) {
        if (grid[grade]?.[day]?.[s.slotId] !== null) continue;
        let clashCount = 0;
        for (const t of cellTeachers) {
          const ivs = ensureTeacherDay(t, day);
          if (isTeacherBusyInTimeRange(ivs, day, s.startMinutes, s.endMinutes, cell.subjectCode)) {
            clashCount++;
          }
        }
        const isCrossRecess = wouldCreateCrossRecessSplit(grade, day, [s], single.subjectCode);
        const sameSubCount = countSubjectPeriodsOnDay(grade, day, single.subjectCode);
        const crossPenalty = isCrossRecess
          ? single.fromSplit
            ? 500_000
            : 100_000
          : wouldViolateSameDaySubjectRules(grade, day, [s], single.subjectCode, false, true, true)
          ? 200
          : sameSubCount > 0
          ? 100
          : 0;
        const pjPenalty =
          single.subjectCode === 'PJ'
            ? wouldViolatePJRules(grade, day, s, 'PJ')
              ? 80_000
              : 0
            : s.slotId === 'W1' || s.slotId === 'W2'
            ? 5
            : 0;
        let dailyCapPenalty = 0;
        for (const { teacher, weight } of cellWeights) {
          if (getTeacherDayLoad(teacher, day) + weight > 8.0 + 1e-6) dailyCapPenalty += 10_000;
        }
        const streak = getSimulatedMaxHalfDayStreak(day, [s], cell);
        const streakPenalty = streak >= 6 ? 20_000 : streak === 5 ? 500 : 0;
        const cost = clashCount * 1_000_000 + crossPenalty + pjPenalty + dailyCapPenalty + streakPenalty;
        if (!bestEmpty || cost < bestEmpty.cost) {
          bestEmpty = { day, slot: s, cost };
        }
      }
    }

    if (bestEmpty) {
      bookSlots(grade, bestEmpty.day, [bestEmpty.slot], cell);
      return true;
    }
    return false;
  };

  const stillUnplaced: SchedBlock[] = [];
  for (const single of unplacedSingles) {
    if (
      !placeSingleWithZeroSlotGuarantee(single, undefined, 8.0) &&
      !tryCrossGradeUnblock(single, 8.0) &&
      !placeSingleWithZeroSlotGuarantee(single, undefined, 99) &&
      !forceFillEmptySlotEvenWithClash(single)
    ) {
      stillUnplaced.push(single);
    }
  }
  const unplacedLabels = stillUnplaced.map(
    (s) => `T.${s.grade} ${s.subjectCode} (${s.teacherCode})`
  );

  autoPairPKARInGrid(grid, academicYear, matrixData);
  return {
    grid,
    clashes: detectScheduleClashes(grid, academicYear, normalizedPemCode),
    unplaced: unplacedLabels,
    audit: auditScheduleWorkload(grid, [], academicYear, normalizedPemCode),
  };
}

export function validateTimetable(
  grid: ScheduleGrid,
  academicYear: string = '2027',
  guruPemulihanCode?: string
): TimetableValidationReport {
  const normalizedPemCode = sanitizePemulihanCode(guruPemulihanCode);
  const clashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
  const teacherCodes = new Set<string>();
  const emptyRegularSlots: Array<{ grade: number; day: DayOfWeek; slotId: string; label: string }> = [];
  const emptyRegularSlotKeys = new Set<string>();
  let maxConsecutivePreRecess = 0,
    maxConsecutivePostRecess = 0;
  let consecutive5OnlyCount = 0;
  let consecutive6PlusCount = 0;
  const consecutive5PlusViolations: string[] = [];

  for (let g = 1; g <= 6; g++) {
    let gradeNonPnCount = 0;
    for (const d of DAYS_OF_WEEK) {
      const regSlots = getGradeDaySlots(g, d, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(g === 1 && s.slotId === 'W5')
      );
    const countSubjectPeriodsOnDayFast = (g: number, d: DayOfWeek, subjectCode: string): number => {
      const target = (subjectCode || '').trim().toUpperCase();
      if (!target) return 0;
      let cnt = 0;
      for (const s of getRegIds(g, d)) {
        const sc = (grid[g]?.[d]?.[s.slotId]?.subjectCode || '').trim().toUpperCase();
        if (sc === target) cnt++;
      }
      return cnt;
    };
      regSlots.forEach((s) => {
        const c = grid[g]?.[d]?.[s.slotId];
        if (c && c.subjectCode && c.subjectCode.toUpperCase() !== 'PN') {
          gradeNonPnCount++;
        }
      });
    }

    for (const d of DAYS_OF_WEEK) {
      const regSlots = getGradeDaySlots(g, d, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(g === 1 && s.slotId === 'W5')
      );
      let lastOccupiedRegIdx = -1;
      regSlots.forEach((s, idx) => {
        const c = grid[g]?.[d]?.[s.slotId];
        if (c && c.teacherCode) {
          lastOccupiedRegIdx = idx;
          getAllCellTeacherCodes(c, normalizedPemCode).forEach((t) => teacherCodes.add(t));
        }
      });
      regSlots.forEach((s, idx) => {
        const c = grid[g]?.[d]?.[s.slotId];
        // Once a grade has scheduled lessons, ANY empty regular slot (middle or trailing) is a Slot Kosong!
        if (!c && (gradeNonPnCount > 0 || idx < lastOccupiedRegIdx || s.endMinutes <= 585)) {
          emptyRegularSlots.push({
            grade: g,
            day: d,
            slotId: s.slotId,
            label: `Tahun ${g} · ${d} · ${s.slotId} (${s.startTime}-${s.endTime})`,
          });
          emptyRegularSlotKeys.add(`${g}_${d}_${s.slotId}`);
        }
      });
    }
  }

  for (const day of DAYS_OF_WEEK) {
    const teacherMap = new Map<
      string,
      Array<{ day: DayOfWeek; startMinutes: number; endMinutes: number; subjectCode: string }>
    >();
    const teacherSlotSeen = new Map<string, Set<string>>();
    for (let g = 1; g <= 6; g++) {
      for (const s of getGradeDaySlots(g, day, academicYear).filter(
        (sl) => !sl.isRecess && sl.slotId !== 'PKAR' && sl.slotId !== 'MEMBACA' && sl.slotId !== 'TASMIK'
      )) {
        const c = grid[g]?.[day]?.[s.slotId];
        const sc = (c?.subjectCode || '').toUpperCase();
        if (!c || !sc || EXCLUDED_STREAK_SUBJECTS.has(sc) || sc.startsWith('PKAR')) continue;
        getAllCellTeacherCodes(c, normalizedPemCode).forEach((t) => {
          const seen = teacherSlotSeen.get(t) || new Set<string>();
          const slotKey = `${day}_${s.startMinutes}_${s.endMinutes}`;
          if (seen.has(slotKey)) return;
          seen.add(slotKey);
          teacherSlotSeen.set(t, seen);

          const list = teacherMap.get(t) || [];
          list.push({ day, startMinutes: s.startMinutes, endMinutes: s.endMinutes, subjectCode: sc });
          teacherMap.set(t, list);
        });
      }
    }
    for (const [teacher, ivs] of teacherMap.entries()) {
      const preStreak = getMaxConsecutiveTeachingStreakInHalfDay(ivs.filter((iv) => iv.endMinutes <= 585));
      const postStreak = getMaxConsecutiveTeachingStreakInHalfDay(ivs.filter((iv) => iv.startMinutes >= 615));
      if (preStreak > maxConsecutivePreRecess) maxConsecutivePreRecess = preStreak;
      if (postStreak > maxConsecutivePostRecess) maxConsecutivePostRecess = postStreak;
      if (preStreak >= 6) {
        consecutive6PlusCount++;
        consecutive5PlusViolations.push(`Guru ${teacher} (${day} Sebelum Rehat): ${preStreak} waktu berturut-turut (Melebihi 5)`);
      } else if (preStreak === 5) {
        consecutive5OnlyCount++;
        consecutive5PlusViolations.push(`Guru ${teacher} (${day} Sebelum Rehat): 5 waktu berturut-turut`);
      }
      if (postStreak >= 6) {
        consecutive6PlusCount++;
        consecutive5PlusViolations.push(`Guru ${teacher} (${day} Selepas Rehat): ${postStreak} waktu berturut-turut (Melebihi 5)`);
      } else if (postStreak === 5) {
        consecutive5OnlyCount++;
        consecutive5PlusViolations.push(`Guru ${teacher} (${day} Selepas Rehat): 5 waktu berturut-turut`);
      }
    }
  }

  const audit = auditScheduleWorkload(grid, Array.from(teacherCodes), academicYear, normalizedPemCode);
  const clashCount = clashes.length;
  consecutive5OnlyCount = Math.max(audit.consecutive5OnlyViolations, consecutive5OnlyCount);
  consecutive6PlusCount = Math.max(audit.consecutive6PlusViolations, consecutive6PlusCount);
  const consecutive5PlusCount = consecutive5OnlyCount + consecutive6PlusCount;
  const crossRecessCount = audit.crossRecessViolations;
  const isValid = clashCount === 0 && emptyRegularSlots.length === 0 && consecutive6PlusCount === 0;
  const summaryText = isValid
    ? consecutive5OnlyCount === 0
      ? `✅ 0 Pertindihan Guru | ✅ 0 Slot Kosong | ✅ Maksimum ≤4 Waktu Berturut-turut (Sebelum: ${maxConsecutivePreRecess}w / Selepas: ${maxConsecutivePostRecess}w)`
      : `✅ 0 Pertindihan Guru | ✅ 0 Slot Kosong | ℹ️ ${consecutive5OnlyCount} Sesi 5 Waktu Berturut (Had Maks ≤5 Dipatuhi)`
    : `⚠️ ${clashCount} Pertindihan Guru | ${emptyRegularSlots.length} Slot Kosong | ${
        consecutive6PlusCount > 0
          ? `${consecutive6PlusCount} Sesi ≥6 Waktu Berturut`
          : `${consecutive5OnlyCount} Sesi 5 Waktu Berturut`
      }`;

  return {
    isValid,
    clashCount,
    clashes,
    consecutive5PlusCount,
    consecutive5OnlyCount,
    consecutive6PlusCount,
    consecutive5PlusViolations,
    maxConsecutivePreRecess,
    maxConsecutivePostRecess,
    crossRecessCount,
    emptyRegularSlots,
    emptyRegularSlotKeys,
    summaryText,
  };
}

const countEmptyRegularSlotsFast = (grid: ScheduleGrid, academicYear: string): number => {
  let emptyCount = 0;
  for (let g = 1; g <= 6; g++) {
    let gradeNonPnCount = 0;
    for (const d of DAYS_OF_WEEK) {
      const regSlots = getGradeDaySlots(g, d, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(g === 1 && s.slotId === 'W5')
      );
      for (const s of regSlots) {
        const c = grid[g]?.[d]?.[s.slotId];
        if (c && c.subjectCode && c.subjectCode.toUpperCase() !== 'PN') {
          gradeNonPnCount++;
        }
      }
    }
    if (gradeNonPnCount === 0) continue;
    for (const d of DAYS_OF_WEEK) {
      const regSlots = getGradeDaySlots(g, d, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(g === 1 && s.slotId === 'W5')
      );
      for (const s of regSlots) {
        if (!grid[g]?.[d]?.[s.slotId]) emptyCount++;
      }
    }
  }
  return emptyCount;
};

const getSameDaySubjectViolationsFast = (
  grid: ScheduleGrid,
  academicYear: string
): Array<{
  grade: number;
  day: DayOfWeek;
  subjectCode: string;
  kind: 'CROSS_RECESS' | 'NON_CONTIG' | 'DAILY_CAP';
  slots: SlotTimeInfo[];
  preSlots: SlotTimeInfo[];
  postSlots: SlotTimeInfo[];
}> => {
  const issues: Array<{
    grade: number;
    day: DayOfWeek;
    subjectCode: string;
    kind: 'CROSS_RECESS' | 'NON_CONTIG' | 'DAILY_CAP';
    slots: SlotTimeInfo[];
    preSlots: SlotTimeInfo[];
    postSlots: SlotTimeInfo[];
  }> = [];
  for (let grade = 1; grade <= 6; grade++) {
    for (const day of DAYS_OF_WEEK) {
      const reg = getGradeDaySlots(grade, day, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(grade === 1 && s.slotId === 'W5')
      );
      const subMap = new Map<string, Array<{ slot: SlotTimeInfo; regIdx: number }>>();
      reg.forEach((s, regIdx) => {
        const c = grid[grade]?.[day]?.[s.slotId];
        if (!c || !c.subjectCode) return;
        const sc = c.subjectCode.trim().toUpperCase();
        if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return;
        const arr = subMap.get(sc) || [];
        arr.push({ slot: s, regIdx });
        subMap.set(sc, arr);
      });
      subMap.forEach((entries, sc) => {
        const slots = entries.map((e) => e.slot);
        const preSlots = slots.filter((s) => s.endMinutes <= 585);
        const postSlots = slots.filter((s) => s.startMinutes >= 615);
        if (slots.length >= 2 && preSlots.length > 0 && postSlots.length > 0) {
          issues.push({ grade, day, subjectCode: sc, kind: 'CROSS_RECESS', slots, preSlots, postSlots });
        } else if (slots.length >= 2) {
          const isContig = entries.every((e, k) => k === 0 || e.regIdx - entries[k - 1].regIdx === 1);
          if (!isContig) {
            issues.push({ grade, day, subjectCode: sc, kind: 'NON_CONTIG', slots, preSlots, postSlots });
          }
        }
        if (slots.length > getMaxDailyPeriodsForSubject(sc)) {
          issues.push({ grade, day, subjectCode: sc, kind: 'DAILY_CAP', slots, preSlots, postSlots });
        }
      });
    }
  }
  return issues;
};

const isGradeDaySubjectLayoutClean = (
  grid: ScheduleGrid,
  grade: number,
  day: DayOfWeek,
  academicYear: string
): boolean => {
  const reg = getGradeDaySlots(grade, day, academicYear).filter(
    (s) =>
      !s.isRecess &&
      !s.isSpecialLocked &&
      s.slotId !== 'PKAR' &&
      s.slotId !== 'MEMBACA' &&
      s.slotId !== 'TASMIK' &&
      !(grade === 1 && s.slotId === 'W5')
  );
  const subMap = new Map<string, Array<{ slot: SlotTimeInfo; regIdx: number }>>();
  reg.forEach((s, regIdx) => {
    const c = grid[grade]?.[day]?.[s.slotId];
    if (!c || !c.subjectCode) return;
    const sc = c.subjectCode.trim().toUpperCase();
    if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return;
    const arr = subMap.get(sc) || [];
    arr.push({ slot: s, regIdx });
    subMap.set(sc, arr);
  });
  for (const [sc, entries] of subMap.entries()) {
    if (entries.length > getMaxDailyPeriodsForSubject(sc)) return false;
    if (entries.length >= 2) {
      const hasPre = entries.some((e) => e.slot.endMinutes <= 585);
      const hasPost = entries.some((e) => e.slot.startMinutes >= 615);
      if (hasPre && hasPost) return false;
      const isContig = entries.every((e, k) => k === 0 || e.regIdx - entries[k - 1].regIdx === 1);
      if (!isContig) return false;
    }
  }
  return true;
};

export function repairScheduleViolations(
  inputGrid: ScheduleGrid,
  academicYear: string = '2027',
  guruPemulihanCode?: string
): { grid: ScheduleGrid; fixedCount: number; remainingViolations: string[]; validation: TimetableValidationReport } {
  let grid: ScheduleGrid = JSON.parse(JSON.stringify(inputGrid));
  const normalizedPemCode = sanitizePemulihanCode(guruPemulihanCode);
  let fixedCount = 0;
  const repairStart = Date.now();
  const REPAIR_TIME_BUDGET_MS = 600;

  const isPjPlacementInvalid = (
    g: GridCheckArg,
    grade: number,
    day: DayOfWeek,
    slotId: string,
    cell: TimetableCell | null | undefined
  ): boolean => {
    if (!cell || (cell.subjectCode || '').toUpperCase() !== 'PJ') return false;
    if (slotId !== 'W1' && slotId !== 'W2') return true;
    if (grade >= 2) {
      const pjDays: string[] = [];
      for (const d of DAYS_OF_WEEK) {
        if (d === day) continue;
        const slots = getGradeDaySlots(grade, d, academicYear);
        if (slots.some((s) => (g[grade]?.[d]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PJ')) {
          pjDays.push(d);
        }
      }
      if (isPJConsecutiveDayViolated(grade, pjDays, day)) return true;
    }
    return false;
  };
  type GridCheckArg = ScheduleGrid;

  const getGradePJDays = (g: ScheduleGrid, grade: number): DayOfWeek[] => {
    const pjDays: DayOfWeek[] = [];
    for (const d of DAYS_OF_WEEK) {
      const slots = getGradeDaySlots(grade, d, academicYear);
      if (slots.some((s) => (g[grade]?.[d]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PJ')) {
        pjDays.push(d);
      }
    }
    return pjDays;
  };

  const getGradePKDays = (g: ScheduleGrid, grade: number): DayOfWeek[] => {
    const pkDays: DayOfWeek[] = [];
    for (const d of DAYS_OF_WEEK) {
      const slots = getGradeDaySlots(grade, d, academicYear);
      if (slots.some((s) => (g[grade]?.[d]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PK')) {
        pkDays.push(d);
      }
    }
    return pkDays;
  };

  const isSwapSafeForPJ = (
    g: ScheduleGrid,
    grade: number,
    d1: DayOfWeek,
    slotId1: string,
    cellAtD1: TimetableCell | null | undefined,
    d2: DayOfWeek,
    slotId2: string,
    cellAtD2: TimetableCell | null | undefined
  ): boolean => {
    const actualAtD1 = g[grade]?.[d1]?.[slotId1] ?? cellAtD1;
    const actualAtD2 = g[grade]?.[d2]?.[slotId2] ?? cellAtD2;
    if (isPjPlacementInvalid(g, grade, d1, slotId1, actualAtD1) || isPjPlacementInvalid(g, grade, d2, slotId2, actualAtD2)) {
      return false;
    }
    const sc1 = (actualAtD1?.subjectCode || '').toUpperCase();
    const sc2 = (actualAtD2?.subjectCode || '').toUpperCase();
    if (sc1 === 'PK' || sc2 === 'PK' || sc1 === 'PJ' || sc2 === 'PJ') {
      const pjDays = getGradePJDays(g, grade);
      const pkDays = getGradePKDays(g, grade);
      if (pkDays.some((d) => !pjDays.includes(d))) return false;
    }
    return true;
  };

  // Phase 1: Targeted Clash-First Elimination (strictly forbids increasing empty regular slots or breaking PJ rules)
  for (let pass = 0; pass < 60; pass++) {
    if (Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
    const clashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
    if (clashes.length === 0) break;
    const beforeEmptyCount = countEmptyRegularSlotsFast(grid, academicYear);
    let resolvedOne = false;

    for (const clash of clashes) {
      if (resolvedOne || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
      const candidates: Array<{ grade: number; day: DayOfWeek; slotId: string }> = [
        { grade: clash.gradeA, day: clash.day, slotId: clash.slotA },
        { grade: clash.gradeB, day: clash.day, slotId: clash.slotB },
      ];
      for (const target of candidates) {
        if (resolvedOne || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
        const { grade, day: d1 } = target;
        const slotId1 = target.slotId;
        const c1 = grid[grade]?.[d1]?.[slotId1];
        if (!c1 || c1.isLocked || c1.subjectCode === 'PN') continue;

        for (const d2 of DAYS_OF_WEEK) {
          if (resolvedOne) break;
          const slots2 = getGradeDaySlots(grade, d2, academicYear).filter(
            (s) =>
              !s.isRecess &&
              !s.isSpecialLocked &&
              s.slotId !== 'PKAR' &&
              s.slotId !== 'MEMBACA' &&
              s.slotId !== 'TASMIK' &&
              !(grade === 1 && s.slotId === 'W5')
          );
          for (const s2 of slots2) {
            if (d1 === d2 && slotId1 === s2.slotId) continue;
            if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
            const c2 = grid[grade]?.[d2]?.[s2.slotId] || null;
            if (c2 && (c2.isLocked || c2.subjectCode === 'PN')) continue;

            grid[grade][d1][slotId1] = c2;
            grid[grade][d2][s2.slotId] = c1;

            const layoutSafe =
              isSwapSafeForPJ(grid, grade, d1, slotId1, c2, d2, s2.slotId, c1) &&
              isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
              (d1 === d2 || isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear));
            const nextClashes = layoutSafe ? detectScheduleClashes(grid, academicYear, normalizedPemCode) : null;
            const afterEmptyCount = layoutSafe ? countEmptyRegularSlotsFast(grid, academicYear) : 999;
            if (layoutSafe && nextClashes && nextClashes.length < clashes.length && afterEmptyCount <= beforeEmptyCount) {
              fixedCount += clashes.length - nextClashes.length;
              resolvedOne = true;
              break;
            } else {
              grid[grade][d1][slotId1] = c1;
              grid[grade][d2][s2.slotId] = c2;
            }
          }
        }
      }
    }
    if (!resolvedOne) break;
  }

  // Phase 1B: Empty Regular Slot Compaction (close middle gaps without adding clashes, empty slots, or subject splits)
  for (let pass = 0; pass < 20; pass++) {
    if (Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
    const beforeEmptyCount = countEmptyRegularSlotsFast(grid, academicYear);
    if (beforeEmptyCount === 0) break;
    const beforeClashCount = detectScheduleClashes(grid, academicYear, normalizedPemCode).length;
    let moved = false;

    for (let grade = 1; grade <= 6 && !moved; grade++) {
      for (const d of DAYS_OF_WEEK) {
        if (moved || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
        const reg = getGradeDaySlots(grade, d, academicYear).filter(
          (s) =>
            !s.isRecess &&
            !s.isSpecialLocked &&
            s.slotId !== 'PKAR' &&
            s.slotId !== 'MEMBACA' &&
            s.slotId !== 'TASMIK' &&
            !(grade === 1 && s.slotId === 'W5')
        );
        for (let i = 0; i < reg.length - 1 && !moved; i++) {
          if (grid[grade]?.[d]?.[reg[i].slotId] !== null) continue;
          for (let j = i + 1; j < reg.length; j++) {
            const cNext = grid[grade]?.[d]?.[reg[j].slotId];
            if (!cNext || cNext.isLocked || cNext.subjectCode === 'PN') continue;
            if (isPjPlacementInvalid(grid, grade, d, reg[i].slotId, cNext)) continue;
            grid[grade][d][reg[i].slotId] = cNext;
            grid[grade][d][reg[j].slotId] = null;
            const layoutSafe = isGradeDaySubjectLayoutClean(grid, grade, d, academicYear);
            const afterClashCount = layoutSafe
              ? detectScheduleClashes(grid, academicYear, normalizedPemCode).length
              : 999;
            const afterEmptyCount = layoutSafe ? countEmptyRegularSlotsFast(grid, academicYear) : 999;
            if (layoutSafe && afterClashCount <= beforeClashCount && afterEmptyCount <= beforeEmptyCount) {
              fixedCount++;
              moved = true;
              break;
            } else {
              grid[grade][d][reg[i].slotId] = null;
              grid[grade][d][reg[j].slotId] = cNext;
            }
          }
        }
      }
    }
    if (!moved) break;
  }

  // Phase 1C: Targeted Cross-Recess (Rentas Rehat), Non-Contiguous Block & Daily-Cap Elimination
  for (let pass = 0; pass < 25; pass++) {
    if (Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
    const issues = getSameDaySubjectViolationsFast(grid, academicYear);
    if (issues.length === 0) break;
    const beforeClashCount = detectScheduleClashes(grid, academicYear, normalizedPemCode).length;
    const beforeEmptyCount = countEmptyRegularSlotsFast(grid, academicYear);
    let fixedIssue = false;

    for (const sp of issues) {
      if (fixedIssue || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
      const moveCandidates =
        sp.kind === 'CROSS_RECESS'
          ? sp.postSlots.length <= sp.preSlots.length
            ? [...sp.postSlots, ...sp.preSlots]
            : [...sp.preSlots, ...sp.postSlots]
          : sp.slots;

      for (const s1 of moveCandidates) {
        if (fixedIssue || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
        const c1 = grid[sp.grade]?.[sp.day]?.[s1.slotId];
        if (!c1 || c1.isLocked || c1.subjectCode === 'PN') continue;

        const targetDays: DayOfWeek[] = [
          ...DAYS_OF_WEEK.filter((d) => d !== sp.day),
          sp.day,
        ];
        for (const d2 of targetDays) {
          if (fixedIssue || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
          const slots2 = getGradeDaySlots(sp.grade, d2, academicYear).filter(
            (s) =>
              !s.isRecess &&
              !s.isSpecialLocked &&
              s.slotId !== 'PKAR' &&
              s.slotId !== 'MEMBACA' &&
              s.slotId !== 'TASMIK' &&
              !(sp.grade === 1 && s.slotId === 'W5')
          );
          for (const s2 of slots2) {
            if (d2 === sp.day && s2.slotId === s1.slotId) continue;
            if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
            const c2 = grid[sp.grade]?.[d2]?.[s2.slotId] || null;
            if (c2 && (c2.isLocked || c2.subjectCode === 'PN')) continue;

            grid[sp.grade][sp.day][s1.slotId] = c2;
            grid[sp.grade][d2][s2.slotId] = c1;

            const pjOk = isSwapSafeForPJ(grid, sp.grade, sp.day, s1.slotId, c2, d2, s2.slotId, c1);
            const d1Clean = pjOk && isGradeDaySubjectLayoutClean(grid, sp.grade, sp.day, academicYear);
            const d2Clean =
              pjOk && (d2 === sp.day || isGradeDaySubjectLayoutClean(grid, sp.grade, d2, academicYear));
            const nextIssuesCount = d1Clean && d2Clean ? getSameDaySubjectViolationsFast(grid, academicYear).length : 999;
            const nextClashes =
              nextIssuesCount < issues.length
                ? detectScheduleClashes(grid, academicYear, normalizedPemCode).length
                : 999;
            const nextEmpty =
              nextClashes <= beforeClashCount ? countEmptyRegularSlotsFast(grid, academicYear) : 999;

            if (nextIssuesCount < issues.length && nextClashes <= beforeClashCount && nextEmpty <= beforeEmptyCount) {
              fixedCount += issues.length - nextIssuesCount;
              fixedIssue = true;
              break;
            } else {
              grid[sp.grade][sp.day][s1.slotId] = c1;
              grid[sp.grade][d2][s2.slotId] = c2;
            }
          }
        }
      }

      // 2-hop cycle fallback in Phase 1C when direct 1-slot swap fails (e.g. every day has c2)
      if (!fixedIssue) {
        let ops1c = 0;
        for (const s1 of moveCandidates) {
          if (fixedIssue || ops1c > 600) break;
          const c1 = grid[sp.grade]?.[sp.day]?.[s1.slotId];
          if (!c1 || c1.isLocked || c1.subjectCode === 'PN' || c1.subjectCode === 'PJ' || c1.subjectCode === 'PK')
            continue;
          for (const d2 of DAYS_OF_WEEK) {
            if (fixedIssue || ops1c > 600) break;
            if (d2 === sp.day) continue;
            const slots2 = getGradeDaySlots(sp.grade, d2, academicYear).filter(
              (s) =>
                !s.isRecess &&
                !s.isSpecialLocked &&
                s.slotId !== 'PKAR' &&
                s.slotId !== 'MEMBACA' &&
                s.slotId !== 'TASMIK' &&
                !(sp.grade === 1 && s.slotId === 'W5')
            );
            for (const s2 of slots2) {
              if (fixedIssue || ops1c > 600) break;
              const c2 = grid[sp.grade]?.[d2]?.[s2.slotId];
              if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ' || c2.subjectCode === 'PK')
                continue;
              if (c2.subjectCode === c1.subjectCode) continue;
              for (const d3 of DAYS_OF_WEEK) {
                if (fixedIssue || ops1c > 600) break;
                const slots3 = getGradeDaySlots(sp.grade, d3, academicYear).filter(
                  (s) =>
                    !s.isRecess &&
                    !s.isSpecialLocked &&
                    s.slotId !== 'PKAR' &&
                    s.slotId !== 'MEMBACA' &&
                    s.slotId !== 'TASMIK' &&
                    !(sp.grade === 1 && s.slotId === 'W5')
                );
                for (const s3 of slots3) {
                  if (++ops1c > 600) break;
                  if ((d3 === sp.day && s3.slotId === s1.slotId) || (d3 === d2 && s3.slotId === s2.slotId)) continue;
                  const c3 = grid[sp.grade]?.[d3]?.[s3.slotId] || null;
                  if (c3 && (c3.isLocked || c3.subjectCode === 'PN' || c3.subjectCode === 'PJ' || c3.subjectCode === 'PK'))
                    continue;

                  grid[sp.grade][d2][s2.slotId] = c1;
                  grid[sp.grade][d3][s3.slotId] = c2;
                  grid[sp.grade][sp.day][s1.slotId] = c3;

                  const clean =
                    isGradeDaySubjectLayoutClean(grid, sp.grade, sp.day, academicYear) &&
                    isGradeDaySubjectLayoutClean(grid, sp.grade, d2, academicYear) &&
                    (d3 === sp.day || isGradeDaySubjectLayoutClean(grid, sp.grade, d3, academicYear));
                  const nextIssuesCount = clean ? getSameDaySubjectViolationsFast(grid, academicYear).length : 999;
                  const nextClashes =
                    nextIssuesCount < issues.length
                      ? detectScheduleClashes(grid, academicYear, normalizedPemCode).length
                      : 999;
                  const nextEmpty =
                    nextClashes <= beforeClashCount ? countEmptyRegularSlotsFast(grid, academicYear) : 999;

                  if (nextIssuesCount < issues.length && nextClashes <= beforeClashCount && nextEmpty <= beforeEmptyCount) {
                    fixedCount += issues.length - nextIssuesCount;
                    fixedIssue = true;
                    break;
                  }
                  grid[sp.grade][sp.day][s1.slotId] = c1;
                  grid[sp.grade][d2][s2.slotId] = c2;
                  grid[sp.grade][d3][s3.slotId] = c3;
                }
              }
            }
          }
        }
      }
    }
    if (!fixedIssue) break;
  }

  const getTeacherDailyStatsFast = (
    targetTeachers: string[]
  ): Record<string, { daysOver8: number; over8Excess: number; daysOver7: number }> => {
    const targetSet = new Set(targetTeachers.map((t) => t.toUpperCase()));
    const dayLoads: Record<string, Record<DayOfWeek, number>> = {};
    for (const t of targetSet) {
      dayLoads[t] = { ISNIN: 0, SELASA: 0, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
    }
    for (const d of DAYS_OF_WEEK) {
      const seenT = new Set<string>();
      for (let g = 1; g <= 6; g++) {
        for (const s of getGradeDaySlots(g, d, academicYear)) {
          if (s.isRecess || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK') continue;
          const c = grid[g]?.[d]?.[s.slotId];
          if (!c || !c.subjectCode) continue;
          const sc = c.subjectCode.toUpperCase();
          if (sc === 'PN') {
            for (const t of targetSet) {
              const k = `${t}_${s.startMinutes}_${s.endMinutes}`;
              if (!seenT.has(k)) {
                seenT.add(k);
                dayLoads[t][d] += 1;
              }
            }
            continue;
          }
          const isPkar = s.slotId === 'PKAR' || sc.startsWith('PKAR');
          if (isPkar && g !== 1) continue;
          const weight = isPkar ? 0.5 : 1.0;
          if (c.isKlinikHalf && c.klinikHalfEntries && c.klinikHalfEntries.length > 0) {
            for (const entry of c.klinikHalfEntries) {
              const t = entry.teacherCode?.trim().toUpperCase();
              if (!t || !targetSet.has(t)) continue;
              const k = `${t}_${s.startMinutes}_${s.endMinutes}_KLI`;
              if (!seenT.has(k)) {
                seenT.add(k);
                dayLoads[t][d] += 0.5;
              }
            }
            continue;
          }
          for (const t of getAllCellTeacherCodes(c, normalizedPemCode)) {
            if (!targetSet.has(t)) continue;
            if (isPkar) {
              const k = `${t}_PKAR`;
              if (!seenT.has(k)) {
                seenT.add(k);
                dayLoads[t][d] += weight;
              }
            } else {
              const k = `${t}_${s.startMinutes}_${s.endMinutes}`;
              if (!seenT.has(k)) {
                seenT.add(k);
                dayLoads[t][d] += weight;
              }
            }
          }
        }
      }
    }
    const out: Record<string, { daysOver8: number; over8Excess: number; daysOver7: number }> = {};
    for (const t of targetSet) {
      let daysOver8 = 0;
      let over8Excess = 0;
      let daysOver7 = 0;
      for (const d of DAYS_OF_WEEK) {
        const v = dayLoads[t][d];
        if (v > 8.0 + 1e-6) {
          daysOver8++;
          over8Excess += v - 8.0;
        }
        if (v > 7.0 + 1e-6) daysOver7++;
      }
      out[t] = { daysOver8, over8Excess, daysOver7 };
    }
    return out;
  };

  // Phase 1D: Fix any remaining PJ (W1/W2 or gap >= 1 day) or PK-not-same-day-as-PJ violations (0 clashes, 0 empty slots)
  {
    const beforeClashCount = detectScheduleClashes(grid, academicYear, normalizedPemCode).length;
    const beforeEmptyCount = countEmptyRegularSlotsFast(grid, academicYear);
    const getRegIds = (g: number, d: DayOfWeek) =>
      getGradeDaySlots(g, d, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(g === 1 && s.slotId === 'W5')
      );

    // 1D-A: Fix any PJ cell sitting in W3..W11 or violating >=1-day gap
    for (let pass = 0; pass < 10; pass++) {
      if (Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
      let fixedPj = false;
      for (let grade = 1; grade <= 6 && !fixedPj; grade++) {
        for (const d1 of DAYS_OF_WEEK) {
          if (fixedPj) break;
          const reg1 = getRegIds(grade, d1);
          for (let i1 = 0; i1 < reg1.length && !fixedPj; i1++) {
            const s1 = reg1[i1];
            const c1 = grid[grade]?.[d1]?.[s1.slotId];
            if (!c1 || (c1.subjectCode || '').toUpperCase() !== 'PJ') continue;
            if (!isPjPlacementInvalid(grid, grade, d1, s1.slotId, c1)) continue;

            // Move 1D-A1: Direct 1-slot swap into W1/W2 (or valid non-consecutive day)
            for (const d2 of [d1, ...DAYS_OF_WEEK.filter((d) => d !== d1)]) {
              if (fixedPj) break;
              for (const s2 of getRegIds(grade, d2)) {
                if (s2.slotId !== 'W1' && s2.slotId !== 'W2') continue;
                if (d1 === d2 && s1.slotId === s2.slotId) continue;
                if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
                const c2 = grid[grade]?.[d2]?.[s2.slotId] || null;
                if (c2 && (c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ')) continue;

                grid[grade][d1][s1.slotId] = c2;
                grid[grade][d2][s2.slotId] = c1;
                const ok =
                  isSwapSafeForPJ(grid, grade, d1, s1.slotId, c2, d2, s2.slotId, c1) &&
                  isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                  (d1 === d2 || isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear)) &&
                  detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                  countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount;
                if (ok) {
                  fixedCount++;
                  fixedPj = true;
                  break;
                } else {
                  grid[grade][d1][s1.slotId] = c1;
                  grid[grade][d2][s2.slotId] = c2;
                }
              }
            }
            if (fixedPj) break;

            // Move 1D-A2: Swap a 2p block touching W1/W2 on d2 (preferring d2===d1) with [PJ(s1), 1pNeighbor(s1b)] on d1
            const adjPairs: Array<{ s1b: SlotTimeInfo; c1b: TimetableCell }> = [];
            for (const nIdx of [i1 - 1, i1 + 1]) {
              if (nIdx < 0 || nIdx >= reg1.length) continue;
              const s1b = reg1[nIdx];
              if ((s1.endMinutes <= 585) !== (s1b.endMinutes <= 585)) continue;
              const c1b = grid[grade]?.[d1]?.[s1b.slotId];
              if (!c1b || c1b.isLocked || c1b.subjectCode === 'PN' || c1b.subjectCode === 'PJ' || c1b.subjectCode === 'PK')
                continue;
              if (countSubjectPeriodsOnDayFast(grade, d1, c1b.subjectCode) !== 1) continue;
              adjPairs.push({ s1b, c1b });
            }
            for (const { s1b, c1b } of adjPairs) {
              if (fixedPj) break;
              for (const d2 of [d1, ...DAYS_OF_WEEK.filter((d) => d !== d1)]) {
                if (fixedPj) break;
                const reg2 = getRegIds(grade, d2);
                const pre2 = reg2.filter((s) => s.endMinutes <= 585);
                for (let k2 = 0; k2 + 1 < pre2.length && !fixedPj; k2++) {
                  const a2 = pre2[k2];
                  const b2 = pre2[k2 + 1];
                  if (a2.slotId !== 'W1' && a2.slotId !== 'W2' && b2.slotId !== 'W1' && b2.slotId !== 'W2') continue;
                  const c2a = grid[grade]?.[d2]?.[a2.slotId];
                  const c2b = grid[grade]?.[d2]?.[b2.slotId];
                  if (!c2a || !c2b || c2a.isLocked || c2b.isLocked || c2a.subjectCode === 'PN' || c2b.subjectCode === 'PN')
                    continue;
                  if (c2a.subjectCode !== c2b.subjectCode) continue;
                  if (d2 === d1 && (a2.slotId === s1.slotId || b2.slotId === s1.slotId || a2.slotId === s1b.slotId || b2.slotId === s1b.slotId))
                    continue;

                  // Place PJ into whichever of (a2, b2) is W1 or W2 (not SELASA W1)
                  const placements: Array<{ pjTarget: SlotTimeInfo; otherTarget: SlotTimeInfo }> = [];
                  if ((a2.slotId === 'W1' && d2 !== 'SELASA') || a2.slotId === 'W2') {
                    placements.push({ pjTarget: a2, otherTarget: b2 });
                  }
                  if ((b2.slotId === 'W1' && d2 !== 'SELASA') || b2.slotId === 'W2') {
                    placements.push({ pjTarget: b2, otherTarget: a2 });
                  }
                  for (const { pjTarget, otherTarget } of placements) {
                    grid[grade][d2][pjTarget.slotId] = c1;
                    grid[grade][d2][otherTarget.slotId] = c1b;
                    grid[grade][d1][s1.slotId] = c2a;
                    grid[grade][d1][s1b.slotId] = c2b;

                    const ok =
                      !isPjPlacementInvalid(grid, grade, d2, pjTarget.slotId, c1) &&
                      (d2 === d1 || !getGradePKDays(grid, grade).some((dp) => !getGradePJDays(grid, grade).includes(dp))) &&
                      isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                      (d1 === d2 || isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear)) &&
                      detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                      countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount;
                    if (ok) {
                      fixedCount++;
                      fixedPj = true;
                      break;
                    }
                    grid[grade][d2][a2.slotId] = c2a;
                    grid[grade][d2][b2.slotId] = c2b;
                    grid[grade][d1][s1.slotId] = c1;
                    grid[grade][d1][s1b.slotId] = c1b;
                  }
                }
              }
            }
            if (fixedPj) break;

            // Move 1D-A3: Same-day pre-recess right-shift on d1 ([W1..W2/3]+[1p]->[W2..W3/4] or [W2..W3/4]+[1p]->[W3..W4/5]) moving 1p to s1
            if (s1.startMinutes >= 615 || s1.slotId === 'W4' || s1.slotId === 'W5') {
              const pre1 = reg1.filter((s) => s.endMinutes <= 585);
              const shiftConfigs: Array<{ targetPjId: 'W1' | 'W2'; blockIds: string[]; dispId: string }> = [
                { targetPjId: 'W1', blockIds: ['W1', 'W2'], dispId: 'W3' },
                { targetPjId: 'W2', blockIds: ['W2', 'W3'], dispId: 'W4' },
                { targetPjId: 'W1', blockIds: ['W1', 'W2', 'W3'], dispId: 'W4' },
              ];
              if (grade >= 2) {
                shiftConfigs.push(
                  { targetPjId: 'W2', blockIds: ['W2', 'W3', 'W4'], dispId: 'W5' }
                );
              }
              for (const cfg of shiftConfigs) {
                if (fixedPj) break;
                if (cfg.targetPjId === 'W1' && d1 === 'SELASA') continue;
                const bSlots = cfg.blockIds.map((id) => pre1.find((s) => s.slotId === id)).filter((x): x is SlotTimeInfo => Boolean(x));
                const dSlot = pre1.find((s) => s.slotId === cfg.dispId);
                if (bSlots.length !== cfg.blockIds.length || !dSlot || dSlot.slotId === s1.slotId) continue;
                const bCells = bSlots.map((bs) => grid[grade]?.[d1]?.[bs.slotId]);
                const dCell = grid[grade]?.[d1]?.[dSlot.slotId];
                if (
                  bCells.some((bc) => !bc || bc.isLocked || bc.subjectCode === 'PN' || bc.subjectCode !== bCells[0]?.subjectCode) ||
                  !dCell ||
                  dCell.isLocked ||
                  dCell.subjectCode === 'PN' ||
                  dCell.subjectCode === 'PJ' ||
                  dCell.subjectCode === bCells[0]?.subjectCode
                ) {
                  continue;
                }
                if (countSubjectPeriodsOnDayFast(grade, d1, dCell.subjectCode) !== 1) continue;
                const shiftedSlots = [...bSlots.slice(1), dSlot];
                grid[grade][d1][bSlots[0].slotId] = c1;
                shiftedSlots.forEach((ss, idx) => {
                  grid[grade][d1][ss.slotId] = bCells[idx]!;
                });
                grid[grade][d1][s1.slotId] = dCell;

                const ok =
                  !isPjPlacementInvalid(grid, grade, d1, bSlots[0].slotId, c1) &&
                  isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                  detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                  countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount;
                if (ok) {
                  fixedCount++;
                  fixedPj = true;
                  break;
                }
                bSlots.forEach((bs, idx) => {
                  grid[grade][d1][bs.slotId] = bCells[idx]!;
                });
                grid[grade][d1][dSlot.slotId] = dCell;
                grid[grade][d1][s1.slotId] = c1;
              }
            }

            // Move 1D-A4: Direct adjacent slide when PJ is right after a pre-recess 2p/3p block (e.g. [W1,W2]+PJ(W3) -> PJ(W1)+[W2,W3])
            if (!fixedPj && (s1.slotId === 'W3' || s1.slotId === 'W4' || s1.slotId === 'W5')) {
              const pre1 = reg1.filter((s) => s.endMinutes <= 585);
              const directSlides: Array<{ pjIdxId: string; blockIds: string[] }> = [
                { pjIdxId: 'W3', blockIds: ['W1', 'W2'] },
                { pjIdxId: 'W4', blockIds: ['W2', 'W3'] },
                { pjIdxId: 'W4', blockIds: ['W1', 'W2', 'W3'] },
              ];
              if (grade >= 2) {
                directSlides.push({ pjIdxId: 'W5', blockIds: ['W2', 'W3', 'W4'] });
              }
              for (const cfg of directSlides) {
                if (fixedPj) break;
                if (s1.slotId !== cfg.pjIdxId) continue;
                if (cfg.blockIds[0] === 'W1' && d1 === 'SELASA') continue;
                const bSlots = cfg.blockIds.map((id) => pre1.find((s) => s.slotId === id)).filter((x): x is SlotTimeInfo => Boolean(x));
                if (bSlots.length !== cfg.blockIds.length) continue;
                const bCells = bSlots.map((bs) => grid[grade]?.[d1]?.[bs.slotId]);
                if (bCells.some((bc) => !bc || bc.isLocked || bc.subjectCode === 'PN' || bc.subjectCode !== bCells[0]?.subjectCode)) {
                  continue;
                }
                const shiftedSlots = [...bSlots.slice(1), s1];
                grid[grade][d1][bSlots[0].slotId] = c1;
                shiftedSlots.forEach((ss, idx) => {
                  grid[grade][d1][ss.slotId] = bCells[idx]!;
                });

                const ok =
                  !isPjPlacementInvalid(grid, grade, d1, bSlots[0].slotId, c1) &&
                  isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                  detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                  countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount;
                if (ok) {
                  fixedCount++;
                  fixedPj = true;
                  break;
                }
                bSlots.forEach((bs, idx) => {
                  grid[grade][d1][bs.slotId] = bCells[idx]!;
                });
                grid[grade][d1][s1.slotId] = c1;
              }
            }

            // Move 1D-A5: Cross-day pre-recess cascade shift on another valid day d2 (e.g. [W1,W2]+[W3,W4]+W5(1p) -> PJ@W1, blocks right-shifted, 1p->(d1,s1))
            if (!fixedPj) {
              for (const d2 of DAYS_OF_WEEK) {
                if (fixedPj || d2 === d1) continue;
                const pre2 = getRegIds(grade, d2).filter((s) => s.endMinutes <= 585);
                const xConfigs: Array<{ targetPjId: 'W1' | 'W2'; blocks: string[][]; dispId: string }> = [
                  { targetPjId: 'W1', blocks: [['W1', 'W2']], dispId: 'W3' },
                  { targetPjId: 'W2', blocks: [['W2', 'W3']], dispId: 'W4' },
                  { targetPjId: 'W1', blocks: [['W1', 'W2', 'W3']], dispId: 'W4' },
                ];
                if (grade >= 2) {
                  xConfigs.push(
                    { targetPjId: 'W2', blocks: [['W2', 'W3', 'W4']], dispId: 'W5' },
                    { targetPjId: 'W1', blocks: [['W1', 'W2'], ['W3', 'W4']], dispId: 'W5' }
                  );
                }
                for (const cfg of xConfigs) {
                  if (fixedPj) break;
                  if (cfg.targetPjId === 'W1' && d2 === 'SELASA') continue;
                  const dispSlot = pre2.find((s) => s.slotId === cfg.dispId);
                  if (!dispSlot) continue;
                  const dispCell = grid[grade]?.[d2]?.[dispSlot.slotId];
                  if (
                    !dispCell ||
                    dispCell.isLocked ||
                    dispCell.subjectCode === 'PN' ||
                    dispCell.subjectCode === 'PJ' ||
                    dispCell.subjectCode === 'PK' ||
                    countSubjectPeriodsOnDayFast(grade, d2, dispCell.subjectCode) !== 1
                  ) {
                    continue;
                  }
                  const blockGroups = cfg.blocks.map((ids) =>
                    ids.map((id) => pre2.find((s) => s.slotId === id)).filter((x): x is SlotTimeInfo => Boolean(x))
                  );
                  if (blockGroups.some((grp, gi) => grp.length !== cfg.blocks[gi].length)) continue;
                  const groupCells = blockGroups.map((grp) => grp.map((s) => grid[grade]?.[d2]?.[s.slotId]));
                  let blocksValid = true;
                  for (let gi = 0; gi < groupCells.length; gi++) {
                    const gc = groupCells[gi];
                    const sc0 = gc[0]?.subjectCode;
                    if (
                      gc.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode !== sc0) ||
                      sc0 === dispCell.subjectCode
                    ) {
                      blocksValid = false;
                      break;
                    }
                    if (gc.length !== countSubjectPeriodsOnDayFast(grade, d2, sc0!)) {
                      blocksValid = false;
                      break;
                    }
                  }
                  if (!blocksValid) continue;

                  // Snapshot slots to restore easily if invalid
                  const pjTargetSlot = blockGroups[0][0];
                  const savedTargets = blockGroups.flat().map((s) => ({ s, c: grid[grade][d2][s.slotId] }));

                  grid[grade][d2][pjTargetSlot.slotId] = c1;
                  for (let gi = 0; gi < blockGroups.length; gi++) {
                    const grp = blockGroups[gi];
                    const nxtLead = gi + 1 < blockGroups.length ? blockGroups[gi + 1][0] : dispSlot;
                    const dstSlots = [...grp.slice(1), nxtLead];
                    dstSlots.forEach((ds, idx) => {
                      grid[grade][d2][ds.slotId] = groupCells[gi][idx]!;
                    });
                  }
                  grid[grade][d1][s1.slotId] = dispCell;

                  const affected = Array.from(
                    new Set([
                      ...getAllCellTeacherCodes(c1, normalizedPemCode),
                      ...getAllCellTeacherCodes(dispCell, normalizedPemCode),
                    ])
                  );
                  const ok =
                    !isPjPlacementInvalid(grid, grade, d2, pjTargetSlot.slotId, c1) &&
                    !getGradePKDays(grid, grade).some((dp) => !getGradePJDays(grid, grade).includes(dp)) &&
                    isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                    isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear) &&
                    detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                    countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount &&
                    Object.values(getTeacherDailyStatsFast(affected)).every((st) => st.daysOver8 === 0);

                  if (ok) {
                    fixedCount++;
                    fixedPj = true;
                    break;
                  }
                  savedTargets.forEach(({ s, c }) => {
                    grid[grade][d2][s.slotId] = c;
                  });
                  grid[grade][d2][dispSlot.slotId] = dispCell;
                  grid[grade][d1][s1.slotId] = c1;
                }
              }
            }

            // Move 1D-A6: 2-hop cycle [PJ@(d1,s1) -> (d2,W1/W2), c2@(d2,W1/W2) -> (d3,s3), c3@(d3,s3) -> (d1,s1)]
            if (!fixedPj) {
              let pjCycleOps = 0;
              for (const d2 of [d1, ...DAYS_OF_WEEK.filter((d) => d !== d1)]) {
                if (fixedPj || pjCycleOps > 800) break;
                for (const s2 of getRegIds(grade, d2)) {
                  if (fixedPj || pjCycleOps > 800) break;
                  if (s2.slotId !== 'W1' && s2.slotId !== 'W2') continue;
                  if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
                  if (d1 === d2 && s1.slotId === s2.slotId) continue;
                  const c2 = grid[grade]?.[d2]?.[s2.slotId];
                  if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ' || c2.subjectCode === 'PK')
                    continue;
                  if (countSubjectPeriodsOnDayFast(grade, d2, c2.subjectCode) !== 1) continue;

                  for (const d3 of DAYS_OF_WEEK) {
                    if (fixedPj || pjCycleOps > 800) break;
                    for (const s3 of getRegIds(grade, d3)) {
                      if (++pjCycleOps > 800) break;
                      if ((d3 === d1 && s3.slotId === s1.slotId) || (d3 === d2 && s3.slotId === s2.slotId)) continue;
                      const c3 = grid[grade]?.[d3]?.[s3.slotId];
                      if (!c3 || c3.isLocked || c3.subjectCode === 'PN' || c3.subjectCode === 'PJ' || c3.subjectCode === 'PK')
                        continue;

                      grid[grade][d2][s2.slotId] = c1;
                      grid[grade][d3][s3.slotId] = c2;
                      grid[grade][d1][s1.slotId] = c3;

                      const affected = Array.from(
                        new Set([
                          ...getAllCellTeacherCodes(c1, normalizedPemCode),
                          ...getAllCellTeacherCodes(c2, normalizedPemCode),
                          ...getAllCellTeacherCodes(c3, normalizedPemCode),
                        ])
                      );
                      const ok =
                        !isPjPlacementInvalid(grid, grade, d2, s2.slotId, c1) &&
                        !getGradePKDays(grid, grade).some((dp) => !getGradePJDays(grid, grade).includes(dp)) &&
                        isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                        (d2 === d1 || isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear)) &&
                        (d3 === d1 || d3 === d2 || isGradeDaySubjectLayoutClean(grid, grade, d3, academicYear)) &&
                        detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                        countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount &&
                        Object.values(getTeacherDailyStatsFast(affected)).every((st) => st.daysOver8 === 0);

                      if (ok) {
                        fixedCount++;
                        fixedPj = true;
                        break;
                      }
                      grid[grade][d1][s1.slotId] = c1;
                      grid[grade][d2][s2.slotId] = c2;
                      grid[grade][d3][s3.slotId] = c3;
                    }
                  }
                }
              }
            }

            // Move 1D-A7: Cross-grade liberation of a blocking cell holding PJ's teacher in (d2, W1/W2)
            if (!fixedPj) {
              const pjTeachers = getAllCellTeacherCodes(c1, normalizedPemCode);
              for (const d2 of [d1, ...DAYS_OF_WEEK.filter((d) => d !== d1)]) {
                if (fixedPj) break;
                for (const s2 of getRegIds(grade, d2)) {
                  if (fixedPj) break;
                  if (s2.slotId !== 'W1' && s2.slotId !== 'W2') continue;
                  if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
                  if (d1 === d2 && s1.slotId === s2.slotId) continue;
                  const c2 = grid[grade]?.[d2]?.[s2.slotId] || null;
                  if (c2 && (c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ' || c2.subjectCode === 'PK')) {
                    continue;
                  }

                  // Find any single cross-grade blocker at (d2, s2) sharing a PJ teacher
                  const blockers: Array<{ og: number; os: SlotTimeInfo; oc: TimetableCell }> = [];
                  for (let og = 1; og <= 6; og++) {
                    if (og === grade) continue;
                    for (const os of getRegIds(og, d2)) {
                      if (Math.max(os.startMinutes, s2.startMinutes) >= Math.min(os.endMinutes, s2.endMinutes))
                        continue;
                      const oc = grid[og]?.[d2]?.[os.slotId];
                      if (!oc || oc.subjectCode === 'PN') continue;
                      if (getAllCellTeacherCodes(oc, normalizedPemCode).some((t) => pjTeachers.includes(t))) {
                        blockers.push({ og, os, oc });
                      }
                    }
                  }
                  if (blockers.length !== 1) continue;
                  const blk = blockers[0];
                  if (blk.oc.isLocked) continue;

                  for (const dAlt of DAYS_OF_WEEK) {
                    if (fixedPj) break;
                    for (const sAlt of getRegIds(blk.og, dAlt)) {
                      if (dAlt === d2 && sAlt.slotId === blk.os.slotId) continue;
                      if (dAlt === 'SELASA' && sAlt.slotId === 'W1') continue;
                      if (blk.oc.subjectCode === 'PJ' && sAlt.slotId !== 'W1' && sAlt.slotId !== 'W2') continue;
                      const cAlt = grid[blk.og]?.[dAlt]?.[sAlt.slotId] || null;
                      if (cAlt && (cAlt.isLocked || cAlt.subjectCode === 'PN' || cAlt.subjectCode === 'PK')) continue;
                      if (cAlt && cAlt.subjectCode === 'PJ' && blk.os.slotId !== 'W1' && blk.os.slotId !== 'W2') continue;

                      grid[grade][d1][s1.slotId] = c2;
                      grid[grade][d2][s2.slotId] = c1;
                      grid[blk.og][d2][blk.os.slotId] = cAlt;
                      grid[blk.og][dAlt][sAlt.slotId] = blk.oc;

                      const ok =
                        !isPjPlacementInvalid(grid, grade, d2, s2.slotId, c1) &&
                        !(blk.oc.subjectCode === 'PJ' && isPjPlacementInvalid(grid, blk.og, dAlt, sAlt.slotId, blk.oc)) &&
                        !(cAlt && cAlt.subjectCode === 'PJ' && isPjPlacementInvalid(grid, blk.og, d2, blk.os.slotId, cAlt)) &&
                        !getGradePKDays(grid, grade).some((dp) => !getGradePJDays(grid, grade).includes(dp)) &&
                        !getGradePKDays(grid, blk.og).some((dp) => !getGradePJDays(grid, blk.og).includes(dp)) &&
                        isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                        (d2 === d1 || isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear)) &&
                        isGradeDaySubjectLayoutClean(grid, blk.og, d2, academicYear) &&
                        (dAlt === d2 || isGradeDaySubjectLayoutClean(grid, blk.og, dAlt, academicYear)) &&
                        detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                        countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount;

                      if (ok) {
                        fixedCount++;
                        fixedPj = true;
                        break;
                      }
                      grid[grade][d1][s1.slotId] = c1;
                      grid[grade][d2][s2.slotId] = c2;
                      grid[blk.og][d2][blk.os.slotId] = blk.oc;
                      grid[blk.og][dAlt][sAlt.slotId] = cAlt;
                    }
                  }
                }
              }
            }
          }
        }
      }
      if (!fixedPj) break;
    }

    // 1D-B: Move any PK cell that is on a non-PJ day onto one of that grade's PJ days
    for (let grade = 1; grade <= 6; grade++) {
      if (Date.now() - phase1DStart > PHASE1D_BUDGET_MS + 200) break;
      const pjDays = getGradePJDays(grid, grade);
      if (pjDays.length === 0) continue;
      for (const dPk of DAYS_OF_WEEK) {
        if (pjDays.includes(dPk)) continue;
        const regPk = getRegIds(grade, dPk);
        for (const sPk of regPk) {
          const pkCell = grid[grade]?.[dPk]?.[sPk.slotId];
          if (!pkCell || (pkCell.subjectCode || '').toUpperCase() !== 'PK') continue;

          let fixedPk = false;
          // Direct 1-swap with an empty slot or movable cell on a PJ day
          for (const dPj of pjDays) {
            if (fixedPk) break;
            for (const sPj of getRegIds(grade, dPj)) {
              const c2 = grid[grade]?.[dPj]?.[sPj.slotId] || null;
              if (c2 && (c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ' || c2.subjectCode === 'PK'))
                continue;

              grid[grade][dPk][sPk.slotId] = c2;
              grid[grade][dPj][sPj.slotId] = pkCell;

              const clean =
                isGradeDaySubjectLayoutClean(grid, grade, dPk, academicYear) &&
                isGradeDaySubjectLayoutClean(grid, grade, dPj, academicYear);
              if (
                clean &&
                detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount
              ) {
                fixedCount++;
                fixedPk = true;
                break;
              }
              grid[grade][dPk][sPk.slotId] = pkCell;
              grid[grade][dPj][sPj.slotId] = c2;
            }
          }

          // 2-hop cycle [PK@(dPk,sPk) -> (dPj,sPj), c2@(dPj,sPj) -> (d3,s3), c3@(d3,s3) -> (dPk,sPk)] when direct 1-swap fails
          if (!fixedPk) {
            let cycleOps = 0;
            for (const dPj of pjDays) {
              if (fixedPk || cycleOps > 1800) break;
              for (const sPj of getRegIds(grade, dPj)) {
                if (fixedPk || cycleOps > 1800) break;
                const c2 = grid[grade]?.[dPj]?.[sPj.slotId];
                if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ' || c2.subjectCode === 'PK')
                  continue;

                for (const d3 of DAYS_OF_WEEK) {
                  if (fixedPk || cycleOps > 1800) break;
                  if (d3 === dPk || d3 === dPj) continue;
                  for (const s3 of getRegIds(grade, d3)) {
                    if (++cycleOps > 1800) break;
                    const c3 = grid[grade]?.[d3]?.[s3.slotId] || null;
                    if (c3 && (c3.isLocked || c3.subjectCode === 'PN' || c3.subjectCode === 'PJ' || c3.subjectCode === 'PK'))
                      continue;

                    grid[grade][dPj][sPj.slotId] = pkCell;
                    grid[grade][d3][s3.slotId] = c2;
                    grid[grade][dPk][sPk.slotId] = c3;

                    const clean =
                      isGradeDaySubjectLayoutClean(grid, grade, dPj, academicYear) &&
                      isGradeDaySubjectLayoutClean(grid, grade, d3, academicYear) &&
                      isGradeDaySubjectLayoutClean(grid, grade, dPk, academicYear);
                    if (
                      clean &&
                      detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= beforeClashCount &&
                      countEmptyRegularSlotsFast(grid, academicYear) <= beforeEmptyCount
                    ) {
                      fixedCount++;
                      fixedPk = true;
                      break;
                    }

                    grid[grade][dPk][sPk.slotId] = pkCell;
                    grid[grade][dPj][sPj.slotId] = c2;
                    grid[grade][d3][s3.slotId] = c3;
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // Phase 2: Fast Consecutive Streak & Daily Over-8 Elimination (preserves 0 clashes, 0 empty, PJ rules & clean layout)
  const getTeacherHalfDayStreaks = (tCode: string, day: DayOfWeek): { pre: number; post: number } => {
    const ivs: Array<{ day: DayOfWeek; startMinutes: number; endMinutes: number; subjectCode: string }> = [];
    const seen = new Set<string>();
    for (let g = 1; g <= 6; g++) {
      for (const s of getGradeDaySlots(g, day, academicYear)) {
        if (s.isRecess || s.slotId === 'PKAR' || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK') continue;
        const c = grid[g]?.[day]?.[s.slotId];
        const sc = (c?.subjectCode || '').toUpperCase();
        if (!c || !sc || EXCLUDED_STREAK_SUBJECTS.has(sc) || sc.startsWith('PKAR')) continue;
        if (!getAllCellTeacherCodes(c, normalizedPemCode).includes(tCode)) continue;
        const k = `${day}_${s.startMinutes}_${s.endMinutes}`;
        if (seen.has(k)) continue;
        seen.add(k);
        ivs.push({ day, startMinutes: s.startMinutes, endMinutes: s.endMinutes, subjectCode: sc });
      }
    }
    return {
      pre: getMaxConsecutiveTeachingStreakInHalfDay(ivs.filter((i) => i.endMinutes <= 585)),
      post: getMaxConsecutiveTeachingStreakInHalfDay(ivs.filter((i) => i.startMinutes >= 615)),
    };
  };

  const phase2Start = Date.now();
  const PHASE2_BUDGET_MS = 650;

  const isTeacherConflictingAtSlot = (
    teachers: string[],
    targetGrade: number,
    targetDay: DayOfWeek,
    targetSlot: SlotTimeInfo
  ): boolean => {
    for (let g = 1; g <= 6; g++) {
      if (g === targetGrade) continue;
      for (const s of getGradeDaySlots(g, targetDay, academicYear)) {
        if (s.isRecess || s.slotId === 'PKAR' || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK') continue;
        if (Math.max(s.startMinutes, targetSlot.startMinutes) >= Math.min(s.endMinutes, targetSlot.endMinutes))
          continue;
        const c = grid[g]?.[targetDay]?.[s.slotId];
        if (!c || c.subjectCode === 'PN') continue;
        const oTeachers = getAllCellTeacherCodes(c, normalizedPemCode);
        if (teachers.some((t) => oTeachers.includes(t))) return true;
      }
    }
    return false;
  };

  for (let pass = 0; pass < 28; pass++) {
    if (Date.now() - phase2Start > PHASE2_BUDGET_MS) break;
    const curVal = validateTimetable(grid, academicYear, normalizedPemCode);
    const curAud = auditScheduleWorkload(grid, [], academicYear, normalizedPemCode);
    const heavyBalanceViolations = Object.values(curAud.teachers).filter(
      (tSum) => getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily) > 1e-6
    ).length;
    if (
      curVal.consecutive5PlusCount === 0 &&
      curAud.teachersOver8 === 0 &&
      curAud.teachersExceedingOver7Limit === 0 &&
      heavyBalanceViolations === 0
    ) {
      break;
    }

    const flaggedTeachers = new Set<string>();
    const flaggedTeacherDays = new Set<string>();
    curVal.consecutive5PlusViolations.forEach((msg) => {
      const m = msg.match(/^Guru\s+([^\s(]+)\s+\((ISNIN|SELASA|RABU|KHAMIS|JUMAAT)/i);
      if (m?.[1]) {
        const tU = m[1].trim().toUpperCase();
        flaggedTeachers.add(tU);
        if (m[2]) flaggedTeacherDays.add(`${tU}_${m[2].toUpperCase()}`);
      }
    });
    Object.values(curAud.teachers).forEach((tSum) => {
      const tU = tSum.teacherCode.toUpperCase();
      const balDeficit = getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily);
      if (tSum.maxDaily > 8.0 || tSum.daysOver7 > 2 || balDeficit > 1e-6) {
        flaggedTeachers.add(tU);
        DAYS_OF_WEEK.forEach((d) => {
          const dVal = tSum.daily[d] || 0;
          if (
            dVal > 7.0 + 1e-6 ||
            (balDeficit > 1e-6 && dVal >= Math.max(tSum.maxDaily - 1.5, Math.floor(tSum.weeklyTotal / 5)) - 1e-6)
          ) {
            flaggedTeacherDays.add(`${tU}_${d}`);
          }
        });
      }
    });
    if (flaggedTeachers.size === 0) break;

    const baseDaily: Record<string, Record<DayOfWeek, number>> = {};
    const baseWeeklyTotal: Record<string, number> = {};
    Object.values(curAud.teachers).forEach((tSum) => {
      const tU = tSum.teacherCode.toUpperCase();
      baseDaily[tU] = { ...tSum.daily };
      baseWeeklyTotal[tU] = tSum.weeklyTotal;
    });

    const calcLoadPenalty = (
      t: string,
      deltaD1: number,
      d1: DayOfWeek,
      deltaD2: number,
      d2: DayOfWeek
    ): number => {
      const row = baseDaily[t];
      if (!row) return 0;
      const newMap: Record<DayOfWeek, number> = { ...row };
      newMap[d1] = (newMap[d1] || 0) + deltaD1;
      newMap[d2] = (newMap[d2] || 0) + deltaD2;
      let pen = 0;
      let daysOver7 = 0;
      let sumSq = 0;
      for (const d of DAYS_OF_WEEK) {
        const v = newMap[d] || 0;
        if (v > 8.0 + 1e-6) pen += 5000 + Math.round((v - 8.0) * 10000);
        if (v > 7.0 + 1e-6) daysOver7++;
        sumSq += v * v;
      }
      if (daysOver7 > 2) pen += 3000 + (daysOver7 - 2) * 4500;
      else if (daysOver7 > 1) pen += 120;

      const wTotal = baseWeeklyTotal[t] || 0;
      if (wTotal >= 24) {
        const balDeficit = getTeacherBalanceDeficit(wTotal, newMap);
        if (balDeficit > 1e-6) {
          pen += Math.round(balDeficit * 2000);
        }
        pen += Math.round(sumSq * 8);
      }
      return pen;
    };

    let improved = false;
    for (let grade = 1; grade <= 6 && !improved; grade++) {
      for (const d1 of DAYS_OF_WEEK) {
        if (improved || Date.now() - phase2Start > PHASE2_BUDGET_MS) break;
        const slots1 = getGradeDaySlots(grade, d1, academicYear).filter(
          (s) =>
            !s.isRecess &&
            !s.isSpecialLocked &&
            s.slotId !== 'PKAR' &&
            s.slotId !== 'MEMBACA' &&
            s.slotId !== 'TASMIK' &&
            !(grade === 1 && s.slotId === 'W5')
        );
        for (const s1 of slots1) {
          if (improved || Date.now() - phase2Start > PHASE2_BUDGET_MS) break;
          const c1 = grid[grade]?.[d1]?.[s1.slotId];
          if (!c1 || c1.isLocked || c1.subjectCode === 'PN') continue;
          const c1Teachers = getAllCellTeacherCodes(c1, normalizedPemCode);
          if (!c1Teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) continue;

          for (const d2 of DAYS_OF_WEEK) {
            if (improved || Date.now() - phase2Start > PHASE2_BUDGET_MS) break;
            const slots2 = getGradeDaySlots(grade, d2, academicYear).filter(
              (s) =>
                !s.isRecess &&
                !s.isSpecialLocked &&
                s.slotId !== 'PKAR' &&
                s.slotId !== 'MEMBACA' &&
                s.slotId !== 'TASMIK' &&
                !(grade === 1 && s.slotId === 'W5')
            );
            for (const s2 of slots2) {
              if (d1 === d2 && s1.slotId === s2.slotId) continue;
              const c2 = grid[grade]?.[d2]?.[s2.slotId];
              if (!c2 || c2.isLocked || c2.subjectCode === 'PN') continue;
              if (c1.subjectCode === c2.subjectCode) continue;

              const c2Teachers = getAllCellTeacherCodes(c2, normalizedPemCode);
              if (isTeacherConflictingAtSlot(c1Teachers, grade, d2, s2)) continue;
              if (isTeacherConflictingAtSlot(c2Teachers, grade, d1, s1)) continue;

              const affectedTeachers = Array.from(new Set([...c1Teachers, ...c2Teachers]));
              const c1Set = new Set(c1Teachers);
              const c2Set = new Set(c2Teachers);
              const beforeScore = affectedTeachers.reduce((acc, t) => {
                const st1 = getTeacherHalfDayStreaks(t, d1);
                const st2 = d2 === d1 ? { pre: 0, post: 0 } : getTeacherHalfDayStreaks(t, d2);
                const pen = (v: number) => (v >= 6 ? 1000 + v : v === 5 ? 30 : 0);
                return acc + pen(st1.pre) + pen(st1.post) + pen(st2.pre) + pen(st2.post) + calcLoadPenalty(t, 0, d1, 0, d2);
              }, 0);

              grid[grade][d1][s1.slotId] = c2;
              grid[grade][d2][s2.slotId] = c1;

              const pjOk = isSwapSafeForPJ(grid, grade, d1, s1.slotId, c2, d2, s2.slotId, c1);
              const layoutOk =
                pjOk &&
                isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                (d1 === d2 || isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear));
              if (!layoutOk) {
                grid[grade][d1][s1.slotId] = c1;
                grid[grade][d2][s2.slotId] = c2;
                continue;
              }

              const afterScore = affectedTeachers.reduce((acc, t) => {
                const st1 = getTeacherHalfDayStreaks(t, d1);
                const st2 = d2 === d1 ? { pre: 0, post: 0 } : getTeacherHalfDayStreaks(t, d2);
                const pen = (v: number) => (v >= 6 ? 1000 + v : v === 5 ? 30 : 0);
                const d1Delta = d1 === d2 ? 0 : (c2Set.has(t) ? 1 : 0) - (c1Set.has(t) ? 1 : 0);
                const d2Delta = d1 === d2 ? 0 : (c1Set.has(t) ? 1 : 0) - (c2Set.has(t) ? 1 : 0);
                return acc + pen(st1.pre) + pen(st1.post) + pen(st2.pre) + pen(st2.post) + calcLoadPenalty(t, d1Delta, d1, d2Delta, d2);
              }, 0);

              if (afterScore >= beforeScore) {
                grid[grade][d1][s1.slotId] = c1;
                grid[grade][d2][s2.slotId] = c2;
                continue;
              }

              const afterClashCount = detectScheduleClashes(grid, academicYear, normalizedPemCode).length;
              if (afterClashCount > curVal.clashCount) {
                grid[grade][d1][s1.slotId] = c1;
                grid[grade][d2][s2.slotId] = c2;
                continue;
              }

              fixedCount++;
              improved = true;
              break;
            }
          }
        }
      }
    }

    // Also try 2-period contiguous block swaps across days when 1-slot swaps cannot fix 2p blocks
    if (!improved && Date.now() - phase2Start <= PHASE2_BUDGET_MS) {
      for (let grade = 1; grade <= 6 && !improved; grade++) {
        for (const d1 of DAYS_OF_WEEK) {
          if (improved || Date.now() - phase2Start > PHASE2_BUDGET_MS) break;
          const reg1 = getGradeDaySlots(grade, d1, academicYear).filter(
            (s) =>
              !s.isRecess &&
              !s.isSpecialLocked &&
              s.slotId !== 'PKAR' &&
              s.slotId !== 'MEMBACA' &&
              s.slotId !== 'TASMIK' &&
              !(grade === 1 && s.slotId === 'W5')
          );
          for (let i1 = 0; i1 + 1 < reg1.length && !improved; i1++) {
            const a1 = reg1[i1];
            const b1 = reg1[i1 + 1];
            if ((a1.endMinutes <= 585) !== (b1.endMinutes <= 585)) continue;
            const c1a = grid[grade]?.[d1]?.[a1.slotId];
            const c1b = grid[grade]?.[d1]?.[b1.slotId];
            if (!c1a || !c1b || c1a.isLocked || c1b.isLocked || c1a.subjectCode === 'PN' || c1b.subjectCode === 'PN')
              continue;
            if (c1a.subjectCode !== c1b.subjectCode || c1a.subjectCode === 'PJ') continue;
            const c1Teachers = Array.from(
              new Set([...getAllCellTeacherCodes(c1a, normalizedPemCode), ...getAllCellTeacherCodes(c1b, normalizedPemCode)])
            );
            if (!c1Teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) continue;

            for (const d2 of DAYS_OF_WEEK) {
              if (d2 === d1 || improved || Date.now() - phase2Start > PHASE2_BUDGET_MS) break;
              const reg2 = getGradeDaySlots(grade, d2, academicYear).filter(
                (s) =>
                  !s.isRecess &&
                  !s.isSpecialLocked &&
                  s.slotId !== 'PKAR' &&
                  s.slotId !== 'MEMBACA' &&
                  s.slotId !== 'TASMIK' &&
                  !(grade === 1 && s.slotId === 'W5')
              );
              for (let i2 = 0; i2 + 1 < reg2.length; i2++) {
                const a2 = reg2[i2];
                const b2 = reg2[i2 + 1];
                if ((a2.endMinutes <= 585) !== (b2.endMinutes <= 585)) continue;
                const c2a = grid[grade]?.[d2]?.[a2.slotId];
                const c2b = grid[grade]?.[d2]?.[b2.slotId];
                if (!c2a || !c2b || c2a.isLocked || c2b.isLocked || c2a.subjectCode === 'PN' || c2b.subjectCode === 'PN')
                  continue;
                if (c2a.subjectCode !== c2b.subjectCode || c2a.subjectCode === c1a.subjectCode || c2a.subjectCode === 'PJ')
                  continue;

                const c2Teachers = Array.from(
                  new Set([...getAllCellTeacherCodes(c2a, normalizedPemCode), ...getAllCellTeacherCodes(c2b, normalizedPemCode)])
                );
                if (
                  isTeacherConflictingAtSlot(c1Teachers, grade, d2, a2) ||
                  isTeacherConflictingAtSlot(c1Teachers, grade, d2, b2) ||
                  isTeacherConflictingAtSlot(c2Teachers, grade, d1, a1) ||
                  isTeacherConflictingAtSlot(c2Teachers, grade, d1, b1)
                ) {
                  continue;
                }

                const affected = Array.from(new Set([...c1Teachers, ...c2Teachers]));
                const c1Set = new Set(c1Teachers);
                const c2Set = new Set(c2Teachers);
                const beforeSc = affected.reduce((acc, t) => {
                  const st1 = getTeacherHalfDayStreaks(t, d1);
                  const st2 = getTeacherHalfDayStreaks(t, d2);
                  const pen = (v: number) => (v >= 6 ? 1000 + v : v === 5 ? 30 : 0);
                  return acc + pen(st1.pre) + pen(st1.post) + pen(st2.pre) + pen(st2.post) + calcLoadPenalty(t, 0, d1, 0, d2);
                }, 0);

                grid[grade][d1][a1.slotId] = c2a;
                grid[grade][d1][b1.slotId] = c2b;
                grid[grade][d2][a2.slotId] = c1a;
                grid[grade][d2][b2.slotId] = c1b;

                const layoutOk =
                  isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                  isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear);
                if (!layoutOk) {
                  grid[grade][d1][a1.slotId] = c1a;
                  grid[grade][d1][b1.slotId] = c1b;
                  grid[grade][d2][a2.slotId] = c2a;
                  grid[grade][d2][b2.slotId] = c2b;
                  continue;
                }

                const afterSc = affected.reduce((acc, t) => {
                  const st1 = getTeacherHalfDayStreaks(t, d1);
                  const st2 = getTeacherHalfDayStreaks(t, d2);
                  const pen = (v: number) => (v >= 6 ? 1000 + v : v === 5 ? 30 : 0);
                  const d1Delta = (c2Set.has(t) ? 2 : 0) - (c1Set.has(t) ? 2 : 0);
                  const d2Delta = (c1Set.has(t) ? 2 : 0) - (c2Set.has(t) ? 2 : 0);
                  return acc + pen(st1.pre) + pen(st1.post) + pen(st2.pre) + pen(st2.post) + calcLoadPenalty(t, d1Delta, d1, d2Delta, d2);
                }, 0);

                if (afterSc >= beforeSc) {
                  grid[grade][d1][a1.slotId] = c1a;
                  grid[grade][d1][b1.slotId] = c1b;
                  grid[grade][d2][a2.slotId] = c2a;
                  grid[grade][d2][b2.slotId] = c2b;
                  continue;
                }

                const afterClashes = detectScheduleClashes(grid, academicYear, normalizedPemCode).length;
                if (afterClashes > curVal.clashCount) {
                  grid[grade][d1][a1.slotId] = c1a;
                  grid[grade][d1][b1.slotId] = c1b;
                  grid[grade][d2][a2.slotId] = c2a;
                  grid[grade][d2][b2.slotId] = c2b;
                  continue;
                }

                fixedCount++;
                improved = true;
                break;
              }
            }
          }
        }
      }
    }

    // Fast 2-hop same-grade balance cycle [c1@(d1,s1)->(d2,s2), c2@(d2,s2)->(d3,s3), c3@(d3,s3)->(d1,s1)]
    // Resolves heavy-teacher under-loaded days (e.g. Friday) when direct 1-slot swap would duplicate a subject on d1
    if (!improved && heavyBalanceViolations > 0 && Date.now() - phase2Start <= PHASE2_BUDGET_MS) {
      for (let grade = 1; grade <= 6 && !improved; grade++) {
        let gradeOps = 0;
        const daySubCounts: Record<DayOfWeek, Record<string, number>> = {
          ISNIN: {},
          SELASA: {},
          RABU: {},
          KHAMIS: {},
          JUMAAT: {},
        };
        const gradeDaySlots: Record<DayOfWeek, SlotTimeInfo[]> = {
          ISNIN: [],
          SELASA: [],
          RABU: [],
          KHAMIS: [],
          JUMAAT: [],
        };
        for (const d of DAYS_OF_WEEK) {
          gradeDaySlots[d] = getGradeDaySlots(grade, d, academicYear).filter(
            (s) =>
              !s.isRecess &&
              !s.isSpecialLocked &&
              s.slotId !== 'PKAR' &&
              s.slotId !== 'MEMBACA' &&
              s.slotId !== 'TASMIK' &&
              !(grade === 1 && s.slotId === 'W5')
          );
          for (const s of gradeDaySlots[d]) {
            const sc = (grid[grade]?.[d]?.[s.slotId]?.subjectCode || '').trim().toUpperCase();
            if (sc) daySubCounts[d][sc] = (daySubCounts[d][sc] || 0) + 1;
          }
        }

        for (const d1 of DAYS_OF_WEEK) {
          if (improved || gradeOps >= 600 || Date.now() - phase2Start > PHASE2_BUDGET_MS) break;
          for (const s1 of gradeDaySlots[d1]) {
            if (improved || gradeOps >= 600) break;
            const c1 = grid[grade]?.[d1]?.[s1.slotId];
            if (!c1 || c1.isLocked || c1.subjectCode === 'PN' || c1.subjectCode === 'PJ' || c1.subjectCode === 'PK')
              continue;
            const c1Sc = c1.subjectCode.trim().toUpperCase();
            const c1Teachers = getAllCellTeacherCodes(c1, normalizedPemCode);
            const flaggedC1T = c1Teachers.filter((t) => {
              const wt = baseWeeklyTotal[t] || 0;
              return wt >= 24 && flaggedTeacherDays.has(`${t}_${d1}`);
            });
            if (flaggedC1T.length === 0) continue;

            // Prioritize moving c1 into the lowest-load day d2 (e.g. JUMAAT) first
            const maxC1Daily = getMaxDailyPeriodsForSubject(c1Sc);
            const candidateD2 = DAYS_OF_WEEK.filter((d2) => {
              if (d2 === d1 || (daySubCounts[d2][c1Sc] || 0) >= maxC1Daily) return false;
              return flaggedC1T.some((t) => {
                const targetF = Math.floor((baseWeeklyTotal[t] || 0) / 5);
                return (baseDaily[t]?.[d2] || 0) < targetF + 0.5;
              });
            }).sort((a, b) => {
              const minA = Math.min(...flaggedC1T.map((t) => baseDaily[t]?.[a] || 0));
              const minB = Math.min(...flaggedC1T.map((t) => baseDaily[t]?.[b] || 0));
              return minA - minB;
            });

            for (const d2 of candidateD2) {
              if (improved || gradeOps >= 600) break;
              const c1CountOnD2 = daySubCounts[d2][c1Sc] || 0;
              for (let idx2 = 0; idx2 < gradeDaySlots[d2].length; idx2++) {
                if (improved || gradeOps >= 600) break;
                const s2 = gradeDaySlots[d2][idx2];
                const c2 = grid[grade]?.[d2]?.[s2.slotId];
                if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ' || c2.subjectCode === 'PK')
                  continue;
                const c2Sc = c2.subjectCode.trim().toUpperCase();
                if (c2Sc === c1Sc) continue;
                // If d2 already has >=1 of c1Sc, s2 must be same-half adjacent to an existing c1Sc slot
                if (c1CountOnD2 >= 1) {
                  const s2Pre = s2.endMinutes <= 585;
                  const prevOk =
                    idx2 > 0 &&
                    (gradeDaySlots[d2][idx2 - 1].endMinutes <= 585) === s2Pre &&
                    (grid[grade]?.[d2]?.[gradeDaySlots[d2][idx2 - 1].slotId]?.subjectCode || '').trim().toUpperCase() === c1Sc;
                  const nextOk =
                    idx2 + 1 < gradeDaySlots[d2].length &&
                    (gradeDaySlots[d2][idx2 + 1].endMinutes <= 585) === s2Pre &&
                    (grid[grade]?.[d2]?.[gradeDaySlots[d2][idx2 + 1].slotId]?.subjectCode || '').trim().toUpperCase() === c1Sc;
                  if (!prevOk && !nextOk) continue;
                }
                const c2Teachers = getAllCellTeacherCodes(c2, normalizedPemCode);
                if (c2Teachers.some((t) => flaggedC1T.includes(t))) continue;
                if (isTeacherConflictingAtSlot(c1Teachers, grade, d2, s2)) continue;

                const maxC2Daily = getMaxDailyPeriodsForSubject(c2Sc);
                for (const d3 of DAYS_OF_WEEK) {
                  if (d3 === d1 || d3 === d2 || improved || gradeOps >= 600) continue;
                  if ((daySubCounts[d3][c2Sc] || 0) >= maxC2Daily) continue;
                  for (const s3 of gradeDaySlots[d3]) {
                    if (++gradeOps > 600) break;
                    const c3 = grid[grade]?.[d3]?.[s3.slotId];
                    if (!c3 || c3.isLocked || c3.subjectCode === 'PN' || c3.subjectCode === 'PJ' || c3.subjectCode === 'PK')
                      continue;
                    const c3Sc = c3.subjectCode.trim().toUpperCase();
                    if (c3Sc === c1Sc || c3Sc === c2Sc) continue;
                    if ((daySubCounts[d1][c3Sc] || 0) >= getMaxDailyPeriodsForSubject(c3Sc)) continue;
                    const c3Teachers = getAllCellTeacherCodes(c3, normalizedPemCode);
                    if (isTeacherConflictingAtSlot(c2Teachers, grade, d3, s3)) continue;
                    if (isTeacherConflictingAtSlot(c3Teachers, grade, d1, s1)) continue;

                    grid[grade][d2][s2.slotId] = c1;
                    grid[grade][d3][s3.slotId] = c2;
                    grid[grade][d1][s1.slotId] = c3;

                    const layoutOk =
                      isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear) &&
                      isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear) &&
                      isGradeDaySubjectLayoutClean(grid, grade, d3, academicYear);
                    if (!layoutOk) {
                      grid[grade][d1][s1.slotId] = c1;
                      grid[grade][d2][s2.slotId] = c2;
                      grid[grade][d3][s3.slotId] = c3;
                      continue;
                    }

                    const affected = Array.from(new Set([...c1Teachers, ...c2Teachers, ...c3Teachers]));
                    const c1Set = new Set(c1Teachers);
                    const c2Set = new Set(c2Teachers);
                    const c3Set = new Set(c3Teachers);
                    const getDeltaPen = (isAfter: boolean) =>
                      affected.reduce((acc, t) => {
                        const dd1 = isAfter ? (c3Set.has(t) ? 1 : 0) - (c1Set.has(t) ? 1 : 0) : 0;
                        const dd2 = isAfter ? (c1Set.has(t) ? 1 : 0) - (c2Set.has(t) ? 1 : 0) : 0;
                        const dd3 = isAfter ? (c2Set.has(t) ? 1 : 0) - (c3Set.has(t) ? 1 : 0) : 0;
                        const row = baseDaily[t];
                        if (!row) return acc;
                        const map: Record<DayOfWeek, number> = { ...row };
                        map[d1] = (map[d1] || 0) + dd1;
                        map[d2] = (map[d2] || 0) + dd2;
                        map[d3] = (map[d3] || 0) + dd3;
                        let p = 0;
                        let ov7 = 0;
                        let sumSq = 0;
                        for (const d of DAYS_OF_WEEK) {
                          const v = map[d] || 0;
                          if (v > 8.0 + 1e-6) p += 5000 + Math.round((v - 8.0) * 10000);
                          if (v > 7.0 + 1e-6) ov7++;
                          sumSq += v * v;
                        }
                        if (ov7 > 2) p += 3000 + (ov7 - 2) * 4500;
                        else if (ov7 > 1) p += 120;
                        const wt = baseWeeklyTotal[t] || 0;
                        if (wt >= 24) {
                          const def = getTeacherBalanceDeficit(wt, map);
                          if (def > 1e-6) p += Math.round(def * 2000);
                          p += Math.round(sumSq * 8);
                        }
                        const st1 = getTeacherHalfDayStreaks(t, d1);
                        const st2 = getTeacherHalfDayStreaks(t, d2);
                        const st3 = getTeacherHalfDayStreaks(t, d3);
                        const sp = (v: number) => (v >= 6 ? 1000 + v : v === 5 ? 30 : 0);
                        return acc + p + sp(st1.pre) + sp(st1.post) + sp(st2.pre) + sp(st2.post) + sp(st3.pre) + sp(st3.post);
                      }, 0);

                    const beforeBal = getDeltaPen(false);
                    const afterBal = getDeltaPen(true);
                    if (
                      afterBal < beforeBal &&
                      detectScheduleClashes(grid, academicYear, normalizedPemCode).length <= curVal.clashCount
                    ) {
                      fixedCount++;
                      improved = true;
                      break;
                    }

                    grid[grade][d1][s1.slotId] = c1;
                    grid[grade][d2][s2.slotId] = c2;
                    grid[grade][d3][s3.slotId] = c3;
                  }
                }
              }
            }
          }
        }
      }
    }

    if (!improved) break;
  }

  autoPairPKARInGrid(grid, academicYear);
  const validation = validateTimetable(grid, academicYear, normalizedPemCode);

  return {
    grid,
    fixedCount,
    remainingViolations: [
      ...validation.clashes.map((c) => c.message),
      ...validation.emptyRegularSlots.map((e) => `Slot Kosong: ${e.label}`),
      ...validation.consecutive5PlusViolations,
    ],
    validation,
  };
}

export const MAX_ATTEMPTS = 12;
const AUTO_SCHEDULE_TIME_BUDGET_MS = 2200;
let autoVariationCounter = 0;

export function generateAutoSchedule(
  matrixData: SubjectAllocationRow[],
  classTeachers: Record<number, string> = {},
  academicYear: string = '2027',
  variationSeed?: number,
  guruPemulihanCode?: string
): { grid: ScheduleGrid; clashes: TimetableClash[]; unplaced: string[]; validation: TimetableValidationReport } {
  const effectiveSeed = variationSeed !== undefined ? variationSeed : autoVariationCounter++;
  const cleanMatrix: SubjectAllocationRow[] = JSON.parse(JSON.stringify(matrixData));
  const normalizedPemCode = sanitizePemulihanCode(guruPemulihanCode);
  const startTime = Date.now();
  let best: {
    grid: ScheduleGrid;
    clashes: TimetableClash[];
    unplaced: string[];
    audit: ScheduleAuditReport;
    emptyCount: number;
    score: number;
  } | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0 && Date.now() - startTime >= AUTO_SCHEDULE_TIME_BUDGET_MS) {
      break;
    }
    const seed = effectiveSeed * 9973 + attempt * 613 + 17;
    const cand = runSingleScheduleAttempt(cleanMatrix, classTeachers, academicYear, seed, normalizedPemCode);
    const candVal = validateTimetable(cand.grid, academicYear, normalizedPemCode);
    const emptyCount = candVal.emptyRegularSlots.length;

    const zeroClashes = cand.clashes.length === 0;
    const zeroEmpty = cand.unplaced.length === 0 && emptyCount === 0 && cand.audit.middleGaps === 0;
    const unevenHeavyViolations = Object.values(cand.audit.teachers).filter(
      (tSum) => getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily) > 1e-6
    ).length;
    const score =
      (zeroClashes && zeroEmpty ? 2_000_000_000 : 0) +
      (zeroClashes ? 500_000_000 : -cand.clashes.length * 500_000_000) +
      (zeroEmpty ? 500_000_000 : -(cand.unplaced.length + emptyCount + cand.audit.middleGaps) * 500_000_000) +
      (cand.audit.consecutive6PlusViolations === 0
        ? 100_000_000
        : -cand.audit.consecutive6PlusViolations * 50_000_000) -
      cand.audit.pmPaiCrossRecessCount * 60_000_000 -
      cand.audit.pmPaiBlockViolations * 45_000_000 -
      cand.audit.crossRecessViolations * 40_000_000 -
      cand.audit.nonContiguousSameDayViolations * 35_000_000 -
      cand.audit.teachersOver8 * 30_000_000 -
      cand.audit.teachersExceedingOver7Limit * 28_000_000 -
      cand.audit.subjectDailyPeriodCapViolations * 25_000_000 -
      cand.audit.pjConsecutiveViolations * 25_000_000 -
      cand.audit.pjSlotViolations * 20_000_000 -
      cand.audit.pkNotSameDayAsPjViolations * 10_000_000 -
      unevenHeavyViolations * 8_000_000 +
      (cand.audit.consecutive5OnlyViolations === 0
        ? 4_000_000
        : -cand.audit.consecutive5OnlyViolations * 1_500_000) +
      cand.audit.intactBlockBonus * 100 -
      cand.audit.spreadPenalty * 10;

    if (!best || score > best.score) best = { ...cand, emptyCount, score };
    if (
      attempt >= 3 &&
      zeroClashes &&
      zeroEmpty &&
      cand.audit.teachersOver8 === 0 &&
      cand.audit.teachersExceedingOver7Limit === 0 &&
      cand.audit.pmPaiBlockViolations === 0 &&
      cand.audit.crossRecessViolations === 0 &&
      cand.audit.nonContiguousSameDayViolations === 0 &&
      cand.audit.subjectDailyPeriodCapViolations === 0 &&
      cand.audit.consecutive5PlusViolations === 0 &&
      cand.audit.pjConsecutiveViolations === 0 &&
      cand.audit.pjSlotViolations === 0 &&
      cand.audit.pkNotSameDayAsPjViolations === 0 &&
      unevenHeavyViolations === 0
    ) {
      break;
    }
  }

  let finalGrid = best!.grid;
  let validation = validateTimetable(finalGrid, academicYear, normalizedPemCode);
  const finalAudit = auditScheduleWorkload(finalGrid, [], academicYear, normalizedPemCode);
  const hasSameDayIssues = getSameDaySubjectViolationsFast(finalGrid, academicYear).length > 0;
  const finalUnevenHeavy = Object.values(finalAudit.teachers).filter(
    (tSum) => getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily) > 1e-6
  ).length;
  if (
    !validation.isValid ||
    validation.consecutive5OnlyCount > 0 ||
    validation.crossRecessCount > 0 ||
    hasSameDayIssues ||
    finalAudit.teachersOver8 > 0 ||
    finalAudit.teachersExceedingOver7Limit > 0 ||
    finalAudit.pjSlotViolations > 0 ||
    finalAudit.pjConsecutiveViolations > 0 ||
    finalAudit.pkNotSameDayAsPjViolations > 0 ||
    finalUnevenHeavy > 0
  ) {
    const repaired = repairScheduleViolations(finalGrid, academicYear, normalizedPemCode);
    finalGrid = repaired.grid;
    validation = repaired.validation;
  }
  return { grid: finalGrid, clashes: validation.clashes, unplaced: best!.unplaced, validation };
}
