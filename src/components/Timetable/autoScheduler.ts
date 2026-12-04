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
        if (subSlots.length >= 2) {
          if (doesSlotsCrossRecess(subSlots)) {
            crossRecessViolations++;
          } else {
            const indices = subSlots
              .map((sl) => regSlots.findIndex((r) => r.slotId === sl.slotId))
              .sort((a, b) => a - b);
            const isContig = indices.every((pos, k) => k === 0 || pos - indices[k - 1] === 1);
            if (!isContig) nonContiguousSameDayViolations++;
            else intactBlockBonus += subSlots.length === 3 ? 300 : 120;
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
    pmPaiBlockViolations: 0,
    pmPaiCrossRecessCount: 0,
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
  return {
    subjectId: b.subjectId,
    subjectCode: b.subjectCode,
    subjectName: b.subjectName,
    teacherCode: combinedCode,
    teacherName: combinedCode,
    secondaryTeacherCode: b.secondaryTeacherCode,
    isCoTeaching: Boolean(b.secondaryTeacherCode && b.subjectCode === 'AM'),
    isPemulihan: b.hasPemulihan,
    pemulihanSubjectCode: b.pemulihanSubjectCode,
    pemulihanTeacherCode: b.pemulihanTeacherCode,
    pemulihanPeriodLength: b.pemulihanPeriodLength,
    klinikHalfEntries: b.klinikHalfEntries,
    periodLength: b.periodLength ?? 1,
  };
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

  const ensureTeacherDay = (t: string, d: DayOfWeek): TimeInterval[] => {
    if (!teacherIntervals[t]) {
      teacherIntervals[t] = { ISNIN: [], SELASA: [], RABU: [], KHAMIS: [], JUMAAT: [] };
    }
    return teacherIntervals[t][d];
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
      const slotCell: TimetableCell =
        cell.isPemulihan && slots.length > 1 && idx > 0 && (cell.pemulihanPeriodLength ?? 1) <= 1
          ? {
              ...cell,
              isPemulihan: undefined,
              pemulihanSubjectCode: undefined,
              pemulihanTeacherCode: undefined,
              pemulihanPeriodLength: undefined,
            }
          : { ...cell };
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
      grid[grade][day][s.slotId] = null;
    }
  };

  /**
   * HARD & BOTTOM-LINE CONSTRAINTS:
   * 1. Real clock minutes 0 overlap across T1–T6 (including secondary teacher, Pemulihan/Klinik, and pre-booked T1 W5 Klinik+PKAR 09:15-09:45).
   * 2. Pre-Recess (<=585) and Post-Recess (>=615) consecutive teaching streak:
   *    - streakLimit = 4 (default): avoid 5 consecutive periods whenever possible.
   *    - streakLimit = 5: max 5 consecutive periods allowed when needed to prevent empty slots (slot kosong).
   *    - streakLimit = 99: emergency last-resort 0-clash fill so 0 slot kosong is guaranteed.
   * 3. Multi-period blocks never cross Recess (585..615).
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
    allowStreak5Fallback: boolean | number = false
  ): boolean => {
    if (slots.length === 0 || slots.some((s) => grid[grade]?.[day]?.[s.slotId] !== null)) return false;
    if (slots.length > 1 && doesSlotsCrossRecess(slots)) return false;
    const sc = (cell.subjectCode || '').toUpperCase();
    if (sc === 'PN') return true;

    const streakLimit =
      typeof allowStreak5Fallback === 'number'
        ? allowStreak5Fallback
        : allowStreak5Fallback
        ? 99
        : 4;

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

  // Pre-Book Tahun 1 W5 (09:15–09:45) Klinik (15m) + PKAR (15m) BEFORE Step 1 so the assigned Klinik teacher cannot clash with T2–T6 W5
  autoPairPKARInGrid(grid, academicYear, matrixData);
  DAYS_OF_WEEK.forEach((day) => {
    const t1W5 = grid[1]?.[day]?.['W5'];
    if (t1W5?.teacherCode?.trim()) {
      getAllCellTeacherCodes(t1W5, normalizedPemCode).forEach((t) => {
        ensureTeacherDay(t, day).push({
          day,
          startMinutes: 555,
          endMinutes: 585,
          classId: 'T1',
          slotId: 'W5',
          subjectCode: t1W5.subjectCode || 'KLINIK+PKAR',
        });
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

  const tryPlaceBlockIntact = (
    block: SchedBlock,
    preferredDays?: DayOfWeek[],
    allowSameDayDuplicate = false,
    allowStreak5Fallback: boolean | number = false,
    bypassDailySubjectCap = false,
    forbidCrossRecessSameDay = true
  ): boolean => {
    const cell = buildCellFromBlock(block);
    const daysOrder = preferredDays || shuffleWithPrng([...DAYS_OF_WEEK], rand);
    let bestCand: { day: DayOfWeek; slots: SlotTimeInfo[]; score: number } | null = null;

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
          if (!canPlaceAt(block.grade, day, candSlots, cell, allowStreak5Fallback)) continue;

          const prevOccupied = i === 0 || grid[block.grade]?.[day]?.[half[i - 1].slotId] !== null;
          let score = prevOccupied ? 3000 - i * 80 : 500 - i * 150;
          if (hIdx === 0) score += 200;
          if (existingSameSub > 0) {
            score -= wouldCreateCrossRecessSplit(block.grade, day, candSlots, block.subjectCode) ? 100000 : 4000;
          }

          const simStreak = getSimulatedMaxHalfDayStreak(day, candSlots, cell);
          if (simStreak >= 6) score -= 25000;
          else if (simStreak === 5) score -= 12000;

          // Keep W1/W2 slightly available on at least 2 non-consecutive days for Step 4 PJ placement
          if (
            block.subjectCode !== 'PJ' &&
            candSlots.some((s) => s.slotId === 'W1' || s.slotId === 'W2')
          ) {
            const w1Occ = grid[block.grade]?.[day]?.['W1'] !== null || candSlots.some((s) => s.slotId === 'W1');
            const w2Occ = grid[block.grade]?.[day]?.['W2'] !== null || candSlots.some((s) => s.slotId === 'W2');
            if (w1Occ && w2Occ) score -= 220;
          }

          if (candSlots.some((s) => s.slotId === 'W10' || (block.grade === 1 && s.slotId === 'W9'))) {
            score -= 350;
          }
          for (const t of getAllCellTeacherCodes(cell, normalizedPemCode)) {
            score -= ensureTeacherDay(t, day).length * 60;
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
    forbidCrossRecessSameDay = true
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
            if (emptyWin.day === d1 && emptyWin.slots.some((s) => targetSlots.includes(s))) continue;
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
              !displacedViolates &&
              !candViolates &&
              canPlaceAt(grade, emptyWin.day, emptyWin.slots, displacedCell, allowStreak5Fallback) &&
              canPlaceAt(grade, d1, targetSlots, cell, allowStreak5Fallback)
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
    forbidCrossRecessSameDay = true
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
      Boolean(c && !c.isLocked && c.subjectCode !== 'PN' && (allowPj || c.subjectCode !== 'PJ'));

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
            !canPlaceAt(grade, e.day, [e.slot], c2, streakLimit)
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
                canPlaceAt(grade, d2, [s2], c1, streakLimit) &&
                canPlaceAt(grade, d1, [s1], cell, streakLimit)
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
      if (block.subjectCode === 'PJ' && e.slot.slotId !== 'W1' && e.slot.slotId !== 'W2') continue;

      // Collect overlapping cells in OTHER grades that block `cell` via a shared teacher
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

      // B1: Try moving blocker into an empty slot in `b.otherGrade`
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
              forbidCrossRecessSameDay,
              forbidCrossRecessSameDay
            ) &&
            canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit) &&
            canPlaceAt(grade, e.day, [e.slot], cell, streakLimit)
          ) {
            bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
            bookSlots(grade, e.day, [e.slot], cell);
            liberated = true;
            break;
          }
        }
      }
      if (liberated) return true;

      // B2: Even when `b.otherGrade` has 0 empty slots, swap `b.cell` with a non-conflicting cell `swapCell` in `b.otherGrade`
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
              forbidCrossRecessSameDay,
              forbidCrossRecessSameDay
            ) &&
            !wouldViolateSameDaySubjectRules(
              b.otherGrade,
              e.day,
              [b.slot],
              swapCell.subjectCode,
              false,
              forbidCrossRecessSameDay,
              forbidCrossRecessSameDay
            ) &&
            canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit) &&
            canPlaceAt(b.otherGrade, e.day, [b.slot], swapCell, streakLimit) &&
            canPlaceAt(grade, e.day, [e.slot], cell, streakLimit)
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
      tryPlaceBlockIntact(block, undefined, false, false, false, true) ||
      tryPlaceWithOneHopSwap(block, false, false, false, false, true) ||
      tryPlaceBlockIntact(block, undefined, true, false, false, true) ||
      tryPlaceWithOneHopSwap(block, true, false, false, false, true)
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

  const deferredFromSteps1To3: SchedBlock[] = [];

  // EXECUTE STEP 0: School-wide T.1–T.6 PM/PAI Parallel Synchronized Blocks (2p -> 1p, 0 clashes, no cross-recess)
  for (const b of step0PmPaiBlocks) {
    placeBlockWithElasticSplit(b, deferredFromSteps1To3);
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
  const otherSingles = allStep4Singles
    .filter((b) => b.subjectCode !== 'PJ' && b.subjectCode !== 'PK')
    .sort((a, b) => b.teacherWeeklyLoad - a.teacherWeeklyLoad);

  const pjDaysByGrade: Record<number, DayOfWeek[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

  // Helper to place PJ into W1 or W2 (including displacing a movable W1/W2 occupant to an open slot)
  const tryPlacePJInSlot = (pj: SchedBlock, targetSlotId: 'W1' | 'W2'): DayOfWeek | null => {
    const cell = buildCellFromBlock(pj);
    const grade = pj.grade;
    const days = shuffleWithPrng([...DAYS_OF_WEEK], rand);

    // 1. Direct empty W1/W2 placement
    for (const day of days) {
      if (pjDaysByGrade[grade].includes(day)) continue;
      if (grade >= 2 && isPJConsecutiveDayViolated(grade, pjDaysByGrade[grade], day)) continue;
      const slot = getRegSlots(grade, day).find((s) => s.slotId === targetSlotId);
      if (slot && canPlaceAt(grade, day, [slot], cell, false)) {
        bookSlots(grade, day, [slot], cell);
        return day;
      }
    }

    // 2. Swap movable W1/W2 occupant into an open slot so PJ gets W1/W2
    for (const day of days) {
      if (pjDaysByGrade[grade].includes(day)) continue;
      if (grade >= 2 && isPJConsecutiveDayViolated(grade, pjDaysByGrade[grade], day)) continue;
      const reg = getRegSlots(grade, day);
      const slotIdx = reg.findIndex((s) => s.slotId === targetSlotId);
      if (slotIdx < 0) continue;
      const slot = reg[slotIdx];
      const occ = grid[grade]?.[day]?.[slot.slotId];
      if (!occ || occ.isLocked || occ.subjectCode === 'PN' || occ.subjectCode === 'PJ') continue;

      const preHalf = reg.filter((s) => s.endMinutes <= 585);
      const occSlots = preHalf.filter(
        (s) => grid[grade]?.[day]?.[s.slotId]?.subjectCode === occ.subjectCode
      );
      if (occSlots.length === 0) continue;

      const len = occSlots.length;
      unbookSlots(grade, day, occSlots);
      if (canPlaceAt(grade, day, [slot], cell, false)) {
        bookSlots(grade, day, [slot], cell);
        let relocated = false;
        for (const d2 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
          if (relocated || d2 === day) continue;
          const reg2 = getRegSlots(grade, d2);
          for (const half2 of [reg2.filter((s) => s.endMinutes <= 585), reg2.filter((s) => s.startMinutes >= 615)]) {
            for (let k = 0; k + len <= half2.length; k++) {
              const win = half2.slice(k, k + len);
              if (
                !wouldViolateSameDaySubjectRules(grade, d2, win, occ.subjectCode, false, true, true) &&
                canPlaceAt(grade, d2, win, occ, false)
              ) {
                bookSlots(grade, d2, win, occ);
                relocated = true;
                break;
              }
            }
            if (relocated) break;
          }
        }
        if (relocated) return day;
        unbookSlots(grade, day, [slot]);
      }
      bookSlots(grade, day, occSlots, occ);
    }
    return null;
  };

  const placeSingleWithZeroSlotGuarantee = (single: SchedBlock, preferredDays?: DayOfWeek[]): boolean => {
    const zeroSameSubDays = DAYS_OF_WEEK.filter(
      (d) => countSubjectPeriodsOnDay(single.grade, d, single.subjectCode) === 0
    );
    const diffDaysPref =
      preferredDays || (zeroSameSubDays.length > 0 ? shuffleWithPrng(zeroSameSubDays, rand) : undefined);

    // 1. STRICT DIFFERENT-DAY PRIORITY (<= 4 consecutive, NO same-day duplicate -> avoids Rentas Rehat W1,W2+W10)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 4, false, true) ||
      tryPlaceWithOneHopSwap(single, false, false, 4, false, true) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 4, false, false, true)
    ) {
      return true;
    }

    // 2. STRICT DIFFERENT-DAY PRIORITY (<= 5 consecutive, STILL NO same-day duplicate)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 5, false, true) ||
      tryPlaceWithOneHopSwap(single, false, true, 5, false, true) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 5, false, false, true)
    ) {
      return true;
    }

    // 3. STRICT DIFFERENT-DAY PRIORITY with relaxed streakLimit = 99 (STILL NO same-day duplicate & 0 clashes)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 99, true, true) ||
      tryPlaceWithOneHopSwap(single, false, true, 99, true, true) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 99, false, true, true)
    ) {
      return true;
    }

    // 4. Same-day merge ONLY inside the SAME half-day & contiguous (forbidCrossRecessSameDay = true)
    if (
      tryPlaceBlockIntact(single, preferredDays, true, 4, false, true) ||
      tryPlaceWithOneHopSwap(single, true, false, 4, false, true) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 4, true, false, true) ||
      tryPlaceBlockIntact(single, preferredDays, true, 5, false, true) ||
      tryPlaceWithOneHopSwap(single, true, true, 5, false, true) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 5, true, false, true)
    ) {
      return true;
    }

    // 5. Bypass daily subject cap on same half-day contiguous (strictly NO cross-recess!)
    if (
      tryPlaceBlockIntact(single, preferredDays, true, 5, true, true) ||
      tryPlaceWithOneHopSwap(single, true, true, 5, true, true) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 5, true, true, true)
    ) {
      return true;
    }

    // 6. Absolute 0-clash, 0-slot-kosong emergency placement:
    //    For split singles (fromSplit === true), strictly forbid placing into the opposite half-day (0 Rentas Rehat).
    if (
      tryPlaceBlockIntact(single, preferredDays, true, 99, true, true) ||
      tryPlaceWithOneHopSwap(single, true, true, 99, true, true) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 99, true, true, true)
    ) {
      return true;
    }
    if (single.fromSplit) {
      return false;
    }
    return (
      tryPlaceBlockIntact(single, preferredDays, true, 99, true, false) ||
      tryPlaceWithOneHopSwap(single, true, true, 99, true, false) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 99, true, true, false)
    );
  };

  const unplacedSingles: SchedBlock[] = [];

  // Place PJ in Step 4
  for (const pj of shuffleWithPrng(pjBlocks, rand)) {
    const placedDay = tryPlacePJInSlot(pj, 'W1') || tryPlacePJInSlot(pj, 'W2');
    if (placedDay) {
      pjDaysByGrade[pj.grade].push(placedDay);
    } else if (!placeSingleWithZeroSlotGuarantee(pj)) {
      unplacedSingles.push(pj);
    }
  }

  // Place PK on the same day as PJ in Step 4
  for (const pk of shuffleWithPrng(pkBlocks, rand)) {
    const pjDays = pjDaysByGrade[pk.grade];
    if (pjDays.length > 0 && tryPlaceBlockIntact(pk, pjDays, false, 4, false)) continue;
    if (pjDays.length > 0 && tryPlaceBlockIntact(pk, pjDays, false, 5, false)) continue;
    if (!placeSingleWithZeroSlotGuarantee(pk)) {
      unplacedSingles.push(pk);
    }
  }

  // Place MZ and all remaining 1-period singles to fill all empty slots (with <= 4 preference -> <= 5 allowed -> 0 slot kosong)
  for (const single of otherSingles) {
    if (!placeSingleWithZeroSlotGuarantee(single)) {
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
          if (!nextCell || nextCell.isLocked) continue;
          unbookSlots(grade, day, [reg[i + 1]]);
          if (
            !wouldViolateSameDaySubjectRules(grade, day, [reg[i]], nextCell.subjectCode, true, true, true) &&
            (canPlaceAt(grade, day, [reg[i]], nextCell, 4) ||
              canPlaceAt(grade, day, [reg[i]], nextCell, 5) ||
              canPlaceAt(grade, day, [reg[i]], nextCell, 99))
          ) {
            bookSlots(grade, day, [reg[i]], nextCell);
            moved = true;
          } else {
            bookSlots(grade, day, [reg[i + 1]], nextCell);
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
          if (!donorCell || donorCell.isLocked) continue;
          if (countSubjectPeriodsOnDay(grade, donorDay, donorCell.subjectCode) > 1) continue;
          if (wouldViolateSameDaySubjectRules(grade, day, [reg[i]], donorCell.subjectCode, false, true, true)) continue;
          unbookSlots(grade, donorDay, [donorSlot]);
          if (
            canPlaceAt(grade, day, [reg[i]], donorCell, 4) ||
            canPlaceAt(grade, day, [reg[i]], donorCell, 5) ||
            canPlaceAt(grade, day, [reg[i]], donorCell, 99)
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

  // Cross-Grade Unblock: Before ever touching forceFillEmptySlotEvenWithClash, if an empty slot (grade, day, slot)
  // only conflicts because teacher T is teaching in `otherGrade` at that same time, swap `otherGrade`'s lesson
  // with another legal slot in `otherGrade` (or empty slot in `otherGrade`) to free teacher T and achieve 0 clashes.
  const tryCrossGradeUnblock = (single: SchedBlock): boolean => {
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

    for (const strictLayout of [true, false]) {
      if (strictLayout === false && single.fromSplit) continue;
      for (const streakLimit of [5, 99]) {
        for (const e of emptySlots) {
          if (
            strictLayout &&
            wouldViolateSameDaySubjectRules(grade, e.day, [e.slot], single.subjectCode, false, true, true)
          ) {
            continue;
          }
          // First check if directly 0-clash placeable (e.g. post-compaction)
          if (canPlaceAt(grade, e.day, [e.slot], cell, streakLimit)) {
            bookSlots(grade, e.day, [e.slot], cell);
            return true;
          }

          // Find overlapping blockers in other grades
          const blockers: Array<{ otherGrade: number; slot: SlotTimeInfo; cell: TimetableCell }> = [];
          for (let og = 1; og <= 6; og++) {
            if (og === grade) continue;
            for (const os of getRegSlots(og, e.day)) {
              if (Math.max(os.startMinutes, e.slot.startMinutes) >= Math.min(os.endMinutes, e.slot.endMinutes))
                continue;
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
          if (!isMovable(b.cell, true)) continue;

          unbookSlots(b.otherGrade, e.day, [b.slot]);

          // Pass A: Move blocker to an empty slot in `b.otherGrade`
          for (const dAlt of DAYS_OF_WEEK) {
            for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
              if (dAlt === e.day && sAlt.slotId === b.slot.slotId) continue;
              if (grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId] !== null) continue;
              if (b.cell.subjectCode === 'PJ' && sAlt.slotId !== 'W1' && sAlt.slotId !== 'W2') continue;
              if (
                strictLayout &&
                wouldViolateSameDaySubjectRules(b.otherGrade, dAlt, [sAlt], b.cell.subjectCode, false, true, true)
              ) {
                continue;
              }
              if (
                canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit) &&
                canPlaceAt(grade, e.day, [e.slot], cell, streakLimit)
              ) {
                bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
                bookSlots(grade, e.day, [e.slot], cell);
                return true;
              }
            }
          }

          // Pass B: Swap `b.cell` with another legal cell `swapCell` inside `b.otherGrade`
          for (const dAlt of DAYS_OF_WEEK) {
            for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
              if (dAlt === e.day && sAlt.slotId === b.slot.slotId) continue;
              const swapCell = grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId];
              if (!isMovable(swapCell, true)) continue;
              if (b.cell.subjectCode === 'PJ' && sAlt.slotId !== 'W1' && sAlt.slotId !== 'W2') continue;
              if (swapCell.subjectCode === 'PJ' && b.slot.slotId !== 'W1' && b.slot.slotId !== 'W2') continue;
              const swapTeachers = getAllCellTeacherCodes(swapCell, normalizedPemCode);
              if (swapTeachers.some((t) => cellTeachers.has(t))) continue;

              unbookSlots(b.otherGrade, dAlt, [sAlt]);
              const layoutSafe =
                !strictLayout ||
                (!wouldViolateSameDaySubjectRules(b.otherGrade, dAlt, [sAlt], b.cell.subjectCode, false, true, true) &&
                  !wouldViolateSameDaySubjectRules(
                    b.otherGrade,
                    e.day,
                    [b.slot],
                    swapCell.subjectCode,
                    false,
                    true,
                    true
                  ));
              if (
                layoutSafe &&
                canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit) &&
                canPlaceAt(b.otherGrade, e.day, [b.slot], swapCell, streakLimit) &&
                canPlaceAt(grade, e.day, [e.slot], cell, streakLimit)
              ) {
                bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
                bookSlots(b.otherGrade, e.day, [b.slot], swapCell);
                bookSlots(grade, e.day, [e.slot], cell);
                return true;
              }
              bookSlots(b.otherGrade, dAlt, [sAlt], swapCell);
            }
          }

          bookSlots(b.otherGrade, e.day, [b.slot], b.cell);
        }
      }
    }
    return false;
  };

  // Guaranteed Fill (0 Slot Kosong Fallback):
  // Strictly avoids clashing slots (clashCount dominates cost by 1,000,000x) and prefers non-cross-recess days first!
  const forceFillEmptySlotEvenWithClash = (single: SchedBlock): boolean => {
    const cell = buildCellFromBlock(single);
    const grade = single.grade;
    const cellTeachers = getAllCellTeacherCodes(cell, normalizedPemCode);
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
        const sameSubCount = countSubjectPeriodsOnDay(grade, day, single.subjectCode);
        const crossPenalty = wouldCreateCrossRecessSplit(grade, day, [s], single.subjectCode)
          ? 500
          : wouldViolateSameDaySubjectRules(grade, day, [s], single.subjectCode, false, true, true)
          ? 200
          : sameSubCount > 0
          ? 100
          : 0;
        const pjPenalty = single.subjectCode !== 'PJ' && (s.slotId === 'W1' || s.slotId === 'W2') ? 5 : 0;
        const streak = getSimulatedMaxHalfDayStreak(day, [s], cell);
        const streakPenalty = streak >= 6 ? 20 : streak === 5 ? 5 : 0;
        // CRITICAL: clashCount MUST strictly dominate so a 0-clash empty slot is ALWAYS chosen over any clashing slot!
        const cost = clashCount * 1_000_000 + crossPenalty + pjPenalty + streakPenalty;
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
      !placeSingleWithZeroSlotGuarantee(single) &&
      !tryCrossGradeUnblock(single) &&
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
  const REPAIR_TIME_BUDGET_MS = 450;

  // Phase 1: Targeted Clash-First Elimination (strictly forbids increasing empty regular slots)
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

            const d1Clean = isGradeDaySubjectLayoutClean(grid, sp.grade, sp.day, academicYear);
            const d2Clean = d2 === sp.day || isGradeDaySubjectLayoutClean(grid, sp.grade, d2, academicYear);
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
    }
    if (!fixedIssue) break;
  }

  // Phase 2: Fast Consecutive Streak Minimization (strictly <= 450ms budget, preserves 0 clashes, 0 empty, & clean same-day layout)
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

  for (let pass = 0; pass < 15; pass++) {
    if (Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
    const curVal = validateTimetable(grid, academicYear, normalizedPemCode);
    if (curVal.consecutive5PlusCount === 0) break;

    const flaggedEntries: Array<{ teacher: string; day: DayOfWeek; streak: number }> = [];
    curVal.consecutive5PlusViolations.forEach((msg) => {
      const m = msg.match(/^Guru\s+([^\s(]+)\s+\((ISNIN|SELASA|RABU|KHAMIS|JUMAAT)/i);
      if (m?.[1] && m?.[2]) {
        const t = m[1].trim().toUpperCase();
        const d = m[2].trim().toUpperCase() as DayOfWeek;
        const st = getTeacherHalfDayStreaks(t, d);
        flaggedEntries.push({ teacher: t, day: d, streak: Math.max(st.pre, st.post) });
      }
    });
    flaggedEntries.sort((a, b) => b.streak - a.streak);
    const flaggedTeachers = new Set(flaggedEntries.map((e) => e.teacher));
    if (flaggedTeachers.size === 0) break;

    let improved = false;
    for (let grade = 1; grade <= 6 && !improved; grade++) {
      for (const d1 of DAYS_OF_WEEK) {
        if (improved || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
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
          if (improved || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
          const c1 = grid[grade]?.[d1]?.[s1.slotId];
          if (!c1 || c1.isLocked || c1.subjectCode === 'PN') continue;
          const c1Teachers = getAllCellTeacherCodes(c1, normalizedPemCode);
          if (!c1Teachers.some((t) => flaggedTeachers.has(t))) continue;

          for (const d2 of DAYS_OF_WEEK) {
            if (improved || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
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

              const affectedTeachers = Array.from(
                new Set([...c1Teachers, ...getAllCellTeacherCodes(c2, normalizedPemCode)])
              );
              const beforeScore = affectedTeachers.reduce((acc, t) => {
                const st1 = getTeacherHalfDayStreaks(t, d1);
                const st2 = d2 === d1 ? { pre: 0, post: 0 } : getTeacherHalfDayStreaks(t, d2);
                const pen = (v: number) => (v >= 6 ? 100 + v : v === 5 ? 10 : 0);
                return acc + pen(st1.pre) + pen(st1.post) + pen(st2.pre) + pen(st2.post);
              }, 0);

              grid[grade][d1][s1.slotId] = c2;
              grid[grade][d2][s2.slotId] = c1;

              const layoutOk =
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
                const pen = (v: number) => (v >= 6 ? 100 + v : v === 5 ? 10 : 0);
                return acc + pen(st1.pre) + pen(st1.post) + pen(st2.pre) + pen(st2.post);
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
const AUTO_SCHEDULE_TIME_BUDGET_MS = 1500;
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

    // Co-Primary Hard Gates:
    // 1) 0 Empty Slots & 0 Unplaced (unplaced.length === 0 && emptyCount === 0 && middleGaps === 0)
    // 2) 0 Real-Clock Clashes (clashes.length === 0)
    // 3) 0 Cross-Recess (Rentas Rehat) Splits
    // 4) Hard ceiling <= 5 consecutive (0 sessions >= 6)
    // 5) Soft preference <= 4 consecutive (avoid 5 consecutive whenever possible)
    const zeroClashes = cand.clashes.length === 0;
    const zeroEmpty = cand.unplaced.length === 0 && emptyCount === 0 && cand.audit.middleGaps === 0;
    const score =
      (zeroClashes && zeroEmpty ? 2_000_000_000 : 0) +
      (zeroClashes ? 500_000_000 : -cand.clashes.length * 500_000_000) +
      (zeroEmpty ? 500_000_000 : -(cand.unplaced.length + emptyCount + cand.audit.middleGaps) * 500_000_000) +
      (cand.audit.consecutive6PlusViolations === 0
        ? 100_000_000
        : -cand.audit.consecutive6PlusViolations * 50_000_000) -
      cand.audit.crossRecessViolations * 40_000_000 -
      cand.audit.nonContiguousSameDayViolations * 35_000_000 -
      cand.audit.subjectDailyPeriodCapViolations * 25_000_000 +
      (cand.audit.consecutive5OnlyViolations === 0
        ? 15_000_000
        : -cand.audit.consecutive5OnlyViolations * 2_500_000) +
      cand.audit.intactBlockBonus * 100 -
      cand.audit.pjConsecutiveViolations * 80_000 -
      cand.audit.pjSlotViolations * 40_000 -
      cand.audit.pkNotSameDayAsPjViolations * 60_000 -
      cand.audit.spreadPenalty;

    if (!best || score > best.score) best = { ...cand, emptyCount, score };
    if (
      attempt >= 3 &&
      zeroClashes &&
      zeroEmpty &&
      cand.audit.crossRecessViolations === 0 &&
      cand.audit.nonContiguousSameDayViolations === 0 &&
      cand.audit.subjectDailyPeriodCapViolations === 0 &&
      cand.audit.consecutive5PlusViolations === 0 &&
      cand.audit.pjConsecutiveViolations === 0 &&
      cand.audit.pjSlotViolations === 0 &&
      cand.audit.pkNotSameDayAsPjViolations === 0
    ) {
      break;
    }
  }

  let finalGrid = best!.grid;
  let validation = validateTimetable(finalGrid, academicYear, normalizedPemCode);
  const hasSameDayIssues = getSameDaySubjectViolationsFast(finalGrid, academicYear).length > 0;
  if (!validation.isValid || validation.consecutive5OnlyCount > 0 || validation.crossRecessCount > 0 || hasSameDayIssues) {
    const repaired = repairScheduleViolations(finalGrid, academicYear, normalizedPemCode);
    finalGrid = repaired.grid;
    validation = repaired.validation;
  }
  return { grid: finalGrid, clashes: validation.clashes, unplaced: best!.unplaced, validation };
}
