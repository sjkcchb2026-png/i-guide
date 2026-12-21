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
  hydrateSchedulePemulihanLinks,
} from '../../utils/lampiranData';
import { OFFICIAL_TEACHERS } from '../../constants/officialRoster';
import { getEffectiveMatrixRowPeriods, hasAnyTeacherAssigned } from '../../constants/defaultCurriculumMatrix';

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
  pmPaiFragmentedDays: number;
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
  isLocked?: boolean;
}

const CORE_SUBJECTS = new Set(['BC', 'BM', 'BI', 'MT', 'SN', 'AM']);
const EXCLUDED_STREAK_SUBJECTS = new Set(['PN', 'MEMBACA', 'KEROHANIAN', 'TASMIK', 'TAS', 'PKAR']);
const KLINIK_CODES = new Set(['KLIBM', 'KLIBI', 'KLIMT', 'KLISN', 'KLIBC']);
const isKlinikAnchorCode = (scRaw: string | undefined): boolean => {
  const sc = (scRaw || '').trim().toUpperCase();
  return sc === 'KLINIK' || sc.startsWith('KLI');
};

/**
 * Automatically identifies administrator tier (Principal GB vs Vice Principals PK1/PK HEM/PK KK vs Regular Teacher).
 * Supports co-teaching codes like "TYM/LCI" and custom position maps.
 */
export function classifyTeacherAdminTier(
  rawTeacherCode: string,
  customPositions?: Record<string, string>
): AdminRoleTier {
  const raw = (rawTeacherCode || '').trim().toUpperCase();
  if (!raw) return 'REGULAR';

  const parts = raw
    .split(/[\/,&+]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return 'REGULAR';

  const classifySingle = (code: string): AdminRoleTier => {
    if (customPositions) {
      const customVal = (
        customPositions[code] ??
        customPositions[code.toLowerCase()] ??
        Object.entries(customPositions).find(([k]) => k.trim().toUpperCase() === code)?.[1] ??
        ''
      )
        .trim()
        .toUpperCase();
      if (customVal) {
        if (
          customVal === 'GB' ||
          customVal.includes('GURU BESAR') ||
          customVal.includes('PRINCIPAL') ||
          customVal.includes('PENGETUA')
        ) {
          return 'PRINCIPAL';
        }
        if (
          customVal.startsWith('PK') ||
          customVal.startsWith('GPK') ||
          customVal.includes('PENOLONG KANAN')
        ) {
          return 'VICE_PRINCIPAL';
        }
        return 'REGULAR';
      }
    }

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
  };

  let best: AdminRoleTier = 'REGULAR';
  for (const part of parts) {
    const tier = classifySingle(part);
    if (tier === 'PRINCIPAL') return 'PRINCIPAL';
    if (tier === 'VICE_PRINCIPAL') best = 'VICE_PRINCIPAL';
  }
  return best;
}

export function getTeacherAdminTier(
  rawTeacherCode: string,
  customPositions?: Record<string, string>
): AdminRoleTier {
  return classifyTeacherAdminTier(rawTeacherCode, customPositions);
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

const T1_DAILY_KLINIK_PLAN: Array<{ day: DayOfWeek; code: 'KLIBM' | 'KLIBC' | 'KLIMT' | 'KLISN'; name: string }> = [
  { day: 'ISNIN', code: 'KLIBM', name: 'KLINIK BAHASA MELAYU' },
  { day: 'SELASA', code: 'KLIBC', name: 'KLINIK BAHASA CINA' },
  { day: 'RABU', code: 'KLIMT', name: 'KLINIK MATEMATIK' },
  { day: 'KHAMIS', code: 'KLISN', name: 'KLINIK SAINS' },
];

export function autoPairPKARInGrid(
  grid: ScheduleGrid,
  academicYear: string = '2027',
  matrixData?: SubjectAllocationRow[],
  preferMatrixTeachers: boolean = false
): void {
  // Clean up legacy 'PKAR' slot keys on T2-T6 and T1 Mon-Thu (T1 Jumaat keeps 'PKAR' at 09:30-09:45)
  [1, 2, 3, 4, 5, 6].forEach((g) =>
    DAYS_OF_WEEK.forEach((d) => {
      if (g === 1 && d === 'JUMAAT') return;
      if (grid[g]?.[d]?.['PKAR']) delete grid[g][d]['PKAR'];
    })
  );
  // T1 Friday starts directly at 07:00 without Program Kerohanian
  if (grid[1]?.['JUMAAT']?.['MEMBACA']) {
    delete grid[1]['JUMAAT']['MEMBACA'];
  }

  if (!grid[1]) grid[1] = {} as any;
  const activeT1Pool: Array<{
    code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
    name: string;
    teacher: string;
    rem: number;
  }> = [];
  const allMatrixTeachers: string[] = [];
  const hasExplicitMatrix = Array.isArray(matrixData) && matrixData.length > 0;
  (matrixData || []).forEach((r) => {
    const rawCode = (r.subjectCode || '').trim().toUpperCase();
    for (let g = 1; g <= 6; g++) {
      const tRaw = (r.teachers?.[g] || '').trim();
      if (tRaw) {
        tRaw
          .split(/[\/,&+]/)
          .map((x) => x.trim().toUpperCase())
          .filter(Boolean)
          .forEach((t) => {
            if (!isPaiOrGpiTeacher({ code: t }) && !allMatrixTeachers.includes(t)) {
              allMatrixTeachers.push(t);
            }
          });
      }
    }
    if (!KLINIK_CODES.has(rawCode)) return;
    const code = rawCode as 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
    const p = Number(r.periods?.[1] || 0);
    const rawTeacher = (r.teachers?.[1] || '').trim().toUpperCase();
    if (p > 0) {
      const planMeta = T1_DAILY_KLINIK_PLAN.find((x) => x.code === code);
      activeT1Pool.push({
        code,
        name: planMeta?.name || getSubjectFullName(code, r.subjectName || 'PROGRAM KLINIK'),
        teacher: rawTeacher,
        rem: Math.max(1, Math.round(p)),
      });
    }
  });

  const isTeacherFreeAtT1W5 = (tCode: string, day: DayOfWeek): boolean => {
    const clean = tCode.trim().toUpperCase();
    if (!clean) return false;
    for (let og = 2; og <= 6; og++) {
      for (const s of getGradeDaySlots(og, day, academicYear)) {
        if (s.isRecess || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK' || s.slotId === 'PKAR') continue;
        if (Math.max(s.startMinutes, 555) >= Math.min(s.endMinutes, 585)) continue;
        const oc = grid[og]?.[day]?.[s.slotId];
        if (!oc || oc.subjectCode === 'PN') continue;
        if (getAllCellTeacherCodes(oc).includes(clean)) return false;
      }
    }
    return true;
  };

  const getTeacherDayLoadExclT1W5 = (tCode: string, day: DayOfWeek): number => {
    const clean = tCode.trim().toUpperCase();
    if (!clean) return 0;
    let load = day === 'SELASA' ? 1 : 0;
    for (let og = 1; og <= 6; og++) {
      for (const s of getGradeDaySlots(og, day, academicYear)) {
        if (s.isRecess || s.slotId === 'MEMBACA' || s.slotId === 'PKAR') continue;
        if (og === 1 && day !== 'JUMAAT' && s.slotId === 'W5') continue;
        const oc = grid[og]?.[day]?.[s.slotId];
        if (!oc || oc.subjectCode === 'PN') continue;
        if (getAllCellTeacherCodes(oc).includes(clean)) {
          load += 1;
        }
      }
    }
    return load;
  };

  const isSafeW5Teacher = (tCode: string, day: DayOfWeek, allowExplicitGpi = false): boolean => {
    const clean = tCode.trim().toUpperCase();
    if (!clean || (!allowExplicitGpi && isPaiOrGpiTeacher({ code: clean }))) return false;
    return isTeacherFreeAtT1W5(clean, day) && getTeacherDayLoadExclT1W5(clean, day) + 1.0 <= 8.0 + 1e-6;
  };

  const isFreeW5Teacher = (tCode: string, day: DayOfWeek, allowExplicitGpi = false): boolean => {
    const clean = tCode.trim().toUpperCase();
    if (!clean || (!allowExplicitGpi && isPaiOrGpiTeacher({ code: clean }))) return false;
    return isTeacherFreeAtT1W5(clean, day);
  };

  // Build strictly ONLY the configured Tahun 1 Klinik units (0..4) — NEVER fabricate missing Klinik subjects
  type KlinikUnit = {
    code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
    name: string;
    teacher: string;
    explicitTeacher: boolean;
  };
  const monThuDays: DayOfWeek[] = ['ISNIN', 'SELASA', 'RABU', 'KHAMIS'];
  const units: KlinikUnit[] = [];
  if (hasExplicitMatrix) {
    const poolRem = activeT1Pool.map((p) => ({ ...p }));
    // Pass 1: Add each canonical active Klinik subject once
    for (const meta of T1_DAILY_KLINIK_PLAN) {
      const pItem = poolRem.find((x) => x.code === meta.code && x.rem > 0);
      if (pItem && units.length < 4) {
        pItem.rem -= 1;
        units.push({
          code: pItem.code,
          name: pItem.name,
          teacher: pItem.teacher,
          explicitTeacher: Boolean(pItem.teacher),
        });
      }
    }
    // Pass 2: Add remaining configured Klinik units (e.g., KLIBI or repeated counts) up to 4 — NO padding
    while (units.length < 4) {
      const extra = poolRem.find((x) => x.rem > 0);
      if (!extra) break;
      extra.rem -= 1;
      units.push({
        code: extra.code,
        name: extra.name,
        teacher: extra.teacher,
        explicitTeacher: Boolean(extra.teacher),
      });
    }
  } else {
    // No matrix provided: reconstruct strictly from existing isAutoPKAR W5 cells without fabricating new Klinik periods
    for (const d of monThuDays) {
      const w5 = grid[1]?.[d]?.['W5'];
      if (!w5 || (!w5.isAutoPKAR && !w5.klinikSubjectCode && !(w5.subjectCode || '').includes('+PKAR'))) {
        continue;
      }
      const rawKc = (w5.klinikSubjectCode || (w5.subjectCode || '').replace(/\+PKAR$/, '')).trim().toUpperCase();
      if (!KLINIK_CODES.has(rawKc)) continue;
      const kc = rawKc as 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
      const kt = (w5.teacherCode || '').trim().toUpperCase();
      const meta = T1_DAILY_KLINIK_PLAN.find((m) => m.code === kc);
      if (units.length < 4) {
        units.push({
          code: kc,
          name: meta?.name || getSubjectFullName(kc, 'PROGRAM KLINIK'),
          teacher: kt,
          explicitTeacher: Boolean(kt),
        });
      }
    }
  }

  // Clear stale autoPKAR W5 slots if 0 Klinik periods are configured; never overwrite regular non-PKAR lessons
  if (units.length === 0) {
    monThuDays.forEach((day) => {
      const existingW5 = grid[1]?.[day]?.['W5'];
      if (existingW5 && (existingW5.isAutoPKAR || (existingW5.subjectCode || '').includes('+PKAR'))) {
        grid[1][day]['W5'] = null;
      }
    });
  } else {
    // Injective permutation of k (= units.length <= 4) units onto eligible Mon–Thu W5 slots
    const k = units.length;
    let bestDayUnitIdx: Array<number | null> = monThuDays.map((_, idx) => (idx < k ? idx : null));
    let bestPermScore = -Infinity;
    const curAssign: Array<number | null> = [null, null, null, null];
    const usedDays = [false, false, false, false];

    const evalAssign = () => {
      let sc = 0;
      for (let dIdx = 0; dIdx < 4; dIdx++) {
        const uIdx = curAssign[dIdx];
        const day = monThuDays[dIdx];
        const existingW5 = grid[1]?.[day]?.['W5'];
        const isExistingRegular = Boolean(
          existingW5 &&
            !existingW5.isAutoPKAR &&
            !existingW5.klinikSubjectCode &&
            !(existingW5.subjectCode || '').includes('+PKAR')
        );
        if (uIdx === null) {
          if (isExistingRegular) sc += 50_000;
          continue;
        }
        if (isExistingRegular) sc -= 200_000;
        const u = units[uIdx];
        const exCode =
          existingW5?.isAutoPKAR && existingW5.klinikSubjectCode
            ? existingW5.klinikSubjectCode.trim().toUpperCase()
            : '';
        const exT = existingW5?.isAutoPKAR ? (existingW5.teacherCode || '').trim().toUpperCase() : '';
        const t = u.teacher || (!u.explicitTeacher ? exT : '');
        if (t) {
          const allowGpi = u.explicitTeacher || isPaiOrGpiTeacher({ code: t });
          if (isFreeW5Teacher(t, day, allowGpi)) sc += 100_000;
          if (isSafeW5Teacher(t, day, allowGpi)) sc += 10_000;
          sc -= Math.round(getTeacherDayLoadExclT1W5(t, day) * 10);
        }
        if (!preferMatrixTeachers && exCode === u.code && exT && (u.teacher === exT || !u.teacher)) {
          sc += 500;
        }
        if (T1_DAILY_KLINIK_PLAN[dIdx].code === u.code) {
          sc += 100;
        }
      }
      if (sc > bestPermScore) {
        bestPermScore = sc;
        bestDayUnitIdx = [...curAssign];
      }
    };

    const assignDfs = (unitIdx: number) => {
      if (unitIdx === k) {
        evalAssign();
        return;
      }
      for (let dIdx = 0; dIdx < 4; dIdx++) {
        if (usedDays[dIdx]) continue;
        usedDays[dIdx] = true;
        curAssign[dIdx] = unitIdx;
        assignDfs(unitIdx + 1);
        curAssign[dIdx] = null;
        usedDays[dIdx] = false;
      }
    };
    assignDfs(0);

    monThuDays.forEach((day, dIdx) => {
      if (!grid[1][day]) grid[1][day] = {};
      const existingW5 = grid[1][day]['W5'];
      const uIdx = bestDayUnitIdx[dIdx];
      if (uIdx === null) {
        if (existingW5 && (existingW5.isAutoPKAR || (existingW5.subjectCode || '').includes('+PKAR'))) {
          grid[1][day]['W5'] = null;
        }
        return;
      }
      const u = units[uIdx];
      const chosenCode: string = u.code;
      const chosenName: string = u.name;
      let chosenTeacher = '';

      const existingTeacher = existingW5?.isAutoPKAR ? (existingW5.teacherCode || '').trim().toUpperCase() : '';
      const pickedTeacher = (u.teacher || '').trim().toUpperCase();

      // Collect W4 + all T.1 slot teachers on this day for non-GPI fallback when u.teacher is empty/unsafe
      const w4Candidates: string[] = [];
      const preCell = grid[1][day]['W4'];
      if (preCell && (preCell.subjectCode || '').toUpperCase() !== 'PN' && preCell.teacherCode?.trim()) {
        preCell.teacherCode
          .split('/')
          .map((c) => c.trim().toUpperCase())
          .filter((c) => Boolean(c) && !isPaiOrGpiTeacher({ code: c }))
          .forEach((c) => {
            if (!w4Candidates.includes(c)) w4Candidates.push(c);
          });
      }

      const t1DayCandidates: string[] = [];
      Object.entries(grid[1][day] || {}).forEach(([sid, cell]) => {
        if (sid === 'W5' || sid === 'REHAT' || sid === 'PKAR' || sid === 'MEMBACA' || sid === 'TASMIK') return;
        if (!cell || (cell.subjectCode || '').toUpperCase() === 'PN' || !cell.teacherCode?.trim()) return;
        cell.teacherCode
          .split('/')
          .map((c) => c.trim().toUpperCase())
          .filter((c) => Boolean(c) && !isPaiOrGpiTeacher({ code: c }))
          .forEach((c) => {
            if (!t1DayCandidates.includes(c)) t1DayCandidates.push(c);
          });
      });

      // Priority 1: Use matched unit's explicit teacher if safe (allows explicit GPI such as MFA on KLIBM!)
      if (pickedTeacher && isSafeW5Teacher(pickedTeacher, day, u.explicitTeacher)) {
        chosenTeacher = pickedTeacher;
      } else if (
        !preferMatrixTeachers &&
        existingTeacher &&
        isSafeW5Teacher(existingTeacher, day, isPaiOrGpiTeacher({ code: existingTeacher }))
      ) {
        chosenTeacher = existingTeacher;
      }

      // Priority 2: Clash-free fallback using pickedTeacher even if >8.0, or safe fallback teacher while keeping chosenCode!
      if (!chosenTeacher) {
        if (pickedTeacher && isFreeW5Teacher(pickedTeacher, day, u.explicitTeacher)) {
          chosenTeacher = pickedTeacher;
        } else {
          const safeOther =
            w4Candidates.find((c) => isSafeW5Teacher(c, day, false)) ||
            t1DayCandidates.find((c) => isSafeW5Teacher(c, day, false)) ||
            allMatrixTeachers.find((c) => isSafeW5Teacher(c, day, false));
          if (safeOther) {
            chosenTeacher = safeOther;
          } else if (
            existingTeacher &&
            isFreeW5Teacher(existingTeacher, day, isPaiOrGpiTeacher({ code: existingTeacher }))
          ) {
            chosenTeacher = existingTeacher;
          } else {
            chosenTeacher =
              w4Candidates.find((c) => isFreeW5Teacher(c, day, false)) ||
              t1DayCandidates.find((c) => isFreeW5Teacher(c, day, false)) ||
              allMatrixTeachers.find((c) => isFreeW5Teacher(c, day, false)) ||
              pickedTeacher;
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

  // Tahun 1 Jumaat PKAR (09:30–09:45, 570–585, 0.5 waktu): assigned to Cikgu Jenny (JW) when available, clash-free
  if (!grid[1]['JUMAAT']) grid[1]['JUMAAT'] = {};
  const existingFriPkar = grid[1]['JUMAAT']['PKAR'];
  const existingFriPkarT = (existingFriPkar?.teacherCode || '').trim().toUpperCase();
  const matrixHasJW = !matrixData || allMatrixTeachers.length === 0 || allMatrixTeachers.includes('JW');
  const isTeacherFreeAtT1FriPkar = (tCode: string): boolean => {
    const clean = tCode.trim().toUpperCase();
    if (!clean || isPaiOrGpiTeacher({ code: clean })) return false;
    for (let og = 2; og <= 6; og++) {
      for (const s of getGradeDaySlots(og, 'JUMAAT', academicYear)) {
        if (s.isRecess || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK' || s.slotId === 'PKAR') continue;
        if (Math.max(s.startMinutes, 570) >= Math.min(s.endMinutes, 585)) continue;
        const oc = grid[og]?.['JUMAAT']?.[s.slotId];
        if (!oc || oc.subjectCode === 'PN') continue;
        if (getAllCellTeacherCodes(oc).includes(clean)) return false;
      }
    }
    return true;
  };
  const getFriLoadExclPkar = (tCode: string): number => {
    const clean = tCode.trim().toUpperCase();
    if (!clean) return 0;
    let load = 0;
    for (let og = 1; og <= 6; og++) {
      for (const s of getGradeDaySlots(og, 'JUMAAT', academicYear)) {
        if (s.isRecess || s.slotId === 'MEMBACA' || s.slotId === 'PKAR') continue;
        const oc = grid[og]?.['JUMAAT']?.[s.slotId];
        if (!oc || oc.subjectCode === 'PN') continue;
        if (getAllCellTeacherCodes(oc).includes(clean)) load += oc.periodLength ?? 1;
      }
    }
    return load;
  };
  const isSafeFriPkarTeacher = (tCode: string): boolean =>
    isTeacherFreeAtT1FriPkar(tCode) && getFriLoadExclPkar(tCode) + 0.5 <= 8.0 + 1e-6;

  const friT1Cands: string[] = [];
  Object.entries(grid[1]['JUMAAT'] || {}).forEach(([sid, cell]) => {
    if (sid === 'REHAT' || sid === 'PKAR' || sid === 'MEMBACA' || sid === 'TASMIK') return;
    if (!cell || (cell.subjectCode || '').toUpperCase() === 'PN' || !cell.teacherCode?.trim()) return;
    cell.teacherCode
      .split('/')
      .map((c) => c.trim().toUpperCase())
      .filter((c) => Boolean(c) && !isPaiOrGpiTeacher({ code: c }))
      .forEach((c) => {
        if (!friT1Cands.includes(c)) friT1Cands.push(c);
      });
  });

  let chosenFriPkarT = '';
  if (!preferMatrixTeachers && existingFriPkarT && isSafeFriPkarTeacher(existingFriPkarT)) {
    chosenFriPkarT = existingFriPkarT;
  } else if (matrixHasJW && isSafeFriPkarTeacher('JW')) {
    chosenFriPkarT = 'JW';
  } else if (existingFriPkarT && isSafeFriPkarTeacher(existingFriPkarT)) {
    chosenFriPkarT = existingFriPkarT;
  } else {
    chosenFriPkarT =
      friT1Cands.find((c) => isSafeFriPkarTeacher(c)) ||
      allMatrixTeachers.find((c) => isSafeFriPkarTeacher(c)) ||
      (matrixHasJW && isTeacherFreeAtT1FriPkar('JW') ? 'JW' : '') ||
      (existingFriPkarT && isTeacherFreeAtT1FriPkar(existingFriPkarT) ? existingFriPkarT : '') ||
      friT1Cands.find((c) => isTeacherFreeAtT1FriPkar(c)) ||
      allMatrixTeachers.find((c) => isTeacherFreeAtT1FriPkar(c)) ||
      (matrixHasJW ? 'JW' : allMatrixTeachers[0] || '');
  }

  grid[1]['JUMAAT']['PKAR'] = {
    subjectId: 'pkar_jumaat',
    subjectCode: 'PKAR',
    subjectName: 'PROGRAM PEMBENTUKAN KARAKTER',
    teacherCode: chosenFriPkarT,
    teacherName: chosenFriPkarT,
    periodLength: 0.5,
    isLocked: true,
    isAutoPKAR: true,
  };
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
            periodLength: 2,
            customTime: day === 'RABU' || day === 'KHAMIS' ? '14:15-15:15' : '14:30-15:30',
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
        const sharedList = a.teachers.filter((t) => b.teachers.includes(t));
        if (sharedList.length > 0 && checkIntervalOverlap(a.startMin, a.endMin, b.startMin, b.endMin)) {
          for (const shared of sharedList) {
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
    pmPaiCrossRecessCount = 0,
    pmPaiFragmentedDays = 0;
  let crossRecessViolations = 0,
    nonContiguousSameDayViolations = 0,
    consecutive5OnlyViolations = 0,
    consecutive6PlusViolations = 0,
    tahap1SubjectExcessDays = 0;
  let tahap1Over5Days = 0,
    tahap2SubjectCapViolations = 0,
    subjectDailyPeriodCapViolations = 0,
    fragmentedSubjectViolations = 0;
  let totalDistinctSubjectDays = 0,
    middleGaps = 0,
    intactBlockBonus = 0;
  const NO_FRAGMENT_PAIR_SUBJECTS = new Set(['PSV', 'RBT', 'SEJ', 'MT']);
  const isT1AutoPKARCell = (c: TimetableCell | null | undefined): boolean =>
    Boolean(c && (c.isAutoPKAR || c.klinikSubjectCode || (c.subjectCode || '').includes('+PKAR')));

  const buildWeeklyMapForAudit = (): Map<string, number> => {
    const counts = new Map<string, number>();
    [1, 2, 3, 4, 5, 6].forEach((g) => {
      DAYS_OF_WEEK.forEach((d) => {
        getGradeDaySlots(g, d, academicYear)
          .filter((s) => {
            if (
              s.isRecess ||
              s.slotId === 'PKAR' ||
              s.slotId === 'MEMBACA' ||
              s.slotId === 'TASMIK'
            ) {
              return false;
            }
            if (g === 1 && d !== 'JUMAAT' && s.slotId === 'W5') {
              const cell = grid[1]?.[d]?.['W5'];
              return Boolean(cell && !isT1AutoPKARCell(cell));
            }
            return !s.isSpecialLocked;
          })
          .forEach((s) => {
            const c = grid[g]?.[d]?.[s.slotId];
            if (!c || !c.subjectCode) return;
            const sc = c.subjectCode.trim().toUpperCase();
            if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return;
            const k = `${g}_${sc}`;
            counts.set(k, (counts.get(k) || 0) + 1);
          });
      });
    });
    return counts;
  };
  const gridWeeklyCounts = buildWeeklyMapForAudit();
  const violations: string[] = [];
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const pjDays: string[] = [],
      pkDays: string[] = [];
    let pmPaiDaysCount = 0,
      pmPaiTotalPeriods = 0;
    const pairSingleDaysBySubj = new Map<string, number>();
    DAYS_OF_WEEK.forEach((day) => {
      const regSlots = getGradeDaySlots(grade, day, academicYear).filter((s) => {
        if (s.isRecess || s.slotId === 'PKAR' || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK') {
          return false;
        }
        if (grade === 1 && day !== 'JUMAAT' && s.slotId === 'W5') {
          const w5Cell = grid[1]?.[day]?.['W5'];
          return Boolean(w5Cell && !isT1AutoPKARCell(w5Cell));
        }
        return true;
      });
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
        if (!EXCLUDED_STREAK_SUBJECTS.has(sc) && !isKlinikAnchorCode(sc)) {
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
          if (cell.isPemulihan && cell.pemulihanPeriodLength !== undefined) {
            const pemT = resolveCellPemulihanTeacher(cell, safePemCode);
            const pemLen = cell.pemulihanPeriodLength;
            const pemSc = (cell.pemulihanSubjectCode || 'KLINIK').toUpperCase();
            if (pemT) addWorkloadForTeacher(pemT, pemLen, pemSc);
          }
        }
      });
      // Tahun 1 W5 Isnin–Khamis Klinik + PKAR (09:15–09:45 = 1.0w); skip if W5 holds a regular non-autoPKAR lesson (already counted above)
      if (grade === 1 && day !== 'JUMAAT') {
        const t1W5 = grid[1]?.[day]?.['W5'];
        if (t1W5?.teacherCode && isT1AutoPKARCell(t1W5)) {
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
      } else if (grade === 1 && day === 'JUMAAT') {
        const t1Pkar = grid[1]?.['JUMAAT']?.['PKAR'];
        if (t1Pkar?.teacherCode) {
          const pkarLen = t1Pkar.periodLength ?? 0.5;
          getAllCellTeacherCodes(t1Pkar, safePemCode).forEach((t) => {
            if (!dailyMap[t]) dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
            dailyMap[t]['JUMAAT'] += pkarLen;
          });
        }
      }
      daySubPos.forEach((subSlots, sc) => {
        const isPmPai = sc === 'PM/PAI' || sc === 'PM' || sc === 'PAI';
        if (subSlots.length >= 2) {
          const hasPreSub = subSlots.some((s) => s.endMinutes <= 585);
          const hasPostSub = subSlots.some((s) => s.startMinutes >= 615);
          if (hasPreSub && hasPostSub) {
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
        const weeklyForSub = gridWeeklyCounts.get(`${grade}_${sc}`) || 0;
        const maxDailyCap = weeklyForSub > 0 ? getMaxDailyPeriodsForSubject(weeklyForSub, sc) : getMaxDailyPeriodsForSubject(sc);
        if (subSlots.length > maxDailyCap) subjectDailyPeriodCapViolations++;
        if (NO_FRAGMENT_PAIR_SUBJECTS.has(sc) && subSlots.length === 1) {
          pairSingleDaysBySubj.set(sc, (pairSingleDaysBySubj.get(sc) || 0) + 1);
        }
      });
      const pmPaiOnDay =
        (daySubPos.get('PM/PAI')?.length || 0) +
        (daySubPos.get('PM')?.length || 0) +
        (daySubPos.get('PAI')?.length || 0);
      if (pmPaiOnDay > 0) {
        pmPaiDaysCount++;
        pmPaiTotalPeriods += pmPaiOnDay;
      }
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
    if (pmPaiTotalPeriods > 0) {
      const expectedPmPaiDays = pmPaiTotalPeriods === 5 ? 2 : Math.ceil(pmPaiTotalPeriods / 2);
      pmPaiFragmentedDays += Math.max(0, pmPaiDaysCount - expectedPmPaiDays);
    }
    pairSingleDaysBySubj.forEach((singleDays) => {
      if (singleDays >= 2) {
        fragmentedSubjectViolations += Math.floor(singleDays / 2);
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
    pmPaiFragmentedDays,
    crossRecessViolations,
    nonContiguousSameDayViolations,
    consecutive5PlusViolations,
    consecutive5OnlyViolations,
    consecutive6PlusViolations,
    tahap1SubjectExcessDays,
    tahap1Over5Days,
    tahap2SubjectCapViolations,
    subjectDailyPeriodCapViolations,
    fragmentedSubjectViolations,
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
  if (b.isLocked) cell.isLocked = true;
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
  if (cell.isPemulihan && cell.pemulihanPeriodLength !== undefined) {
    const pemT = resolveCellPemulihanTeacher(cell, normalizedPemCode);
    const pemLen = cell.pemulihanPeriodLength;
    if (pemT) addForRaw(pemT, pemLen);
  }
  return weights;
}

function runSingleScheduleAttempt(
  matrixData: SubjectAllocationRow[],
  classTeachers: Record<number, string>,
  academicYear: string,
  seed: number,
  normalizedPemCode?: string,
  teacherPositions?: Record<string, string>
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
  let allowT1EmptyW5AsReg = false;
  const getRegSlots = (grade: number, day: DayOfWeek): SlotTimeInfo[] => {
    const k = `${grade}_${day}`;
    if (!regSlotsCache[k]) {
      regSlotsCache[k] = getGradeDaySlots(grade, day, academicYear).filter((s) => {
        if (s.isRecess || s.slotId === 'PKAR' || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK') {
          return false;
        }
        if (grade === 1 && day !== 'JUMAAT' && s.slotId === 'W5') {
          const w5 = grid[1]?.[day]?.['W5'];
          return allowT1EmptyW5AsReg && (!w5 || (!w5.isAutoPKAR && !w5.klinikSubjectCode && !(w5.subjectCode || '').includes('+PKAR')));
        }
        return !s.isSpecialLocked;
      });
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

  // Pre-Lock SELASA W1 PN (Perhimpunan) across T1-T6 strictly according to matrixData (if PN = 0, leave open!)
  const pnPeriodsByGrade: Record<number, number> = {};
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const pnRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'PN');
    const tCode = pnRow?.teachers?.[grade]?.trim() || classTeachers[grade]?.trim() || '';
    const pnPeriods = pnRow ? Math.max(0, Number(pnRow.periods?.[grade] ?? 0)) : 1;
    pnPeriodsByGrade[grade] = pnPeriods;
    const w1 = getRegSlots(grade, 'SELASA').find((s) => s.slotId === 'W1');
    if (w1 && pnPeriods > 0) {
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

  // Pre-Book Tahun 1 Isnin–Khamis W5 (09:15–09:45 Klinik+PKAR, strictly only configured Klinik units) & Jumaat PKAR
  const unplacedKlinikLabels: string[] = [];
  autoPairPKARInGrid(grid, academicYear, matrixData);
  // Check whether T1 Klinik periods exceed 4 Mon-Thu W5 slots OR regular T1 periods overflow into unused W5 slots
  {
    const pmpaiRowsPre = matrixData.filter((r) => ['PM', 'PAI', 'PM/PAI'].includes((r.subjectCode || '').trim().toUpperCase()));
    const t1PmPai =
      pmpaiRowsPre.length > 0 ? Math.max(0, ...pmpaiRowsPre.map((r) => Number(r.periods?.[1] || 0))) : 0;
    let t1NonKlinikRegular = t1PmPai;
    let t1KlinikConfigured = 0;
    const t1KlinikOverflowEntries: Array<{ code: string; teacher: string }> = [];
    matrixData.forEach((row) => {
      const sc = (row.subjectCode || '').trim().toUpperCase();
      if (!sc || ['PN', 'MEMBACA', 'KEROHANIAN', 'TASMIK', 'PM', 'PAI', 'PM/PAI'].includes(sc) || sc.startsWith('PKAR')) return;
      const p = Number(row.periods?.[1] || 0);
      if (p <= 0) return;
      if (KLINIK_CODES.has(sc)) {
        const count = Math.round(p);
        t1KlinikConfigured += count;
        const t = (row.teachers?.[1] || '').trim().toUpperCase();
        for (let i = 0; i < count; i++) {
          t1KlinikOverflowEntries.push({ code: sc, teacher: t });
        }
      } else {
        t1NonKlinikRegular += p;
      }
    });
    if (t1KlinikConfigured > 4) {
      t1KlinikOverflowEntries.slice(4).forEach((u) => {
        unplacedKlinikLabels.push(`T.1 ${u.code} (${u.teacher || '-'})`);
      });
    }
    const stdNonPnRegT1 = 45 + (pnPeriodsByGrade[1] === 0 ? 1 : 0);
    if (t1NonKlinikRegular > stdNonPnRegT1 && t1KlinikConfigured < 4) {
      allowT1EmptyW5AsReg = true;
      DAYS_OF_WEEK.forEach((d) => {
        delete regSlotsCache[`1_${d}`];
      });
    }
  }
  DAYS_OF_WEEK.forEach((day) => {
    if (day !== 'JUMAAT') {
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
    } else {
      const t1Pkar = grid[1]?.['JUMAAT']?.['PKAR'];
      if (t1Pkar?.teacherCode?.trim()) {
        const pkarLen = t1Pkar.periodLength ?? 0.5;
        getAllCellTeacherCodes(t1Pkar, normalizedPemCode).forEach((t) => {
          ensureTeacherDay(t, 'JUMAAT').push({
            day: 'JUMAAT',
            startMinutes: 570,
            endMinutes: 585,
            classId: 'T1',
            slotId: 'PKAR',
            subjectCode: 'PKAR',
          });
          addTeacherDayLoad(t, 'JUMAAT', pkarLen);
        });
      }
    }
  });

  // Pre-Lock Tahun 1 Jumaat W5 (Period 43, 09:00–09:30) as BI before Step 1–6 so BI teacher is synced across T1–T6
  let t1FriW5BiPrebooked = 0;
  {
    const biRow = matrixData.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'BI');
    const biTotalT1 = Number(biRow?.periods?.[1] || 0);
    const friW5Slot = getRegSlots(1, 'JUMAAT').find((s) => s.slotId === 'W5');
    if (biRow && biTotalT1 >= 1 && friW5Slot && grid[1]?.['JUMAAT']?.['W5'] === null) {
      const biTeacher = (biRow.teachers?.[1] || '')
        .split(/[\/,&+]/)
        .map((c) => c.trim())
        .filter((c) => Boolean(c) && !isPaiOrGpiTeacher({ code: c }))
        .join('/');
      bookSlots(1, 'JUMAAT', [friW5Slot], {
        subjectId: biRow.id,
        subjectCode: 'BI',
        subjectName: biRow.subjectName || 'Bahasa Inggeris',
        teacherCode: biTeacher,
        teacherName: biTeacher,
        periodLength: 1,
        isLocked: true,
      });
      t1FriW5BiPrebooked = 1;
    }
  }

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

  // Track fixed-slot Klinik blocks (strictly ISNIN W11 12:45-13:15, SELASA W11 12:45-13:15, JUMAAT W8 11:15-11:45)
  // Tahun 2 & 3 Klinik must NEVER attach onto regular lessons (W1..W10).
  const fixedKlinikBlocks: SchedBlock[] = [];
  const KLINIK_FIXED_TARGETS: Array<{ day: DayOfWeek; slotId: string }> = [
    { day: 'ISNIN', slotId: 'W11' },
    { day: 'SELASA', slotId: 'W11' },
    { day: 'JUMAAT', slotId: 'W8' },
  ];

  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const pmRow = pmpaiRows.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PM');
    const paiRow = pmpaiRows.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PAI');
    const combinedRow = pmpaiRows.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PM/PAI');
    const pmP = Number(pmRow?.periods?.[grade] || 0);
    const paiP = Number(paiRow?.periods?.[grade] || 0);
    const combinedP = Number(combinedRow?.periods?.[grade] || 0);
    if (pmP <= 0 && paiP <= 0 && combinedP <= 0) return;

    const totalP = Math.max(pmP, paiP, combinedP);
    const isCombined = (pmP > 0 && paiP > 0) || combinedP > 0;
    const emittedCode = isCombined ? 'PM/PAI' : pmP > 0 ? 'PM' : 'PAI';
    const emittedName = isCombined
      ? 'Pendidikan Moral / Pendidikan Islam'
      : pmP > 0
      ? pmRow?.subjectName || 'Pendidikan Moral'
      : paiRow?.subjectName || 'Pendidikan Islam';
    const relevantRows = isCombined
      ? pmpaiRows.filter((r) => Number(r.periods?.[grade] || 0) > 0)
      : pmP > 0
      ? pmRow
        ? [pmRow]
        : []
      : paiRow
      ? [paiRow]
      : [];

    const uniquePmPaiTeachers: string[] = [];
    relevantRows.forEach((r) => {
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
    const primaryRow = relevantRows[0] || combinedRow || pmRow || paiRow!;
    decomposeSubjectCompactly(emittedCode, totalP, grade).forEach((len, idx) => {
      allBlocks.push({
        id: `${emittedCode.toLowerCase().replace('/', '')}_${grade}_${idx}`,
        grade,
        subjectId: primaryRow.id,
        subjectCode: emittedCode,
        subjectName: emittedName,
        teacherCode: t1,
        teacherName: t1,
        secondaryTeacherCode: t2 && t2 !== t1 ? t2 : undefined,
        length: len,
        adminTier: getTeacherAdminTier(t1, teacherPositions),
        teacherWeeklyLoad: Math.max(getPrimaryTeacherLoad(t1), getPrimaryTeacherLoad(t2 || '')),
      });
    });
  });

  // Tahun 2..6 Klinik scheduling:
  // 100% of configured periods[2..6] MUST count into class schedule & teacher workload!
  // Standalone Klinik blocks (1p or paired 0.5+0.5) are pre-locked strictly into:
  //   1. ISNIN W11 (12:45-13:15)
  //   2. SELASA W11 (12:45-13:15)
  //   3. JUMAAT W8 (11:15-11:45)
  // Excess beyond available open/fixed slots attaches cleanly onto a different teacher's lesson.
  [2, 3, 4, 5, 6].forEach((grade) => {
    const totalOpenClassSlots =
      DAYS_OF_WEEK.reduce((acc, d) => acc + getRegSlots(grade, d).length, 0) -
      (pnPeriodsByGrade[grade] > 0 ? 1 : 0);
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

    let fixedSlotsRemaining = Math.min(
      KLINIK_FIXED_TARGETS.length,
      Math.max(0, totalOpenClassSlots - nonKlinikPeriods)
    );
    const fullUnits: Array<{ code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC'; name: string; teacherCode: string; rowId: string }> = [];
    const halfUnits: Array<{ code: 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC'; name: string; teacherCode: string; rowId: string; len: number }> = [];

    matrixData.forEach((row) => {
      const sc = (row.subjectCode || '').trim().toUpperCase();
      if (!KLINIK_CODES.has(sc)) return;
      const p = Number(row.periods?.[grade] || 0);
      if (p <= 0) return;
      const kCode = sc as 'KLIBM' | 'KLIBI' | 'KLIMT' | 'KLISN' | 'KLIBC';
      const rawT = (row.teachers?.[grade] || '').trim().toUpperCase();
      const tCode = rawT;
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

    // Pair half-units (0.5 + 0.5): match same-teacher pairs first so shared Klinik teachers
    // use 1 fixed slot instead of 2, then pair remaining entries.
    const sameTeacherGroups = new Map<string, typeof halfUnits>();
    halfUnits.forEach((hu) => {
      const k = hu.teacherCode || '';
      const arr = sameTeacherGroups.get(k) || [];
      arr.push(hu);
      sameTeacherGroups.set(k, arr);
    });
    const pairQueue: Array<[typeof halfUnits[number], typeof halfUnits[number]]> = [];
    const leftoverHalfUnits: typeof halfUnits = [];
    sameTeacherGroups.forEach((arr) => {
      for (let i = 0; i + 1 < arr.length; i += 2) {
        pairQueue.push([arr[i], arr[i + 1]]);
      }
      if (arr.length % 2 === 1) {
        leftoverHalfUnits.push(arr[arr.length - 1]);
      }
    });
    for (let i = 0; i + 1 < leftoverHalfUnits.length; i += 2) {
      pairQueue.push([leftoverHalfUnits[i], leftoverHalfUnits[i + 1]]);
    }
    const oddHalf = leftoverHalfUnits.length % 2 === 1 ? leftoverHalfUnits[leftoverHalfUnits.length - 1] : null;

    const pairedBlocks: SchedBlock[] = pairQueue.map(([a, b], i) => {
      const sameTeacher = a.teacherCode && a.teacherCode === b.teacherCode;
      const combinedTeacher = sameTeacher
        ? a.teacherCode
        : [a.teacherCode, b.teacherCode].filter(Boolean).join('/');
      return {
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
        isLocked: true,
      };
    });

    const getFixedTeacherList = (raw: string): string[] =>
      Array.from(
        new Set(
          (raw || '')
            .split(/[\/,&+]/)
            .map((t) => t.trim().toUpperCase())
            .filter(Boolean)
        )
      );
    const fixedTeacherCounts: Record<string, number> = {};
    fixedKlinikBlocks.forEach((fb) => {
      getFixedTeacherList(fb.teacherCode).forEach((t) => {
        fixedTeacherCounts[t] = (fixedTeacherCounts[t] || 0) + 1;
      });
    });
    const canFitFixedTeacherCapacity = (rawTeacher: string): boolean => {
      const ts = getFixedTeacherList(rawTeacher);
      return ts.every((t) => (fixedTeacherCounts[t] || 0) < KLINIK_FIXED_TARGETS.length);
    };
    const recordFixedTeacherCapacity = (rawTeacher: string) => {
      getFixedTeacherList(rawTeacher).forEach((t) => {
        fixedTeacherCounts[t] = (fixedTeacherCounts[t] || 0) + 1;
      });
    };

    const candidateGradeKlinikBlocks: SchedBlock[] = [
      ...fullUnits.map((u, idx) => ({
        id: `klinik_${u.code}_${grade}_${idx}`,
        grade,
        subjectId: u.rowId,
        subjectCode: u.code,
        subjectName: u.name,
        teacherCode: u.teacherCode,
        teacherName: u.teacherCode,
        length: 1,
        periodLength: 1,
        adminTier: getTeacherAdminTier(u.teacherCode, teacherPositions),
        teacherWeeklyLoad: getPrimaryTeacherLoad(u.teacherCode),
        isLocked: true,
      })),
      ...pairedBlocks,
      ...(oddHalf
        ? [
            {
              id: `klinik_half_${oddHalf.code}_${grade}`,
              grade,
              subjectId: oddHalf.rowId,
              subjectCode: oddHalf.code,
              subjectName: oddHalf.name,
              teacherCode: oddHalf.teacherCode,
              teacherName: oddHalf.teacherCode,
              length: 1,
              periodLength: oddHalf.len,
              adminTier: getTeacherAdminTier(oddHalf.teacherCode, teacherPositions),
              teacherWeeklyLoad: getPrimaryTeacherLoad(oddHalf.teacherCode),
              isLocked: true,
            } as SchedBlock,
          ]
        : []),
    ];

    // Place Klinik blocks strictly into the 3 fixed Klinik slots (ISNIN W11, SELASA W11, JUMAAT W8),
    // and explicitly record any unplaceable overflow rather than silently dropping it.
    const deferredSameTeacherBlocks: SchedBlock[] = [];
    candidateGradeKlinikBlocks.forEach((blk) => {
      if (fixedSlotsRemaining >= 1 && canFitFixedTeacherCapacity(blk.teacherCode)) {
        fixedSlotsRemaining -= 1;
        recordFixedTeacherCapacity(blk.teacherCode);
        fixedKlinikBlocks.push(blk);
      } else {
        deferredSameTeacherBlocks.push(blk);
      }
    });
    deferredSameTeacherBlocks.forEach((blk) => {
      if (fixedSlotsRemaining >= 1) {
        fixedSlotsRemaining -= 1;
        recordFixedTeacherCapacity(blk.teacherCode);
        fixedKlinikBlocks.push(blk);
      } else {
        unplacedKlinikLabels.push(`T.${blk.grade} ${blk.subjectCode} (${blk.teacherCode || '-'})`);
      }
    });
  });

  matrixData.forEach((row) => {
    if (handledRowIds.has(row.id)) return;
    const sc = (row.subjectCode || '').trim().toUpperCase();
    if (!sc || ['PN', 'MEMBACA', 'KEROHANIAN', 'TASMIK'].includes(sc) || KLINIK_CODES.has(sc) || sc.startsWith('PKAR')) return;
    [1, 2, 3, 4, 5, 6].forEach((grade) => {
      const rawP = Number(row.periods?.[grade] || 0);
      const totalP =
        grade === 1 && sc === 'BI' && t1FriW5BiPrebooked > 0 ? Math.max(0, rawP - t1FriW5BiPrebooked) : rawP;
      if (totalP <= 0) return;
      const stripGpi = (raw: string) =>
        raw
          .split(/[\/,&+]/)
          .map((c) => c.trim())
          .filter((c) => Boolean(c) && !isPaiOrGpiTeacher({ code: c }))
          .join('/');
      const tCode = stripGpi((row.teachers?.[grade] || '').trim());
      const secCode = stripGpi((row.secondaryTeachers?.[grade] || '').trim());

      const biCap = grade === 1 && sc === 'BI' && t1FriW5BiPrebooked > 0 ? getMaxDailyPeriodsForSubject(rawP, 'BI') : 99;
      let chunks = decomposeSubjectCompactly(sc, totalP, grade);
      if (grade === 1 && sc === 'BI' && t1FriW5BiPrebooked > 0 && chunks.some((len) => len > biCap)) {
        const capped: number[] = [];
        let rem = Math.round(totalP);
        while (rem > 0) {
          const take = Math.min(rem, biCap);
          capped.push(take);
          rem -= take;
        }
        chunks = capped;
      }

      chunks.forEach((len, idx) => {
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
          adminTier: getTeacherAdminTier(tCode, teacherPositions),
          teacherWeeklyLoad: Math.max(getPrimaryTeacherLoad(tCode), getPrimaryTeacherLoad(secCode)),
        });
      });
    });
  });

  // Pre-Lock Fixed Klinik Anchors (T.2–T.6) strictly in ISNIN W11 (12:45–13:15), SELASA W11 (12:45–13:15), JUMAAT W8 (11:15–11:45)
  // via conflict-free backtracking solver BEFORE Step 1 PJ runs.
  if (fixedKlinikBlocks.length > 0) {
    const orderedKlinik = shuffleWithPrng(fixedKlinikBlocks, rand).sort((a, b) => a.grade - b.grade);
    const solveFixedKlinik = (idx: number, dailyCap: number): boolean => {
      if (idx >= orderedKlinik.length) return true;
      const blk = orderedKlinik[idx];
      const cell = buildCellFromBlock(blk);
      const targetOrder = shuffleWithPrng([...KLINIK_FIXED_TARGETS], rand);
      for (const target of targetOrder) {
        const slot = getRegSlots(blk.grade, target.day).find((s) => s.slotId === target.slotId);
        if (!slot) continue;
        if (canPlaceAt(blk.grade, target.day, [slot], cell, 99, dailyCap)) {
          bookSlots(blk.grade, target.day, [slot], cell);
          if (solveFixedKlinik(idx + 1, dailyCap)) return true;
          unbookSlots(blk.grade, target.day, [slot]);
        }
      }
      return false;
    };

    if (!solveFixedKlinik(0, 8.0) && !solveFixedKlinik(0, 99)) {
      // Partial greedy fallback onto empty fixed Klinik targets (still locked strictly in ISNIN W11 / SELASA W11 / JUMAAT W8)
      for (const blk of orderedKlinik) {
        const cell = buildCellFromBlock(blk);
        let placed = false;
        for (const target of shuffleWithPrng([...KLINIK_FIXED_TARGETS], rand)) {
          const slot = getRegSlots(blk.grade, target.day).find((s) => s.slotId === target.slotId);
          if (slot && canPlaceAt(blk.grade, target.day, [slot], cell, 99, 99)) {
            bookSlots(blk.grade, target.day, [slot], cell);
            placed = true;
            break;
          }
        }
        if (!placed) {
          for (const target of KLINIK_FIXED_TARGETS) {
            const slot = getRegSlots(blk.grade, target.day).find((s) => s.slotId === target.slotId);
            if (slot && grid[blk.grade]?.[target.day]?.[target.slotId] === null) {
              bookSlots(blk.grade, target.day, [slot], cell);
              placed = true;
              break;
            }
          }
        }
        if (!placed) {
          unplacedKlinikLabels.push(`T.${blk.grade} ${blk.subjectCode} (${blk.teacherCode || '-'})`);
        }
      }
    }
  }

  // ============================================================================
  // PARTITION INTO EXACT 6-STEP SCHEDULING ORDER
  // ============================================================================
  // Fixed Anchors (pre-locked above):
  //   - SELASA W1 PN (T.1–T.6)
  //   - Tahun 1 W5 (09:15–09:45) Klinik + PKAR
  //   - Fixed Klinik (T.2–T.6): ISNIN W11 (12:45–13:15), SELASA W11 (12:45–13:15), JUMAAT W8 (11:15–11:45)
  // Step 1: School-wide T.1–T.6 PJ (W1 first, then W2; Tahap 2 strictly non-consecutive days).
  // Step 2: School-wide T.1–T.6 PM/PAI parallel synchronized blocks (2p -> 1p, no cross-recess, <=4 consecutive, 0 clashes).
  // Step 3: Regular teachers' core multi-period blocks (BC, BM, BI, MT, SN, AM; highest weekly load first, 3p -> 2p).
  // Step 4: Vice Principals' core multi-period subjects.
  // Step 5: Remaining 2-period subjects (SEJ, RBT, PSV, etc.) + Principal (Guru Besar) blocks.
  // Step 6: Remaining 1-period singles & gap filling (PK on same day as PJ, MZ, and split/single 1p lessons).

  const step1PjBlocks: SchedBlock[] = [];
  const step2PmPaiBlocks: SchedBlock[] = [];
  const step3RegularCoreBlocks: SchedBlock[] = [];
  const step4VPBlocks: SchedBlock[] = [];
  const step5TwoPeriodAndPrincipalBlocks: SchedBlock[] = [];
  const step6SingleBlocks: SchedBlock[] = [];

  const gradeSubjectWeeklyMap = new Map<string, number>();
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const activePmPai = pmpaiRows.filter((r) => (r.periods?.[grade] || 0) > 0);
    if (activePmPai.length > 0) {
      const maxPmPai = Math.max(...activePmPai.map((r) => Number(r.periods?.[grade] || 0)));
      gradeSubjectWeeklyMap.set(`${grade}_PM/PAI`, maxPmPai);
      gradeSubjectWeeklyMap.set(`${grade}_PM`, maxPmPai);
      gradeSubjectWeeklyMap.set(`${grade}_PAI`, maxPmPai);
    }
    matrixData.forEach((row) => {
      const sc = (row.subjectCode || '').trim().toUpperCase();
      const p = Number(row.periods?.[grade] || 0);
      if (sc && p > 0) {
        gradeSubjectWeeklyMap.set(`${grade}_${sc}`, p);
      }
    });
  });

  const getGradeSubjectDailyCap = (grade: number, subjectCode: string): number => {
    const sc = (subjectCode || '').trim().toUpperCase();
    const weekly = gradeSubjectWeeklyMap.get(`${grade}_${sc}`) || 0;
    return weekly > 0 ? getMaxDailyPeriodsForSubject(weekly, sc) : getMaxDailyPeriodsForSubject(sc);
  };

  allBlocks.forEach((b) => {
    const sc = b.subjectCode;
    if (sc === 'PJ') {
      step1PjBlocks.push(b);
      return;
    }
    if (sc === 'PM/PAI' || sc === 'PM' || sc === 'PAI') {
      step2PmPaiBlocks.push(b);
      return;
    }
    if (sc === 'PK' || sc === 'MZ') {
      step6SingleBlocks.push(b);
      return;
    }
    if (b.adminTier === 'PRINCIPAL') {
      if (b.length === 1) step6SingleBlocks.push(b);
      else step5TwoPeriodAndPrincipalBlocks.push(b);
      return;
    }
    if (CORE_SUBJECTS.has(sc)) {
      const isMandatoryFiveDayCap2 =
        (gradeSubjectWeeklyMap.get(`${b.grade}_${sc}`) || 0) >= 10 &&
        getGradeSubjectDailyCap(b.grade, sc) === 2;
      if (b.length === 1) {
        step6SingleBlocks.push(b);
      } else if (b.adminTier === 'VICE_PRINCIPAL' && !isMandatoryFiveDayCap2) {
        step4VPBlocks.push(b);
      } else {
        step3RegularCoreBlocks.push(b);
      }
      return;
    }
    // Non-core 2-period subjects (SEJ, RBT, PSV): promote heavy-load regular teachers (>=28w) into Step 3
    if (b.length >= 2) {
      if (b.adminTier === 'REGULAR' && b.teacherWeeklyLoad >= 28) {
        step3RegularCoreBlocks.push(b);
      } else {
        step5TwoPeriodAndPrincipalBlocks.push(b);
      }
    } else {
      step6SingleBlocks.push(b);
    }
  });

  // Sort Step 2: PM/PAI parallel blocks across T.1–T.6 (2p -> 1p, then weekly load DESC, grade ASC)
  step2PmPaiBlocks.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    if (b.teacherWeeklyLoad !== a.teacherWeeklyLoad) return b.teacherWeeklyLoad - a.teacherWeeklyLoad;
    return a.grade - b.grade;
  });

  // Sort Step 3: 5-day cap-2 subjects first, then dual-teacher (AM), then teacher weekly load DESC
  const teacherJitter: Record<string, number> = {};
  Object.keys(teacherWeeklyLoadMap).forEach((t) => {
    teacherJitter[t] = rand() * 0.4;
  });
  step3RegularCoreBlocks.sort((a, b) => {
    const aFiveDay =
      (a.subjectCode === 'BM' || a.subjectCode === 'BC') &&
      a.length === 2 &&
      (gradeSubjectWeeklyMap.get(`${a.grade}_${a.subjectCode}`) || 0) >= 10 &&
      getGradeSubjectDailyCap(a.grade, a.subjectCode) === 2
        ? 16
        : 0;
    const bFiveDay =
      (b.subjectCode === 'BM' || b.subjectCode === 'BC') &&
      b.length === 2 &&
      (gradeSubjectWeeklyMap.get(`${b.grade}_${b.subjectCode}`) || 0) >= 10 &&
      getGradeSubjectDailyCap(b.grade, b.subjectCode) === 2
        ? 16
        : 0;
    if (bFiveDay !== aFiveDay) return bFiveDay - aFiveDay;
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

  // Sort Step 4: Vice Principals' core subjects by length DESC, weekly load DESC
  step4VPBlocks.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    if (b.teacherWeeklyLoad !== a.teacherWeeklyLoad) return b.teacherWeeklyLoad - a.teacherWeeklyLoad;
    return a.grade - b.grade;
  });

  // Sort Step 5: Remaining 2-period subjects (SEJ, RBT, PSV) & Principal (GB) subjects by length DESC, load DESC
  step5TwoPeriodAndPrincipalBlocks.sort((a, b) => {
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
    if (!bypassDailyCap && combined.length > getGradeSubjectDailyCap(grade, sc)) {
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
  let pjStep1Completed = false;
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
    if (pjStep1Completed) return false;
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

  const getDistinctSubjectGroupsOnDay = (grade: number, day: DayOfWeek, extraSubjectCode?: string): number => {
    const groups = new Set<string>();
    for (const s of getRegSlots(grade, day)) {
      const c = grid[grade]?.[day]?.[s.slotId];
      if (!c || !c.subjectCode) continue;
      const sc = c.subjectCode.trim().toUpperCase();
      if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc) || isKlinikAnchorCode(sc)) continue;
      groups.add(normalizeDistinctSubjectGroup(sc));
    }
    if (extraSubjectCode) {
      const exU = extraSubjectCode.trim().toUpperCase();
      if (exU && exU !== 'PN' && !EXCLUDED_STREAK_SUBJECTS.has(exU) && !isKlinikAnchorCode(exU)) {
        groups.add(normalizeDistinctSubjectGroup(exU));
      }
    }
    return groups.size;
  };

  const tryPlaceBlockIntact = (
    block: SchedBlock,
    preferredDays?: DayOfWeek[],
    allowSameDayDuplicate = false,
    allowStreak5Fallback: boolean | number = false,
    bypassDailySubjectCap = false,
    forbidCrossRecessSameDay = true,
    maxTeacherDailyLoad = 8.0,
    allowedSlotIds?: string[],
    maxDistinctSubjectsOnDay?: number
  ): boolean => {
    const cell = buildCellFromBlock(block);
    const daysOrder = preferredDays || shuffleWithPrng([...DAYS_OF_WEEK], rand);
    let bestCand: { day: DayOfWeek; slots: SlotTimeInfo[]; score: number } | null = null;
    const cellTeacherWeights = getSlotTeacherWeightsForCell(cell, normalizedPemCode);
    const hardDistinctCap = block.grade <= 3 ? 5 : 6;

    for (const day of daysOrder) {
      const existingSameSub = countSubjectPeriodsOnDay(block.grade, day, block.subjectCode);
      if (!allowSameDayDuplicate && existingSameSub > 0) continue;
      if (!bypassDailySubjectCap && existingSameSub + block.length > getGradeSubjectDailyCap(block.grade, block.subjectCode))
        continue;
      const projDistinctCount = getDistinctSubjectGroupsOnDay(block.grade, day, block.subjectCode);
      if (maxDistinctSubjectsOnDay !== undefined && projDistinctCount > maxDistinctSubjectsOnDay) {
        continue;
      }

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
          if (allowedSlotIds && !candSlots.every((s) => allowedSlotIds.includes(s.slotId))) {
            continue;
          }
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
          if (projDistinctCount > hardDistinctCap) {
            score -= 120_000 + (projDistinctCount - hardDistinctCap) * 40_000;
          } else if (block.grade <= 3 && projDistinctCount === 5 && existingSameSub === 0) {
            score -= 1800;
          }
          {
            let emptyBefore = 0;
            for (let k = i - 1; k >= 0 && grid[block.grade]?.[day]?.[half[k].slotId] === null; k--) {
              emptyBefore++;
            }
            let emptyAfter = 0;
            for (
              let k = i + block.length;
              k < half.length && grid[block.grade]?.[day]?.[half[k].slotId] === null;
              k++
            ) {
              emptyAfter++;
            }
            if (block.length === 3) {
              if (block.grade <= 3 && emptyBefore + emptyAfter === 1) score -= 9000;
              else if (emptyBefore === 0 && emptyAfter === 0) score += 2400;
              else if ((emptyBefore === 0 || emptyAfter === 0) && emptyBefore + emptyAfter >= 2) score += 1400;
              else if (emptyBefore % 2 === 0 && emptyAfter % 2 === 0) score += 1200;
              else if (emptyBefore === 1 && emptyAfter === 1) score -= 1800;
            } else if (block.length === 2) {
              const penalizedW2PjT1 =
                block.grade <= 3 &&
                hIdx === 0 &&
                grid[block.grade]?.[day]?.['W2']?.subjectCode === 'PJ' &&
                half.some((s) => s.slotId === 'W5') &&
                countSubjectPeriodsOnDay(block.grade, day, 'PK') === 0;
              if (penalizedW2PjT1) {
                score -= 18000;
              } else if (block.grade <= 3 && emptyBefore + emptyAfter === 1) {
                score -= 7500;
              }
              if (emptyBefore % 2 === 0 && emptyAfter % 2 === 0) {
                score += 1800;
              } else if (emptyBefore % 2 === 1 && emptyAfter % 2 === 1) {
                score -= 2200;
              } else if (emptyBefore % 2 === 0) {
                score += 700;
              } else {
                score -= 1100;
              }
            } else if (block.length === 1) {
              const runLen = emptyBefore + 1 + emptyAfter;
              if (runLen % 2 === 1) {
                if (emptyBefore === 0 && emptyAfter === 0) score += 1600;
                else if (emptyBefore % 2 === 0 && emptyAfter % 2 === 0) score += 950;
                else score -= 1200;
              } else {
                score -= 1600;
              }
            }
          }
          if (existingSameSub > 0) {
            score -= wouldCreateCrossRecessSplit(block.grade, day, candSlots, block.subjectCode) ? 100000 : 4000;
          }
          // Preserve JUMAAT's 2-slot windows across T.1-T.6 for 10w+ daily subjects (BM/BC) first,
          // and prevent 3-period blocks on JUMAAT for heavy >=25w teachers (avoids forced 5-consec Friday pre-recess streak)
          if (day === 'JUMAAT' && block.length >= 2) {
            if (block.grade === 1 && block.length === 3 && hIdx === 0) {
              score -= 65000;
            }
            if (
              block.length === 3 &&
              cellTeacherWeights.some((w) => (teacherWeeklyLoadMap[w.teacher] || 0) >= 25)
            ) {
              score -= 55000;
            }
            const scW = gradeSubjectWeeklyMap.get(`${block.grade}_${block.subjectCode}`) || 0;
            const isFiveDayCap2Self = scW >= 10 && getGradeSubjectDailyCap(block.grade, block.subjectCode) === 2;
            if (!isFiveDayCap2Self) {
              const missingCap2Jumaat = ['BM', 'BC'].some((hSc) => {
                const hw = gradeSubjectWeeklyMap.get(`${block.grade}_${hSc}`) || 0;
                return hw >= 10 && getGradeSubjectDailyCap(block.grade, hSc) === 2 && countSubjectPeriodsOnDay(block.grade, 'JUMAAT', hSc) === 0;
              });
              if (missingCap2Jumaat) score -= 55000;
            }
          }
          // In Step 2, prefer placing a 3p PM/PAI block on a non-Friday day where W2 is PJ so W3-5 / W8-10 absorbs the 3p run cleanly
          if (
            block.length === 3 &&
            block.subjectCode === 'PM/PAI' &&
            block.grade >= 2 &&
            day !== 'JUMAAT' &&
            grid[block.grade]?.[day]?.['W2']?.subjectCode === 'PJ'
          ) {
            score += 5500;
          }

          const simStreak = getSimulatedMaxHalfDayStreak(day, candSlots, cell);
          if (simStreak >= 6) score -= 45000;
          else if (simStreak === 5) score -= 18000;

          // Protect PJ W1/W2 slots before Step 1 completes; after Step 1, PJ is already locked in W1/W2
          const pjNeeded = pjStep1Completed ? 0 : pjCountNeededByGrade[block.grade] || 0;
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

          // Protect PJ teachers' 07:15-08:15 (W1/W2) availability before Step 1 finishes
          if (!pjStep1Completed && block.subjectCode !== 'PJ' && pjTeachersSet.size > 0) {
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
          const hasHeavyTeacherInBlock = cellTeacherWeights.some(
            ({ teacher: t }) => (teacherWeeklyLoadMap[t] || 0) + 1 >= 24
          );
          for (const { teacher, weight } of cellTeacherWeights) {
            const curLoad = getTeacherDayLoad(teacher, day);
            const projLoad = curLoad + weight * candSlots.length;
            const estWeeklyTotal = (teacherWeeklyLoadMap[teacher] || 0) + 1;
            const targetFloor = Math.floor(estWeeklyTotal / 5);
            const minAcceptable = estWeeklyTotal >= 24 ? Math.max(4, targetFloor - 1) : 0;
            const fridayNeedsBoost = day === 'JUMAAT' && estWeeklyTotal >= 24 && curLoad < minAcceptable - 1e-6;
            const daysOver7Other = DAYS_OF_WEEK.filter(
              (d) => d !== day && getTeacherDayLoad(teacher, d) > 7.0 + 1e-6
            ).length;
            if (projLoad > 7.0 + 1e-6) {
              score -= fridayNeedsBoost ? 1200 : daysOver7Other >= 1 ? 26000 : 9500;
            }
            if (projLoad > 7.5 + 1e-6) {
              score -= fridayNeedsBoost ? 1500 : 10000;
            }
            score -= Math.round(curLoad * (fridayNeedsBoost ? 600 : 1400));

            if (estWeeklyTotal >= 24) {
              const minOtherLoad = Math.min(
                ...DAYS_OF_WEEK.filter((d) => d !== day).map((d) => getTeacherDayLoad(teacher, d))
              );
              if (!fridayNeedsBoost && projLoad - minOtherLoad > 2.5 + 1e-6) {
                score -= Math.round((projLoad - minOtherLoad - 2.5) * 4200);
              }
              if (!fridayNeedsBoost && projLoad > targetFloor + 0.5 + 1e-6 && minOtherLoad < targetFloor - 0.5) {
                score -= minOtherLoad < minAcceptable - 1e-6 ? 20000 : 11000;
              }
              if (curLoad < minAcceptable - 1e-6) {
                score += estWeeklyTotal >= 28 ? 18000 : 12000;
              } else if (curLoad < targetFloor - 0.5) {
                score += Math.round((targetFloor - curLoad) * 3800);
              }
              if (day === 'JUMAAT' && curLoad < targetFloor) {
                if (curLoad < minAcceptable - 1e-6) {
                  score += estWeeklyTotal >= 33 ? 48000 : estWeeklyTotal >= 28 ? 30000 : 18000;
                } else {
                  score += estWeeklyTotal >= 28 ? 16000 : 9000;
                }
              }
              // For 33w+ teachers (e.g. DT 35w), keep Friday pre-recess open for 2p+2p (W1-2 + W4-5) instead of 3p blocking W4-5
              if (estWeeklyTotal >= 33 && day === 'JUMAAT' && block.length === 3 && hIdx === 0) {
                score -= 9000;
              }
            } else if (!hasHeavyTeacherInBlock && estWeeklyTotal < 24 && day === 'JUMAAT') {
              // Reserve scarce Friday capacity for heavy teachers unless a 3p block restores odd half-day parity
              const emptyInHalf = half.filter((s) => grid[block.grade]?.[day]?.[s.slotId] === null).length;
              if (block.length === 3 && emptyInHalf % 2 === 1) {
                score += 2500;
              } else {
                score -= 5500;
              }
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
    const hardDistinctCap = grade <= 3 ? 5 : 6;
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

    const wouldBreakHeavyTeacherBalanceMove = (
      movedCell: TimetableCell,
      fromDay: DayOfWeek,
      toDay: DayOfWeek,
      len: number
    ): boolean => {
      if (fromDay === toDay) return false;
      const isPmPaiMoved = ['PM/PAI', 'PM', 'PAI'].includes((movedCell.subjectCode || '').trim().toUpperCase());
      for (const { teacher, weight } of getSlotTeacherWeightsForCell(movedCell, normalizedPemCode)) {
        const estWeekly = (teacherWeeklyLoadMap[teacher] || 0) + 1;
        if (estWeekly < 24) continue;
        const targetFloor = Math.floor(estWeekly / 5);
        const minFloor = targetFloor - 1;
        const curFrom = getTeacherDayLoad(teacher, fromDay);
        const curTo = getTeacherDayLoad(teacher, toDay);
        const afterFrom = curFrom - weight * len;
        const afterTo = curTo + weight * len;
        if (
          isPmPaiMoved &&
          (afterFrom < minFloor - 1e-6 ||
            (fromDay === 'JUMAAT' && afterFrom < targetFloor - 0.5) ||
            (afterTo > curFrom - 1e-6 && afterFrom < targetFloor - 0.5))
        ) {
          return true;
        }
        if (fromDay === 'JUMAAT' && afterFrom < targetFloor - 0.5 && afterTo > afterFrom - 1e-6) {
          return true;
        }
        if (afterFrom < minFloor - 1e-6 && afterTo > afterFrom - 1e-6) {
          return true;
        }
      }
      return false;
    };

    for (const d1 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
      const exSame = countSubjectPeriodsOnDay(grade, d1, block.subjectCode);
      if (!allowSameDayDuplicate && exSame > 0) continue;
      if (!bypassDailySubjectCap && exSame + block.length > getGradeSubjectDailyCap(grade, block.subjectCode)) continue;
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
          if (existingCells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK')) {
            continue;
          }
          const firstSub = existingCells[0]!.subjectCode;
          if (!existingCells.every((c) => c!.subjectCode === firstSub)) continue;

          const isFirstSubPmPai = ['PM/PAI', 'PM', 'PAI'].includes(firstSub.trim().toUpperCase());
          if (!allowSplittingExistingBlock || (isFirstSubPmPai && block.length === 1)) {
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
            if (
              emptyWin.day !== d1 &&
              !bypassDailySubjectCap &&
              getDistinctSubjectGroupsOnDay(grade, emptyWin.day, displacedCell.subjectCode) > hardDistinctCap
            ) {
              continue;
            }
            if (wouldBreakHeavyTeacherBalanceMove(displacedCell, d1, emptyWin.day, targetSlots.length)) {
              continue;
            }
            unbookSlots(grade, d1, targetSlots);
            const candDistinctOk =
              bypassDailySubjectCap ||
              getDistinctSubjectGroupsOnDay(grade, d1, block.subjectCode) <= hardDistinctCap;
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
              candDistinctOk &&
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

    // Intra-half-day compaction for length === 2 when a half-day has >= 2 non-adjacent empty slots (e.g. [A, null, B, null])
    if (block.length === 2) {
      for (const d1 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
        const exSame = countSubjectPeriodsOnDay(grade, d1, block.subjectCode);
        if (!allowSameDayDuplicate && exSame > 0) continue;
        if (!bypassDailySubjectCap && exSame + 2 > getGradeSubjectDailyCap(grade, block.subjectCode)) continue;
        if (
          !bypassDailySubjectCap &&
          getDistinctSubjectGroupsOnDay(grade, d1, block.subjectCode) > hardDistinctCap
        ) {
          continue;
        }
        const reg1 = getRegSlots(grade, d1);
        for (const half1 of [reg1.filter((s) => s.endMinutes <= 585), reg1.filter((s) => s.startMinutes >= 615)]) {
          const emptyCount = half1.filter((s) => grid[grade]?.[d1]?.[s.slotId] === null).length;
          if (emptyCount < 2) continue;
          for (let i = 0; i + 2 <= half1.length; i++) {
            const targetSlots = half1.slice(i, i + 2);
            const occInTarget = targetSlots.filter((s) => grid[grade]?.[d1]?.[s.slotId] !== null);
            if (occInTarget.length !== 1) continue;
            const occSlot = occInTarget[0];
            const occCell = grid[grade]?.[d1]?.[occSlot.slotId];
            if (!occCell || occCell.isLocked || occCell.subjectCode === 'PN' || occCell.subjectCode === 'PJ' || occCell.subjectCode === 'PK') {
              continue;
            }
            if (countSubjectPeriodsOnDay(grade, d1, occCell.subjectCode) > 1) continue;
            const otherEmpties = half1.filter(
              (s) => s.slotId !== targetSlots[0].slotId && s.slotId !== targetSlots[1].slotId && grid[grade]?.[d1]?.[s.slotId] === null
            );
            for (const dstEmpty of otherEmpties) {
              unbookSlots(grade, d1, [occSlot]);
              if (
                !wouldViolateSameDaySubjectRules(grade, d1, [dstEmpty], occCell.subjectCode, false, true, true) &&
                canPlaceAt(grade, d1, [dstEmpty], occCell, allowStreak5Fallback, maxTeacherDailyLoad) &&
                !wouldViolateSameDaySubjectRules(grade, d1, targetSlots, block.subjectCode, bypassDailySubjectCap, forbidCrossRecessSameDay, forbidCrossRecessSameDay) &&
                canPlaceAt(grade, d1, targetSlots, cell, allowStreak5Fallback, maxTeacherDailyLoad)
              ) {
                bookSlots(grade, d1, [dstEmpty], occCell);
                bookSlots(grade, d1, targetSlots, cell);
                return true;
              }
              bookSlots(grade, d1, [occSlot], occCell);
            }
          }
        }
      }
    }

    // Fallback for length === 2: vacate a 2-slot half-day window containing [null, single] or [singleA, singleB]
    if (block.length === 2) {
      for (const d1 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
        const exSame = countSubjectPeriodsOnDay(grade, d1, block.subjectCode);
        if (!allowSameDayDuplicate && exSame > 0) continue;
        if (!bypassDailySubjectCap && exSame + 2 > getGradeSubjectDailyCap(grade, block.subjectCode)) continue;
        const reg1 = getRegSlots(grade, d1);
        for (const half1 of [reg1.filter((s) => s.endMinutes <= 585), reg1.filter((s) => s.startMinutes >= 615)]) {
          for (let i = 0; i + 2 <= half1.length; i++) {
            const targetSlots = half1.slice(i, i + 2);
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
            const occItems: Array<{ slot: SlotTimeInfo; cell: TimetableCell }> = [];
            let windowOk = true;
            for (const s of targetSlots) {
              const oc = grid[grade]?.[d1]?.[s.slotId];
              if (!oc) continue;
              const ocSc = (oc.subjectCode || '').trim().toUpperCase();
              if (
                oc.isLocked ||
                ocSc === 'PN' ||
                ocSc === 'PJ' ||
                ocSc === 'PK' ||
                ocSc === 'PM/PAI' ||
                ocSc === 'PM' ||
                ocSc === 'PAI' ||
                countSubjectPeriodsOnDay(grade, d1, ocSc) > 1
              ) {
                windowOk = false;
                break;
              }
              occItems.push({ slot: s, cell: oc });
            }
            if (!windowOk || occItems.length === 0) continue;

            const movedRecords: Array<{ slot: SlotTimeInfo; cell: TimetableCell; dstDay: DayOfWeek; dstSlot: SlotTimeInfo }> = [];
            occItems.forEach((it) => unbookSlots(grade, d1, [it.slot]));

            let allMoved = true;
            for (const it of occItems) {
              let placedSingle = false;
              for (const dAlt of DAYS_OF_WEEK) {
                if (placedSingle || dAlt === d1) continue;
                if (countSubjectPeriodsOnDay(grade, dAlt, it.cell.subjectCode) > 0) continue;
                if (!bypassDailySubjectCap && getDistinctSubjectGroupsOnDay(grade, dAlt, it.cell.subjectCode) > hardDistinctCap) {
                  continue;
                }
                for (const sAlt of getRegSlots(grade, dAlt)) {
                  if (grid[grade]?.[dAlt]?.[sAlt.slotId] !== null) continue;
                  if (
                    !wouldViolateSameDaySubjectRules(grade, dAlt, [sAlt], it.cell.subjectCode, false, true, true) &&
                    canPlaceAt(grade, dAlt, [sAlt], it.cell, allowStreak5Fallback, maxTeacherDailyLoad)
                  ) {
                    bookSlots(grade, dAlt, [sAlt], it.cell);
                    movedRecords.push({ slot: it.slot, cell: it.cell, dstDay: dAlt, dstSlot: sAlt });
                    placedSingle = true;
                    break;
                  }
                }
              }
              if (!placedSingle) {
                allMoved = false;
                break;
              }
            }

            const candDistinctOk =
              bypassDailySubjectCap ||
              getDistinctSubjectGroupsOnDay(grade, d1, block.subjectCode) <= hardDistinctCap;
            if (
              allMoved &&
              candDistinctOk &&
              canPlaceAt(grade, d1, targetSlots, cell, allowStreak5Fallback, maxTeacherDailyLoad)
            ) {
              bookSlots(grade, d1, targetSlots, cell);
              return true;
            }

            for (let m = movedRecords.length - 1; m >= 0; m--) {
              unbookSlots(grade, movedRecords[m].dstDay, [movedRecords[m].dstSlot]);
            }
            occItems.forEach((it) => bookSlots(grade, d1, [it.slot], it.cell));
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

    const isBreakingTwoPeriodPmPaiInAttempt = (g: number, d: DayOfWeek, scRaw: string | undefined): boolean => {
      const scU = (scRaw || '').trim().toUpperCase();
      if (scU !== 'PM/PAI' && scU !== 'PM' && scU !== 'PAI') return false;
      return countSubjectPeriodsOnDay(g, d, scU) >= 2;
    };

    const isSafeToVacateSingle = (g: number, d: DayOfWeek, sl: SlotTimeInfo, scRaw: string): boolean => {
      const sc = (scRaw || '').toUpperCase();
      if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return true;
      if (isBreakingTwoPeriodPmPaiInAttempt(g, d, sc)) return false;
      const same = getExistingSubjectSlotsOnDay(g, d, sc).filter((x) => x.slotId !== sl.slotId);
      if (same.length <= 1) return true;
      if (doesSlotsCrossRecess(same)) return false;
      const reg = getRegSlots(g, d);
      const idxs = same.map((x) => reg.findIndex((r) => r.slotId === x.slotId)).sort((a, b) => a - b);
      return idxs.every((pos, k) => k === 0 || pos - idxs[k - 1] === 1);
    };

    // Strategy A: 2-hop intra-grade chain (E <- C2 <- C1 <- block) with bounded search budget
    let chainOps = 0;
    const MAX_CHAIN_OPS = 800;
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
          const hardDistinctCap = grade <= 3 ? 5 : 6;
          const distinctEOk =
            bypassDailySubjectCap ||
            getDistinctSubjectGroupsOnDay(grade, e.day, c2.subjectCode) <= hardDistinctCap;
          if (
            !distinctEOk ||
            wouldViolateSameDaySubjectRules(
              grade,
              e.day,
              [e.slot],
              c2.subjectCode,
              bypassDailySubjectCap,
              true,
              true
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
            if (!bypassDailySubjectCap && exSame + 1 > getGradeSubjectDailyCap(grade, block.subjectCode)) continue;

            for (const s1 of getRegSlots(grade, d1)) {
              if (++chainOps > MAX_CHAIN_OPS) break;
              if (d1 === d2 && s1.slotId === s2.slotId) continue;
              if (d1 === e.day && s1.slotId === e.slot.slotId) continue;
              const c1 = grid[grade]?.[d1]?.[s1.slotId];
              if (!isMovableCell(c1)) continue;
              if (!isSafeToVacateSingle(grade, d1, s1, c1.subjectCode)) continue;

              unbookSlots(grade, d1, [s1]);
              const distinctD2Ok =
                bypassDailySubjectCap ||
                getDistinctSubjectGroupsOnDay(grade, d2, c1.subjectCode) <= hardDistinctCap;
              const distinctD1Ok =
                bypassDailySubjectCap ||
                getDistinctSubjectGroupsOnDay(grade, d1, cell.subjectCode) <= hardDistinctCap;
              if (
                distinctD2Ok &&
                distinctD1Ok &&
                !wouldViolateSameDaySubjectRules(
                  grade,
                  d2,
                  [s2],
                  c1.subjectCode,
                  bypassDailySubjectCap,
                  true,
                  true
                ) &&
                !wouldViolateSameDaySubjectRules(
                  grade,
                  d1,
                  [s1],
                  cell.subjectCode,
                  bypassDailySubjectCap,
                  true,
                  true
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
    const MAX_LIB_OPS = 500;
    for (const e of emptySlotsInGrade) {
      if (libOps >= MAX_LIB_OPS) break;
      const exSame = countSubjectPeriodsOnDay(grade, e.day, block.subjectCode);
      if (!allowSameDayDuplicate && exSame > 0) continue;
      if (!bypassDailySubjectCap && exSame + 1 > getGradeSubjectDailyCap(grade, block.subjectCode)) continue;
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
      if (!isMovableCell(b.cell) || isBreakingTwoPeriodPmPaiInAttempt(b.otherGrade, e.day, b.cell.subjectCode)) continue;

      const hardDistinctCapG = grade <= 3 ? 5 : 6;
      const distinctGOk =
        bypassDailySubjectCap ||
        getDistinctSubjectGroupsOnDay(grade, e.day, block.subjectCode) <= hardDistinctCapG;
      if (!distinctGOk) continue;

      unbookSlots(b.otherGrade, e.day, [b.slot]);

      let liberated = false;
      const otherDistinctCap = b.otherGrade <= 3 ? 5 : 6;
      for (const dAlt of DAYS_OF_WEEK) {
        if (liberated || libOps >= MAX_LIB_OPS) break;
        if (!bypassDailySubjectCap && getDistinctSubjectGroupsOnDay(b.otherGrade, dAlt, b.cell.subjectCode) > otherDistinctCap) {
          continue;
        }
        for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
          if (++libOps > MAX_LIB_OPS) break;
          if (dAlt === e.day && sAlt.slotId === b.slot.slotId) continue;
          if (grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId] !== null) continue;
          if (
            !wouldViolatePJRules(b.otherGrade, dAlt, sAlt, b.cell.subjectCode) &&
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
          if (!isMovableCell(swapCell) || isBreakingTwoPeriodPmPaiInAttempt(b.otherGrade, dAlt, swapCell.subjectCode))
            continue;
          const swapTeachers = getAllCellTeacherCodes(swapCell, normalizedPemCode);
          if (swapTeachers.some((t) => cellTeachers.has(t))) continue;

          unbookSlots(b.otherGrade, dAlt, [sAlt]);
          const otherSwapDistinctOk =
            bypassDailySubjectCap ||
            (getDistinctSubjectGroupsOnDay(b.otherGrade, dAlt, b.cell.subjectCode) <= otherDistinctCap &&
              getDistinctSubjectGroupsOnDay(b.otherGrade, e.day, swapCell.subjectCode) <= otherDistinctCap);
          if (
            otherSwapDistinctOk &&
            !wouldViolatePJRules(b.otherGrade, dAlt, sAlt, b.cell.subjectCode) &&
            !wouldViolatePJRules(b.otherGrade, e.day, b.slot, swapCell.subjectCode) &&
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

  const tryCrossGradeUnblockBlock = (
    block: SchedBlock,
    streakLimit = 5,
    maxTeacherDailyLoad = 8.0
  ): boolean => {
    if (block.length < 2) return false;
    const cell = buildCellFromBlock(block);
    const grade = block.grade;
    const cellTeachers = new Set(getAllCellTeacherCodes(cell, normalizedPemCode));
    const hardDistinctCap = grade <= 3 ? 5 : 6;

    const isMovableBlocker = (g: number, d: DayOfWeek, c: TimetableCell | null | undefined): c is TimetableCell => {
      if (!c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK') return false;
      const scU = (c.subjectCode || '').trim().toUpperCase();
      if ((scU === 'PM/PAI' || scU === 'PM' || scU === 'PAI') && countSubjectPeriodsOnDay(g, d, scU) >= 2) {
        return false;
      }
      return countSubjectPeriodsOnDay(g, d, scU) <= 1;
    };

    for (const day of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
      const exSame = countSubjectPeriodsOnDay(grade, day, block.subjectCode);
      if (exSame > 0) continue;
      if (exSame + block.length > getGradeSubjectDailyCap(grade, block.subjectCode)) continue;
      if (getDistinctSubjectGroupsOnDay(grade, day, block.subjectCode) > hardDistinctCap) continue;

      const reg = getRegSlots(grade, day);
      for (const half of [reg.filter((s) => s.endMinutes <= 585), reg.filter((s) => s.startMinutes >= 615)]) {
        for (let i = 0; i + block.length <= half.length; i++) {
          const candSlots = half.slice(i, i + block.length);
          if (candSlots.some((s) => grid[grade]?.[day]?.[s.slotId] !== null)) continue;
          if (wouldViolateSameDaySubjectRules(grade, day, candSlots, block.subjectCode, false, true, true)) continue;
          if (canPlaceAt(grade, day, candSlots, cell, streakLimit, maxTeacherDailyLoad)) {
            bookSlots(grade, day, candSlots, cell);
            return true;
          }

          const blockers: Array<{ otherGrade: number; slot: SlotTimeInfo; cell: TimetableCell }> = [];
          const seenBlockerKey = new Set<string>();
          for (const cs of candSlots) {
            for (let og = 1; og <= 6; og++) {
              if (og === grade) continue;
              for (const os of getRegSlots(og, day)) {
                if (Math.max(os.startMinutes, cs.startMinutes) >= Math.min(os.endMinutes, cs.endMinutes)) continue;
                const oc = grid[og]?.[day]?.[os.slotId];
                if (!oc) continue;
                const oTeachers = getAllCellTeacherCodes(oc, normalizedPemCode);
                if (oTeachers.some((t) => cellTeachers.has(t))) {
                  const key = `${og}_${os.slotId}`;
                  if (!seenBlockerKey.has(key)) {
                    seenBlockerKey.add(key);
                    blockers.push({ otherGrade: og, slot: os, cell: oc });
                  }
                }
              }
            }
          }

          if (
            blockers.length === 0 ||
            blockers.length > 2 ||
            blockers.some((b) => !isMovableBlocker(b.otherGrade, day, b.cell))
          ) {
            continue;
          }

          const rollbacks: Array<() => void> = [];
          let freedAll = true;
          let blockLibOps = 0;
          const MAX_BLOCK_LIB_OPS = 800;
          for (const b of blockers) {
            if (blockLibOps >= MAX_BLOCK_LIB_OPS) {
              freedAll = false;
              break;
            }
            unbookSlots(b.otherGrade, day, [b.slot]);
            let freed = false;
            const otherCap = b.otherGrade <= 3 ? 5 : 6;
            for (const dAlt of DAYS_OF_WEEK) {
              if (freed || dAlt === day || blockLibOps >= MAX_BLOCK_LIB_OPS) continue;
              if (countSubjectPeriodsOnDay(b.otherGrade, dAlt, b.cell.subjectCode) > 0) continue;
              if (getDistinctSubjectGroupsOnDay(b.otherGrade, dAlt, b.cell.subjectCode) > otherCap) continue;
              for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
                if (++blockLibOps > MAX_BLOCK_LIB_OPS) break;
                if (grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId] !== null) continue;
                if (
                  !wouldViolateSameDaySubjectRules(b.otherGrade, dAlt, [sAlt], b.cell.subjectCode, false, true, true) &&
                  canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit, maxTeacherDailyLoad)
                ) {
                  bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
                  rollbacks.push(() => {
                    unbookSlots(b.otherGrade, dAlt, [sAlt]);
                    bookSlots(b.otherGrade, day, [b.slot], b.cell);
                  });
                  freed = true;
                  break;
                }
              }
            }
            if (!freed && blockLibOps < MAX_BLOCK_LIB_OPS) {
              for (const dAlt of DAYS_OF_WEEK) {
                if (freed || dAlt === day || blockLibOps >= MAX_BLOCK_LIB_OPS) continue;
                for (const sAlt of getRegSlots(b.otherGrade, dAlt)) {
                  if (++blockLibOps > MAX_BLOCK_LIB_OPS) break;
                  const scCell = grid[b.otherGrade]?.[dAlt]?.[sAlt.slotId];
                  if (!isMovableBlocker(b.otherGrade, dAlt, scCell)) continue;
                  if (scCell.subjectCode === b.cell.subjectCode) continue;
                  const scTeachers = getAllCellTeacherCodes(scCell, normalizedPemCode);
                  if (scTeachers.some((t) => cellTeachers.has(t))) continue;
                  if (
                    countSubjectPeriodsOnDay(b.otherGrade, dAlt, b.cell.subjectCode) > 0 ||
                    countSubjectPeriodsOnDay(b.otherGrade, day, scCell.subjectCode) > 0
                  ) {
                    continue;
                  }
                  unbookSlots(b.otherGrade, dAlt, [sAlt]);
                  if (
                    !wouldViolateSameDaySubjectRules(b.otherGrade, dAlt, [sAlt], b.cell.subjectCode, false, true, true) &&
                    !wouldViolateSameDaySubjectRules(b.otherGrade, day, [b.slot], scCell.subjectCode, false, true, true) &&
                    canPlaceAt(b.otherGrade, dAlt, [sAlt], b.cell, streakLimit, maxTeacherDailyLoad) &&
                    canPlaceAt(b.otherGrade, day, [b.slot], scCell, streakLimit, maxTeacherDailyLoad)
                  ) {
                    bookSlots(b.otherGrade, dAlt, [sAlt], b.cell);
                    bookSlots(b.otherGrade, day, [b.slot], scCell);
                    rollbacks.push(() => {
                      unbookSlots(b.otherGrade, dAlt, [sAlt]);
                      unbookSlots(b.otherGrade, day, [b.slot]);
                      bookSlots(b.otherGrade, dAlt, [sAlt], scCell);
                      bookSlots(b.otherGrade, day, [b.slot], b.cell);
                    });
                    freed = true;
                    break;
                  }
                  bookSlots(b.otherGrade, dAlt, [sAlt], scCell);
                }
              }
            }
            if (!freed) {
              bookSlots(b.otherGrade, day, [b.slot], b.cell);
              freedAll = false;
              break;
            }
          }

          if (freedAll && canPlaceAt(grade, day, candSlots, cell, streakLimit, maxTeacherDailyLoad)) {
            bookSlots(grade, day, candSlots, cell);
            return true;
          }
          for (let r = rollbacks.length - 1; r >= 0; r--) {
            rollbacks[r]();
          }
        }
      }
    }
    return false;
  };

  /**
   * Places a block intact if possible; if no conflict-free intact window exists,
   * automatically splits 3p -> [2, 1] or 2p -> [1, 1] and places parts with safe intra-grade swaps.
   */
  const placeBlockWithElasticSplit = (block: SchedBlock, deferredSingles: SchedBlock[]) => {
    const strictDistinctCap = block.grade <= 3 ? 5 : 6;
    if (
      tryPlaceBlockIntact(block, undefined, false, false, false, true, 8.0, undefined, strictDistinctCap) ||
      tryPlaceBlockIntact(block, undefined, false, 5, false, true, 8.0, undefined, strictDistinctCap) ||
      tryPlaceWithOneHopSwap(block, false, false, false, false, true, 8.0) ||
      tryPlaceWithOneHopSwap(block, false, false, 5, false, true, 8.0) ||
      tryCrossGradeUnblockBlock(block, 5, 8.0) ||
      tryPlaceBlockIntact(block, undefined, false, false, false, true, 8.0) ||
      tryPlaceBlockIntact(block, undefined, false, 5, false, true, 8.0) ||
      tryPlaceBlockIntact(block, undefined, true, false, false, true, 8.0) ||
      tryPlaceWithOneHopSwap(block, true, false, false, false, true, 8.0) ||
      tryPlaceBlockIntact(block, undefined, true, 5, false, true, 8.0)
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

    if (
      block.length === 2 &&
      (block.subjectCode === 'PSV' || block.subjectCode === 'RBT' || block.subjectCode === 'SEJ' || block.subjectCode === 'MT')
    ) {
      // Compact any half-day that has >=2 non-adjacent empty slots (e.g. [PJ@W1, empty@W2, BM@W3-4, empty@W5])
      // before trying cross-day swaps or splitting into [1]+[1]
      const cell = buildCellFromBlock(block);
      const grade = block.grade;
      const hardDistinctCap = grade <= 3 ? 5 : 6;
      const tryCompactHalfForProtected2p = (): boolean => {
        for (const d1 of DAYS_OF_WEEK) {
          const exSame = countSubjectPeriodsOnDay(grade, d1, block.subjectCode);
          if (exSame > 0) continue;
          if (getDistinctSubjectGroupsOnDay(grade, d1, block.subjectCode) > hardDistinctCap) continue;
          const reg1 = getRegSlots(grade, d1);
          for (const half of [reg1.filter((s) => s.endMinutes <= 585), reg1.filter((s) => s.startMinutes >= 615)]) {
            const emptyCnt = half.filter((s) => grid[grade]?.[d1]?.[s.slotId] === null).length;
            if (emptyCnt < 2) continue;
            // Extract movable contiguous subject runs in this half (never move PJ/PN/locked slots)
            type RunItem = { origSlots: SlotTimeInfo[]; cell: TimetableCell; len: number; subj: string };
            const fixedMask = half.map((s) => {
              const c = grid[grade]?.[d1]?.[s.slotId];
              return Boolean(c && (c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ'));
            });
            const runs: RunItem[] = [];
            let ri = 0;
            while (ri < half.length) {
              const s0 = half[ri];
              const c0 = grid[grade]?.[d1]?.[s0.slotId];
              if (!c0 || fixedMask[ri]) {
                ri++;
                continue;
              }
              const subj0 = (c0.subjectCode || '').trim().toUpperCase();
              let rj = ri;
              while (rj + 1 < half.length && !fixedMask[rj + 1]) {
                const cn = grid[grade]?.[d1]?.[half[rj + 1].slotId];
                if (!cn || (cn.subjectCode || '').trim().toUpperCase() !== subj0) break;
                rj++;
              }
              runs.push({ origSlots: half.slice(ri, rj + 1), cell: c0, len: rj - ri + 1, subj: subj0 });
              ri = rj + 1;
            }
            if (runs.length === 0) continue;
            // Unbook movable runs temporarily (updates occupancy/load caches accurately)
            runs.forEach((r) => unbookSlots(grade, d1, r.origSlots));
            const allItems: Array<{ cell: TimetableCell; len: number; subj: string; isNew: boolean }> = [
              ...runs.map((r) => ({ cell: r.cell, len: r.len, subj: r.subj, isNew: false })),
              { cell, len: 2, subj: block.subjectCode.trim().toUpperCase(), isNew: true },
            ];
            const placedMask = new Array<boolean>(allItems.length).fill(false);
            const curAssign: Array<typeof allItems[0] | null> = half.map(() => null);
            const solveHalf = (pos: number): boolean => {
              while (pos < half.length && (fixedMask[pos] || curAssign[pos] !== null)) pos++;
              if (pos >= half.length) {
                if (!placedMask.every(Boolean)) return false;
                // Keep remaining empty slots in this half contiguous (at most 1 empty segment)
                let emptySegments = 0;
                let inEmpty = false;
                for (let k = 0; k < half.length; k++) {
                  const isEm = !fixedMask[k] && curAssign[k] === null;
                  if (isEm && !inEmpty) {
                    emptySegments++;
                    inEmpty = true;
                  } else if (!isEm) {
                    inEmpty = false;
                  }
                }
                return emptySegments <= 1;
              }
              for (let idx = 0; idx < allItems.length; idx++) {
                if (placedMask[idx]) continue;
                const it = allItems[idx];
                if (pos + it.len > half.length) continue;
                const slice = half.slice(pos, pos + it.len);
                if (slice.some((_, k) => fixedMask[pos + k] || curAssign[pos + k] !== null)) continue;
                if (
                  it.isNew &&
                  wouldViolateSameDaySubjectRules(grade, d1, slice, block.subjectCode, false, true, true)
                ) {
                  continue;
                }
                if (!canPlaceAt(grade, d1, slice, it.cell, 4, 8.0)) continue;
                placedMask[idx] = true;
                for (let k = 0; k < it.len; k++) curAssign[pos + k] = it;
                bookSlots(grade, d1, slice, it.cell);
                if (solveHalf(pos + it.len)) return true;
                unbookSlots(grade, d1, slice);
                for (let k = 0; k < it.len; k++) curAssign[pos + k] = null;
                placedMask[idx] = false;
              }
              if (emptyCnt > 2 && solveHalf(pos + 1)) {
                return true;
              }
              return false;
            };
            if (solveHalf(0)) {
              return true;
            }
            // Restore original runs cleanly
            runs.forEach((r) => bookSlots(grade, d1, r.origSlots, r.cell));
          }
        }
        return false;
      };
      if (tryCompactHalfForProtected2p()) {
        return;
      }

      // Relocate a non-protected 2p block (e.g. BM/BC/BI/SN) to an empty 2p window elsewhere so protected pair sits intact
      const trySwapProtected2p = (allowSameDayDupBlock: boolean): boolean => {
        for (const d1 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
          const exSame = countSubjectPeriodsOnDay(grade, d1, block.subjectCode);
          if (!allowSameDayDupBlock && exSame > 0) continue;
          if (exSame + 2 > getGradeSubjectDailyCap(grade, block.subjectCode)) continue;
          const reg1 = getRegSlots(grade, d1);
          for (const half1 of [reg1.filter((s) => s.endMinutes <= 585), reg1.filter((s) => s.startMinutes >= 615)]) {
            for (let i = 0; i + 2 <= half1.length; i++) {
              const w1 = half1.slice(i, i + 2);
              const occ0 = grid[grade]?.[d1]?.[w1[0].slotId];
              const occ1 = grid[grade]?.[d1]?.[w1[1].slotId];
              if (!occ0 || !occ1 || occ0.isLocked || occ1.isLocked) continue;
              const sc0 = (occ0.subjectCode || '').trim().toUpperCase();
              const sc1 = (occ1.subjectCode || '').trim().toUpperCase();
              if (sc0 !== sc1 || sc0 === 'PN' || sc0 === 'PJ' || sc0 === 'PK') continue;
              if (sc0 === 'PM/PAI' || sc0 === 'PM' || sc0 === 'PAI') continue;
              if (sc0 === 'PSV' || sc0 === 'RBT' || sc0 === 'SEJ' || sc0 === 'MT') continue;
              if (countSubjectPeriodsOnDay(grade, d1, sc0) !== 2) continue;

              unbookSlots(grade, d1, w1);
              const canPutHere =
                getDistinctSubjectGroupsOnDay(grade, d1, block.subjectCode) <= hardDistinctCap &&
                !wouldViolateSameDaySubjectRules(grade, d1, w1, block.subjectCode, false, true, true) &&
                canPlaceAt(grade, d1, w1, cell, 5, 8.0);
              if (canPutHere) {
                for (const dAlt of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
                  if (dAlt === d1) continue;
                  if (countSubjectPeriodsOnDay(grade, dAlt, sc0) > 0) continue;
                  if (getDistinctSubjectGroupsOnDay(grade, dAlt, sc0) > hardDistinctCap) continue;
                  const regAlt = getRegSlots(grade, dAlt);
                  for (const halfAlt of [regAlt.filter((s) => s.endMinutes <= 585), regAlt.filter((s) => s.startMinutes >= 615)]) {
                    for (let j = 0; j + 2 <= halfAlt.length; j++) {
                      const wAlt = halfAlt.slice(j, j + 2);
                      if (wAlt.some((s) => grid[grade]?.[dAlt]?.[s.slotId] !== null)) continue;
                      if (
                        !wouldViolateSameDaySubjectRules(grade, dAlt, wAlt, occ0.subjectCode, false, true, true) &&
                        canPlaceAt(grade, dAlt, wAlt, occ0, 5, 8.0)
                      ) {
                        bookSlots(grade, dAlt, wAlt, occ0);
                        bookSlots(grade, d1, w1, cell);
                        return true;
                      }
                    }
                  }
                }
              }
              bookSlots(grade, d1, w1, occ0);
            }
          }
        }
        return false;
      };
      if (trySwapProtected2p(false) || trySwapProtected2p(true)) {
        return;
      }

      deferredSingles.push(
        { ...block, id: `${block.id}_s1`, length: 1, fromSplit: true },
        { ...block, id: `${block.id}_s2`, length: 1, fromSplit: true }
      );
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
    maxTeacherDailyLoad = 8.0,
    allowedSlotIds?: string[],
    allowBypassDailyCap = true,
    maxDistinctSubjectsOnDay?: number
  ): boolean => {
    const zeroSameSubDays = DAYS_OF_WEEK.filter(
      (d) => countSubjectPeriodsOnDay(single.grade, d, single.subjectCode) === 0
    );
    const diffDaysPref =
      preferredDays || (zeroSameSubDays.length > 0 ? shuffleWithPrng(zeroSameSubDays, rand) : undefined);
    const minSameSubDaysPref =
      preferredDays ||
      shuffleWithPrng([...DAYS_OF_WEEK], rand).sort(
        (a, b) =>
          countSubjectPeriodsOnDay(single.grade, a, single.subjectCode) -
          countSubjectPeriodsOnDay(single.grade, b, single.subjectCode)
      );

    if (allowedSlotIds) {
      if (
        tryPlaceBlockIntact(
          single,
          diffDaysPref,
          false,
          4,
          false,
          true,
          maxTeacherDailyLoad,
          allowedSlotIds,
          maxDistinctSubjectsOnDay
        ) ||
        tryPlaceBlockIntact(
          single,
          diffDaysPref,
          false,
          5,
          false,
          true,
          maxTeacherDailyLoad,
          allowedSlotIds,
          maxDistinctSubjectsOnDay
        ) ||
        (maxDistinctSubjectsOnDay === undefined &&
          tryPlaceBlockIntact(single, diffDaysPref, false, 99, true, true, maxTeacherDailyLoad, allowedSlotIds)) ||
        tryCrossGradeUnblock(single, maxTeacherDailyLoad, preferredDays, allowedSlotIds, allowBypassDailyCap, maxDistinctSubjectsOnDay)
      ) {
        return true;
      }
      return false;
    }

    // 1. STRICT DIFFERENT-DAY PRIORITY (<= 4 consecutive, NO same-day duplicate -> avoids Rentas Rehat W1,W2+W10)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 4, false, true, maxTeacherDailyLoad, undefined, maxDistinctSubjectsOnDay) ||
      tryPlaceWithOneHopSwap(single, false, false, 4, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 4, false, false, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    // 2. STRICT DIFFERENT-DAY PRIORITY (<= 5 consecutive, STILL NO same-day duplicate)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 5, false, true, maxTeacherDailyLoad, undefined, maxDistinctSubjectsOnDay) ||
      tryPlaceWithOneHopSwap(single, false, true, 5, false, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    if (maxDistinctSubjectsOnDay !== undefined) {
      // Allow same-day merge (contiguous same half-day) while strictly preserving distinct subject count <= cap
      if (
        tryPlaceBlockIntact(single, preferredDays, true, 4, false, true, maxTeacherDailyLoad, undefined, maxDistinctSubjectsOnDay) ||
        tryPlaceWithOneHopSwap(single, true, false, 4, false, true, maxTeacherDailyLoad) ||
        tryPlaceBlockIntact(single, preferredDays, true, 5, false, true, maxTeacherDailyLoad, undefined, maxDistinctSubjectsOnDay) ||
        tryPlaceWithOneHopSwap(single, true, false, 5, false, true, maxTeacherDailyLoad) ||
        tryCrossGradeUnblock(single, maxTeacherDailyLoad, preferredDays, undefined, false, maxDistinctSubjectsOnDay)
      ) {
        return true;
      }
      return false;
    }

    // 3. STRICT DIFFERENT-DAY PRIORITY with relaxed streakLimit = 99 (STILL NO same-day duplicate & 0 clashes)
    if (
      tryPlaceBlockIntact(single, diffDaysPref, false, 99, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, false, true, 99, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 99, false, false, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    // 4. Same-day merge ONLY inside the SAME half-day & contiguous (forbidCrossRecessSameDay = true)
    if (
      tryPlaceBlockIntact(single, minSameSubDaysPref, true, 4, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, true, false, 4, false, true, maxTeacherDailyLoad) ||
      tryPlaceBlockIntact(single, minSameSubDaysPref, true, 5, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, true, true, 5, false, true, maxTeacherDailyLoad) ||
      tryPlaceWithChainOrCrossGradeSwap(single, 5, true, false, true, maxTeacherDailyLoad) ||
      tryCrossGradeUnblock(single, maxTeacherDailyLoad, undefined, undefined, false)
    ) {
      return true;
    }

    if (!allowBypassDailyCap) {
      return false;
    }

    // 5. Bypass daily subject cap on same half-day contiguous (strictly NO cross-recess!)
    if (
      tryPlaceBlockIntact(single, minSameSubDaysPref, true, 5, true, true, maxTeacherDailyLoad) ||
      tryPlaceWithOneHopSwap(single, true, true, 5, true, true, maxTeacherDailyLoad)
    ) {
      return true;
    }

    // 6. Absolute 0-clash, 0-slot-kosong, 0-Rentas-Rehat emergency placement (tryCrossGradeUnblock runs after this)
    return (
      tryPlaceBlockIntact(single, minSameSubDaysPref, true, 99, true, true, maxTeacherDailyLoad) ||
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
    allowedSlotIds?: string[],
    allowBypassDailyCap = true,
    maxDistinctSubjectsOnDay?: number
  ): boolean => {
    const cell = buildCellFromBlock(single);
    const grade = single.grade;
    const cellTeachers = new Set(getAllCellTeacherCodes(cell, normalizedPemCode));
    const emptySlots: Array<{ day: DayOfWeek; slot: SlotTimeInfo; sameSubCount: number }> = [];
    const allEmptySlotsForSlide: Array<{ day: DayOfWeek; slot: SlotTimeInfo }> = [];

    for (const day of DAYS_OF_WEEK) {
      const sameSubCount = countSubjectPeriodsOnDay(grade, day, single.subjectCode);
      const dayDistinctOk =
        maxDistinctSubjectsOnDay === undefined ||
        getDistinctSubjectGroupsOnDay(grade, day, single.subjectCode) <= maxDistinctSubjectsOnDay;
      const dayAllowed = !allowedDays || allowedDays.includes(day);
      for (const slot of getRegSlots(grade, day)) {
        if (grid[grade]?.[day]?.[slot.slotId] === null) {
          allEmptySlotsForSlide.push({ day, slot });
          if (dayDistinctOk && dayAllowed && (!allowedSlotIds || allowedSlotIds.includes(slot.slotId))) {
            emptySlots.push({ day, slot, sameSubCount });
          }
        }
      }
    }
    if (emptySlots.length === 0 && allEmptySlotsForSlide.length === 0) return false;

    // Sort empty slots: days with 0 periods of this subject first (never Rentas Rehat), then contiguous same-half-day
    emptySlots.sort((a, b) => {
      const aCross = wouldCreateCrossRecessSplit(grade, a.day, [a.slot], single.subjectCode) ? 1 : 0;
      const bCross = wouldCreateCrossRecessSplit(grade, b.day, [b.slot], single.subjectCode) ? 1 : 0;
      if (aCross !== bCross) return aCross - bCross;
      if (a.sameSubCount !== b.sameSubCount) return a.sameSubCount - b.sameSubCount;
      return 0;
    });

    const isMovable = (c: TimetableCell | null | undefined, allowPj = false): c is TimetableCell =>
      Boolean(c && !c.isLocked && c.subjectCode !== 'PN' && (allowPj || c.subjectCode !== 'PJ'));

    const isBreakingTwoPeriodPmPaiUnblock = (g: number, d: DayOfWeek, scRaw: string | undefined): boolean => {
      const scU = (scRaw || '').trim().toUpperCase();
      if (scU !== 'PM/PAI' && scU !== 'PM' && scU !== 'PAI') return false;
      return countSubjectPeriodsOnDay(g, d, scU) >= 2;
    };

    const tryFreeBlockerAt = (
      b: { otherGrade: number; slot: SlotTimeInfo; cell: TimetableCell },
      day: DayOfWeek,
      strictLayout: boolean,
      streakLimit: number,
      dailyLoadCap: number,
      opBudget: { count: number; max: number }
    ): (() => void) | null => {
      if (!isMovable(b.cell, false) || isBreakingTwoPeriodPmPaiUnblock(b.otherGrade, day, b.cell.subjectCode)) return null;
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
          if (!isMovable(swapCell, false) || isBreakingTwoPeriodPmPaiUnblock(b.otherGrade, dAlt, swapCell.subjectCode))
            continue;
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
      dailyLoadCap: number,
      maxBlockerOps = 1200
    ): boolean => {
      if (single.subjectCode === 'PJ' && wouldViolatePJRules(grade, targetDay, targetSlot, 'PJ')) {
        return false;
      }
      const hardDistinctCap = grade <= 3 ? 5 : 6;
      if (
        strictLayout &&
        getDistinctSubjectGroupsOnDay(grade, targetDay, single.subjectCode) > hardDistinctCap
      ) {
        return false;
      }
      if (
        wouldViolateSameDaySubjectRules(
          grade,
          targetDay,
          [targetSlot],
          single.subjectCode,
          !strictLayout,
          true,
          true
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

      if (blockers.length === 0 || blockers.some((b) => !isMovable(b.cell, false))) {
        return false;
      }

      const rollbacks: Array<() => void> = [];
      const budget = { count: 0, max: maxBlockerOps };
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

    const strictLayoutModes = allowBypassDailyCap ? [true, false] : [true];
    const totalSlideAttempts = { count: 0, max: 60 };
    for (const dailyLoadCap of [maxTeacherDailyLoad, 99]) {
      for (const strictLayout of strictLayoutModes) {
        for (const streakLimit of [5, 99]) {
          // Direct Cross-Grade Unblock at current empty slots (supports single & multi-blocker liberation)
          for (const e of emptySlots) {
            if (allowedDays && !allowedDays.includes(e.day)) continue;
            if (allowedSlotIds && !allowedSlotIds.includes(e.slot.slotId)) continue;
            if (tryAttemptUnblockAtSlot(e.day, e.slot, strictLayout, streakLimit, dailyLoadCap, 480)) {
              return true;
            }
          }

          // Pass C & D: Slide a movable cell `cMove` inside `grade` into an empty slot `e`
          // (liberating a locked blocker slot like T1 W5 or a zero-Rentas-Rehat day for `fromSplit`),
          // then place `single` directly or via Cross-Grade Unblock into `cMove`'s vacated slot!
          for (const e of allEmptySlotsForSlide) {
            if (totalSlideAttempts.count >= totalSlideAttempts.max) break;
            for (const dMove of DAYS_OF_WEEK) {
              if (totalSlideAttempts.count >= totalSlideAttempts.max) break;
              if (allowedDays && !allowedDays.includes(dMove)) continue;
              if (single.subjectCode === 'PJ' && dMove === 'SELASA') continue;
              if (
                maxDistinctSubjectsOnDay !== undefined &&
                getDistinctSubjectGroupsOnDay(grade, dMove, single.subjectCode) > maxDistinctSubjectsOnDay
              ) {
                continue;
              }
              const moveSubCount = countSubjectPeriodsOnDay(grade, dMove, single.subjectCode);
              if (moveSubCount + 1 > getGradeSubjectDailyCap(grade, single.subjectCode)) continue;
              for (const sMove of getRegSlots(grade, dMove)) {
                if (totalSlideAttempts.count >= totalSlideAttempts.max) break;
                if (allowedSlotIds && !allowedSlotIds.includes(sMove.slotId)) continue;
                if (dMove === e.day && sMove.slotId === e.slot.slotId) continue;
                const cMove = grid[grade]?.[dMove]?.[sMove.slotId];
                if (!isMovable(cMove, false) || isBreakingTwoPeriodPmPaiUnblock(grade, dMove, cMove.subjectCode)) continue;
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
                  totalSlideAttempts.count++;
                  bookSlots(grade, e.day, [e.slot], cMove);
                  if (tryAttemptUnblockAtSlot(dMove, sMove, strictLayout, streakLimit, dailyLoadCap, 400)) {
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

  const unplacedSingles: SchedBlock[] = [];
  const pjDaysByGrade: Record<number, DayOfWeek[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

  // Helper to place PJ into W1 or W2 (displaces W1/W2 occupant if needed, prioritizes W1 before W2)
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
    }
    return null;
  };

  // ============================================================================
  // EXECUTE STEP 1: School-wide T.1–T.6 PJ FIRST (W1 priority -> W2, T.2–T.6 non-consecutive days)
  // ============================================================================
  const pjByGradeMap = new Map<number, SchedBlock[]>();
  for (const pj of step1PjBlocks) {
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

  // Grade 1 goes first so its 3 PJ periods avoid W1 islands (SELASA W2 or Mon/Wed/Thu W1);
  // then Grades 2-6 sorted by PJ periods DESC, then core (BC+BM) demand DESC (so T.2 goes before T.3!)
  const pjGradesOrder = [
    1,
    ...shuffleWithPrng([2, 3, 4, 5, 6], rand).sort((ga, gb) => {
      const cntDiff = (pjByGradeMap.get(gb)?.length || 0) - (pjByGradeMap.get(ga)?.length || 0);
      if (cntDiff !== 0) return cntDiff;
      const coreDemandA = (gradeSubjectWeeklyMap.get(`${ga}_BC`) || 0) + (gradeSubjectWeeklyMap.get(`${ga}_BM`) || 0);
      const coreDemandB = (gradeSubjectWeeklyMap.get(`${gb}_BC`) || 0) + (gradeSubjectWeeklyMap.get(`${gb}_BM`) || 0);
      return coreDemandB - coreDemandA;
    }),
  ];

  for (let gOrderIdx = 0; gOrderIdx < pjGradesOrder.length; gOrderIdx++) {
    const g = pjGradesOrder[gOrderIdx];
    const gPjs = pjByGradeMap.get(g) || [];
    if (gPjs.length === 0) continue;
    if (g >= 2 && gPjs.length === 3) {
      const mandatoryDays: DayOfWeek[] = ['ISNIN', 'RABU', 'JUMAAT'];
      const pjsShuffled = shuffleWithPrng([...gPjs], rand);
      for (let idx = 0; idx < pjsShuffled.length; idx++) {
        const pj = pjsShuffled[idx];
        const targetD = mandatoryDays[idx];
        const placedDay =
          (targetD && (tryPlacePJInSlot(pj, 'W1', targetD) || tryPlacePJInSlot(pj, 'W2', targetD))) ||
          (targetD && tryCrossGradeUnblock(pj, 8.0, [targetD], ['W1', 'W2']) ? targetD : null);
        if (placedDay) {
          pjDaysByGrade[g] = getScheduledPJDays(g);
          continue;
        }
        const validPjDays = DAYS_OF_WEEK.filter(
          (d) =>
            !pjDaysByGrade[g].includes(d) &&
            !isPJConsecutiveDayViolated(g, pjDaysByGrade[g], d)
        );
        if (
          placeSingleWithZeroSlotGuarantee(pj, validPjDays.length > 0 ? validPjDays : undefined, 8.0, ['W1', 'W2']) ||
          tryCrossGradeUnblock(pj, 8.0, validPjDays.length > 0 ? validPjDays : undefined, ['W1', 'W2']) ||
          placeSingleWithZeroSlotGuarantee(pj, validPjDays.length > 0 ? validPjDays : undefined, 8.0) ||
          tryCrossGradeUnblock(pj, 8.0)
        ) {
          pjDaysByGrade[g] = getScheduledPJDays(g);
        } else {
          unplacedSingles.push(pj);
        }
      }
      continue;
    }
    if (g >= 2 && gPjs.length === 2) {
      let pairPlaced = false;
      const pjA = gPjs[0];
      const pjB = gPjs[1];
      const pjTeacher = (pjA.teacherCode || '').trim().toUpperCase();
      // Reserve at least one free W1 slot for each remaining grade sharing pjTeacher
      // so no grade is starved into [W2, W2] (which cuts its >=2p block capacity by 1).
      const remainingSiblingCount = pjGradesOrder
        .slice(gOrderIdx + 1)
        .filter((og) => {
          const ogPjs = pjByGradeMap.get(og) || [];
          return ogPjs.length > 0 && (ogPjs[0].teacherCode || '').trim().toUpperCase() === pjTeacher;
        }).length;
      const freeW1DaysNow = pjTeacher
        ? DAYS_OF_WEEK.filter(
            (d) => d !== 'SELASA' && !isTeacherBusyInTimeRange(ensureTeacherDay(pjTeacher, d), d, 435, 465, 'PJ')
          ).length
        : 4;
      const allowBothW1 = freeW1DaysNow - 2 >= remainingSiblingCount;

      const scoredPairs = shuffleWithPrng([...NON_CONSEC_PAIRS], rand)
        .map((pair) => {
          const [dA, dB] = pair;
          const isDisjointW1Partition =
            (dA === 'ISNIN' && dB === 'KHAMIS') ||
            (dA === 'RABU' && dB === 'JUMAAT');
          const loadSum = pjTeacher
            ? getTeacherDayLoad(pjTeacher, dA) + getTeacherDayLoad(pjTeacher, dB)
            : 0;
          const w1Cap = (dA === 'SELASA' ? 0 : 1) + (dB === 'SELASA' ? 0 : 1);
          const fridayBonus = g <= 3 && (dA === 'JUMAAT' || dB === 'JUMAAT') ? 450 : 0;
          const score =
            w1Cap * 3000 +
            fridayBonus +
            (isDisjointW1Partition ? 120 : 0) -
            Math.round(loadSum * 300);
          return { pair, score };
        })
        .sort((a, b) => b.score - a.score)
        .map((x) => x.pair);

      // Pass 1: [W1, W1] if enough W1 slots remain for sibling grades
      // Pass 2: [W1, W2] or [W2, W1] (prioritizing W1 on non-JUMAAT 10p/11p day over JUMAAT!)
      // Pass 3: [W2, W2] fallback only if neither [W1, W1] nor [W1, W2] works
      const pjSlotModes: Array<Array<['W1' | 'W2', 'W1' | 'W2']>> = [
        ...(allowBothW1 ? [[['W1', 'W1'] as ['W1' | 'W2', 'W1' | 'W2']]] : []),
        [['W1', 'W2'], ['W2', 'W1']],
        [['W2', 'W2']],
      ];
      for (const modePatterns of pjSlotModes) {
        if (pairPlaced) break;
        for (const pair of scoredPairs) {
          if (pairPlaced) break;
          const [dA, dB] = pair;
          const orderedPatterns: Array<['W1' | 'W2', 'W1' | 'W2']> =
            modePatterns.length === 2 && dA === 'JUMAAT' && dB !== 'JUMAAT'
              ? [['W2', 'W1'], ['W1', 'W2']]
              : modePatterns;
          for (const [sA, sB] of orderedPatterns) {
            if (sA === 'W1' && dA === 'SELASA') continue;
            if (sB === 'W1' && dB === 'SELASA') continue;
            const placedA = tryPlacePJInSlot(pjA, sA, dA);
            if (!placedA) continue;
            pjDaysByGrade[g].push(placedA);
            const placedB = tryPlacePJInSlot(pjB, sB, dB);
            if (placedB) {
              pjDaysByGrade[g].push(placedB);
              pairPlaced = true;
              break;
            }
            const slotA = getRegSlots(g, placedA).find(
              (s) => (grid[g]?.[placedA]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PJ'
            );
            if (slotA) unbookSlots(g, placedA, [slotA]);
            pjDaysByGrade[g] = [];
          }
        }
      }
      if (pairPlaced) continue;
    }
    for (const pj of shuffleWithPrng(gPjs, rand)) {
      const preferredOrder =
        g === 1
          ? (!pjDaysByGrade[1].includes('SELASA') && tryPlacePJInSlot(pj, 'W2', 'SELASA')) ||
            tryPlacePJInSlot(pj, 'W1', 'ISNIN') ||
            tryPlacePJInSlot(pj, 'W1', 'KHAMIS') ||
            tryPlacePJInSlot(pj, 'W1', 'RABU') ||
            tryPlacePJInSlot(pj, 'W1') ||
            tryPlacePJInSlot(pj, 'W2', 'SELASA') ||
            tryPlacePJInSlot(pj, 'W2', 'JUMAAT') ||
            tryPlacePJInSlot(pj, 'W2')
          : tryPlacePJInSlot(pj, 'W1') || tryPlacePJInSlot(pj, 'W2');
      if (preferredOrder) {
        pjDaysByGrade[g].push(preferredOrder);
        continue;
      }
      const validPjDays = DAYS_OF_WEEK.filter(
        (d) =>
          !pjDaysByGrade[g].includes(d) &&
          !(g >= 2 && isPJConsecutiveDayViolated(g, pjDaysByGrade[g], d))
      );
      if (
        (validPjDays.length > 0 && placeSingleWithZeroSlotGuarantee(pj, validPjDays, 8.0, ['W1', 'W2'])) ||
        (validPjDays.length > 0 && tryCrossGradeUnblock(pj, 8.0, validPjDays, ['W1', 'W2'])) ||
        (g < 2 && placeSingleWithZeroSlotGuarantee(pj, undefined, 8.0, ['W1', 'W2'])) ||
        (g < 2 && tryCrossGradeUnblock(pj, 8.0, undefined, ['W1', 'W2'])) ||
        (validPjDays.length > 0 && placeSingleWithZeroSlotGuarantee(pj, validPjDays, 8.0)) ||
        (g >= 2 && validPjDays.length === 0 && tryCrossGradeUnblock(pj, 8.0, undefined, ['W1', 'W2']))
      ) {
        pjDaysByGrade[g] = getScheduledPJDays(g);
      } else {
        unplacedSingles.push(pj);
      }
    }
  }
  pjStep1Completed = true;

  // ============================================================================
  // EXECUTE STEP 2: School-wide T.1–T.6 PM/PAI Parallel Synchronized Blocks (2p -> 1p, 0 clashes, no cross-recess)
  // ============================================================================
  const deferredFromSteps3To5: SchedBlock[] = [];
  const deferredStep2PmPai: SchedBlock[] = [];
  const tryPlacePmPaiStrictPass = (b: SchedBlock): boolean => {
    if (b.length !== 3 && b.length !== 2) return false;
    for (const allowSplitOther of [false, true]) {
      if (
        tryPlaceBlockIntact(b, undefined, false, 4, false, true, 8.0) ||
        tryPlaceWithOneHopSwap(b, false, allowSplitOther, 4, false, true, 8.0)
      ) {
        return true;
      }
    }
    return tryCrossGradeUnblockBlock(b, 4, 8.0);
  };
  const placePmPaiBlockIntactFirst = (b: SchedBlock) => {
    if (b.length === 3 || b.length === 2) {
      for (const dailyCap of [8.0, 99]) {
        for (const sLim of [4, 5, 99]) {
          for (const allowSplitOther of [false, true]) {
            if (
              tryPlaceBlockIntact(b, undefined, false, sLim, false, true, dailyCap) ||
              tryPlaceWithOneHopSwap(b, false, allowSplitOther, sLim, false, true, dailyCap)
            ) {
              return;
            }
          }
          if (tryCrossGradeUnblockBlock(b, sLim, dailyCap)) {
            return;
          }
        }
      }
      if (b.length === 2) {
        // Never silently split a 2p PM/PAI block during Step 2 while 80% of the grid is empty:
        // relocate an already-placed PM/PAI block in another grade to open a conflict-free window for `b`.
        const bTeachers = new Set(getAllCellTeacherCodes(buildCellFromBlock(b), normalizedPemCode));
        let freedByMove = false;
        for (let og = 1; og <= 6 && !freedByMove; og++) {
          if (og === b.grade) continue;
          for (const od of DAYS_OF_WEEK) {
            if (freedByMove) break;
            const regO = getRegSlots(og, od);
            const pmRuns: SlotTimeInfo[][] = [];
            let curRun: SlotTimeInfo[] = [];
            for (const os of regO) {
              const oc = grid[og]?.[od]?.[os.slotId];
              const ocScU = (oc?.subjectCode || '').trim().toUpperCase();
              const isPm = Boolean(oc && !oc.isLocked && (ocScU === 'PM/PAI' || ocScU === 'PM' || ocScU === 'PAI'));
              if (isPm && oc && getAllCellTeacherCodes(oc, normalizedPemCode).some((t) => bTeachers.has(t))) {
                if (curRun.length > 0 && (curRun[0].endMinutes <= 585) !== (os.endMinutes <= 585)) {
                  pmRuns.push(curRun);
                  curRun = [os];
                } else {
                  curRun.push(os);
                }
              } else {
                if (curRun.length > 0) {
                  pmRuns.push(curRun);
                  curRun = [];
                }
              }
            }
            if (curRun.length > 0) pmRuns.push(curRun);

            for (const runSlots of pmRuns) {
              if (freedByMove) break;
              const runTemplate = grid[og][od][runSlots[0].slotId]!;
              unbookSlots(og, od, runSlots);
              let movedRun = false;
              for (const sLim of [4, 5, 99]) {
                if (movedRun) break;
                for (const dDst of DAYS_OF_WEEK) {
                  if (movedRun) break;
                  if (dDst !== od && countSubjectPeriodsOnDay(og, dDst, runTemplate.subjectCode) > 0) continue;
                  const regDst = getRegSlots(og, dDst);
                  for (const halfDst of [regDst.filter((s) => s.endMinutes <= 585), regDst.filter((s) => s.startMinutes >= 615)]) {
                    if (movedRun) break;
                    for (let i = 0; i + runSlots.length <= halfDst.length; i++) {
                      const dstSlots = halfDst.slice(i, i + runSlots.length);
                      if (dDst === od && dstSlots.some((ds) => runSlots.some((rs) => rs.slotId === ds.slotId))) continue;
                      if (
                        !wouldViolateSameDaySubjectRules(og, dDst, dstSlots, runTemplate.subjectCode, false, true, true) &&
                        canPlaceAt(og, dDst, dstSlots, runTemplate, sLim, 8.0)
                      ) {
                        bookSlots(og, dDst, dstSlots, runTemplate);
                        if (
                          tryPlaceBlockIntact(b, undefined, false, 4, false, true, 8.0) ||
                          tryPlaceBlockIntact(b, undefined, false, 5, false, true, 8.0) ||
                          tryPlaceWithOneHopSwap(b, false, false, 5, false, true, 8.0)
                        ) {
                          movedRun = true;
                          freedByMove = true;
                          break;
                        }
                        unbookSlots(og, dDst, dstSlots);
                      }
                    }
                  }
                }
              }
              if (!movedRun) {
                bookSlots(og, od, runSlots, runTemplate);
              }
            }
          }
        }
        if (freedByMove) return;
      }
      if (b.length === 3) {
        // Prefer [2, 1] before ever breaking down into three singles
        placePmPaiBlockIntactFirst({ ...b, id: `${b.id}_s2`, length: 2, fromSplit: true });
        deferredStep2PmPai.push({ ...b, id: `${b.id}_s1`, length: 1, fromSplit: true });
        return;
      }
      // Last-ditch split [2] -> [1, 1] only if truly impossible to keep intact in Step 2
      deferredStep2PmPai.push(
        { ...b, id: `${b.id}_s1`, length: 1, fromSplit: true },
        { ...b, id: `${b.id}_s2`, length: 1, fromSplit: true }
      );
      return;
    }
    placeBlockWithElasticSplit(b, deferredStep2PmPai);
  };
  const step2RetryBlocks: SchedBlock[] = [];
  for (const b of step2PmPaiBlocks) {
    if (!tryPlacePmPaiStrictPass(b)) {
      step2RetryBlocks.push(b);
    }
  }
  for (const b of step2RetryBlocks) {
    placePmPaiBlockIntactFirst(b);
  }
  for (const s of deferredStep2PmPai) {
    if (!placeSingleWithZeroSlotGuarantee(s, undefined, 8.0) && !tryCrossGradeUnblock(s, 8.0)) {
      if (!placeSingleWithZeroSlotGuarantee(s, undefined, 99) && !tryCrossGradeUnblock(s, 99)) {
        deferredFromSteps3To5.push(s);
      }
    }
  }

  // Step 2 Post-Balance Pass: While Steps 3–6 slots are still empty, rebalance any heavy PM/PAI teacher
  // (e.g. MFA 28w) so no single day lags below targetFloor - 1 (prevents Friday=3 or Rabu=2 lock-in).
  {
    const step2TeacherLoad: Record<string, number> = {};
    step2PmPaiBlocks.forEach((b) => {
      [b.teacherCode, b.secondaryTeacherCode].forEach((raw) => {
        (raw || '')
          .split(/[\/,&+]/)
          .map((t) => t.trim().toUpperCase())
          .filter(Boolean)
          .forEach((t) => {
            step2TeacherLoad[t] = (step2TeacherLoad[t] || 0) + b.length;
          });
      });
    });

    // Pre-pass: ensure any heavy >=26w PM/PAI co-teacher (e.g. LSC 31w on T.6) gets at least one PM/PAI block on JUMAAT
    // by swapping a matching-length block onto JUMAAT with a lighter PM/PAI grade (keeps MFA's JUMAAT load unchanged!)
    const coTeacherGradesMap = new Map<string, number[]>();
    step2PmPaiBlocks.forEach((b) => {
      [b.teacherCode, b.secondaryTeacherCode].forEach((raw) => {
        (raw || '')
          .split(/[\/,&+]/)
          .map((t) => t.trim().toUpperCase())
          .filter((t) => Boolean(t) && (teacherWeeklyLoadMap[t] || 0) + 1 >= 26 && step2TeacherLoad[t] * 2 < (teacherWeeklyLoadMap[t] || 0) + 1)
          .forEach((t) => {
            const arr = coTeacherGradesMap.get(t) || [];
            if (!arr.includes(b.grade)) arr.push(b.grade);
            coTeacherGradesMap.set(t, arr);
          });
      });
    });
    for (const [coT, coGrades] of coTeacherGradesMap.entries()) {
      if (coGrades.some((cg) => countSubjectPeriodsOnDay(cg, 'JUMAAT', 'PM/PAI') > 0)) continue;
      if (getTeacherDayLoad(coT, 'JUMAAT') >= 2) continue;
      let swappedCo = false;
      for (const cg of coGrades) {
        if (swappedCo) break;
        const isPmSlotCode = (sU: string) => sU === 'PM/PAI' || sU === 'PM' || sU === 'PAI';
        const srcCandidates = DAYS_OF_WEEK.filter((d) => d !== 'JUMAAT')
          .map((dSrc) => ({
            dSrc,
            cgSlots: getRegSlots(cg, dSrc).filter((s) => {
              const c = grid[cg]?.[dSrc]?.[s.slotId];
              return c && !c.isLocked && isPmSlotCode((c.subjectCode || '').toUpperCase());
            }),
          }))
          .filter((x) => x.cgSlots.length >= 2)
          .sort((a, b) => a.cgSlots.length - b.cgSlots.length);
        for (const { dSrc, cgSlots } of srcCandidates) {
          if (swappedCo) break;
          const cgTemplate = grid[cg][dSrc][cgSlots[0].slotId]!;
          // First try direct move onto JUMAAT if room exists
          unbookSlots(cg, dSrc, cgSlots);
          const regJ = getRegSlots(cg, 'JUMAAT');
          for (const halfJ of [regJ.filter((s) => s.endMinutes <= 585), regJ.filter((s) => s.startMinutes >= 615)]) {
            if (swappedCo) break;
            for (let k = 0; k + cgSlots.length <= halfJ.length; k++) {
              const candJ = halfJ.slice(k, k + cgSlots.length);
              if (
                !wouldViolateSameDaySubjectRules(cg, 'JUMAAT', candJ, cgTemplate.subjectCode, false, true, true) &&
                canPlaceAt(cg, 'JUMAAT', candJ, cgTemplate, 5, 8.0)
              ) {
                bookSlots(cg, 'JUMAAT', candJ, cgTemplate);
                swappedCo = true;
                break;
              }
            }
          }
          if (swappedCo) break;
          bookSlots(cg, dSrc, cgSlots, cgTemplate);

          // Otherwise swap cg's block (on dSrc) with another grade gOther's matching-length PM/PAI block on JUMAAT
          const otherGrades = [1, 4, 5, 2, 3, 6].filter((og) => og !== cg && !coGrades.includes(og));
          for (const og of otherGrades) {
            if (swappedCo) break;
            if (countSubjectPeriodsOnDay(og, dSrc, 'PM/PAI') > 0) continue;
            const ogSlots = getRegSlots(og, 'JUMAAT').filter((s) => {
              const c = grid[og]?.['JUMAAT']?.[s.slotId];
              return c && !c.isLocked && isPmSlotCode((c.subjectCode || '').toUpperCase());
            });
            if (ogSlots.length !== cgSlots.length) continue;
            const ogTemplate = grid[og]['JUMAAT'][ogSlots[0].slotId]!;
            const ogCoLighter = getAllCellTeacherCodes(ogTemplate, normalizedPemCode).every(
              (ot) => (teacherWeeklyLoadMap[ot] || 0) + 1 < 26 || step2TeacherLoad[ot] * 2 >= (teacherWeeklyLoadMap[ot] || 0) + 1
            );
            if (!ogCoLighter) continue;
            unbookSlots(cg, dSrc, cgSlots);
            unbookSlots(og, 'JUMAAT', ogSlots);
            for (const halfJ of [regJ.filter((s) => s.endMinutes <= 585), regJ.filter((s) => s.startMinutes >= 615)]) {
              if (swappedCo) break;
              for (let k = 0; k + cgSlots.length <= halfJ.length; k++) {
                const candJ = halfJ.slice(k, k + cgSlots.length);
                if (!canPlaceAt(cg, 'JUMAAT', candJ, cgTemplate, 5, 8.0)) continue;
                const regO = getRegSlots(og, dSrc);
                for (const halfO of [regO.filter((s) => s.endMinutes <= 585), regO.filter((s) => s.startMinutes >= 615)]) {
                  if (swappedCo) break;
                  for (let ko = 0; ko + ogSlots.length <= halfO.length; ko++) {
                    const candO = halfO.slice(ko, ko + ogSlots.length);
                    if (canPlaceAt(og, dSrc, candO, ogTemplate, 5, 8.0)) {
                      bookSlots(cg, 'JUMAAT', candJ, cgTemplate);
                      bookSlots(og, dSrc, candO, ogTemplate);
                      swappedCo = true;
                      break;
                    }
                  }
                }
              }
            }
            if (!swappedCo) {
              bookSlots(cg, dSrc, cgSlots, cgTemplate);
              bookSlots(og, 'JUMAAT', ogSlots, ogTemplate);
            }
          }
        }
      }
    }

    const pmPaiTeachers = Object.keys(step2TeacherLoad)
      .filter((t) => {
        const estTotal = (teacherWeeklyLoadMap[t] || 0) + 1;
        // Only balance teachers whose total weekly schedule is predominantly PM/PAI (e.g. MFA 28/28),
        // never partial teachers (LCI/LSC/JW) whose 20+ BC/BM periods haven't been scheduled yet.
        return estTotal >= 24 && step2TeacherLoad[t] * 2 >= estTotal;
      })
      .sort((a, b) => (teacherWeeklyLoadMap[b] || 0) - (teacherWeeklyLoadMap[a] || 0));

    for (const heavyT of pmPaiTeachers) {
      const estTotal = (teacherWeeklyLoadMap[heavyT] || 0) + 1;
      const targetFloor = Math.floor(estTotal / 5);
      for (let iter = 0; iter < 12; iter++) {
        const loads = DAYS_OF_WEEK.map((d) => ({ d, load: getTeacherDayLoad(heavyT, d) }));
        loads.sort((a, b) => a.load - b.load);
        const lightest = loads[0];
        const heaviest = loads[loads.length - 1];
        const fridayLoad = getTeacherDayLoad(heavyT, 'JUMAAT');
        const needsFridayBoost = fridayLoad < targetFloor - 0.5;
        if (!needsFridayBoost && lightest.load >= targetFloor - 0.5 && heaviest.load - lightest.load <= 2.0 + 1e-6) {
          break;
        }
        let balancedOne = false;
        const lightDaysSorted = needsFridayBoost
          ? ['JUMAAT' as DayOfWeek]
          : loads
              .filter((x) => x.load < targetFloor - 0.5 || x.load <= lightest.load + 1.0)
              .map((x) => x.d);
        const heavyDaysSorted = [...loads]
          .reverse()
          .filter((x) =>
            needsFridayBoost
              ? x.load >= targetFloor + (fridayLoad <= 3 ? 0 : 1)
              : x.load >= heaviest.load - 1.5 && x.load > lightest.load + 1.0
          )
          .map((x) => x.d);

        // Prefer moving grades whose PM/PAI co-teacher is heavy (T.6=LSC, T.2/T.3=JW) onto Friday first
        const gradeOrder = needsFridayBoost ? [6, 2, 3, 5, 4, 1] : [1, 2, 3, 4, 5, 6];

        for (const sLim of [4, 5]) {
          if (balancedOne) break;
          for (const dHeavy of heavyDaysSorted) {
            if (balancedOne) break;
            for (const dLight of lightDaysSorted) {
              if (balancedOne || dLight === dHeavy) continue;
              for (const grade of gradeOrder) {
                if (balancedOne) break;
                if (countSubjectPeriodsOnDay(grade, dLight, 'PM/PAI') > 0) continue;
                const regH = getRegSlots(grade, dHeavy);
                const pmBlocksOnH: SlotTimeInfo[][] = [];
                let run: SlotTimeInfo[] = [];
                for (const s of regH) {
                  const c = grid[grade]?.[dHeavy]?.[s.slotId];
                  const cScU = (c?.subjectCode || '').toUpperCase();
                  const isPm = c && (cScU === 'PM/PAI' || cScU === 'PM' || cScU === 'PAI') && !c.isLocked;
                  const teachers = isPm ? getAllCellTeacherCodes(c, normalizedPemCode) : [];
                  if (isPm && teachers.includes(heavyT)) {
                    if (run.length > 0 && (run[0].endMinutes <= 585) !== (s.endMinutes <= 585)) {
                      pmBlocksOnH.push(run);
                      run = [s];
                    } else {
                      run.push(s);
                    }
                  } else if (run.length > 0) {
                    pmBlocksOnH.push(run);
                    run = [];
                  }
                }
                if (run.length > 0) pmBlocksOnH.push(run);

                for (const blkSlots of pmBlocksOnH) {
                  if (balancedOne) break;
                  const diff = getTeacherDayLoad(heavyT, dHeavy) - getTeacherDayLoad(heavyT, dLight);
                  if (
                    blkSlots.length > diff + 0.5 &&
                    getTeacherDayLoad(heavyT, dHeavy) - blkSlots.length < targetFloor - 1
                  ) {
                    continue;
                  }
                  const template = grid[grade]?.[dHeavy]?.[blkSlots[0].slotId];
                  if (!template) continue;
                  const regL = getRegSlots(grade, dLight);
                  const halvesL = [
                    regL.filter((s) => s.endMinutes <= 585),
                    regL.filter((s) => s.startMinutes >= 615),
                  ];
                  unbookSlots(grade, dHeavy, blkSlots);
                  for (const halfL of halvesL) {
                    if (balancedOne) break;
                    for (let k = 0; k + blkSlots.length <= halfL.length; k++) {
                      const candL = halfL.slice(k, k + blkSlots.length);
                      if (
                        !wouldViolateSameDaySubjectRules(grade, dLight, candL, template.subjectCode, false, true, true) &&
                        canPlaceAt(grade, dLight, candL, template, sLim, 8.0)
                      ) {
                        bookSlots(grade, dLight, candL, template);
                        balancedOne = true;
                        break;
                      }
                    }
                  }
                  if (!balancedOne) {
                    bookSlots(grade, dHeavy, blkSlots, template);
                  }
                }
              }
            }
          }
        }
        if (!balancedOne) break;
      }
    }
  }

  // Reserve JUMAAT + all 5 days for 10w cap-2 mandatory daily subjects (e.g. BM T.1-T.3)
  // BEFORE Step 2.5 PK so 1p PK(JW) on T4-T6 never blocks T1 BM(JW) on SELASA.
  const prePlacedStep3Ids = new Set<string>();
  {
    const reservedJumaatKeys = new Set<string>();
    for (const b of step3RegularCoreBlocks) {
      if (b.length !== 2) continue;
      const key = `${b.grade}_${b.subjectCode}`;
      if (reservedJumaatKeys.has(key)) continue;
      const w = gradeSubjectWeeklyMap.get(key) || 0;
      if (w >= 10 && getGradeSubjectDailyCap(b.grade, b.subjectCode) <= 3) {
        if (
          tryPlaceBlockIntact(b, ['JUMAAT'], false, 4, false, true, 8.0) ||
          tryPlaceBlockIntact(b, ['JUMAAT'], false, 5, false, true, 8.0)
        ) {
          prePlacedStep3Ids.add(b.id);
          reservedJumaatKeys.add(key);
        }
      }
    }
    // Place remaining 2p blocks of 10w cap-2 subjects on Tahap 1 (T1-T3 BM) before Step 2.5 PK
    for (const b of step3RegularCoreBlocks) {
      if (prePlacedStep3Ids.has(b.id) || b.length !== 2 || b.grade > 3) continue;
      const key = `${b.grade}_${b.subjectCode}`;
      const w = gradeSubjectWeeklyMap.get(key) || 0;
      if (w >= 10 && getGradeSubjectDailyCap(b.grade, b.subjectCode) === 2) {
        if (
          tryPlaceBlockIntact(b, undefined, false, 4, false, true, 8.0, undefined, 5) ||
          tryPlaceBlockIntact(b, undefined, false, 5, false, true, 8.0, undefined, 5) ||
          tryPlaceWithOneHopSwap(b, false, false, 5, false, true, 8.0) ||
          tryCrossGradeUnblockBlock(b, 5, 8.0)
        ) {
          prePlacedStep3Ids.add(b.id);
        }
      }
    }
  }

  // Step 2.5: Pre-place PK into end-of-day W11/W10 (or W1 on a W2:PJ Tahap 1 day) on a non-JUMAAT PJ day
  // (Final slot Mon–Thu never splits any 2p/3p window; pairing PK on a Tahap 1 W2:PJ day absorbs the W1 island cleanly).
  const prePlacedPkIds = new Set<string>();
  {
    const earlyPkBlocks = step6SingleBlocks.filter((b) => b.subjectCode === 'PK');
    for (const pk of shuffleWithPrng(earlyPkBlocks, rand)) {
      const pjDays = pjDaysByGrade[pk.grade];
      if (!pjDays || pjDays.length === 0) continue;
      const pkTeacher = (pk.teacherCode || '').trim().toUpperCase();
      const nonJumaatPj = pjDays.filter((d) => d !== 'JUMAAT');
      if (nonJumaatPj.length === 0) continue;
      const jumaatIsPj = pjDays.includes('JUMAAT');
      const jumaatLoad = pkTeacher ? getTeacherDayLoad(pkTeacher, 'JUMAAT') : 99;
      const candidateDays = [...nonJumaatPj]
        .filter((d) => !jumaatIsPj || !pkTeacher || getTeacherDayLoad(pkTeacher, d) <= jumaatLoad + 1)
        .sort((a, b) => {
          if (pk.grade <= 3) {
            const aW2 = grid[pk.grade]?.[a]?.['W2']?.subjectCode === 'PJ' ? 1 : 0;
            const bW2 = grid[pk.grade]?.[b]?.['W2']?.subjectCode === 'PJ' ? 1 : 0;
            if (bW2 !== aW2) return bW2 - aW2;
          }
          return pkTeacher ? getTeacherDayLoad(pkTeacher, a) - getTeacherDayLoad(pkTeacher, b) : 0;
        });
      for (const candD of candidateDays) {
        const regD = getRegSlots(pk.grade, candD);
        const lastSlotId = regD.length > 0 ? regD[regD.length - 1].slotId : 'W10';
        const isW2PjT1 = pk.grade <= 3 && grid[pk.grade]?.[candD]?.['W2']?.subjectCode === 'PJ' && candD !== 'SELASA';
        const targetSlotIds = isW2PjT1
          ? (lastSlotId === 'W11' ? ['W11', 'W10', 'W1'] : [lastSlotId, 'W1'])
          : lastSlotId === 'W11'
          ? ['W11', 'W10']
          : [lastSlotId];
        let placedEarlyPk = false;
        for (const sLim of [4, 5]) {
          if (tryPlaceBlockIntact(pk, [candD], false, sLim, false, true, 8.0, targetSlotIds)) {
            prePlacedPkIds.add(pk.id);
            placedEarlyPk = true;
            break;
          }
        }
        if (placedEarlyPk) break;
      }
    }
  }

  // ============================================================================
  // EXECUTE STEP 3: Regular Teachers' Core Multi-Period Subjects (Highest Load First, 3p -> 2p)
  // ============================================================================
  for (const b of step3RegularCoreBlocks) {
    if (prePlacedStep3Ids.has(b.id)) continue;
    placeBlockWithElasticSplit(b, deferredFromSteps3To5);
  }

  // ============================================================================
  // EXECUTE STEP 4: Vice Principals' Core Subjects
  // ============================================================================
  for (const b of step4VPBlocks) {
    placeBlockWithElasticSplit(b, deferredFromSteps3To5);
  }

  // ============================================================================
  // EXECUTE STEP 5: Remaining 2-Period Subjects (SEJ, RBT, PSV) & Principal (GB) Subjects
  // ============================================================================
  for (const b of step5TwoPeriodAndPrincipalBlocks) {
    placeBlockWithElasticSplit(b, deferredFromSteps3To5);
  }

  // ============================================================================
  // EXECUTE STEP 6: All 1-Period Single Subjects & Gap Filling (PK on PJ day, MZ, and split/single 1p)
  // ============================================================================
  const allStep6Singles = [...step6SingleBlocks, ...deferredFromSteps3To5];
  const pkBlocks = allStep6Singles.filter((b) => b.subjectCode === 'PK' && !prePlacedPkIds.has(b.id));
  // Prioritize split singles (fromSplit) first, with high-weekly-volume subjects (BC 12p, BM 10p) ahead of low-volume singles so they never get cornered onto daily-cap-saturated days!
  const otherSingles = allStep6Singles
    .filter((b) => b.subjectCode !== 'PJ' && b.subjectCode !== 'PK')
    .sort((a, b) => {
      const aSplit = a.fromSplit ? 1 : 0;
      const bSplit = b.fromSplit ? 1 : 0;
      if (bSplit !== aSplit) return bSplit - aSplit;
      const aSubW = gradeSubjectWeeklyMap.get(`${a.grade}_${a.subjectCode.toUpperCase()}`) || 0;
      const bSubW = gradeSubjectWeeklyMap.get(`${b.grade}_${b.subjectCode.toUpperCase()}`) || 0;
      if (bSubW !== aSubW) return bSubW - aSubW;
      return b.teacherWeeklyLoad - a.teacherWeeklyLoad;
    });
  // Include any rare Step 1 PJ fallback in otherSingles/pk flow if needed (Step 1 rarely leaves anything unplaced)

  // (Step 1 PJ already executed before Step 2 PM/PAI; pjDaysByGrade is populated.)

  // Place PK strictly on one of the grade's PJ days in Step 6 (prefer lightest load day for PK teacher so heavy teachers don't spike to 8 on Wed while Fri=4)
  const placePKOnPJDay = (pk: SchedBlock, pjDays: DayOfWeek[]): boolean => {
    if (pjDays.length === 0) return false;
    const pkCell = buildCellFromBlock(pk);
    const grade = pk.grade;
    const pkTeacher = (pk.teacherCode || '').trim().toUpperCase();
    const sortedPjDays = shuffleWithPrng([...pjDays], rand).sort(
      (da, db) =>
        (pkTeacher ? getTeacherDayLoad(pkTeacher, da) : 0) -
        (pkTeacher ? getTeacherDayLoad(pkTeacher, db) : 0)
    );

    for (const bypassCap of [false, true]) {
      for (const sLim of [4, 5, 99]) {
        if (tryPlaceBlockIntact(pk, sortedPjDays, false, sLim, bypassCap, true, 8.0)) return true;
      }
    }
    if (tryCrossGradeUnblock(pk, 8.0, sortedPjDays)) return true;

    // Relocate a movable 1p occupant or 2p half-day block from a PJ day to any free slot/window so PK takes that PJ-day slot
    for (const sLim of [4, 5, 99]) {
      for (const dPj of sortedPjDays) {
        const regPj = getRegSlots(grade, dPj);
        for (const sPj of regPj) {
          const occ = grid[grade]?.[dPj]?.[sPj.slotId];
          const occScU = (occ?.subjectCode || '').trim().toUpperCase();
          if (!occ || occ.isLocked || occScU === 'PN' || occScU === 'PJ' || occScU === 'PM/PAI' || occScU === 'PM' || occScU === 'PAI') continue;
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
      !tryCrossGradeUnblock(pk, 8.0, pjDays.length > 0 ? pjDays : undefined)
    ) {
      unplacedSingles.push(pk);
    }
  }

  // Place split singles first, then MZ (preferring non-PJ days in T.1-T.3 so PJ+MZ+1p never hits 6 distinct) and remaining singles
  for (const single of otherSingles) {
    const strictDistinctCap = single.grade <= 3 ? 5 : 6;
    const nonPjPref =
      single.subjectCode === 'MZ' && single.grade <= 3
        ? shuffleWithPrng(
            DAYS_OF_WEEK.filter((d) => !(pjDaysByGrade[single.grade] || []).includes(d)),
            rand
          )
        : undefined;
    if (
      (nonPjPref &&
        nonPjPref.length > 0 &&
        (placeSingleWithZeroSlotGuarantee(single, nonPjPref, 8.0, undefined, false, strictDistinctCap) ||
          tryCrossGradeUnblock(single, 8.0, nonPjPref, undefined, false, strictDistinctCap))) ||
      placeSingleWithZeroSlotGuarantee(single, undefined, 8.0, undefined, false, strictDistinctCap) ||
      tryCrossGradeUnblock(single, 8.0, undefined, undefined, false, strictDistinctCap) ||
      tryPlaceWithOneHopSwap(single, false, false, 5, false, true, 8.0) ||
      tryPlaceWithOneHopSwap(single, true, false, 5, false, true, 8.0) ||
      placeSingleWithZeroSlotGuarantee(single, undefined, 8.0, undefined, false) ||
      tryCrossGradeUnblock(single, 8.0, undefined, undefined, false) ||
      placeSingleWithZeroSlotGuarantee(single, undefined, 8.0, undefined, true) ||
      tryCrossGradeUnblock(single, 8.0, undefined, undefined, true)
    ) {
      continue;
    }
    unplacedSingles.push(single);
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
              canPlaceAt(grade, day, targetGroupSlots, templateCell, 5, 8.0))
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
            donorCell.subjectCode === 'PK' ||
            donorCell.subjectCode === 'PM/PAI' ||
            donorCell.subjectCode === 'PM' ||
            donorCell.subjectCode === 'PAI'
          )
            continue;
          if (countSubjectPeriodsOnDay(grade, donorDay, donorCell.subjectCode) > 1) continue;
          if (donorDay === 'JUMAAT') {
            const breaksJumaatHeavy = getAllCellTeacherCodes(donorCell, normalizedPemCode).some((t) => {
              const estW = (teacherWeeklyLoadMap[t] || 0) + 1;
              return estW >= 24 && getTeacherDayLoad(t, 'JUMAAT') - 1 < Math.floor(estW / 5) - 0.5;
            });
            if (breaksJumaatHeavy) continue;
          }
          if (wouldViolateSameDaySubjectRules(grade, day, [reg[i]], donorCell.subjectCode, false, true, true)) continue;
          unbookSlots(grade, donorDay, [donorSlot]);
          if (
            canPlaceAt(grade, day, [reg[i]], donorCell, 4, 8.0) ||
            canPlaceAt(grade, day, [reg[i]], donorCell, 5, 8.0)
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
        if (grid[grade]?.[day]?.[s.slotId] != null) continue;
        let clashCount = 0;
        for (const t of cellTeachers) {
          const ivs = ensureTeacherDay(t, day);
          if (isTeacherBusyInTimeRange(ivs, day, s.startMinutes, s.endMinutes, cell.subjectCode)) {
            clashCount++;
          }
        }
        const isCrossRecess = wouldCreateCrossRecessSplit(grade, day, [s], single.subjectCode);
        const sameSubCount = countSubjectPeriodsOnDay(grade, day, single.subjectCode);
        const dailyCapG = getGradeSubjectDailyCap(grade, single.subjectCode);
        const exceedsCap = sameSubCount + 1 > dailyCapG;
        const distinctLimitG = grade <= 3 ? 5 : 6;
        const exceedsDistinct = getDistinctSubjectGroupsOnDay(grade, day, single.subjectCode) > distinctLimitG;
        const isNonContig =
          !isCrossRecess &&
          sameSubCount > 0 &&
          wouldViolateSameDaySubjectRules(grade, day, [s], single.subjectCode, true, true, true);
        const crossPenalty = isCrossRecess
          ? single.fromSplit
            ? 500_000
            : 200_000
          : (exceedsCap ? 250_000 : 0) +
            (exceedsDistinct ? 200_000 : 0) +
            (isNonContig ? 150_000 : 0) +
            (sameSubCount > 0 ? 100 : 0);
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

  // Ultimate Hard Fallback: If any unplaced block still exists (even length > 1), split into 1-period cells
  // and place into ANY empty regular slot in its grade (allowing clash rather than dropping or leaving empty).
  const expandedUnplacedSingles: SchedBlock[] = [];
  for (const item of unplacedSingles) {
    if (item.length <= 1) {
      expandedUnplacedSingles.push(item);
    } else {
      for (let k = 0; k < item.length; k++) {
        expandedUnplacedSingles.push({ ...item, id: `${item.id}_hf${k}`, length: 1, fromSplit: true });
      }
    }
  }

  const stillUnplaced: SchedBlock[] = [];
  for (const single of expandedUnplacedSingles) {
    if (
      placeSingleWithZeroSlotGuarantee(single, undefined, 8.0) ||
      tryCrossGradeUnblock(single, 8.0) ||
      placeSingleWithZeroSlotGuarantee(single, undefined, 99) ||
      tryCrossGradeUnblock(single, 99) ||
      forceFillEmptySlotEvenWithClash(single)
    ) {
      continue;
    }
    // Direct hard-fill into ANY empty regular slot in that grade so 0 slots remain empty
    let placedHard = false;
    for (const day of DAYS_OF_WEEK) {
      if (placedHard) break;
      for (const s of getRegSlots(single.grade, day)) {
        if (grid[single.grade]?.[day]?.[s.slotId] == null) {
          bookSlots(single.grade, day, [s], buildCellFromBlock(single));
          placedHard = true;
          break;
        }
      }
    }
    if (!placedHard) {
      stillUnplaced.push(single);
    }
  }
  const unplacedLabels = [
    ...unplacedKlinikLabels,
    ...stillUnplaced.map((s) => `T.${s.grade} ${s.subjectCode} (${s.teacherCode || '-'})`),
  ];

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
          !(g === 1 && d !== 'JUMAAT' && s.slotId === 'W5')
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
          !(g === 1 && d !== 'JUMAAT' && s.slotId === 'W5')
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
          !(g === 1 && d !== 'JUMAAT' && s.slotId === 'W5')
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
          !(g === 1 && d !== 'JUMAAT' && s.slotId === 'W5')
      );
      for (const s of regSlots) {
        if (!grid[g]?.[d]?.[s.slotId]) emptyCount++;
      }
    }
  }
  return emptyCount;
};

const buildGridWeeklySubjectCountMap = (
  grid: ScheduleGrid,
  academicYear: string = '2027'
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (let grade = 1; grade <= 6; grade++) {
    for (const day of DAYS_OF_WEEK) {
      const reg = getGradeDaySlots(grade, day, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(grade === 1 && day !== 'JUMAAT' && s.slotId === 'W5')
      );
      reg.forEach((s) => {
        const c = grid[grade]?.[day]?.[s.slotId];
        if (!c || !c.subjectCode) return;
        const sc = c.subjectCode.trim().toUpperCase();
        if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc)) return;
        const k = `${grade}_${sc}`;
        counts.set(k, (counts.get(k) || 0) + 1);
      });
    }
  }
  return counts;
};

const getSameDaySubjectViolationsFast = (
  grid: ScheduleGrid,
  academicYear: string
): Array<{
  grade: number;
  day: DayOfWeek;
  subjectCode: string;
  kind: 'CROSS_RECESS' | 'NON_CONTIG' | 'DAILY_CAP' | 'DISTINCT_CAP';
  slots: SlotTimeInfo[];
  preSlots: SlotTimeInfo[];
  postSlots: SlotTimeInfo[];
}> => {
  const weeklyCounts = buildGridWeeklySubjectCountMap(grid, academicYear);
  const issues: Array<{
    grade: number;
    day: DayOfWeek;
    subjectCode: string;
    kind: 'CROSS_RECESS' | 'NON_CONTIG' | 'DAILY_CAP' | 'DISTINCT_CAP';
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
          !(grade === 1 && day !== 'JUMAAT' && s.slotId === 'W5')
      );
      const subMap = new Map<string, Array<{ slot: SlotTimeInfo; regIdx: number }>>();
      const distinctGroups = new Set<string>();
      reg.forEach((s, regIdx) => {
        const c = grid[grade]?.[day]?.[s.slotId];
        if (!c || !c.subjectCode) return;
        const sc = c.subjectCode.trim().toUpperCase();
        if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc) || isKlinikAnchorCode(sc)) return;
        distinctGroups.add(normalizeDistinctSubjectGroup(sc));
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
        const weekly = weeklyCounts.get(`${grade}_${sc}`) || 0;
        const cap = weekly > 0 ? getMaxDailyPeriodsForSubject(weekly, sc) : getMaxDailyPeriodsForSubject(sc);
        if (slots.length > cap) {
          issues.push({ grade, day, subjectCode: sc, kind: 'DAILY_CAP', slots, preSlots, postSlots });
        }
      });
      const distinctLimit = grade <= 3 ? 5 : 6;
      if (distinctGroups.size > distinctLimit) {
        const singleMovable: SlotTimeInfo[] = [];
        const otherMovable: SlotTimeInfo[] = [];
        subMap.forEach((entries, sc) => {
          if (sc === 'PJ' || sc === 'PK' || sc === 'PM' || sc === 'PAI' || sc === 'PM/PAI') return;
          if (entries.length === 1) {
            singleMovable.push(entries[0].slot);
          } else {
            entries.forEach((e) => otherMovable.push(e.slot));
          }
        });
        const candSlots = [...singleMovable, ...otherMovable];
        if (candSlots.length > 0) {
          issues.push({
            grade,
            day,
            subjectCode: 'DISTINCT_CAP',
            kind: 'DISTINCT_CAP',
            slots: candSlots,
            preSlots: candSlots.filter((s) => s.endMinutes <= 585),
            postSlots: candSlots.filter((s) => s.startMinutes >= 615),
          });
        }
      }
    }
  }
  return issues;
};

const isGradeDaySubjectLayoutClean = (
  grid: ScheduleGrid,
  grade: number,
  day: DayOfWeek,
  academicYear: string,
  weeklyCountsOverride?: Map<string, number>
): boolean => {
  const weeklyCounts = weeklyCountsOverride || buildGridWeeklySubjectCountMap(grid, academicYear);
  const reg = getGradeDaySlots(grade, day, academicYear).filter(
    (s) =>
      !s.isRecess &&
      !s.isSpecialLocked &&
      s.slotId !== 'PKAR' &&
      s.slotId !== 'MEMBACA' &&
      s.slotId !== 'TASMIK' &&
      !(grade === 1 && day !== 'JUMAAT' && s.slotId === 'W5')
  );
  const subMap = new Map<string, Array<{ slot: SlotTimeInfo; regIdx: number }>>();
  const distinctGroups = new Set<string>();
  reg.forEach((s, regIdx) => {
    const c = grid[grade]?.[day]?.[s.slotId];
    if (!c || !c.subjectCode) return;
    const sc = c.subjectCode.trim().toUpperCase();
    if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc) || isKlinikAnchorCode(sc)) return;
    distinctGroups.add(normalizeDistinctSubjectGroup(sc));
    const arr = subMap.get(sc) || [];
    arr.push({ slot: s, regIdx });
    subMap.set(sc, arr);
  });
  const distinctLimit = grade <= 3 ? 5 : 6;
  if (distinctGroups.size > distinctLimit) return false;
  for (const [sc, entries] of subMap.entries()) {
    const weekly = weeklyCounts.get(`${grade}_${sc}`) || 0;
    const cap = weekly > 0 ? getMaxDailyPeriodsForSubject(weekly, sc) : getMaxDailyPeriodsForSubject(sc);
    if (entries.length > cap) return false;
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
  guruPemulihanCode?: string,
  matrixData?: SubjectAllocationRow[]
): { grid: ScheduleGrid; fixedCount: number; remainingViolations: string[]; validation: TimetableValidationReport } {
  let grid: ScheduleGrid = JSON.parse(JSON.stringify(inputGrid));
  const normalizedPemCode = sanitizePemulihanCode(guruPemulihanCode);
  let fixedCount = 0;

  // 0. Strip any spurious Klinik/Pemulihan overlays from all cells, and ensure Tahun 2-3 Klinik
  // sits strictly in ISNIN W11 (12:45-13:15), SELASA W11 (12:45-13:15), or JUMAAT W8 (11:15-11:45).
  const fixedKlinikTargetsRepair: Array<{ day: DayOfWeek; slotId: string }> = [
    { day: 'ISNIN', slotId: 'W11' },
    { day: 'SELASA', slotId: 'W11' },
    { day: 'JUMAAT', slotId: 'W8' },
  ];
  const isFixedKlinikTarget = (d: DayOfWeek, sid: string) =>
    fixedKlinikTargetsRepair.some((t) => t.day === d && t.slotId === sid);
  const isKlinikCell = (c: TimetableCell | null | undefined): boolean =>
    Boolean(
      c &&
        (isKlinikAnchorCode(c.subjectCode) ||
          (Array.isArray(c.klinikHalfEntries) && c.klinikHalfEntries.length > 0))
    );

  [1, 2, 3, 4, 5, 6].forEach((g) => {
    DAYS_OF_WEEK.forEach((d) => {
      const daySlots = grid[g]?.[d];
      if (!daySlots) return;
      Object.values(daySlots).forEach((c) => {
        if (!c) return;
        if (c.isPemulihan || c.pemulihanSubjectCode || c.pemulihanTeacherCode) {
          delete c.isPemulihan;
          delete c.pemulihanSubjectCode;
          delete c.pemulihanTeacherCode;
          delete c.pemulihanPeriodLength;
          delete c.pemulihanManualOverride;
          fixedCount++;
        }
      });
    });
    if (g >= 2 && g <= 3) {
      for (const d of DAYS_OF_WEEK) {
        const reg = getGradeDaySlots(g, d, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK' && s.slotId !== 'PKAR'
        );
        for (const s of reg) {
          const c = grid[g]?.[d]?.[s.slotId];
          if (!isKlinikCell(c) || isFixedKlinikTarget(d, s.slotId)) continue;
          const dest = fixedKlinikTargetsRepair.find((t) => !isKlinikCell(grid[g]?.[t.day]?.[t.slotId]));
          if (dest && grid[g]?.[dest.day]) {
            const displaced = grid[g][dest.day][dest.slotId] || null;
            if (displaced) displaced.isLocked = false;
            c!.isLocked = true;
            grid[g][dest.day][dest.slotId] = c!;
            grid[g][d][s.slotId] = displaced;
            fixedCount++;
          }
        }
      }
      for (const t of fixedKlinikTargetsRepair) {
        const kc = grid[g]?.[t.day]?.[t.slotId];
        if (isKlinikCell(kc)) kc!.isLocked = true;
      }
    }
  });

  const repairStart = Date.now();
  const initialClashesCount = detectScheduleClashes(grid, academicYear, normalizedPemCode).length;
  const REPAIR_TIME_BUDGET_MS = initialClashesCount > 30 ? 4500 : 2800;
  const weeklyCountsMap = buildGridWeeklySubjectCountMap(grid, academicYear);
  const getRepairDailyCap = (g: number, scRaw: string): number => {
    const sc = (scRaw || '').trim().toUpperCase();
    const w = weeklyCountsMap.get(`${g}_${sc}`) || 0;
    return w > 0 ? getMaxDailyPeriodsForSubject(w, sc) : getMaxDailyPeriodsForSubject(sc);
  };

  const regSlotsCache = new Map<string, SlotTimeInfo[]>();
  const getRegSlotsCached = (g: number, d: DayOfWeek): SlotTimeInfo[] => {
    const k = `${g}_${d}`;
    let arr = regSlotsCache.get(k);
    if (!arr) {
      arr = getGradeDaySlots(g, d, academicYear).filter(
        (s) =>
          !s.isRecess &&
          !s.isSpecialLocked &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK' &&
          !(g === 1 && d !== 'JUMAAT' && s.slotId === 'W5')
      );
      regSlotsCache.set(k, arr);
    }
    return arr;
  };

  const allActiveSlotsCache = new Map<string, SlotTimeInfo[]>();
  const getAllActiveSlotsCached = (g: number, d: DayOfWeek): SlotTimeInfo[] => {
    const k = `${g}_${d}`;
    let arr = allActiveSlotsCache.get(k);
    if (!arr) {
      arr = getGradeDaySlots(g, d, academicYear).filter(
        (s) => !s.isRecess && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK' && (s.slotId !== 'PKAR' || (g === 1 && d === 'JUMAAT'))
      );
      allActiveSlotsCache.set(k, arr);
    }
    return arr;
  };

  const cellTeachersCache = new WeakMap<TimetableCell, string[]>();
  const getCellTeachersFast = (cell: TimetableCell): string[] => {
    let cached = cellTeachersCache.get(cell);
    if (!cached) {
      cached = getAllCellTeacherCodes(cell, normalizedPemCode);
      cellTeachersCache.set(cell, cached);
    }
    return cached;
  };

  const overlappingSlotsCache = new Map<string, Array<{ og: number; os: SlotTimeInfo }>>();
  const getOverlappingSlotsCached = (g: number, d: DayOfWeek, slot: SlotTimeInfo): Array<{ og: number; os: SlotTimeInfo }> => {
    const k = `${g}_${d}_${slot.slotId}`;
    let list = overlappingSlotsCache.get(k);
    if (!list) {
      list = [];
      for (let og = 1; og <= 6; og++) {
        if (og === g) continue;
        for (const os of getAllActiveSlotsCached(og, d)) {
          if (Math.max(os.startMinutes, slot.startMinutes) < Math.min(os.endMinutes, slot.endMinutes)) {
            list.push({ og, os });
          }
        }
      }
      overlappingSlotsCache.set(k, list);
    }
    return list;
  };

  const countLocalClashesAtSlot = (g: number, d: DayOfWeek, slot: SlotTimeInfo): number => {
    const cell = grid[g]?.[d]?.[slot.slotId];
    if (!cell || cell.subjectCode === 'PN') return 0;
    const sc = (cell.subjectCode || '').toUpperCase();
    const isTas = sc === 'TASMIK' || sc === 'TAS';
    const teachers = getCellTeachersFast(cell);
    if (teachers.length === 0) return 0;
    let count = 0;
    for (const { og, os } of getOverlappingSlotsCached(g, d, slot)) {
      const oc = grid[og]?.[d]?.[os.slotId];
      if (!oc || oc.subjectCode === 'PN') continue;
      if (isTas) {
        const osc = (oc.subjectCode || '').toUpperCase();
        if (osc === 'TASMIK' || osc === 'TAS') continue;
      }
      const oTeachers = getCellTeachersFast(oc);
      for (const t of teachers) {
        if (oTeachers.includes(t)) count++;
      }
    }
    return count;
  };

  const sumLocalClashes = (coords: Array<{ grade: number; day: DayOfWeek; slot: SlotTimeInfo }>): number => {
    let total = 0;
    for (const c of coords) {
      total += countLocalClashesAtSlot(c.grade, c.day, c.slot);
    }
    return total;
  };

  const getDayLayoutBreakdown = (
    g: number,
    d: DayOfWeek
  ): { distinctExcess: number; dailyCapExcess: number; crossRecess: number; nonContig: number; total: number } => {
    const reg = getRegSlotsCached(g, d);
    const subMap = new Map<string, Array<{ slot: SlotTimeInfo; regIdx: number }>>();
    const distinctGroups = new Set<string>();
    reg.forEach((s, regIdx) => {
      const c = grid[g]?.[d]?.[s.slotId];
      if (!c || !c.subjectCode) return;
      const sc = c.subjectCode.trim().toUpperCase();
      if (!sc || sc === 'PN' || EXCLUDED_STREAK_SUBJECTS.has(sc) || isKlinikAnchorCode(sc)) return;
      distinctGroups.add(normalizeDistinctSubjectGroup(sc));
      const arr = subMap.get(sc) || [];
      arr.push({ slot: s, regIdx });
      subMap.set(sc, arr);
    });
    const distinctLimit = g <= 3 ? 5 : 6;
    const distinctExcess = Math.max(0, distinctGroups.size - distinctLimit);
    let dailyCapExcess = 0;
    let crossRecess = 0;
    let nonContig = 0;
    for (const [sc, entries] of subMap.entries()) {
      const cap = getRepairDailyCap(g, sc);
      if (entries.length > cap) {
        dailyCapExcess += entries.length - cap;
      }
      if (entries.length >= 2) {
        const hasPre = entries.some((e) => e.slot.endMinutes <= 585);
        const hasPost = entries.some((e) => e.slot.startMinutes >= 615);
        if (hasPre && hasPost) {
          crossRecess++;
        } else {
          for (let k = 1; k < entries.length; k++) {
            if (entries[k].regIdx - entries[k - 1].regIdx !== 1) nonContig++;
          }
        }
      }
    }
    const total = distinctExcess * 8 + dailyCapExcess * 6 + crossRecess * 5 + nonContig * 2;
    return { distinctExcess, dailyCapExcess, crossRecess, nonContig, total };
  };

  const countDaySubjectLayoutViolations = (g: number, d: DayOfWeek): number => {
    return getDayLayoutBreakdown(g, d).total;
  };

  const isDayLayoutNonWorsening = (
    beforeList: Array<{ distinctExcess: number; dailyCapExcess: number; crossRecess: number; nonContig: number }>,
    afterList: Array<{ distinctExcess: number; dailyCapExcess: number; crossRecess: number; nonContig: number }>
  ): boolean => {
    let bDist = 0, bCap = 0, bCross = 0, bNon = 0;
    let aDist = 0, aCap = 0, aCross = 0, aNon = 0;
    for (const b of beforeList) {
      bDist += b.distinctExcess;
      bCap += b.dailyCapExcess;
      bCross += b.crossRecess;
      bNon += b.nonContig;
    }
    for (const a of afterList) {
      aDist += a.distinctExcess;
      aCap += a.dailyCapExcess;
      aCross += a.crossRecess;
      aNon += a.nonContig;
    }
    return aDist <= bDist && aCap <= bCap && aCross <= bCross && aNon <= bNon;
  };

  const isPmPaiCodeFast = (raw: string | undefined): boolean => {
    const u = (raw || '').trim().toUpperCase();
    return u === 'PM/PAI' || u === 'PM' || u === 'PAI';
  };
  const isProtectedTwoPeriodPairCodeFast = (raw: string | undefined): boolean => {
    const u = (raw || '').trim().toUpperCase();
    return u === 'PM/PAI' || u === 'PM' || u === 'PAI' || u === 'PSV' || u === 'RBT' || u === 'SEJ' || u === 'MT';
  };
  const isBreakingTwoPeriodPmPaiFast = (g: number, d: DayOfWeek, cell: TimetableCell | null | undefined): boolean => {
    if (!cell || !isProtectedTwoPeriodPairCodeFast(cell.subjectCode)) return false;
    const targetSc = (cell.subjectCode || '').trim().toUpperCase();
    const isTargetPm = isPmPaiCodeFast(targetSc);
    let cnt = 0;
    for (const rs of getRegSlotsCached(g, d)) {
      const rsc = (grid[g]?.[d]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase();
      if (isTargetPm ? isPmPaiCodeFast(rsc) : rsc === targetSc) cnt++;
    }
    return cnt >= 2;
  };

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
        const slots = getAllActiveSlotsCached(grade, d);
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
      const slots = getAllActiveSlotsCached(grade, d);
      if (slots.some((s) => (g[grade]?.[d]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PJ')) {
        pjDays.push(d);
      }
    }
    return pjDays;
  };

  const getGradePKDays = (g: ScheduleGrid, grade: number): DayOfWeek[] => {
    const pkDays: DayOfWeek[] = [];
    for (const d of DAYS_OF_WEEK) {
      const slots = getAllActiveSlotsCached(grade, d);
      if (slots.some((s) => (g[grade]?.[d]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PK')) {
        pkDays.push(d);
      }
    }
    return pkDays;
  };

  const getPjPkPenaltyForGrade = (g: ScheduleGrid, grade: number): number => {
    let pen = 0;
    const pjDays: DayOfWeek[] = [];
    const pkDays: DayOfWeek[] = [];
    for (const d of DAYS_OF_WEEK) {
      for (const s of getRegSlotsCached(grade, d)) {
        const sc = (g[grade]?.[d]?.[s.slotId]?.subjectCode || '').toUpperCase();
        if (sc === 'PJ') {
          if (s.slotId !== 'W1' && s.slotId !== 'W2') pen += 100;
          pjDays.push(d);
        } else if (sc === 'PK') {
          pkDays.push(d);
        }
      }
    }
    if (grade >= 2) {
      const order = ['ISNIN', 'SELASA', 'RABU', 'KHAMIS', 'JUMAAT'];
      const idxs = pjDays.map((d) => order.indexOf(d)).sort((a, b) => a - b);
      for (let i = 1; i < idxs.length; i++) {
        if (idxs[i] - idxs[i - 1] <= 1) pen += 100;
      }
    }
    for (const d of pkDays) {
      if (!pjDays.includes(d)) pen += 10;
    }
    return pen;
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

  // Phase 1: Targeted Clash Elimination (1-slot, 2/3-block, 2-hop cycles, cross-grade liberation, and layout-relaxed fallback)
  let allowLayoutRelax = false;
  for (let pass = 0; pass < 600; pass++) {
    if (Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
    const clashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
    if (clashes.length === 0) break;
    let resolvedOne = false;

    const findSlotInfo = (g: number, d: DayOfWeek, slotId: string): SlotTimeInfo | undefined =>
      getRegSlotsCached(g, d).find((s) => s.slotId === slotId);
    const findAnyActiveSlotInfo = (g: number, d: DayOfWeek, slotId: string): SlotTimeInfo | undefined =>
      getAllActiveSlotsCached(g, d).find((s) => s.slotId === slotId);

    // 1-Pre: Fixed-Target Klinik Anchor Swap (T2..T6: ISNIN W11 <-> SELASA W11 <-> JUMAAT W8) & T1 W5 day-swap when a clash hits locked cells
    if (
      clashes.some(
        (cl) =>
          grid[cl.gradeA]?.[cl.day]?.[cl.slotA]?.isLocked ||
          grid[cl.gradeB]?.[cl.day]?.[cl.slotB]?.isLocked
      )
    ) {
      const klinikAnchors: Array<{ day: DayOfWeek; slotId: string }> = [
        { day: 'ISNIN', slotId: 'W11' },
        { day: 'SELASA', slotId: 'W11' },
        { day: 'JUMAAT', slotId: 'W8' },
      ];
      // Single-grade pairwise anchor swap (including swapping a locked Klinik cell with an unlocked regular anchor slot)
      for (let gK = 2; gK <= 6 && !resolvedOne; gK++) {
        for (let a = 0; a < klinikAnchors.length && !resolvedOne; a++) {
          for (let b = 0; b < klinikAnchors.length && !resolvedOne; b++) {
            if (a === b) continue;
            const tA = klinikAnchors[a];
            const tB = klinikAnchors[b];
            const sA = findAnyActiveSlotInfo(gK, tA.day, tA.slotId);
            const sB = findAnyActiveSlotInfo(gK, tB.day, tB.slotId);
            if (!sA || !sB) continue;
            const cA = grid[gK]?.[tA.day]?.[tA.slotId];
            const cB = grid[gK]?.[tB.day]?.[tB.slotId] || null;
            if (!cA || !isKlinikCell(cA)) continue;
            if (cB && isKlinikCell(cB) && b < a) continue;
            if (cB && !isKlinikCell(cB) && (cB.isLocked || cB.subjectCode === 'PN' || cB.subjectCode === 'PJ')) continue;
            const coords = [
              { grade: gK, day: tA.day, slot: sA },
              { grade: gK, day: tB.day, slot: sB },
            ];
            const beforeLayout =
              countDaySubjectLayoutViolations(gK, tA.day) + countDaySubjectLayoutViolations(gK, tB.day);
            const bLoc = sumLocalClashes(coords);
            grid[gK][tA.day][tA.slotId] = cB;
            grid[gK][tB.day][tB.slotId] = cA;
            const afterLayout =
              countDaySubjectLayoutViolations(gK, tA.day) + countDaySubjectLayoutViolations(gK, tB.day);
            const aLoc = !cB || isKlinikCell(cB) || afterLayout <= beforeLayout ? sumLocalClashes(coords) : 9999;
            if (aLoc < bLoc) {
              fixedCount += bLoc - aLoc;
              resolvedOne = true;
              break;
            }
            grid[gK][tA.day][tA.slotId] = cA;
            grid[gK][tB.day][tB.slotId] = cB;
          }
        }
      }
      // Coupled 2-grade Klinik anchor swap (when two grades share Klinik slots and block each other's single swap)
      for (let g1 = 2; g1 <= 6 && !resolvedOne; g1++) {
        for (let g2 = g1 + 1; g2 <= 6 && !resolvedOne; g2++) {
          for (let a1 = 0; a1 < klinikAnchors.length && !resolvedOne; a1++) {
            for (let b1 = a1 + 1; b1 < klinikAnchors.length && !resolvedOne; b1++) {
              const t1A = klinikAnchors[a1];
              const t1B = klinikAnchors[b1];
              const s1A = findAnyActiveSlotInfo(g1, t1A.day, t1A.slotId);
              const s1B = findAnyActiveSlotInfo(g1, t1B.day, t1B.slotId);
              const c1A = s1A ? grid[g1]?.[t1A.day]?.[t1A.slotId] : null;
              const c1B = s1B ? grid[g1]?.[t1B.day]?.[t1B.slotId] : null;
              if (!s1A || !s1B || !c1A || !c1B || !isKlinikAnchorCode(c1A.subjectCode) || !isKlinikAnchorCode(c1B.subjectCode)) continue;
              for (let a2 = 0; a2 < klinikAnchors.length && !resolvedOne; a2++) {
                for (let b2 = a2 + 1; b2 < klinikAnchors.length && !resolvedOne; b2++) {
                  const t2A = klinikAnchors[a2];
                  const t2B = klinikAnchors[b2];
                  const s2A = findAnyActiveSlotInfo(g2, t2A.day, t2A.slotId);
                  const s2B = findAnyActiveSlotInfo(g2, t2B.day, t2B.slotId);
                  const c2A = s2A ? grid[g2]?.[t2A.day]?.[t2A.slotId] : null;
                  const c2B = s2B ? grid[g2]?.[t2B.day]?.[t2B.slotId] : null;
                  if (!s2A || !s2B || !c2A || !c2B || !isKlinikAnchorCode(c2A.subjectCode) || !isKlinikAnchorCode(c2B.subjectCode)) continue;
                  const coords = [
                    { grade: g1, day: t1A.day, slot: s1A },
                    { grade: g1, day: t1B.day, slot: s1B },
                    { grade: g2, day: t2A.day, slot: s2A },
                    { grade: g2, day: t2B.day, slot: s2B },
                  ];
                  const bLoc = sumLocalClashes(coords);
                  grid[g1][t1A.day][t1A.slotId] = c1B;
                  grid[g1][t1B.day][t1B.slotId] = c1A;
                  grid[g2][t2A.day][t2A.slotId] = c2B;
                  grid[g2][t2B.day][t2B.slotId] = c2A;
                  const aLoc = sumLocalClashes(coords);
                  if (aLoc < bLoc) {
                    fixedCount += bLoc - aLoc;
                    resolvedOne = true;
                    break;
                  }
                  grid[g1][t1A.day][t1A.slotId] = c1A;
                  grid[g1][t1B.day][t1B.slotId] = c1B;
                  grid[g2][t2A.day][t2A.slotId] = c2A;
                  grid[g2][t2B.day][t2B.slotId] = c2B;
                }
              }
            }
          }
        }
      }
      // T1 Mon-Thu W5 (isAutoPKAR) cross-day swap OR clash-free teacher re-pairing if a clash still hits T1 W5
      const monToThuDays: DayOfWeek[] = ['ISNIN', 'SELASA', 'RABU', 'KHAMIS'];
      if (!resolvedOne && clashes.some((cl) => cl.day !== 'JUMAAT' && ((cl.gradeA === 1 && cl.slotA === 'W5') || (cl.gradeB === 1 && cl.slotB === 'W5')))) {
        for (let di = 0; di < monToThuDays.length && !resolvedOne; di++) {
          for (let dj = di + 1; dj < monToThuDays.length && !resolvedOne; dj++) {
            const dA = monToThuDays[di];
            const dB = monToThuDays[dj];
            const sA = findAnyActiveSlotInfo(1, dA, 'W5');
            const sB = findAnyActiveSlotInfo(1, dB, 'W5');
            const cA = sA ? grid[1]?.[dA]?.['W5'] : null;
            const cB = sB ? grid[1]?.[dB]?.['W5'] : null;
            if (!sA || !sB || !cA?.isAutoPKAR || !cB?.isAutoPKAR) continue;
            const coords = [
              { grade: 1, day: dA, slot: sA },
              { grade: 1, day: dB, slot: sB },
            ];
            const bLoc = sumLocalClashes(coords);
            grid[1][dA]['W5'] = cB;
            grid[1][dB]['W5'] = cA;
            const aLoc = sumLocalClashes(coords);
            if (aLoc < bLoc) {
              fixedCount += bLoc - aLoc;
              resolvedOne = true;
              break;
            }
            grid[1][dA]['W5'] = cA;
            grid[1][dB]['W5'] = cB;
          }
        }
        // Fallback: re-pair a clashing T1 Mon-Thu W5 cell to a free non-GPI teacher teaching Tahun 1
        if (!resolvedOne) {
          for (const cl of clashes) {
            if (resolvedOne) break;
            const w5Day = cl.day !== 'JUMAAT' && ((cl.gradeA === 1 && cl.slotA === 'W5') || (cl.gradeB === 1 && cl.slotB === 'W5')) ? cl.day : null;
            if (!w5Day) continue;
            const sW5 = findAnyActiveSlotInfo(1, w5Day, 'W5');
            const cW5 = sW5 ? grid[1]?.[w5Day]?.['W5'] : null;
            if (!sW5 || !cW5 || !cW5.isAutoPKAR) continue;
            const t1Cands: string[] = [];
            for (const dScan of [w5Day, ...DAYS_OF_WEEK.filter((d) => d !== w5Day)]) {
              for (const rs of getRegSlotsCached(1, dScan)) {
                const rc = grid[1]?.[dScan]?.[rs.slotId];
                if (!rc || !rc.teacherCode?.trim()) continue;
                getCellTeachersFast(rc).forEach((tc) => {
                  if (!isPaiOrGpiTeacher({ code: tc }) && !t1Cands.includes(tc)) {
                    t1Cands.push(tc);
                  }
                });
              }
            }
            const origT = cW5.teacherCode;
            const origTN = cW5.teacherName;
            const bLoc = countLocalClashesAtSlot(1, w5Day, sW5);
            for (const candT of t1Cands) {
              if (candT === origT) continue;
              cW5.teacherCode = candT;
              cW5.teacherName = candT;
              const aLoc = countLocalClashesAtSlot(1, w5Day, sW5);
              if (aLoc < bLoc) {
                fixedCount += bLoc - aLoc;
                resolvedOne = true;
                break;
              }
            }
            if (!resolvedOne) {
              cW5.teacherCode = origT;
              cW5.teacherName = origTN;
            }
          }
        }
      }
    }

    // 1A & 1B: Direct 1-slot, 2-block & 3-block clash swaps
    for (const clash of clashes) {
      if (resolvedOne || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
      const candidates: Array<{ grade: number; day: DayOfWeek; slotId: string }> = [
        { grade: clash.gradeA, day: clash.day, slotId: clash.slotA },
        { grade: clash.gradeB, day: clash.day, slotId: clash.slotB },
      ];
      for (const target of candidates) {
        if (resolvedOne || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
        const { grade, day: d1, slotId: slotId1 } = target;
        const reg1 = getRegSlotsCached(grade, d1);
        const i1 = reg1.findIndex((s) => s.slotId === slotId1);
        if (i1 < 0) continue;
        const s1 = reg1[i1];
        const c1 = grid[grade]?.[d1]?.[slotId1];
        if (!c1 || c1.isLocked || c1.subjectCode === 'PN') continue;

        const beforePj = getPjPkPenaltyForGrade(grid, grade);

        // Try 1-slot swap first
        for (const d2 of DAYS_OF_WEEK) {
          if (resolvedOne) break;
          const reg2 = getRegSlotsCached(grade, d2);
          const beforeDaysViol =
            countDaySubjectLayoutViolations(grade, d1) +
            (d1 === d2 ? 0 : countDaySubjectLayoutViolations(grade, d2));
          for (const s2 of reg2) {
            if (d1 === d2 && s1.slotId === s2.slotId) continue;
            if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
            const c2 = grid[grade]?.[d2]?.[s2.slotId] || null;
            if (c2 && (c2.isLocked || c2.subjectCode === 'PN')) continue;
            if (
              !allowLayoutRelax &&
              d1 !== d2 &&
              (isBreakingTwoPeriodPmPaiFast(grade, d1, c1) || isBreakingTwoPeriodPmPaiFast(grade, d2, c2))
            ) {
              continue;
            }

            const beforeLocal = sumLocalClashes([
              { grade, day: d1, slot: s1 },
              { grade, day: d2, slot: s2 },
            ]);

            grid[grade][d1][s1.slotId] = c2;
            grid[grade][d2][s2.slotId] = c1;

            const afterDaysViol =
              countDaySubjectLayoutViolations(grade, d1) +
              (d1 === d2 ? 0 : countDaySubjectLayoutViolations(grade, d2));
            const pjAfter = getPjPkPenaltyForGrade(grid, grade);
            const layoutOk = pjAfter <= beforePj && (allowLayoutRelax || afterDaysViol <= beforeDaysViol);
            const afterLocal = layoutOk
              ? sumLocalClashes([
                  { grade, day: d1, slot: s1 },
                  { grade, day: d2, slot: s2 },
                ])
              : 9999;

            if (layoutOk && afterLocal < beforeLocal) {
              fixedCount += beforeLocal - afterLocal;
              resolvedOne = true;
              break;
            }
            grid[grade][d1][s1.slotId] = c1;
            grid[grade][d2][s2.slotId] = c2;
          }
        }
        if (resolvedOne) break;

        // Same-half-day adjacent block slide (e.g. [W8:BC, W9-10:MT] <-> [W8-9:MT, W10:BC]) without breaking any multi-period block
        if (!resolvedOne && i1 >= 0) {
          const sameHalfAt = (a: SlotTimeInfo, b: SlotTimeInfo) => (a.endMinutes <= 585) === (b.endMinutes <= 585);
          const curSubU = (c1.subjectCode || '').trim().toUpperCase();
          let bS = i1;
          while (bS > 0 && sameHalfAt(reg1[bS - 1], reg1[bS]) && (grid[grade]?.[d1]?.[reg1[bS - 1].slotId]?.subjectCode || '').trim().toUpperCase() === curSubU) bS--;
          let bE = i1;
          while (bE + 1 < reg1.length && sameHalfAt(reg1[bE], reg1[bE + 1]) && (grid[grade]?.[d1]?.[reg1[bE + 1].slotId]?.subjectCode || '').trim().toUpperCase() === curSubU) bE++;
          const curLen = bE - bS + 1;
          const curSlots = reg1.slice(bS, bE + 1);
          const curCells = curSlots.map((s) => grid[grade][d1][s.slotId]);
          if (curSubU && curSubU !== 'PJ' && curSubU !== 'PK' && curCells.every((c) => Boolean(c && !c.isLocked && c.subjectCode !== 'PN'))) {
            const adjSides: SlotTimeInfo[][] = [];
            if (bE + 1 < reg1.length && sameHalfAt(reg1[bE], reg1[bE + 1])) {
              const rCell = grid[grade]?.[d1]?.[reg1[bE + 1].slotId];
              const rSub = (rCell?.subjectCode || '').trim().toUpperCase();
              if (rCell && !rCell.isLocked && rSub !== 'PN' && rSub !== 'PJ' && rSub !== 'PK') {
                let rE = bE + 1;
                while (rE + 1 < reg1.length && sameHalfAt(reg1[rE], reg1[rE + 1]) && (grid[grade]?.[d1]?.[reg1[rE + 1].slotId]?.subjectCode || '').trim().toUpperCase() === rSub) rE++;
                adjSides.push(reg1.slice(bE + 1, rE + 1));
              }
            }
            if (bS > 0 && sameHalfAt(reg1[bS - 1], reg1[bS])) {
              const lCell = grid[grade]?.[d1]?.[reg1[bS - 1].slotId];
              const lSub = (lCell?.subjectCode || '').trim().toUpperCase();
              if (lCell && !lCell.isLocked && lSub !== 'PN' && lSub !== 'PJ' && lSub !== 'PK') {
                let lS = bS - 1;
                while (lS > 0 && sameHalfAt(reg1[lS - 1], reg1[lS]) && (grid[grade]?.[d1]?.[reg1[lS - 1].slotId]?.subjectCode || '').trim().toUpperCase() === lSub) lS--;
                adjSides.push(reg1.slice(lS, bS));
              }
            }
            for (const adjSlots of adjSides) {
              if (resolvedOne) break;
              const adjCells = adjSlots.map((s) => grid[grade][d1][s.slotId]);
              if (adjCells.some((c) => !c || c.isLocked)) continue;
              const isLeftAdj = adjSlots[0].startMinutes < curSlots[0].startMinutes;
              const winSlots = isLeftAdj ? [...adjSlots, ...curSlots] : [...curSlots, ...adjSlots];
              const origWin = winSlots.map((s) => grid[grade][d1][s.slotId]);
              const newWin = isLeftAdj ? [...curCells, ...adjCells] : [...adjCells, ...curCells];
              const coordsSlide = winSlots.map((s) => ({ grade, day: d1, slot: s }));
              const beforeLocal = sumLocalClashes(coordsSlide);
              winSlots.forEach((s, idx) => { grid[grade][d1][s.slotId] = newWin[idx]!; });
              const pjAfter = getPjPkPenaltyForGrade(grid, grade);
              const afterLocal = pjAfter <= beforePj ? sumLocalClashes(coordsSlide) : 9999;
              if (pjAfter <= beforePj && afterLocal < beforeLocal) {
                fixedCount += beforeLocal - afterLocal;
                resolvedOne = true;
                break;
              }
              winSlots.forEach((s, idx) => { grid[grade][d1][s.slotId] = origWin[idx]!; });
            }
          }
        }
        if (resolvedOne) break;

        // Try 2-period & 3-period contiguous block swaps when clashing cell belongs to a same-half-day multi-period block
        const c1Sc = (c1.subjectCode || '').trim().toUpperCase();
        if (c1Sc && c1Sc !== 'PJ' && c1Sc !== 'PK') {
          const sameHalf = (a: SlotTimeInfo, b: SlotTimeInfo) => (a.endMinutes <= 585) === (b.endMinutes <= 585);
          let bStart = i1;
          while (
            bStart > 0 &&
            sameHalf(reg1[bStart - 1], reg1[bStart]) &&
            (grid[grade]?.[d1]?.[reg1[bStart - 1].slotId]?.subjectCode || '').trim().toUpperCase() === c1Sc
          ) {
            bStart--;
          }
          let bEnd = i1;
          while (
            bEnd + 1 < reg1.length &&
            sameHalf(reg1[bEnd], reg1[bEnd + 1]) &&
            (grid[grade]?.[d1]?.[reg1[bEnd + 1].slotId]?.subjectCode || '').trim().toUpperCase() === c1Sc
          ) {
            bEnd++;
          }
          const blockLen = bEnd - bStart + 1;
          if (blockLen === 2 || blockLen === 3) {
            const srcSlots = reg1.slice(bStart, bEnd + 1);
            const srcCells = srcSlots.map((s) => grid[grade][d1][s.slotId]);
            if (srcCells.every((c) => Boolean(c && !c.isLocked && c.subjectCode !== 'PN'))) {
              for (const d2 of DAYS_OF_WEEK) {
                if (resolvedOne || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
                const reg2 = getRegSlotsCached(grade, d2);
                const beforeDaysViol =
                  countDaySubjectLayoutViolations(grade, d1) +
                  (d1 === d2 ? 0 : countDaySubjectLayoutViolations(grade, d2));
                for (let j = 0; j + blockLen - 1 < reg2.length && !resolvedOne; j++) {
                  const dstSlots = reg2.slice(j, j + blockLen);
                  if (dstSlots.some((s, idx) => idx > 0 && !sameHalf(dstSlots[idx - 1], s))) continue;
                  if (d2 === d1 && dstSlots.some((s) => srcSlots.some((ss) => ss.slotId === s.slotId))) continue;
                  if (d2 === 'SELASA' && dstSlots.some((s) => s.slotId === 'W1')) continue;
                  const dstCells = dstSlots.map((s) => grid[grade]?.[d2]?.[s.slotId] || null);
                  if (dstCells.some((c) => c && (c.isLocked || c.subjectCode === 'PN'))) continue;

                  const coords = [
                    ...srcSlots.map((s) => ({ grade, day: d1, slot: s })),
                    ...dstSlots.map((s) => ({ grade, day: d2, slot: s })),
                  ];
                  const beforeLocal = sumLocalClashes(coords);

                  srcSlots.forEach((s, idx) => {
                    grid[grade][d1][s.slotId] = dstCells[idx];
                  });
                  dstSlots.forEach((s, idx) => {
                    grid[grade][d2][s.slotId] = srcCells[idx]!;
                  });

                  const afterDaysViol =
                    countDaySubjectLayoutViolations(grade, d1) +
                    (d1 === d2 ? 0 : countDaySubjectLayoutViolations(grade, d2));
                  const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                  const layoutOk = pjAfter <= beforePj && (allowLayoutRelax || afterDaysViol <= beforeDaysViol);
                  const afterLocal = layoutOk ? sumLocalClashes(coords) : 9999;

                  if (layoutOk && afterLocal < beforeLocal) {
                    fixedCount += beforeLocal - afterLocal;
                    resolvedOne = true;
                    break;
                  }
                  srcSlots.forEach((s, idx) => {
                    grid[grade][d1][s.slotId] = srcCells[idx]!;
                  });
                  dstSlots.forEach((s, idx) => {
                    grid[grade][d2][s.slotId] = dstCells[idx];
                  });
                }
              }
            }
          }
        }
      }
    }

    // Helper for fast teacher overlap check across other grades inside Phase 1 clash repair
    const hasCrossGradeConflictForTeachers = (
      ts: string[],
      gSelf: number,
      day: DayOfWeek,
      slot: SlotTimeInfo
    ): boolean => {
      if (ts.length === 0) return false;
      for (const { og, os } of getOverlappingSlotsCached(gSelf, day, slot)) {
        const oc = grid[og]?.[day]?.[os.slotId];
        if (!oc || oc.subjectCode === 'PN') continue;
        const oTs = getCellTeachersFast(oc);
        if (ts.some((t) => oTs.includes(t))) return true;
      }
      return false;
    };

    // 1C-clash: 2-hop cycle within grade (pre-pruned across other grades so all 5 days are searched cleanly)
    if (!resolvedOne && Date.now() - repairStart <= REPAIR_TIME_BUDGET_MS) {
      for (const clash of clashes) {
        if (resolvedOne || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
        let cycleOps = 0;
        for (const target of [
          { grade: clash.gradeA, day: clash.day, slotId: clash.slotA },
          { grade: clash.gradeB, day: clash.day, slotId: clash.slotB },
        ]) {
          if (resolvedOne || cycleOps > 1200) break;
          const { grade, day: d1, slotId: slotId1 } = target;
          const s1 = findSlotInfo(grade, d1, slotId1);
          const c1 = s1 ? grid[grade]?.[d1]?.[slotId1] : null;
          if (
            !s1 ||
            !c1 ||
            c1.isLocked ||
            c1.subjectCode === 'PN' ||
            (!allowLayoutRelax &&
              (c1.subjectCode === 'PJ' || c1.subjectCode === 'PK' || isBreakingTwoPeriodPmPaiFast(grade, d1, c1)))
          )
            continue;
          const c1Ts = getCellTeachersFast(c1);
          const beforePj = getPjPkPenaltyForGrade(grid, grade);

          for (const d2 of DAYS_OF_WEEK) {
            if (resolvedOne || cycleOps > 1200) break;
            for (const s2 of getRegSlotsCached(grade, d2)) {
              if (resolvedOne || cycleOps > 1200) break;
              if (d2 === d1 && s2.slotId === s1.slotId) continue;
              if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
              const c2 = grid[grade]?.[d2]?.[s2.slotId] || null;
              if (
                c2 &&
                (c2.isLocked ||
                  c2.subjectCode === 'PN' ||
                  (!allowLayoutRelax &&
                    (c2.subjectCode === 'PJ' || c2.subjectCode === 'PK' || isBreakingTwoPeriodPmPaiFast(grade, d2, c2))))
              )
                continue;
              // Fast prune: if moving c1 to (d2, s2) still clashes with other grades, no intra-grade 3rd slot can fix it!
              if (hasCrossGradeConflictForTeachers(c1Ts, grade, d2, s2)) continue;
              const c2Ts = c2 ? getCellTeachersFast(c2) : [];

              for (const d3 of DAYS_OF_WEEK) {
                if (resolvedOne || cycleOps > 1200) break;
                for (const s3 of getRegSlotsCached(grade, d3)) {
                  if ((d3 === d1 && s3.slotId === s1.slotId) || (d3 === d2 && s3.slotId === s2.slotId)) continue;
                  if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                  const c3 = grid[grade]?.[d3]?.[s3.slotId] || null;
                  if (
                    c3 &&
                    (c3.isLocked ||
                      c3.subjectCode === 'PN' ||
                      (!allowLayoutRelax &&
                        (c3.subjectCode === 'PJ' || c3.subjectCode === 'PK' || isBreakingTwoPeriodPmPaiFast(grade, d3, c3))))
                  )
                    continue;
                  if (hasCrossGradeConflictForTeachers(c2Ts, grade, d3, s3)) continue;
                  if (c3 && hasCrossGradeConflictForTeachers(getCellTeachersFast(c3), grade, d1, s1)) continue;
                  if (++cycleOps > 1200) break;

                  const daySet = Array.from(new Set([d1, d2, d3]));
                  const beforeViol = daySet.reduce((acc, d) => acc + countDaySubjectLayoutViolations(grade, d), 0);
                  const coords = [
                    { grade, day: d1, slot: s1 },
                    { grade, day: d2, slot: s2 },
                    { grade, day: d3, slot: s3 },
                  ];
                  const beforeLocal = sumLocalClashes(coords);

                  grid[grade][d2][s2.slotId] = c1;
                  grid[grade][d3][s3.slotId] = c2;
                  grid[grade][d1][s1.slotId] = c3;

                  const afterViol = daySet.reduce((acc, d) => acc + countDaySubjectLayoutViolations(grade, d), 0);
                  const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                  const layoutOk = pjAfter <= beforePj && (allowLayoutRelax || afterViol <= beforeViol);
                  const afterLocal = layoutOk ? sumLocalClashes(coords) : 9999;

                  if (layoutOk && afterLocal < beforeLocal) {
                    fixedCount += beforeLocal - afterLocal;
                    resolvedOne = true;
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

    // 1D-clash: Symmetric Cross-Grade Blocker Liberation (collects blockers on BOTH sides of swap, supports 1-slot AND whole 2p/3p contiguous blocks in otherGrade)
    if (!resolvedOne && Date.now() - repairStart <= REPAIR_TIME_BUDGET_MS) {
      const MAX_XOPS_PER_CLASH = 1800;
      for (const clash of clashes) {
        if (resolvedOne || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
        let xOps = 0;
        for (const target of [
          { grade: clash.gradeA, day: clash.day, slotId: clash.slotA },
          { grade: clash.gradeB, day: clash.day, slotId: clash.slotB },
        ]) {
          if (resolvedOne || xOps > MAX_XOPS_PER_CLASH) break;
          const { grade, day: d1, slotId: slotId1 } = target;
          const s1 = findSlotInfo(grade, d1, slotId1);
          const c1 = s1 ? grid[grade]?.[d1]?.[slotId1] : null;
          if (!s1 || !c1 || c1.isLocked || c1.subjectCode === 'PN') continue;
          const c1Teachers = new Set(getAllCellTeacherCodes(c1, normalizedPemCode));
          const beforePjG = getPjPkPenaltyForGrade(grid, grade);

          for (const d2 of DAYS_OF_WEEK) {
            if (resolvedOne || xOps > MAX_XOPS_PER_CLASH) break;
            for (const s2 of getRegSlotsCached(grade, d2)) {
              if (resolvedOne || xOps > MAX_XOPS_PER_CLASH) break;
              if (d2 === d1 && s2.slotId === s1.slotId) continue;
              if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
              const c2 = grid[grade]?.[d2]?.[s2.slotId] || null;
              if (c2 && (c2.isLocked || c2.subjectCode === 'PN')) continue;
              const c2Teachers = new Set(c2 ? getAllCellTeacherCodes(c2, normalizedPemCode) : []);

              // Collect overlapping blockers in other grades on BOTH sides: c1 -> (d2, s2) AND c2 -> (d1, s1)
              const rawBlockers: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
              const seenBk = new Set<string>();
              const collectSide = (day: DayOfWeek, slot: SlotTimeInfo, tSet: Set<string>) => {
                if (tSet.size === 0) return;
                for (let og = 1; og <= 6; og++) {
                  if (og === grade) continue;
                  for (const os of getAllActiveSlotsCached(og, day)) {
                    if (Math.max(os.startMinutes, slot.startMinutes) >= Math.min(os.endMinutes, slot.endMinutes)) continue;
                    const oc = grid[og]?.[day]?.[os.slotId];
                    if (!oc || oc.subjectCode === 'PN') continue;
                    if (getAllCellTeacherCodes(oc, normalizedPemCode).some((t) => tSet.has(t))) {
                      const bk = `${og}_${day}_${os.slotId}`;
                      if (!seenBk.has(bk)) {
                        seenBk.add(bk);
                        rawBlockers.push({ og, day, os, oc });
                      }
                    }
                  }
                }
              };
              collectSide(d2, s2, c1Teachers);
              collectSide(d1, s1, c2Teachers);
              if (rawBlockers.length === 0) continue;

              const blkOg = rawBlockers[0].og;
              const blkDay = rawBlockers[0].day;
              const blkSubU = (rawBlockers[0].oc.subjectCode || '').trim().toUpperCase();
              if (!rawBlockers.every((b) => b.og === blkOg && b.day === blkDay && (b.oc.subjectCode || '').trim().toUpperCase() === blkSubU)) {
                continue;
              }
              const regOg = getRegSlotsCached(blkOg, blkDay);
              const blkIndices = rawBlockers.map((b) => regOg.findIndex((s) => s.slotId === b.os.slotId));
              if (blkIndices.some((idx) => idx < 0)) continue;
              let bMin = Math.min(...blkIndices);
              let bMax = Math.max(...blkIndices);
              const blkHalf = regOg[bMin].endMinutes <= 585;
              if (regOg.slice(bMin, bMax + 1).some((s) => (s.endMinutes <= 585) !== blkHalf)) continue;
              while (bMin > 0 && (regOg[bMin - 1].endMinutes <= 585) === blkHalf && (grid[blkOg]?.[blkDay]?.[regOg[bMin - 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkSubU) bMin--;
              while (bMax + 1 < regOg.length && (regOg[bMax + 1].endMinutes <= 585) === blkHalf && (grid[blkOg]?.[blkDay]?.[regOg[bMax + 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkSubU) bMax++;
              const blkSlots = regOg.slice(bMin, bMax + 1);
              const blkLen = blkSlots.length;
              if (blkLen < 1 || blkLen > 3) continue;
              const blkCells = blkSlots.map((s) => grid[blkOg]?.[blkDay]?.[s.slotId]);
              if (
                blkCells.some(
                  (c) =>
                    !c ||
                    c.isLocked ||
                    c.subjectCode === 'PN' ||
                    (!allowLayoutRelax && (c.subjectCode === 'PJ' || c.subjectCode === 'PK'))
                ) ||
                (blkDay === 'SELASA' && blkSlots.some((s) => s.slotId === 'W1')) ||
                (blkOg === 1 && blkDay !== 'JUMAAT' && blkSlots.some((s) => s.slotId === 'W5'))
              ) {
                continue;
              }

              const blkTeachers = Array.from(new Set(blkCells.flatMap((c) => getAllCellTeacherCodes(c!, normalizedPemCode))));
              const beforePjOg = getPjPkPenaltyForGrade(grid, blkOg);
              for (const d3 of DAYS_OF_WEEK) {
                if (resolvedOne || xOps > MAX_XOPS_PER_CLASH) break;
                if (blkLen === 1 && !allowLayoutRelax && d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, blkDay, blkCells[0])) continue;
                const reg3 = getRegSlotsCached(blkOg, d3);
                for (let j3 = 0; j3 + blkLen - 1 < reg3.length; j3++) {
                  const dstSlots = reg3.slice(j3, j3 + blkLen);
                  if (dstSlots.some((s, idx) => idx > 0 && (s.endMinutes <= 585) !== (dstSlots[0].endMinutes <= 585))) continue;
                  if (d3 === blkDay && dstSlots.some((s) => blkSlots.some((bs) => bs.slotId === s.slotId))) continue;
                  if (d3 === 'SELASA' && dstSlots.some((s) => s.slotId === 'W1')) continue;
                  const dstCells = dstSlots.map((s) => grid[blkOg]?.[d3]?.[s.slotId] || null);
                  if (
                    dstCells.some(
                      (c) =>
                        c &&
                        (c.isLocked ||
                          c.subjectCode === 'PN' ||
                          (!allowLayoutRelax &&
                            (c.subjectCode === 'PJ' ||
                              c.subjectCode === 'PK' ||
                              (d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, d3, c)))))
                    )
                  ) {
                    continue;
                  }
                  if (d3 !== d1 && d3 !== d2 && dstSlots.some((s) => hasCrossGradeConflictForTeachers(blkTeachers, blkOg, d3, s))) {
                    continue;
                  }
                  if (++xOps > MAX_XOPS_PER_CLASH) break;

                  const gDays = d1 === d2 ? [d1] : [d1, d2];
                  const ogDays = blkDay === d3 ? [blkDay] : [blkDay, d3];
                  const beforeViol =
                    gDays.reduce((a, d) => a + countDaySubjectLayoutViolations(grade, d), 0) +
                    ogDays.reduce((a, d) => a + countDaySubjectLayoutViolations(blkOg, d), 0);

                  const coords = [
                    { grade, day: d1, slot: s1 },
                    { grade, day: d2, slot: s2 },
                    ...blkSlots.map((bs) => ({ grade: blkOg, day: blkDay, slot: bs })),
                    ...dstSlots.map((ds) => ({ grade: blkOg, day: d3, slot: ds })),
                  ];
                  const beforeLocal = sumLocalClashes(coords);

                  grid[grade][d1][s1.slotId] = c2;
                  grid[grade][d2][s2.slotId] = c1;
                  blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = dstCells[idx]; });
                  dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = blkCells[idx]!; });

                  const afterViol =
                    gDays.reduce((a, d) => a + countDaySubjectLayoutViolations(grade, d), 0) +
                    ogDays.reduce((a, d) => a + countDaySubjectLayoutViolations(blkOg, d), 0);
                  const pjOk1D =
                    getPjPkPenaltyForGrade(grid, grade) <= beforePjG &&
                    getPjPkPenaltyForGrade(grid, blkOg) <= beforePjOg;
                  const pjSafe = pjOk1D && (allowLayoutRelax || afterViol <= beforeViol);
                  const afterLocal = pjSafe ? sumLocalClashes(coords) : 9999;

                  if (pjSafe && afterLocal < beforeLocal) {
                    fixedCount += beforeLocal - afterLocal;
                    resolvedOne = true;
                    break;
                  }

                  grid[grade][d1][s1.slotId] = c1;
                  grid[grade][d2][s2.slotId] = c2;
                  blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = blkCells[idx]!; });
                  dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = dstCells[idx]; });
                }
              }
            }
          }
        }
      }
    }

    if (!resolvedOne) {
      if (!allowLayoutRelax) {
        allowLayoutRelax = true;
        continue;
      }
      break;
    }
  }

  // Phase 1B: Empty Regular Slot Compaction (close middle gaps without adding clashes, empty slots, or subject splits)
  for (let pass = 0; pass < 20; pass++) {
    if (Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
    const beforeEmptyCount = countEmptyRegularSlotsFast(grid, academicYear);
    if (beforeEmptyCount === 0) break;
    let moved = false;

    for (let grade = 1; grade <= 6 && !moved; grade++) {
      for (const d of DAYS_OF_WEEK) {
        if (moved || Date.now() - repairStart > REPAIR_TIME_BUDGET_MS) break;
        const reg = getRegSlotsCached(grade, d);
        for (let i = 0; i < reg.length - 1 && !moved; i++) {
          if (grid[grade]?.[d]?.[reg[i].slotId] !== null) continue;
          for (let j = i + 1; j < reg.length; j++) {
            const cNext = grid[grade]?.[d]?.[reg[j].slotId];
            if (!cNext || cNext.isLocked || cNext.subjectCode === 'PN') continue;
            if (isPjPlacementInvalid(grid, grade, d, reg[i].slotId, cNext)) continue;
            const beforeViol = countDaySubjectLayoutViolations(grade, d);
            const beforeLocal = sumLocalClashes([
              { grade, day: d, slot: reg[i] },
              { grade, day: d, slot: reg[j] },
            ]);
            grid[grade][d][reg[i].slotId] = cNext;
            grid[grade][d][reg[j].slotId] = null;
            const afterViol = countDaySubjectLayoutViolations(grade, d);
            const afterLocal =
              afterViol <= beforeViol
                ? sumLocalClashes([
                    { grade, day: d, slot: reg[i] },
                    { grade, day: d, slot: reg[j] },
                  ])
                : 9999;
            if (afterViol <= beforeViol && afterLocal <= beforeLocal) {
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

  const getTeacherDailyStatsFast = (
    targetTeachers: string[]
  ): Record<string, { daysOver8: number; over8Excess: number; daysOver7: number; balanceDeficit: number }> => {
    const targetSet = new Set(targetTeachers.map((t) => t.toUpperCase()));
    const dayLoads: Record<string, Record<DayOfWeek, number>> = {};
    for (const t of targetSet) {
      dayLoads[t] = { ISNIN: 0, SELASA: 0, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
    }
    for (const d of DAYS_OF_WEEK) {
      const seenT = new Set<string>();
      for (let g = 1; g <= 6; g++) {
        for (const s of getAllActiveSlotsCached(g, d)) {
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
          if (c.klinikHalfEntries && c.klinikHalfEntries.length > 0) {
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
    const out: Record<string, { daysOver8: number; over8Excess: number; daysOver7: number; balanceDeficit: number }> = {};
    for (const t of targetSet) {
      let daysOver8 = 0;
      let over8Excess = 0;
      let daysOver7 = 0;
      let weeklyTotal = 0;
      for (const d of DAYS_OF_WEEK) {
        const v = dayLoads[t][d];
        weeklyTotal += v;
        if (v > 8.0 + 1e-6) {
          daysOver8++;
          over8Excess += v - 8.0;
        }
        if (v > 7.0 + 1e-6) daysOver7++;
      }
      out[t] = {
        daysOver8,
        over8Excess,
        daysOver7,
        balanceDeficit: getTeacherBalanceDeficit(weeklyTotal, dayLoads[t]),
      };
    }
    return out;
  };

  let postP2StrictTeacherGuard = false;
  const postP2SnapExtras = new WeakMap<
    Record<string, number>,
    { daysOver7: Record<string, number>; balanceDeficit: Record<string, number>; streak5: Set<string> }
  >();

  const getTeacherHalfDayStreaks = (tCode: string, day: DayOfWeek): { pre: number; post: number } => {
    const ivs: Array<{ day: DayOfWeek; startMinutes: number; endMinutes: number; subjectCode: string }> = [];
    const seen = new Set<string>();
    for (let g = 1; g <= 6; g++) {
      for (const s of getAllActiveSlotsCached(g, day)) {
        const c = grid[g]?.[day]?.[s.slotId];
        const sc = (c?.subjectCode || '').toUpperCase();
        if (!c || !sc || EXCLUDED_STREAK_SUBJECTS.has(sc) || sc.startsWith('PKAR')) continue;
        if (!getCellTeachersFast(c).includes(tCode)) continue;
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

  const captureTeacherSafetySnap = (teachers: string[], daysToCheck: DayOfWeek[]) => {
    const stats = getTeacherDailyStatsFast(teachers);
    const over8: Record<string, number> = {};
    const excess: Record<string, number> = {};
    const daysOver7: Record<string, number> = {};
    const balanceDeficit: Record<string, number> = {};
    const streak6 = new Set<string>();
    const streak5 = new Set<string>();
    teachers.forEach((t) => {
      over8[t] = stats[t]?.daysOver8 || 0;
      excess[t] = stats[t]?.over8Excess || 0;
      daysOver7[t] = stats[t]?.daysOver7 || 0;
      balanceDeficit[t] = stats[t]?.balanceDeficit || 0;
      if (daysToCheck.some((td) => { const st = getTeacherHalfDayStreaks(t, td); return st.pre >= 6 || st.post >= 6; })) {
        streak6.add(t);
      }
      if (daysToCheck.some((td) => { const st = getTeacherHalfDayStreaks(t, td); return st.pre >= 5 || st.post >= 5; })) {
        streak5.add(t);
      }
    });
    postP2SnapExtras.set(over8, { daysOver7, balanceDeficit, streak5 });
    return { over8, excess, streak6 };
  };

  const isStreak6OrOver8Safe = (
    teachers: string[],
    daysToCheck: DayOfWeek[],
    prevOver8Map: Record<string, number>,
    prevStreak6Set: Set<string>,
    prevExcessMap?: Record<string, number>,
    allowTempStreak6 = false
  ): boolean => {
    const stats = getTeacherDailyStatsFast(teachers);
    const extraSnap = postP2StrictTeacherGuard ? postP2SnapExtras.get(prevOver8Map) : undefined;
    for (const t of teachers) {
      if ((stats[t]?.daysOver8 || 0) > (prevOver8Map[t] || 0)) return false;
      if (prevExcessMap && (stats[t]?.over8Excess || 0) > (prevExcessMap[t] || 0) + 1e-6) return false;
      if (!allowTempStreak6 && !prevStreak6Set.has(t)) {
        for (const d of daysToCheck) {
          const st = getTeacherHalfDayStreaks(t, d);
          if (st.pre >= 6 || st.post >= 6) return false;
        }
      }
      if (extraSnap) {
        if ((stats[t]?.balanceDeficit || 0) > (extraSnap.balanceDeficit[t] || 0) + 1e-6) return false;
        if ((stats[t]?.daysOver7 || 0) > Math.max(2, extraSnap.daysOver7[t] || 0)) return false;
        if (!extraSnap.streak5.has(t)) {
          for (const d of daysToCheck) {
            const st = getTeacherHalfDayStreaks(t, d);
            if (st.pre >= 5 || st.post >= 5) return false;
          }
        }
      }
    }
    return true;
  };

  // Phase 1C: Tiered Cross-Recess (Rentas Rehat), Non-Contiguous Block, Daily-Cap & Distinct-Cap Elimination
  // Wrapped in reusable helper so both Phase 1C and Post-1E Cleanup benefit from all layout repair tiers.
  const PHASE1C_BUDGET_MS = 2000;
  // Compact same-subject cells inside the same half-day of `day` whenever a swap creates or leaves a gap
  // between cells of `subjectCodeRaw`, supporting both left- and right-aligned runs across movable 1p/2p blocks.
  const getHalfDaySplitPackCandidates = (
    grade: number,
    day: DayOfWeek,
    targetSlot: SlotTimeInfo,
    subjectCodeRaw: string
  ): Array<{ slots: SlotTimeInfo[]; shiftedCells: TimetableCell[] }> => {
    const scU = subjectCodeRaw.trim().toUpperCase();
    if (!scU) return [];
    const reg = getRegSlotsCached(grade, day);
    const sameHalf =
      targetSlot.endMinutes <= 585
        ? reg.filter((s) => s.endMinutes <= 585)
        : reg.filter((s) => s.startMinutes >= 615);
    const matchIndices: number[] = [];
    for (let i = 0; i < sameHalf.length; i++) {
      const c = grid[grade]?.[day]?.[sameHalf[i].slotId];
      if (c && (c.subjectCode || '').trim().toUpperCase() === scU) {
        matchIndices.push(i);
      }
    }
    if (matchIndices.length < 2) return [];
    let expFirst = matchIndices[0];
    let expLast = matchIndices[matchIndices.length - 1];
    if (expLast - expFirst + 1 === matchIndices.length) return [];

    // Expand window outward to swallow adjacent cells of any intervening subject (e.g. [BC,BC,BI,BC,BI] -> swallow BI@W10)
    let expanded = true;
    while (expanded) {
      expanded = false;
      const curOther = new Set<string>();
      for (let i = expFirst; i <= expLast; i++) {
        const c = grid[grade]?.[day]?.[sameHalf[i].slotId];
        if (!c) return [];
        const cSc = (c.subjectCode || '').trim().toUpperCase();
        if (cSc !== scU) {
          if (c.isLocked || cSc === 'PN' || cSc === 'PJ' || cSc === 'PK') return [];
          curOther.add(cSc);
        }
      }
      if (expFirst > 0) {
        const pCell = grid[grade]?.[day]?.[sameHalf[expFirst - 1].slotId];
        const pSc = pCell ? (pCell.subjectCode || '').trim().toUpperCase() : '';
        if (pSc && curOther.has(pSc) && !pCell!.isLocked && pSc !== 'PN' && pSc !== 'PJ' && pSc !== 'PK') {
          expFirst--;
          expanded = true;
        }
      }
      if (expLast + 1 < sameHalf.length) {
        const nCell = grid[grade]?.[day]?.[sameHalf[expLast + 1].slotId];
        const nSc = nCell ? (nCell.subjectCode || '').trim().toUpperCase() : '';
        if (nSc && curOther.has(nSc) && !nCell!.isLocked && nSc !== 'PN' && nSc !== 'PJ' && nSc !== 'PK') {
          expLast++;
          expanded = true;
        }
      }
    }

    const windowSlots = sameHalf.slice(expFirst, expLast + 1);
    const matchCells: TimetableCell[] = [];
    const otherCells: TimetableCell[] = [];
    let otherBlocked = false;
    const otherCounts = new Map<string, number>();
    for (let i = expFirst; i <= expLast; i++) {
      const cell = grid[grade]?.[day]?.[sameHalf[i].slotId];
      if (!cell) {
        otherBlocked = true;
        break;
      }
      const cSc = (cell.subjectCode || '').trim().toUpperCase();
      if (cSc === scU) {
        matchCells.push(cell);
      } else {
        if (cell.isLocked || cSc === 'PN' || cSc === 'PJ' || cSc === 'PK') {
          otherBlocked = true;
          break;
        }
        otherCells.push(cell);
        otherCounts.set(cSc, (otherCounts.get(cSc) || 0) + 1);
      }
    }
    if (otherBlocked || otherCells.length === 0) return [];
    // Ensure shifting `otherCells` around `matchCells` never splits any multi-period block inside `otherCells`
    if (otherCounts.size > 1) {
      const seenOtherSubs = new Set<string>();
      let prevOtherSc = '';
      for (const oc of otherCells) {
        const oSc = (oc.subjectCode || '').trim().toUpperCase();
        if (oSc !== prevOtherSc) {
          if (seenOtherSubs.has(oSc)) return []; // non-contiguous inside otherCells
          seenOtherSubs.add(oSc);
          prevOtherSc = oSc;
        }
      }
    }
    const prevC = expFirst > 0 ? grid[grade]?.[day]?.[sameHalf[expFirst - 1].slotId] : null;
    const nextC = expLast + 1 < sameHalf.length ? grid[grade]?.[day]?.[sameHalf[expLast + 1].slotId] : null;
    const prevSc = prevC ? (prevC.subjectCode || '').trim().toUpperCase() : '';
    const nextSc = nextC ? (nextC.subjectCode || '').trim().toUpperCase() : '';
    if ((prevSc && otherCounts.has(prevSc)) || (nextSc && otherCounts.has(nextSc))) {
      return [];
    }
    return [
      { slots: windowSlots, shiftedCells: [...matchCells, ...otherCells] },
      { slots: windowSlots, shiftedCells: [...otherCells, ...matchCells] },
    ];
  };

  const runPhase1CLayoutRepair = (budgetMs: number, maxPasses: number) => {
    const phase1CStart = Date.now();
    const issuePriority = (v: ReturnType<typeof getSameDaySubjectViolationsFast>[number]): number => {
      if (v.kind === 'CROSS_RECESS') return isPmPaiCodeFast(v.subjectCode) ? 0 : 1;
      if (v.kind === 'NON_CONTIG') return 2;
      if (v.kind === 'DAILY_CAP') return 3;
      return 4;
    };
    for (let pass = 0; pass < maxPasses; pass++) {
      if (Date.now() - phase1CStart > budgetMs) break;
      const issues = getSameDaySubjectViolationsFast(grid, academicYear).sort(
        (a, b) => issuePriority(a) - issuePriority(b)
      );
      if (issues.length === 0) break;
    let fixedIssue = false;

    const getMoveCandidates = (sp: (typeof issues)[number]) => {
      if (sp.kind === 'CROSS_RECESS') {
        return sp.postSlots.length <= sp.preSlots.length
          ? [...sp.postSlots, ...sp.preSlots]
          : [...sp.preSlots, ...sp.postSlots];
      }
      if (sp.kind === 'DAILY_CAP' && sp.slots.length >= 3) {
        // Prefer endpoints of a same-subject run first so removing 1 period never splits the remaining block
        return [sp.slots[0], sp.slots[sp.slots.length - 1], ...sp.slots.slice(1, -1)];
      }
      return sp.slots;
    };

    // Shared 1-unit (1p/2p/3p contiguous block) cross-grade blocker liberation helper for Phase 1C intra-day tiers
    const tryLiberateSingleUnitBlocker1C = (
      bksIn: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }>,
      restoreOwnerMove: () => void,
      applyOwnerMove: () => void,
      ownerAffTeachers: string[],
      ownerTouchDays: DayOfWeek[],
      ownerDeltaFixed: number,
      baseAllCoords: Array<{ grade: number; day: DayOfWeek; slot: SlotTimeInfo }>
    ): boolean => {
      if (bksIn.length === 0) return false;
      const blkOg = bksIn[0].og;
      const blkDay = bksIn[0].day;
      const blkScU = (bksIn[0].oc.subjectCode || '').trim().toUpperCase();
      if (!bksIn.every((b) => b.og === blkOg && b.day === blkDay && (b.oc.subjectCode || '').trim().toUpperCase() === blkScU)) {
        return false;
      }
      const regOg = getRegSlotsCached(blkOg, blkDay);
      const idxs = bksIn.map((b) => regOg.findIndex((s) => s.slotId === b.os.slotId));
      if (idxs.some((x) => x < 0)) return false;
      let bm = Math.min(...idxs);
      let bM = Math.max(...idxs);
      const bh = regOg[bm].endMinutes <= 585;
      if (regOg.slice(bm, bM + 1).some((s) => (s.endMinutes <= 585) !== bh)) return false;
      while (bm > 0 && (regOg[bm - 1].endMinutes <= 585) === bh && (grid[blkOg]?.[blkDay]?.[regOg[bm - 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkScU) bm--;
      while (bM + 1 < regOg.length && (regOg[bM + 1].endMinutes <= 585) === bh && (grid[blkOg]?.[blkDay]?.[regOg[bM + 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkScU) bM++;
      const blkSlots = regOg.slice(bm, bM + 1);
      const blkLen = blkSlots.length;
      if (blkLen < 1 || blkLen > 3) return false;
      const blkCells = blkSlots.map((s) => grid[blkOg]?.[blkDay]?.[s.slotId]);
      if (
        blkCells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PK') ||
        (blkDay === 'SELASA' && blkSlots.some((s) => s.slotId === 'W1')) ||
        (blkOg === 1 && blkDay !== 'JUMAAT' && blkSlots.some((s) => s.slotId === 'W5'))
      ) {
        return false;
      }
      const isBlkPj = blkScU === 'PJ';
      const isBlkPmPai = blkScU === 'PM/PAI' || blkScU === 'PM' || blkScU === 'PAI';
      if (isBlkPj && blkLen > 1) return false;

      const beforePjOg = getPjPkPenaltyForGrade(grid, blkOg);
      const beforeOg1 = getDayLayoutBreakdown(blkOg, blkDay);
      const d3List = isBlkPj || isBlkPmPai ? [blkDay] : DAYS_OF_WEEK;
      let libOps = 0;
      for (const d3 of d3List) {
        if (libOps > 420) break;
        if (blkLen === 1 && d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, blkDay, blkCells[0])) continue;
        const reg3 = getRegSlotsCached(blkOg, d3);
        const beforeOg2 = d3 === blkDay ? null : getDayLayoutBreakdown(blkOg, d3);
        for (let i3 = 0; i3 + blkLen - 1 < reg3.length; i3++) {
          if (++libOps > 420) break;
          const dstSlots = reg3.slice(i3, i3 + blkLen);
          if (dstSlots.some((s, k) => k > 0 && (s.endMinutes <= 585) !== (dstSlots[0].endMinutes <= 585))) continue;
          if (d3 === blkDay && dstSlots.some((s) => blkSlots.some((bs) => bs.slotId === s.slotId))) continue;
          if (d3 === 'SELASA' && dstSlots.some((s) => s.slotId === 'W1')) continue;
          if (isBlkPj && dstSlots.some((s) => s.slotId !== 'W1' && s.slotId !== 'W2')) continue;
          const dstCells = dstSlots.map((s) => grid[blkOg]?.[d3]?.[s.slotId] || null);
          if (
            dstCells.some(
              (c) =>
                c &&
                (c.isLocked ||
                  c.subjectCode === 'PN' ||
                  c.subjectCode === 'PK' ||
                  ((c.subjectCode || '').toUpperCase() === 'PJ' && blkSlots[0].slotId !== 'W1' && blkSlots[0].slotId !== 'W2') ||
                  (d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, d3, c)))
            )
          ) {
            continue;
          }
          if (isBlkPmPai && d3 !== blkDay) continue;
          if (blkLen >= 2) {
            const pD = i3 > 0 && (reg3[i3 - 1].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) ? (grid[blkOg]?.[d3]?.[reg3[i3 - 1].slotId]?.subjectCode || '').trim().toUpperCase() : '';
            const nD = i3 + blkLen < reg3.length && (reg3[i3 + blkLen].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) ? (grid[blkOg]?.[d3]?.[reg3[i3 + blkLen].slotId]?.subjectCode || '').trim().toUpperCase() : '';
            if (pD === blkScU || nD === blkScU) continue;
          }

          blkSlots.forEach((bs, k) => { grid[blkOg][blkDay][bs.slotId] = dstCells[k]; });
          dstSlots.forEach((ds, k) => { grid[blkOg][d3][ds.slotId] = blkCells[k]!; });
          const ogOk =
            isDayLayoutNonWorsening(
              beforeOg2 ? [beforeOg1, beforeOg2] : [beforeOg1],
              beforeOg2 ? [getDayLayoutBreakdown(blkOg, blkDay), getDayLayoutBreakdown(blkOg, d3)] : [getDayLayoutBreakdown(blkOg, blkDay)]
            ) && getPjPkPenaltyForGrade(grid, blkOg) <= beforePjOg;
          if (ogOk) {
            const allC = [
              ...baseAllCoords,
              ...blkSlots.map((s) => ({ grade: blkOg, day: blkDay, slot: s })),
              ...dstSlots.map((s) => ({ grade: blkOg, day: d3, slot: s })),
            ];
            const aAllLoc = sumLocalClashes(allC);
            // Restore completely to measure baseline clashes & safety snap
            blkSlots.forEach((bs, k) => { grid[blkOg][blkDay][bs.slotId] = blkCells[k]!; });
            dstSlots.forEach((ds, k) => { grid[blkOg][d3][ds.slotId] = dstCells[k]; });
            restoreOwnerMove();
            const bAllLoc = sumLocalClashes(allC);
            if (aAllLoc <= bAllLoc) {
              const libAff = Array.from(
                new Set([
                  ...ownerAffTeachers,
                  ...blkCells.flatMap((c) => getCellTeachersFast(c!)),
                  ...dstCells.flatMap((c) => (c ? getCellTeachersFast(c) : [])),
                ])
              );
              const libTouch = Array.from(new Set([...ownerTouchDays, blkDay, d3]));
              const snapLib = captureTeacherSafetySnap(libAff, libTouch);
              applyOwnerMove();
              blkSlots.forEach((bs, k) => { grid[blkOg][blkDay][bs.slotId] = dstCells[k]; });
              dstSlots.forEach((ds, k) => { grid[blkOg][d3][ds.slotId] = blkCells[k]!; });
              if (isStreak6OrOver8Safe(libAff, libTouch, snapLib.over8, snapLib.streak6, snapLib.excess)) {
                fixedCount += ownerDeltaFixed;
                fixedIssue = true;
                return true;
              }
              blkSlots.forEach((bs, k) => { grid[blkOg][blkDay][bs.slotId] = blkCells[k]!; });
              dstSlots.forEach((ds, k) => { grid[blkOg][d3][ds.slotId] = dstCells[k]; });
            } else {
              applyOwnerMove();
            }
          } else {
            blkSlots.forEach((bs, k) => { grid[blkOg][blkDay][bs.slotId] = blkCells[k]!; });
            dstSlots.forEach((ds, k) => { grid[blkOg][d3][ds.slotId] = dstCells[k]; });
          }
        }
      }
      return false;
    };

    // Tier 0: For pre-recess NON_CONTIG split around W2:PJ (`[W1:X, W2:PJ, W3:X]`, `[W1:X, W2:PJ, W3:Y, W4:X]`, or `[W1:X, W2:PJ, W3..W4:Y, W5:X]`), slide PJ to W1 so X becomes contiguous!
    for (const sp of issues) {
      if (fixedIssue || sp.kind !== 'NON_CONTIG' || sp.day === 'SELASA') continue;
      const pre = getRegSlotsCached(sp.grade, sp.day).filter((s) => s.endMinutes <= 585);
      if (pre.length < 3 || !sp.slots.every((s) => s.endMinutes <= 585)) continue;
      const pjCell = grid[sp.grade]?.[sp.day]?.[pre[1].slotId];
      if (!pjCell || (pjCell.subjectCode || '').toUpperCase() !== 'PJ' || pjCell.isLocked) continue;
      const c0 = grid[sp.grade]?.[sp.day]?.[pre[0].slotId] || null;
      const spScU = sp.subjectCode.trim().toUpperCase();
      if (!c0 || (c0.subjectCode || '').trim().toUpperCase() !== spScU) continue;
      const preIndices = sp.slots.map((s) => pre.findIndex((ps) => ps.slotId === s.slotId));
      if (preIndices.some((x) => x < 0)) continue;
      let winEnd = Math.max(...preIndices);
      while (
        winEnd + 1 < pre.length &&
        (grid[sp.grade]?.[sp.day]?.[pre[winEnd + 1].slotId]?.subjectCode || '').trim().toUpperCase() ===
          (grid[sp.grade]?.[sp.day]?.[pre[winEnd].slotId]?.subjectCode || '').trim().toUpperCase()
      ) {
        winEnd++;
      }
      const winPre = pre.slice(0, winEnd + 1);
      const origCells = winPre.map((s) => grid[sp.grade]?.[sp.day]?.[s.slotId] || null);
      if (origCells.some((c, idx) => idx !== 1 && (!c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK'))) continue;
      const spCells = origCells.filter((c, idx) => idx !== 1 && (c!.subjectCode || '').trim().toUpperCase() === spScU) as TimetableCell[];
      const restCells = origCells.filter((c, idx) => idx !== 1 && (c!.subjectCode || '').trim().toUpperCase() !== spScU) as TimetableCell[];
      const arrangements: TimetableCell[][] = [
        [pjCell, ...spCells, ...restCells],
        ...(restCells.length > 0 ? [[pjCell, ...restCells, ...spCells]] : []),
      ];
      const bDay = getDayLayoutBreakdown(sp.grade, sp.day);
      const winCoords = winPre.map((s) => ({ grade: sp.grade, day: sp.day, slot: s }));
      const bLoc = sumLocalClashes(winCoords);
      const aff = Array.from(new Set(origCells.flatMap((c) => getAllCellTeacherCodes(c!, normalizedPemCode))));
      const snap0 = captureTeacherSafetySnap(aff, [sp.day]);
      for (const arr of arrangements) {
        winPre.forEach((s, i) => { grid[sp.grade][sp.day][s.slotId] = arr[i]; });
        const aDay = getDayLayoutBreakdown(sp.grade, sp.day);
        const aLoc = aDay.total < bDay.total ? sumLocalClashes(winCoords) : 9999;
        if (aDay.total < bDay.total && aLoc <= bLoc && isStreak6OrOver8Safe(aff, [sp.day], snap0.over8, snap0.streak6, snap0.excess)) {
          fixedCount += bDay.total - aDay.total;
          fixedIssue = true;
          break;
        }
        if (aDay.total < bDay.total && aLoc > bLoc) {
          const bks0: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
          const seen0 = new Set<string>();
          winPre.forEach((sl, k) => {
            const ts = getCellTeachersFast(arr[k]);
            for (const { og, os } of getOverlappingSlotsCached(sp.grade, sp.day, sl)) {
              const oc = grid[og]?.[sp.day]?.[os.slotId];
              if (!oc || oc.subjectCode === 'PN') continue;
              if (ts.some((t) => getCellTeachersFast(oc).includes(t))) {
                const bk = `${og}_${sp.day}_${os.slotId}`;
                if (!seen0.has(bk)) { seen0.add(bk); bks0.push({ og, day: sp.day, os, oc }); }
              }
            }
          });
          if (
            tryLiberateSingleUnitBlocker1C(
              bks0,
              () => winPre.forEach((s, i) => { grid[sp.grade][sp.day][s.slotId] = origCells[i]; }),
              () => winPre.forEach((s, i) => { grid[sp.grade][sp.day][s.slotId] = arr[i]; }),
              aff,
              [sp.day],
              bDay.total - aDay.total,
              winCoords
            )
          ) {
            break;
          }
        }
        winPre.forEach((s, i) => { grid[sp.grade][sp.day][s.slotId] = origCells[i]; });
      }
    }

    // Tier 0B: Directly compact any same-half-day split with single-unit (1p/2p/3p) cross-grade liberation fallback
    for (const sp of issues) {
      const isSameHalfOnly = sp.preSlots.length === 0 || sp.postSlots.length === 0;
      if (fixedIssue || !isSameHalfOnly || sp.slots.length < 2) continue;
      const cands0B = getHalfDaySplitPackCandidates(sp.grade, sp.day, sp.slots[0], sp.subjectCode);
      if (cands0B.length === 0) continue;
      const beforePj0B = getPjPkPenaltyForGrade(grid, sp.grade);
      const bDay0B = getDayLayoutBreakdown(sp.grade, sp.day);
      for (const cand of cands0B) {
        if (fixedIssue) break;
        const origCells = cand.slots.map((sl) => grid[sp.grade][sp.day][sl.slotId]);
        const coords = cand.slots.map((sl) => ({ grade: sp.grade, day: sp.day, slot: sl }));
        const bLoc = sumLocalClashes(coords);
        const aff = Array.from(new Set(cand.shiftedCells.flatMap((c) => getCellTeachersFast(c))));
        const snap0B = captureTeacherSafetySnap(aff, [sp.day]);
        cand.slots.forEach((sl, k) => {
          grid[sp.grade][sp.day][sl.slotId] = cand.shiftedCells[k];
        });
        const aDay0B = getDayLayoutBreakdown(sp.grade, sp.day);
        const ok0B =
          aDay0B.total < bDay0B.total &&
          aDay0B.crossRecess <= bDay0B.crossRecess &&
          getPjPkPenaltyForGrade(grid, sp.grade) <= beforePj0B;
        const aLoc = ok0B ? sumLocalClashes(coords) : 9999;
        if (ok0B && aLoc <= bLoc && isStreak6OrOver8Safe(aff, [sp.day], snap0B.over8, snap0B.streak6, snap0B.excess)) {
          fixedCount += bDay0B.total - aDay0B.total;
          fixedIssue = true;
          break;
        }
        if (ok0B && aLoc > bLoc) {
          const bks: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
          const seenBk = new Set<string>();
          cand.slots.forEach((sl, k) => {
            const ts = getCellTeachersFast(cand.shiftedCells[k]);
            for (const { og, os } of getOverlappingSlotsCached(sp.grade, sp.day, sl)) {
              const oc = grid[og]?.[sp.day]?.[os.slotId];
              if (!oc || oc.subjectCode === 'PN') continue;
              if (ts.some((t) => getCellTeachersFast(oc).includes(t))) {
                const bk = `${og}_${sp.day}_${os.slotId}`;
                if (!seenBk.has(bk)) {
                  seenBk.add(bk);
                  bks.push({ og, day: sp.day, os, oc });
                }
              }
            }
          });
          if (
            tryLiberateSingleUnitBlocker1C(
              bks,
              () => cand.slots.forEach((sl, k) => { grid[sp.grade][sp.day][sl.slotId] = origCells[k]; }),
              () => cand.slots.forEach((sl, k) => { grid[sp.grade][sp.day][sl.slotId] = cand.shiftedCells[k]; }),
              aff,
              [sp.day],
              bDay0B.total - aDay0B.total,
              coords
            )
          ) {
            break;
          }
        }
        if (!fixedIssue) {
          cand.slots.forEach((sl, k) => {
            grid[sp.grade][sp.day][sl.slotId] = origCells[k];
          });
        }
      }
    }

    // Tier 1: Direct 1-slot swap (with intra-half-day packing fallback) across ALL issues first
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      const beforePj = getPjPkPenaltyForGrade(grid, sp.grade);
      for (const s1 of getMoveCandidates(sp)) {
        if (fixedIssue) break;
        const c1 = grid[sp.grade]?.[sp.day]?.[s1.slotId];
        if (!c1 || c1.isLocked || c1.subjectCode === 'PN') continue;
        const c1Sc = (c1.subjectCode || '').trim().toUpperCase();
        const countSubOnDay = (d: DayOfWeek, scTargetRaw: string): number => {
          const scTarget = scTargetRaw.trim().toUpperCase();
          let cnt = 0;
          for (const rs of getRegSlotsCached(sp.grade, d)) {
            if ((grid[sp.grade]?.[d]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase() === scTarget) cnt++;
          }
          return cnt;
        };
        const targetDays: DayOfWeek[] = [
          ...DAYS_OF_WEEK.filter((d) => d !== sp.day).sort((a, b) => countSubOnDay(a, c1Sc) - countSubOnDay(b, c1Sc)),
          sp.day,
        ];
        for (const d2 of targetDays) {
          if (fixedIssue) break;
          if (d2 !== sp.day && isBreakingTwoPeriodPmPaiFast(sp.grade, sp.day, c1)) continue;
          const beforeD1 = getDayLayoutBreakdown(sp.grade, sp.day);
          const beforeD2 = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
          const beforeDaysViol = beforeD1.total + (beforeD2?.total || 0);
          const touchDays = d2 === sp.day ? [sp.day] : [sp.day, d2];
          for (const s2 of getRegSlotsCached(sp.grade, d2)) {
            if (d2 === sp.day && s2.slotId === s1.slotId) continue;
            if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
            const c2 = grid[sp.grade]?.[d2]?.[s2.slotId] || null;
            if (c2 && (c2.isLocked || c2.subjectCode === 'PN')) continue;
            if (d2 !== sp.day && c2 && isBreakingTwoPeriodPmPaiFast(sp.grade, d2, c2)) continue;

            grid[sp.grade][sp.day][s1.slotId] = c2;
            grid[sp.grade][d2][s2.slotId] = c1;

            const afterD1 = getDayLayoutBreakdown(sp.grade, sp.day);
            const afterD2 = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
            const afterDaysViol = afterD1.total + (afterD2?.total || 0);
            const noNewD2Viol = !beforeD2 || !afterD2 || isDayLayoutNonWorsening([beforeD2], [afterD2]);
            const noNewD1Cap =
              afterD1.dailyCapExcess <= beforeD1.dailyCapExcess &&
              afterD1.distinctExcess <= beforeD1.distinctExcess &&
              (sp.kind === 'CROSS_RECESS' || afterD1.nonContig <= beforeD1.nonContig);
            const noNewCross =
              sp.kind === 'CROSS_RECESS'
                ? (afterD1.crossRecess + (afterD2?.crossRecess || 0)) < (beforeD1.crossRecess + (beforeD2?.crossRecess || 0))
                : (afterD1.crossRecess + (afterD2?.crossRecess || 0)) <= (beforeD1.crossRecess + (beforeD2?.crossRecess || 0));

            if (afterDaysViol < beforeDaysViol && noNewD1Cap && noNewD2Viol && noNewCross && getPjPkPenaltyForGrade(grid, sp.grade) <= beforePj) {
              const coords = [
                { grade: sp.grade, day: sp.day, slot: s1 },
                { grade: sp.grade, day: d2, slot: s2 },
              ];
              const afterLocal = sumLocalClashes(coords);
              grid[sp.grade][sp.day][s1.slotId] = c1;
              grid[sp.grade][d2][s2.slotId] = c2;
              const beforeLocal = sumLocalClashes(coords);
              if (afterLocal <= beforeLocal) {
                const affTs = Array.from(
                  new Set([
                    ...getCellTeachersFast(c1),
                    ...(c2 ? getCellTeachersFast(c2) : []),
                  ])
                );
                const prevSnap = captureTeacherSafetySnap(affTs, touchDays);
                grid[sp.grade][sp.day][s1.slotId] = c2;
                grid[sp.grade][d2][s2.slotId] = c1;
                if (isStreak6OrOver8Safe(affTs, touchDays, prevSnap.over8, prevSnap.streak6, prevSnap.excess)) {
                  fixedCount += beforeDaysViol - afterDaysViol;
                  fixedIssue = true;
                  break;
                }
              }
            } else {
              // If swap only left a half-day split on d2 or d1, compact both left/right alignments cleanly
              const packCands: Array<{ day: DayOfWeek; cand: { slots: SlotTimeInfo[]; shiftedCells: TimetableCell[] } }> = [];
              if (beforeD2 && afterD2 && afterD2.nonContig > beforeD2.nonContig && afterD2.crossRecess <= beforeD2.crossRecess) {
                getHalfDaySplitPackCandidates(sp.grade, d2, s2, c1Sc).forEach((cand) => packCands.push({ day: d2, cand }));
              }
              if (afterD1.nonContig > beforeD1.nonContig && afterD1.crossRecess <= beforeD1.crossRecess) {
                const d1PackSubs = Array.from(new Set([c1Sc, c2 ? (c2.subjectCode || '').trim().toUpperCase() : ''].filter(Boolean)));
                d1PackSubs.forEach((scP) =>
                  getHalfDaySplitPackCandidates(sp.grade, sp.day, s1, scP).forEach((cand) => packCands.push({ day: sp.day, cand }))
                );
              }
              if (packCands.length > 0) {
                for (const { day: packDay, cand: targetPack } of packCands) {
                  const savedPackCells = targetPack.slots.map((sl) => grid[sp.grade][packDay][sl.slotId]);
                  targetPack.slots.forEach((sl, k) => {
                    grid[sp.grade][packDay][sl.slotId] = targetPack.shiftedCells[k];
                  });
                  const aD1p = getDayLayoutBreakdown(sp.grade, sp.day);
                  const aD2p = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
                  const okD2p = !beforeD2 || !aD2p || isDayLayoutNonWorsening([beforeD2], [aD2p]);
                  const okD1p =
                    aD1p.dailyCapExcess <= beforeD1.dailyCapExcess &&
                    aD1p.distinctExcess <= beforeD1.distinctExcess &&
                    (sp.kind === 'CROSS_RECESS' || aD1p.nonContig <= beforeD1.nonContig);
                  const okCrossP =
                    aD1p.crossRecess + (aD2p?.crossRecess || 0) <= beforeD1.crossRecess + (beforeD2?.crossRecess || 0);
                  if (
                    aD1p.total + (aD2p?.total || 0) < beforeDaysViol &&
                    okD1p &&
                    okD2p &&
                    okCrossP &&
                    getPjPkPenaltyForGrade(grid, sp.grade) <= beforePj
                  ) {
                    const checkCoords = [
                      { grade: sp.grade, day: sp.day, slot: s1 },
                      { grade: sp.grade, day: d2, slot: s2 },
                      ...targetPack.slots.map((sl) => ({ grade: sp.grade, day: packDay, slot: sl })),
                    ];
                    const afterPackLoc = sumLocalClashes(checkCoords);
                    const packedSnapshot = targetPack.slots.map((sl) => grid[sp.grade][packDay][sl.slotId]);
                    targetPack.slots.forEach((sl, k) => {
                      grid[sp.grade][packDay][sl.slotId] = savedPackCells[k];
                    });
                    grid[sp.grade][sp.day][s1.slotId] = c1;
                    grid[sp.grade][d2][s2.slotId] = c2;
                    const beforePackLoc = sumLocalClashes(checkCoords);
                    if (afterPackLoc <= beforePackLoc) {
                      const extraAff = Array.from(
                        new Set([
                          ...getCellTeachersFast(c1),
                          ...(c2 ? getCellTeachersFast(c2) : []),
                          ...targetPack.shiftedCells.flatMap((sc) => getCellTeachersFast(sc)),
                        ])
                      );
                      const snapPack = captureTeacherSafetySnap(extraAff, touchDays);
                      grid[sp.grade][sp.day][s1.slotId] = c2;
                      grid[sp.grade][d2][s2.slotId] = c1;
                      targetPack.slots.forEach((sl, k) => {
                        grid[sp.grade][packDay][sl.slotId] = packedSnapshot[k];
                      });
                      if (isStreak6OrOver8Safe(extraAff, touchDays, snapPack.over8, snapPack.streak6, snapPack.excess)) {
                        fixedCount += beforeDaysViol - (aD1p.total + (aD2p?.total || 0));
                        fixedIssue = true;
                        break;
                      }
                    }
                    targetPack.slots.forEach((sl, k) => {
                      grid[sp.grade][packDay][sl.slotId] = savedPackCells[k];
                    });
                    grid[sp.grade][sp.day][s1.slotId] = c2;
                    grid[sp.grade][d2][s2.slotId] = c1;
                  } else {
                    targetPack.slots.forEach((sl, k) => {
                      grid[sp.grade][packDay][sl.slotId] = savedPackCells[k];
                    });
                  }
                }
                if (fixedIssue) break;
              }
            }

            grid[sp.grade][sp.day][s1.slotId] = c1;
            grid[sp.grade][d2][s2.slotId] = c2;
          }
        }
      }
    }

    for (const phase1cStage of ['STRUCTURAL', 'HEAVY'] as const) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      if (phase1cStage === 'HEAVY') {
    // Tier 2: 2-hop cycle across remaining issues (budget is per candidate slot so later endpoints aren't starved)
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      const beforePj = getPjPkPenaltyForGrade(grid, sp.grade);
      const countSubOnDayCycle = (d: DayOfWeek, scTargetRaw: string): number => {
        const scTarget = scTargetRaw.trim().toUpperCase();
        let cnt = 0;
        for (const rs of getRegSlotsCached(sp.grade, d)) {
          if ((grid[sp.grade]?.[d]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase() === scTarget) cnt++;
        }
        return cnt;
      };
      for (const s1 of getMoveCandidates(sp)) {
        if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
        let ops1c = 0;
        const maxCycleOps1c = 2400;
        const c1 = grid[sp.grade]?.[sp.day]?.[s1.slotId];
        if (!c1 || c1.isLocked || c1.subjectCode === 'PN' || c1.subjectCode === 'PJ' || c1.subjectCode === 'PK')
          continue;
        const c1Sc = (c1.subjectCode || '').trim().toUpperCase();
        const c1Cap = getRepairDailyCap(sp.grade, c1Sc);
        const otherSorted = DAYS_OF_WEEK.filter((d) => d !== sp.day).sort(
          (a, b) => countSubOnDayCycle(a, c1Sc) - countSubOnDayCycle(b, c1Sc)
        );
        const sortedD2List: DayOfWeek[] =
          sp.kind === 'CROSS_RECESS' || sp.kind === 'NON_CONTIG'
            ? [sp.day, ...otherSorted]
            : otherSorted;
        for (const d2 of sortedD2List) {
          if (fixedIssue || ops1c > maxCycleOps1c) break;
          if (d2 !== sp.day && countSubOnDayCycle(d2, c1Sc) >= c1Cap) continue;
          const d3Order = [sp.day, ...DAYS_OF_WEEK.filter((d) => d !== sp.day && d !== d2), d2];
          for (const s2 of getRegSlotsCached(sp.grade, d2)) {
            if (fixedIssue || ops1c > maxCycleOps1c) break;
            if (d2 === sp.day && s2.slotId === s1.slotId) continue;
            if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
            const c2 = grid[sp.grade]?.[d2]?.[s2.slotId];
            if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ') continue;
            if (c2.subjectCode === 'PK' && d2 !== sp.day) continue;
            if (d2 !== sp.day && isBreakingTwoPeriodPmPaiFast(sp.grade, d2, c2)) continue;
            if (c2.subjectCode === c1.subjectCode) continue;
            for (const d3 of d3Order) {
              if (fixedIssue || ops1c > maxCycleOps1c) break;
              for (const s3 of getRegSlotsCached(sp.grade, d3)) {
                if (++ops1c > maxCycleOps1c) break;
                if ((d3 === sp.day && s3.slotId === s1.slotId) || (d3 === d2 && s3.slotId === s2.slotId)) continue;
                if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                const c3 = grid[sp.grade]?.[d3]?.[s3.slotId] || null;
                if (c3 && (c3.isLocked || c3.subjectCode === 'PN' || c3.subjectCode === 'PJ')) continue;
                if (c3 && c3.subjectCode === 'PK' && d3 !== sp.day) continue;
                if (d3 !== sp.day && c3 && isBreakingTwoPeriodPmPaiFast(sp.grade, d3, c3)) continue;

                const daySet = Array.from(new Set([sp.day, d2, d3]));
                const beforeByDay = new Map(daySet.map((d) => [d, getDayLayoutBreakdown(sp.grade, d)]));
                const beforeViol = daySet.reduce((acc, d) => acc + (beforeByDay.get(d)?.total || 0), 0);
                const bCrossAll = daySet.reduce((acc, d) => acc + (beforeByDay.get(d)?.crossRecess || 0), 0);

                grid[sp.grade][d2][s2.slotId] = c1;
                grid[sp.grade][d3][s3.slotId] = c2;
                grid[sp.grade][sp.day][s1.slotId] = c3;

                const afterByDay = new Map(daySet.map((d) => [d, getDayLayoutBreakdown(sp.grade, d)]));
                const afterViol = daySet.reduce((acc, d) => acc + (afterByDay.get(d)?.total || 0), 0);
                const beforeD1Cyc = beforeByDay.get(sp.day)!;
                const afterD1Cyc = afterByDay.get(sp.day)!;
                const noNewD1Cap2 =
                  afterD1Cyc.dailyCapExcess <= beforeD1Cyc.dailyCapExcess &&
                  afterD1Cyc.distinctExcess <= beforeD1Cyc.distinctExcess &&
                  (sp.kind === 'CROSS_RECESS' || afterD1Cyc.nonContig <= beforeD1Cyc.nonContig);
                const noOtherDayRegress =
                  afterViol < beforeViol &&
                  noNewD1Cap2 &&
                  daySet.every(
                    (d) => d === sp.day || isDayLayoutNonWorsening([beforeByDay.get(d)!], [afterByDay.get(d)!])
                  );
                const aCrossAll = noOtherDayRegress ? daySet.reduce((acc, d) => acc + (afterByDay.get(d)?.crossRecess || 0), 0) : 9999;

                if (noOtherDayRegress && aCrossAll <= bCrossAll && getPjPkPenaltyForGrade(grid, sp.grade) <= beforePj) {
                  const coords = [
                    { grade: sp.grade, day: sp.day, slot: s1 },
                    { grade: sp.grade, day: d2, slot: s2 },
                    { grade: sp.grade, day: d3, slot: s3 },
                  ];
                  const afterLocal = sumLocalClashes(coords);
                  grid[sp.grade][sp.day][s1.slotId] = c1;
                  grid[sp.grade][d2][s2.slotId] = c2;
                  grid[sp.grade][d3][s3.slotId] = c3;
                  const beforeLocal = sumLocalClashes(coords);
                  if (afterLocal <= beforeLocal) {
                    const affTs = Array.from(
                      new Set([
                        ...getCellTeachersFast(c1),
                        ...getCellTeachersFast(c2),
                        ...(c3 ? getCellTeachersFast(c3) : []),
                      ])
                    );
                    const prevSnap = captureTeacherSafetySnap(affTs, daySet);
                    grid[sp.grade][d2][s2.slotId] = c1;
                    grid[sp.grade][d3][s3.slotId] = c2;
                    grid[sp.grade][sp.day][s1.slotId] = c3;
                    if (isStreak6OrOver8Safe(affTs, daySet, prevSnap.over8, prevSnap.streak6, prevSnap.excess)) {
                      fixedCount += beforeViol - afterViol;
                      fixedIssue = true;
                      break;
                    }
                  }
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

    // Tier 3: Cross-Grade 1-Blocker Liberation across remaining issues
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      const beforePj = getPjPkPenaltyForGrade(grid, sp.grade);
      for (const s1 of getMoveCandidates(sp)) {
        if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
        let libOps1c = 0;
        const c1 = grid[sp.grade]?.[sp.day]?.[s1.slotId];
        if (!c1 || c1.isLocked || c1.subjectCode === 'PN' || c1.subjectCode === 'PJ' || c1.subjectCode === 'PK')
          continue;
        const beforeD1 = getDayLayoutBreakdown(sp.grade, sp.day);
        for (const d2 of DAYS_OF_WEEK) {
          if (fixedIssue || libOps1c > 1200) break;
          const beforeD2 = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
          const beforeDaysViol = beforeD1.total + (beforeD2?.total || 0);
          for (const s2 of getRegSlotsCached(sp.grade, d2)) {
            if (fixedIssue || libOps1c > 1200) break;
            if (d2 === sp.day && s2.slotId === s1.slotId) continue;
            if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
            const c2 = grid[sp.grade]?.[d2]?.[s2.slotId] || null;
            if (c2 && (c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ')) continue;
            if (c2 && c2.subjectCode === 'PK' && d2 !== sp.day) continue;
            if (d2 !== sp.day && c2 && isBreakingTwoPeriodPmPaiFast(sp.grade, d2, c2)) continue;

            grid[sp.grade][sp.day][s1.slotId] = c2;
            grid[sp.grade][d2][s2.slotId] = c1;

            let afterD1 = getDayLayoutBreakdown(sp.grade, sp.day);
            let afterD2 = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
            const c1ScT3 = (c1.subjectCode || '').trim().toUpperCase();
            const packTier3List: Array<{ day: DayOfWeek; slots: SlotTimeInfo[]; orig: Array<TimetableCell | null> }> = [];
            const applyFirstValidPack = (packDay: DayOfWeek, anchorSlot: SlotTimeInfo, subCandidates: string[]) => {
              for (const scP of subCandidates) {
                for (const cand of getHalfDaySplitPackCandidates(sp.grade, packDay, anchorSlot, scP)) {
                  const orig = cand.slots.map((sl) => grid[sp.grade][packDay][sl.slotId]);
                  cand.slots.forEach((sl, k) => { grid[sp.grade][packDay][sl.slotId] = cand.shiftedCells[k]; });
                  packTier3List.push({ day: packDay, slots: cand.slots, orig });
                  return true;
                }
              }
              return false;
            };
            if (afterD2 && afterD2.nonContig > (beforeD2?.nonContig || 0) && afterD2.crossRecess <= (beforeD2?.crossRecess || 0)) {
              if (applyFirstValidPack(d2, s2, [c1ScT3])) afterD2 = getDayLayoutBreakdown(sp.grade, d2);
            }
            if (afterD1.nonContig > beforeD1.nonContig && afterD1.crossRecess <= beforeD1.crossRecess) {
              const d1Subs = Array.from(new Set([c1ScT3, c2 ? (c2.subjectCode || '').trim().toUpperCase() : ''].filter(Boolean)));
              if (applyFirstValidPack(sp.day, s1, d1Subs)) afterD1 = getDayLayoutBreakdown(sp.grade, sp.day);
            }
            const revertTier3Packs = () => {
              for (let p = packTier3List.length - 1; p >= 0; p--) {
                const pk = packTier3List[p];
                pk.slots.forEach((sl, k) => { grid[sp.grade][pk.day][sl.slotId] = pk.orig[k]; });
              }
            };
            const afterDaysViol = afterD1.total + (afterD2?.total || 0);
            const pjAfter = getPjPkPenaltyForGrade(grid, sp.grade);
            const noNewD2Viol = !beforeD2 || !afterD2 || isDayLayoutNonWorsening([beforeD2], [afterD2]);
            const noNewD1Cap3 =
              afterD1.dailyCapExcess <= beforeD1.dailyCapExcess &&
              afterD1.distinctExcess <= beforeD1.distinctExcess &&
              (sp.kind === 'CROSS_RECESS' || afterD1.nonContig <= beforeD1.nonContig);
            const noNewCross =
              afterD1.crossRecess + (afterD2?.crossRecess || 0) <= beforeD1.crossRecess + (beforeD2?.crossRecess || 0);
            if (afterDaysViol >= beforeDaysViol || !noNewD1Cap3 || !noNewD2Viol || !noNewCross || pjAfter > beforePj) {
              revertTier3Packs();
              grid[sp.grade][sp.day][s1.slotId] = c1;
              grid[sp.grade][d2][s2.slotId] = c2;
              continue;
            }

            const findSingleBlocker = (): {
              og: number;
              day: DayOfWeek;
              os: SlotTimeInfo;
              oc: TimetableCell;
            } | null => {
              const blockers: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
              const seenBk = new Set<string>();
              const checkAt = (day: DayOfWeek, slot: SlotTimeInfo, cell: TimetableCell | null) => {
                if (!cell || cell.subjectCode === 'PN') return;
                const ts = getCellTeachersFast(cell);
                if (ts.length === 0) return;
                for (const { og, os } of getOverlappingSlotsCached(sp.grade, day, slot)) {
                  const oc = grid[og]?.[day]?.[os.slotId];
                  if (!oc || oc.subjectCode === 'PN') continue;
                  const oTs = getCellTeachersFast(oc);
                  if (ts.some((t) => oTs.includes(t))) {
                    const bk = `${og}_${day}_${os.slotId}`;
                    if (!seenBk.has(bk)) {
                      seenBk.add(bk);
                      blockers.push({ og, day, os, oc });
                    }
                  }
                }
              };
              if (packTier3List.length > 0) {
                packTier3List.forEach((pk) => pk.slots.forEach((sl) => checkAt(pk.day, sl, grid[sp.grade][pk.day][sl.slotId])));
              } else {
                checkAt(d2, s2, c1);
              }
              checkAt(sp.day, s1, c2);
              return blockers.length === 1 ? blockers[0] : null;
            };

            const tier3BaseCoords = [
              { grade: sp.grade, day: sp.day, slot: s1 },
              { grade: sp.grade, day: d2, slot: s2 },
              ...packTier3List.flatMap((pk) => pk.slots.map((sl) => ({ grade: sp.grade, day: pk.day, slot: sl }))),
            ];
            const afterRawLocal = sumLocalClashes(tier3BaseCoords);
            const blk = afterRawLocal > 0 ? findSingleBlocker() : null;
            const packFinalSnapshots = packTier3List.map((pk) => pk.slots.map((sl) => grid[sp.grade][pk.day][sl.slotId]));
            revertTier3Packs();
            grid[sp.grade][sp.day][s1.slotId] = c1;
            grid[sp.grade][d2][s2.slotId] = c2;
            const beforeBaseLocal = sumLocalClashes(tier3BaseCoords);

            if (afterRawLocal <= beforeBaseLocal) {
              const affRaw = Array.from(
                new Set([
                  ...getCellTeachersFast(c1),
                  ...(c2 ? getCellTeachersFast(c2) : []),
                  ...packTier3List.flatMap((pk) => pk.orig.flatMap((oc) => (oc ? getCellTeachersFast(oc) : []))),
                ])
              );
              const touchRaw = d2 === sp.day ? [sp.day] : [sp.day, d2];
              const rawSnap = captureTeacherSafetySnap(affRaw, touchRaw);
              grid[sp.grade][sp.day][s1.slotId] = c2;
              grid[sp.grade][d2][s2.slotId] = c1;
              packTier3List.forEach((pk, pIdx) => pk.slots.forEach((sl, k) => { grid[sp.grade][pk.day][sl.slotId] = packFinalSnapshots[pIdx][k]; }));
              if (isStreak6OrOver8Safe(affRaw, touchRaw, rawSnap.over8, rawSnap.streak6, rawSnap.excess)) {
                fixedCount += beforeDaysViol - afterDaysViol;
                fixedIssue = true;
                break;
              }
              revertTier3Packs();
              grid[sp.grade][sp.day][s1.slotId] = c1;
              grid[sp.grade][d2][s2.slotId] = c2;
              continue;
            }

            if (
              blk &&
              !blk.oc.isLocked &&
              blk.oc.subjectCode !== 'PN' &&
              blk.oc.subjectCode !== 'PJ' &&
              blk.oc.subjectCode !== 'PK' &&
              !(blk.day === 'SELASA' && blk.os.slotId === 'W1') &&
              !(blk.og === 1 && blk.day !== 'JUMAAT' && blk.os.slotId === 'W5') &&
              !isBreakingTwoPeriodPmPaiFast(blk.og, blk.day, blk.oc)
            ) {
              const beforePjOg = getPjPkPenaltyForGrade(grid, blk.og);
              const beforeOg1 = getDayLayoutBreakdown(blk.og, blk.day);
              for (const d3 of DAYS_OF_WEEK) {
                if (fixedIssue || libOps1c > 1200) break;
                const beforeOg2 = d3 === blk.day ? null : getDayLayoutBreakdown(blk.og, d3);
                for (const s3 of getRegSlotsCached(blk.og, d3)) {
                  if (++libOps1c > 1200) break;
                  if (d3 === blk.day && s3.slotId === blk.os.slotId) continue;
                  if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                  const c3 = grid[blk.og]?.[d3]?.[s3.slotId] || null;
                  if (
                    c3 &&
                    (c3.isLocked ||
                      c3.subjectCode === 'PN' ||
                      c3.subjectCode === 'PJ' ||
                      c3.subjectCode === 'PK' ||
                      isBreakingTwoPeriodPmPaiFast(blk.og, d3, c3))
                  ) {
                    continue;
                  }

                  grid[sp.grade][sp.day][s1.slotId] = c2;
                  grid[sp.grade][d2][s2.slotId] = c1;
                  packTier3List.forEach((pk, pIdx) => pk.slots.forEach((sl, k) => { grid[sp.grade][pk.day][sl.slotId] = packFinalSnapshots[pIdx][k]; }));
                  grid[blk.og][blk.day][blk.os.slotId] = c3;
                  grid[blk.og][d3][s3.slotId] = blk.oc;

                  const afterOg1 = getDayLayoutBreakdown(blk.og, blk.day);
                  const afterOg2 = d3 === blk.day ? null : getDayLayoutBreakdown(blk.og, d3);
                  const ogNonWorsen = isDayLayoutNonWorsening(
                    beforeOg2 ? [beforeOg1, beforeOg2] : [beforeOg1],
                    afterOg2 ? [afterOg1, afterOg2] : [afterOg1]
                  );

                  if (ogNonWorsen && getPjPkPenaltyForGrade(grid, blk.og) <= beforePjOg) {
                    const coords = [
                      ...tier3BaseCoords,
                      { grade: blk.og, day: blk.day, slot: blk.os },
                      { grade: blk.og, day: d3, slot: s3 },
                    ];
                    const afterTotalLocal = sumLocalClashes(coords);
                    revertTier3Packs();
                    grid[sp.grade][sp.day][s1.slotId] = c1;
                    grid[sp.grade][d2][s2.slotId] = c2;
                    grid[blk.og][blk.day][blk.os.slotId] = blk.oc;
                    grid[blk.og][d3][s3.slotId] = c3;
                    const baseTotalLocal = sumLocalClashes(coords);

                    if (afterTotalLocal <= baseTotalLocal) {
                      const libAff = Array.from(
                        new Set([
                          ...getCellTeachersFast(c1),
                          ...(c2 ? getCellTeachersFast(c2) : []),
                          ...packTier3List.flatMap((pk) => pk.orig.flatMap((oc) => (oc ? getCellTeachersFast(oc) : []))),
                          ...getCellTeachersFast(blk.oc),
                          ...(c3 ? getCellTeachersFast(c3) : []),
                        ])
                      );
                      const libTouch = Array.from(new Set([sp.day, d2, blk.day, d3]));
                      const libSnap = captureTeacherSafetySnap(libAff, libTouch);
                      grid[sp.grade][sp.day][s1.slotId] = c2;
                      grid[sp.grade][d2][s2.slotId] = c1;
                      packTier3List.forEach((pk, pIdx) => pk.slots.forEach((sl, k) => { grid[sp.grade][pk.day][sl.slotId] = packFinalSnapshots[pIdx][k]; }));
                      grid[blk.og][blk.day][blk.os.slotId] = c3;
                      grid[blk.og][d3][s3.slotId] = blk.oc;
                      if (isStreak6OrOver8Safe(libAff, libTouch, libSnap.over8, libSnap.streak6, libSnap.excess)) {
                        fixedCount += beforeDaysViol - afterDaysViol;
                        fixedIssue = true;
                        break;
                      }
                    }
                  }

                  revertTier3Packs();
                  grid[sp.grade][sp.day][s1.slotId] = c1;
                  grid[sp.grade][d2][s2.slotId] = c2;
                  grid[blk.og][blk.day][blk.os.slotId] = blk.oc;
                  grid[blk.og][d3][s3.slotId] = c3;
                }
              }
            }
          }
        }
      }
    }

    // Tier 4: 2-slot intra-grade pair swap fallback (handles DISTINCT_CAP 1+1 <-> 2p block AND same-day pre<->post CROSS_RECESS)
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      const reg1 = getRegSlotsCached(sp.grade, sp.day);
      const slotIdx1 = new Map<string, number>(reg1.map((s, idx) => [s.slotId, idx]));
      const candPairs1: Array<[SlotTimeInfo, SlotTimeInfo]> = [];
      const seenPairKey = new Set<string>();
      const pushPair = (a: SlotTimeInfo, b: SlotTimeInfo) => {
        const k = `${a.slotId}_${b.slotId}`;
        if (!seenPairKey.has(k)) {
          seenPairKey.add(k);
          candPairs1.push([a, b]);
        }
      };
      for (const s1 of getMoveCandidates(sp)) {
        const idx = slotIdx1.get(s1.slotId);
        if (idx === undefined) continue;
        if (idx + 1 < reg1.length && (reg1[idx + 1].endMinutes <= 585) === (s1.endMinutes <= 585)) {
          pushPair(s1, reg1[idx + 1]);
        }
        if (idx - 1 >= 0 && (reg1[idx - 1].endMinutes <= 585) === (s1.endMinutes <= 585)) {
          pushPair(reg1[idx - 1], s1);
        }
      }
      // For DISTINCT_CAP, also pair ANY two single-period movable slots on sp.day (even non-adjacent) to trade for a 2p block on d2!
      if (sp.kind === 'DISTINCT_CAP') {
        const singles1 = getMoveCandidates(sp).filter((s) => {
          const c = grid[sp.grade]?.[sp.day]?.[s.slotId];
          return c && !c.isLocked && c.subjectCode !== 'PN' && c.subjectCode !== 'PJ' && c.subjectCode !== 'PK';
        });
        for (let a = 0; a < singles1.length; a++) {
          for (let b = a + 1; b < singles1.length; b++) {
            pushPair(singles1[a], singles1[b]);
          }
        }
      }
      let pairOps = 0;
      for (const [sa, sb] of candPairs1) {
        if (fixedIssue || pairOps > 1400 || Date.now() - phase1CStart > budgetMs) break;
        const ca = grid[sp.grade]?.[sp.day]?.[sa.slotId];
        const cb = grid[sp.grade]?.[sp.day]?.[sb.slotId];
        if (!ca || !cb || ca.isLocked || cb.isLocked || ca.subjectCode === 'PN' || cb.subjectCode === 'PN') continue;
        if (ca.subjectCode === 'PJ' || cb.subjectCode === 'PJ' || ca.subjectCode === 'PK' || cb.subjectCode === 'PK') continue;
        if (
          (isBreakingTwoPeriodPmPaiFast(sp.grade, sp.day, ca) && ca.subjectCode !== cb.subjectCode) ||
          (isBreakingTwoPeriodPmPaiFast(sp.grade, sp.day, cb) && ca.subjectCode !== cb.subjectCode)
        )
          continue;
        const beforeD1 = getDayLayoutBreakdown(sp.grade, sp.day);
        const dayOrderT4 =
          sp.kind === 'CROSS_RECESS' || sp.kind === 'NON_CONTIG' ? [sp.day, ...DAYS_OF_WEEK.filter((d) => d !== sp.day)] : DAYS_OF_WEEK;
        for (const d2 of dayOrderT4) {
          if (fixedIssue || pairOps > 1400) break;
          if (d2 === sp.day && sp.kind !== 'CROSS_RECESS' && sp.kind !== 'NON_CONTIG') continue;
          const reg2 = getRegSlotsCached(sp.grade, d2);
          const beforeD2 = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
          for (let j = 0; j + 1 < reg2.length; j++) {
            if (++pairOps > 1400) break;
            const s2a = reg2[j];
            const s2b = reg2[j + 1];
            if ((s2a.endMinutes <= 585) !== (s2b.endMinutes <= 585)) continue;
            if (d2 === sp.day && (s2a.slotId === sa.slotId || s2a.slotId === sb.slotId || s2b.slotId === sa.slotId || s2b.slotId === sb.slotId)) {
              continue;
            }
            if (d2 === 'SELASA' && (s2a.slotId === 'W1' || s2b.slotId === 'W1')) continue;
            const c2a = grid[sp.grade]?.[d2]?.[s2a.slotId];
            const c2b = grid[sp.grade]?.[d2]?.[s2b.slotId];
            if (!c2a || !c2b || c2a.isLocked || c2b.isLocked || c2a.subjectCode === 'PN' || c2b.subjectCode === 'PN') continue;
            if (c2a.subjectCode === 'PJ' || c2b.subjectCode === 'PJ' || c2a.subjectCode === 'PK' || c2b.subjectCode === 'PK') continue;
            if (d2 !== sp.day && isBreakingTwoPeriodPmPaiFast(sp.grade, d2, c2a) && c2a.subjectCode !== c2b.subjectCode) continue;
            // Ensure swapping a 2p uniform block from d2 stays contiguous if sa/sb are non-adjacent
            const pairAdjacent1 = Math.abs((slotIdx1.get(sa.slotId) ?? 0) - (slotIdx1.get(sb.slotId) ?? 0)) === 1 && (sa.endMinutes <= 585) === (sb.endMinutes <= 585);
            if (!pairAdjacent1 && c2a.subjectCode === c2b.subjectCode) continue;

            grid[sp.grade][sp.day][sa.slotId] = c2a;
            grid[sp.grade][sp.day][sb.slotId] = c2b;
            grid[sp.grade][d2][s2a.slotId] = ca;
            grid[sp.grade][d2][s2b.slotId] = cb;

            const afterD1 = getDayLayoutBreakdown(sp.grade, sp.day);
            const afterD2 = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
            const noNewD2 = !beforeD2 || !afterD2 || isDayLayoutNonWorsening([beforeD2], [afterD2]);
            const noNewD1Cap4 =
              afterD1.dailyCapExcess <= beforeD1.dailyCapExcess &&
              afterD1.distinctExcess <= beforeD1.distinctExcess &&
              (sp.kind === 'CROSS_RECESS' || afterD1.nonContig <= beforeD1.nonContig);
            const noNewCross =
              afterD1.crossRecess + (afterD2?.crossRecess || 0) <= beforeD1.crossRecess + (beforeD2?.crossRecess || 0);
            const afterTot = afterD1.total + (afterD2?.total || 0);
            const beforeTot = beforeD1.total + (beforeD2?.total || 0);

            if (afterTot < beforeTot && noNewD1Cap4 && noNewD2 && noNewCross) {
              const coords = [
                { grade: sp.grade, day: sp.day, slot: sa },
                { grade: sp.grade, day: sp.day, slot: sb },
                { grade: sp.grade, day: d2, slot: s2a },
                { grade: sp.grade, day: d2, slot: s2b },
              ];
              const afterLocal = sumLocalClashes(coords);
              grid[sp.grade][sp.day][sa.slotId] = ca;
              grid[sp.grade][sp.day][sb.slotId] = cb;
              grid[sp.grade][d2][s2a.slotId] = c2a;
              grid[sp.grade][d2][s2b.slotId] = c2b;
              const beforeLocal = sumLocalClashes(coords);
              if (afterLocal <= beforeLocal) {
                const affTs = Array.from(
                  new Set([
                    ...getCellTeachersFast(ca),
                    ...getCellTeachersFast(cb),
                    ...getCellTeachersFast(c2a),
                    ...getCellTeachersFast(c2b),
                  ])
                );
                const touchT4 = d2 === sp.day ? [sp.day] : [sp.day, d2];
                const snapT4 = captureTeacherSafetySnap(affTs, touchT4);
                grid[sp.grade][sp.day][sa.slotId] = c2a;
                grid[sp.grade][sp.day][sb.slotId] = c2b;
                grid[sp.grade][d2][s2a.slotId] = ca;
                grid[sp.grade][d2][s2b.slotId] = cb;
                if (isStreak6OrOver8Safe(affTs, touchT4, snapT4.over8, snapT4.streak6, snapT4.excess)) {
                  fixedCount += beforeTot - afterTot;
                  fixedIssue = true;
                  break;
                }
              }
            }
            grid[sp.grade][sp.day][sa.slotId] = ca;
            grid[sp.grade][sp.day][sb.slotId] = cb;
            grid[sp.grade][d2][s2a.slotId] = c2a;
            grid[sp.grade][d2][s2b.slotId] = c2b;
          }
        }
      }
    }
    // Tier 4B: 2-slot intra-grade pair swap WITH single-unit (1p/2p/3p) Cross-Grade Liberation
    // Resolves stubborn DAILY_CAP, DISTINCT_CAP, and CROSS_RECESS (e.g. T.1 SELASA W3-4:BC(2) <-> W9-10:BM(2) freeing T.2 PM/PAI(2))
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      if (sp.kind !== 'DAILY_CAP' && sp.kind !== 'CROSS_RECESS' && sp.kind !== 'DISTINCT_CAP' && sp.kind !== 'NON_CONTIG') continue;
      const reg1 = getRegSlotsCached(sp.grade, sp.day);
      const slotIdx1 = new Map<string, number>(reg1.map((s, idx) => [s.slotId, idx]));
      const candPairs1: Array<[SlotTimeInfo, SlotTimeInfo]> = [];
      const seenPairKey = new Set<string>();
      for (const s1 of getMoveCandidates(sp)) {
        const idx = slotIdx1.get(s1.slotId);
        if (idx === undefined) continue;
        if (idx + 1 < reg1.length && (reg1[idx + 1].endMinutes <= 585) === (s1.endMinutes <= 585)) {
          const k = `${s1.slotId}_${reg1[idx + 1].slotId}`;
          if (!seenPairKey.has(k)) { seenPairKey.add(k); candPairs1.push([s1, reg1[idx + 1]]); }
        }
        if (idx - 1 >= 0 && (reg1[idx - 1].endMinutes <= 585) === (s1.endMinutes <= 585)) {
          const k = `${reg1[idx - 1].slotId}_${s1.slotId}`;
          if (!seenPairKey.has(k)) { seenPairKey.add(k); candPairs1.push([reg1[idx - 1], s1]); }
        }
      }
      let pairLibOps = 0;
      for (const [sa, sb] of candPairs1) {
        if (fixedIssue || pairLibOps > 1200 || Date.now() - phase1CStart > budgetMs) break;
        const ca = grid[sp.grade]?.[sp.day]?.[sa.slotId];
        const cb = grid[sp.grade]?.[sp.day]?.[sb.slotId];
        if (!ca || !cb || ca.isLocked || cb.isLocked || ca.subjectCode === 'PN' || cb.subjectCode === 'PN') continue;
        if (ca.subjectCode === 'PJ' || cb.subjectCode === 'PJ' || ca.subjectCode === 'PK' || cb.subjectCode === 'PK') continue;
        if (
          (isBreakingTwoPeriodPmPaiFast(sp.grade, sp.day, ca) && ca.subjectCode !== cb.subjectCode) ||
          (isBreakingTwoPeriodPmPaiFast(sp.grade, sp.day, cb) && ca.subjectCode !== cb.subjectCode)
        ) continue;
        const beforePj4b = getPjPkPenaltyForGrade(grid, sp.grade);
        const beforeD1 = getDayLayoutBreakdown(sp.grade, sp.day);
        const dayOrd4B = sp.kind === 'CROSS_RECESS' || sp.kind === 'NON_CONTIG' ? [sp.day, ...DAYS_OF_WEEK.filter((d) => d !== sp.day)] : DAYS_OF_WEEK.filter((d) => d !== sp.day);
        for (const d2 of dayOrd4B) {
          if (fixedIssue || pairLibOps > 1200) break;
          const reg2 = getRegSlotsCached(sp.grade, d2);
          const beforeD2 = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
          for (let j = 0; j + 1 < reg2.length; j++) {
            if (++pairLibOps > 1200) break;
            const s2a = reg2[j];
            const s2b = reg2[j + 1];
            if ((s2a.endMinutes <= 585) !== (s2b.endMinutes <= 585)) continue;
            if (d2 === sp.day && (s2a.endMinutes <= 585) === (sa.endMinutes <= 585) && sp.kind === 'CROSS_RECESS') continue;
            if (d2 === sp.day && (s2a.slotId === sa.slotId || s2a.slotId === sb.slotId || s2b.slotId === sa.slotId || s2b.slotId === sb.slotId)) continue;
            if (d2 === 'SELASA' && (s2a.slotId === 'W1' || s2b.slotId === 'W1')) continue;
            const c2a = grid[sp.grade]?.[d2]?.[s2a.slotId];
            const c2b = grid[sp.grade]?.[d2]?.[s2b.slotId];
            if (!c2a || !c2b || c2a.isLocked || c2b.isLocked || c2a.subjectCode === 'PN' || c2b.subjectCode === 'PN') continue;
            if (c2a.subjectCode === 'PJ' || c2b.subjectCode === 'PJ' || c2a.subjectCode === 'PK' || c2b.subjectCode === 'PK') continue;
            if (d2 !== sp.day && isBreakingTwoPeriodPmPaiFast(sp.grade, d2, c2a) && c2a.subjectCode !== c2b.subjectCode) continue;

            grid[sp.grade][sp.day][sa.slotId] = c2a;
            grid[sp.grade][sp.day][sb.slotId] = c2b;
            grid[sp.grade][d2][s2a.slotId] = ca;
            grid[sp.grade][d2][s2b.slotId] = cb;

            const afterD1 = getDayLayoutBreakdown(sp.grade, sp.day);
            const afterD2 = d2 === sp.day ? null : getDayLayoutBreakdown(sp.grade, d2);
            const noNewD2 = !beforeD2 || !afterD2 || isDayLayoutNonWorsening([beforeD2], [afterD2]);
            const noNewD1Cap4b =
              afterD1.dailyCapExcess <= beforeD1.dailyCapExcess &&
              afterD1.distinctExcess <= beforeD1.distinctExcess &&
              (sp.kind === 'CROSS_RECESS' || afterD1.nonContig <= beforeD1.nonContig);
            const noNewCross = afterD1.crossRecess + (afterD2?.crossRecess || 0) <= beforeD1.crossRecess + (beforeD2?.crossRecess || 0);
            const afterTot = afterD1.total + (afterD2?.total || 0);
            const beforeTot = beforeD1.total + (beforeD2?.total || 0);
            const pjOk4b = getPjPkPenaltyForGrade(grid, sp.grade) <= beforePj4b;

            if (afterTot >= beforeTot || !noNewD1Cap4b || !noNewD2 || !noNewCross || !pjOk4b) {
              grid[sp.grade][sp.day][sa.slotId] = ca;
              grid[sp.grade][sp.day][sb.slotId] = cb;
              grid[sp.grade][d2][s2a.slotId] = c2a;
              grid[sp.grade][d2][s2b.slotId] = c2b;
              continue;
            }

            const blockers4b: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
            const seen4b = new Set<string>();
            const scan4b = (day: DayOfWeek, slot: SlotTimeInfo, cell: TimetableCell) => {
              const ts = getCellTeachersFast(cell);
              for (const { og, os } of getOverlappingSlotsCached(sp.grade, day, slot)) {
                const oc = grid[og]?.[day]?.[os.slotId];
                if (!oc || oc.subjectCode === 'PN') continue;
                if (ts.some((t) => getCellTeachersFast(oc).includes(t))) {
                  const bk = `${og}_${day}_${os.slotId}`;
                  if (!seen4b.has(bk)) {
                    seen4b.add(bk);
                    blockers4b.push({ og, day, os, oc });
                  }
                }
              }
            };
            scan4b(sp.day, sa, c2a);
            scan4b(sp.day, sb, c2b);
            scan4b(d2, s2a, ca);
            scan4b(d2, s2b, cb);

            const coordsBase4b = [
              { grade: sp.grade, day: sp.day, slot: sa },
              { grade: sp.grade, day: sp.day, slot: sb },
              { grade: sp.grade, day: d2, slot: s2a },
              { grade: sp.grade, day: d2, slot: s2b },
            ];
            if (blockers4b.length > 0) {
              const affTs4b = Array.from(new Set([ca, cb, c2a, c2b].flatMap((x) => getCellTeachersFast(x))));
              const touch4b = d2 === sp.day ? [sp.day] : [sp.day, d2];
              if (
                tryLiberateSingleUnitBlocker1C(
                  blockers4b,
                  () => {
                    grid[sp.grade][sp.day][sa.slotId] = ca;
                    grid[sp.grade][sp.day][sb.slotId] = cb;
                    grid[sp.grade][d2][s2a.slotId] = c2a;
                    grid[sp.grade][d2][s2b.slotId] = c2b;
                  },
                  () => {
                    grid[sp.grade][sp.day][sa.slotId] = c2a;
                    grid[sp.grade][sp.day][sb.slotId] = c2b;
                    grid[sp.grade][d2][s2a.slotId] = ca;
                    grid[sp.grade][d2][s2b.slotId] = cb;
                  },
                  affTs4b,
                  touch4b,
                  beforeTot - afterTot,
                  coordsBase4b
                )
              ) {
                break;
              }
            }

            if (fixedIssue) break;
            grid[sp.grade][sp.day][sa.slotId] = ca;
            grid[sp.grade][sp.day][sb.slotId] = cb;
            grid[sp.grade][d2][s2a.slotId] = c2a;
            grid[sp.grade][d2][s2b.slotId] = c2b;
          }
        }
      }
    }
      } else {
    // Tier 4C: Half-Day-Aware Same-Day Repack, 1-for-1 & 2-for-2 Block-Merging Trade
    // Handles CROSS_RECESS (incl. PM/PAI & parity-locked 3+5), NON_CONTIG, DISTINCT_CAP & DAILY_CAP
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      if (
        sp.kind !== 'DISTINCT_CAP' &&
        sp.kind !== 'DAILY_CAP' &&
        sp.kind !== 'CROSS_RECESS' &&
        sp.kind !== 'NON_CONTIG'
      )
        continue;
      const g = sp.grade;
      const d1 = sp.day;
      const beforePj4C = getPjPkPenaltyForGrade(grid, g);
      const beforeD14C = getDayLayoutBreakdown(g, d1);
      const distinctLimitG = g <= 3 ? 5 : 6;

      interface Block1C {
        subjSc: string;
        cells: TimetableCell[];
        teachers: string[];
      }
      interface HalfSegInfo1C {
        slots: SlotTimeInfo[];
        origCells: Array<TimetableCell | null>;
        fixedMask: boolean[];
        segs: Array<{ start: number; len: number }>;
        blocks: Block1C[];
        cap: number;
      }
      const extractHalf1C = (day: DayOfWeek, halfSlots: SlotTimeInfo[]): HalfSegInfo1C | null => {
        const origCells = halfSlots.map((s) => grid[g]?.[day]?.[s.slotId] || null);
        if (origCells.some((c) => !c)) return null;
        const fixedMask = halfSlots.map((s, idx) => {
          const c = origCells[idx]!;
          const scU = (c.subjectCode || '').trim().toUpperCase();
          if (c.isLocked || scU === 'PN' || scU === 'PJ') return true;
          if (day === 'SELASA' && s.slotId === 'W1') return true;
          if (g === 1 && day !== 'JUMAAT' && s.slotId === 'W5') return true;
          return false;
        });
        const segs: Array<{ start: number; len: number }> = [];
        const blocks: Block1C[] = [];
        let cap = 0;
        let i = 0;
        while (i < halfSlots.length) {
          if (fixedMask[i]) {
            i++;
            continue;
          }
          const segStart = i;
          while (i < halfSlots.length && !fixedMask[i]) i++;
          const segLen = i - segStart;
          segs.push({ start: segStart, len: segLen });
          cap += segLen;
          let j = segStart;
          while (j < i) {
            const c0 = origCells[j]!;
            const sc0 = (c0.subjectCode || '').trim().toUpperCase();
            const run: TimetableCell[] = [c0];
            j++;
            while (j < i && (origCells[j]!.subjectCode || '').trim().toUpperCase() === sc0) {
              run.push(origCells[j]!);
              j++;
            }
            blocks.push({
              subjSc: sc0,
              cells: run,
              teachers: Array.from(new Set(run.flatMap((c) => getCellTeachersFast(c)))),
            });
          }
        }
        return { slots: halfSlots, origCells, fixedMask, segs, blocks, cap };
      };
      const hasCrossConflictAt1C = (ts: string[], day: DayOfWeek, slot: SlotTimeInfo): boolean => {
        if (ts.length === 0) return false;
        for (const { og, os } of getOverlappingSlotsCached(g, day, slot)) {
          const oc = grid[og]?.[day]?.[os.slotId];
          if (!oc || oc.subjectCode === 'PN') continue;
          const oTs = getCellTeachersFast(oc);
          if (ts.some((t) => oTs.includes(t))) return true;
        }
        return false;
      };
      const packHalfBlocks1C = (
        day: DayOfWeek,
        info: HalfSegInfo1C,
        blocks: Block1C[],
        limit: number
      ): Array<Array<TimetableCell | null>> => {
        const out: Array<Array<TimetableCell | null>> = [];
        const arr = [...info.origCells];
        const used = new Array(blocks.length).fill(false);
        const dfsSeg = (segIdx: number, offsetInSeg: number) => {
          if (out.length >= limit) return;
          if (segIdx >= info.segs.length) {
            out.push([...arr]);
            return;
          }
          const seg = info.segs[segIdx];
          if (offsetInSeg === seg.len) {
            dfsSeg(segIdx + 1, 0);
            return;
          }
          const rem = seg.len - offsetInSeg;
          for (let bi = 0; bi < blocks.length; bi++) {
            if (used[bi]) continue;
            const blk = blocks[bi];
            if (blk.cells.length > rem) continue;
            const pos0 = seg.start + offsetInSeg;
            let clash = false;
            for (let k = 0; k < blk.cells.length; k++) {
              const s = info.slots[pos0 + k];
              if (day === 'SELASA' && s.slotId === 'W1') { clash = true; break; }
              if (hasCrossConflictAt1C(getCellTeachersFast(blk.cells[k]), day, s)) {
                clash = true;
                break;
              }
            }
            if (clash) continue;
            for (let k = 0; k < blk.cells.length; k++) arr[pos0 + k] = blk.cells[k];
            used[bi] = true;
            dfsSeg(segIdx, offsetInSeg + blk.cells.length);
            used[bi] = false;
            if (out.length >= limit) break;
          }
        };
        dfsSeg(0, 0);
        return out;
      };
      const buildDayLayouts1C = (
        day: DayOfWeek,
        preInfo: HalfSegInfo1C,
        postInfo: HalfSegInfo1C,
        allBlocks: Block1C[],
        limit: number
      ): Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> => {
        const res: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
        if (allBlocks.some((b) => b.cells.length > 3)) return res;
        // Partition allBlocks into preSet (sum = preInfo.cap) and postSet (sum = postInfo.cap) without splitting any subject
        const n = allBlocks.length;
        const chosenPre = new Array(n).fill(false);
        const dfsPart = (idx: number, preSum: number) => {
          if (res.length >= limit) return;
          if (preSum > preInfo.cap) return;
          if (idx === n) {
            if (preSum !== preInfo.cap) return;
            const preSet = allBlocks.filter((_, bi) => chosenPre[bi]);
            const postSet = allBlocks.filter((_, bi) => !chosenPre[bi]);
            const preSubjs = new Set(preSet.map((b) => b.subjSc));
            if (postSet.some((b) => preSubjs.has(b.subjSc))) return;
            const preLayouts = packHalfBlocks1C(day, preInfo, preSet, 6);
            if (preLayouts.length === 0) return;
            const postLayouts = packHalfBlocks1C(day, postInfo, postSet, 6);
            for (const pPre of preLayouts) {
              for (const pPost of postLayouts) {
                res.push({ pre: pPre, post: pPost });
                if (res.length >= limit) return;
              }
            }
            return;
          }
          chosenPre[idx] = true;
          dfsPart(idx + 1, preSum + allBlocks[idx].cells.length);
          chosenPre[idx] = false;
          dfsPart(idx + 1, preSum);
        };
        dfsPart(0, 0);
        return res;
      };
      const makePjSlidPreInfo1C = (day: DayOfWeek, preInfo: HalfSegInfo1C): HalfSegInfo1C | null => {
        if (day === 'SELASA' || preInfo.slots.length < 3) return null;
        if (preInfo.slots[0].slotId !== 'W1' || preInfo.slots[1].slotId !== 'W2') return null;
        const pjCell = preInfo.origCells[1];
        if (!pjCell || pjCell.isLocked || (pjCell.subjectCode || '').trim().toUpperCase() !== 'PJ') return null;
        const w1Cell = preInfo.origCells[0];
        if (w1Cell && (w1Cell.isLocked || (w1Cell.subjectCode || '').trim().toUpperCase() === 'PN')) return null;
        if (hasCrossConflictAt1C(getCellTeachersFast(pjCell), day, preInfo.slots[0])) return null;
        const slidOrig = [...preInfo.origCells];
        slidOrig[0] = pjCell;
        slidOrig[1] = w1Cell;
        const fixedMask = preInfo.slots.map((s, idx) => {
          if (idx === 0) return true;
          if (idx === 1) return false;
          const c = slidOrig[idx]!;
          const scU = (c.subjectCode || '').trim().toUpperCase();
          if (c.isLocked || scU === 'PN' || scU === 'PJ') return true;
          if (g === 1 && day !== 'JUMAAT' && s.slotId === 'W5') return true;
          return false;
        });
        const segs: Array<{ start: number; len: number }> = [];
        let cap = 0;
        let i = 0;
        while (i < preInfo.slots.length) {
          if (fixedMask[i]) { i++; continue; }
          const segStart = i;
          while (i < preInfo.slots.length && !fixedMask[i]) i++;
          const segLen = i - segStart;
          segs.push({ start: segStart, len: segLen });
          cap += segLen;
        }
        return { slots: preInfo.slots, origCells: slidOrig, fixedMask, segs, blocks: preInfo.blocks, cap };
      };
      const normalizeDayBlocks = (rawBlocks: Block1C[]): Block1C[] => {
        const bySub = new Map<string, TimetableCell[]>();
        for (const b of rawBlocks) {
          const arr = bySub.get(b.subjSc) || [];
          arr.push(...b.cells);
          bySub.set(b.subjSc, arr);
        }
        const out: Block1C[] = [];
        bySub.forEach((cells, subjSc) => {
          out.push({
            subjSc,
            cells,
            teachers: Array.from(new Set(cells.flatMap((c) => getCellTeachersFast(c)))),
          });
        });
        return out;
      };

      const reg1 = getRegSlotsCached(g, d1);
      const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
      const post1Slots = reg1.filter((s) => s.startMinutes >= 615);
      const pre1Info = extractHalf1C(d1, pre1Slots);
      const post1Info = extractHalf1C(d1, post1Slots);
      if (pre1Info && post1Info && pre1Info.blocks.length + post1Info.blocks.length <= 10) {
        const d1Merged = normalizeDayBlocks([...pre1Info.blocks, ...post1Info.blocks]);
        const d1Counts = new Map<string, number>(d1Merged.map((b) => [b.subjSc, b.cells.length]));
        const targetScU = (sp.subjectCode || '').trim().toUpperCase();

        // Fast Path: Same-day repack (fixes CROSS_RECESS & NON_CONTIG including split PM/PAI on d1 without changing d2)
        if (sp.kind === 'CROSS_RECESS' || sp.kind === 'NON_CONTIG') {
          let sameLayouts = buildDayLayouts1C(d1, pre1Info, post1Info, d1Merged, 8);
          if (sameLayouts.length === 0) {
            const pre1Slid = makePjSlidPreInfo1C(d1, pre1Info);
            if (pre1Slid) {
              sameLayouts = buildDayLayouts1C(d1, pre1Slid, post1Info, d1Merged, 8);
            }
          }
          if (sameLayouts.length > 0) {
            const affSame = Array.from(new Set(d1Merged.flatMap((b) => b.teachers)));
            const snapSame = captureTeacherSafetySnap(affSame, [d1]);
            for (const ls of sameLayouts) {
              pre1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = ls.pre[k]; });
              post1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = ls.post[k]; });
              const afterSame = getDayLayoutBreakdown(g, d1);
              if (
                afterSame.total < beforeD14C.total &&
                afterSame.crossRecess <= beforeD14C.crossRecess &&
                afterSame.nonContig <= beforeD14C.nonContig &&
                afterSame.dailyCapExcess <= beforeD14C.dailyCapExcess &&
                afterSame.distinctExcess <= beforeD14C.distinctExcess &&
                getPjPkPenaltyForGrade(grid, g) <= beforePj4C &&
                isStreak6OrOver8Safe(affSame, [d1], snapSame.over8, snapSame.streak6, snapSame.excess)
              ) {
                fixedCount += beforeD14C.total - afterSame.total;
                fixedIssue = true;
                break;
              }
            }
            if (!fixedIssue) {
              pre1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = pre1Info.origCells[k]; });
              post1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = post1Info.origCells[k]; });
            }
          }
        }
        if (fixedIssue) continue;

        const d2Cache4C = new Map<
          DayOfWeek,
          {
            reg2: SlotTimeInfo[];
            pre2Slots: SlotTimeInfo[];
            post2Slots: SlotTimeInfo[];
            pre2Info: HalfSegInfo1C;
            post2Info: HalfSegInfo1C;
            d2Merged: Block1C[];
            d2Counts: Map<string, number>;
            beforeD24C: ReturnType<typeof getDayLayoutBreakdown>;
          }
        >();
        for (const d2 of DAYS_OF_WEEK) {
          if (d2 === d1) continue;
          const reg2 = getRegSlotsCached(g, d2);
          const pre2Slots = reg2.filter((s) => s.endMinutes <= 585);
          const post2Slots = reg2.filter((s) => s.startMinutes >= 615);
          const pre2Info = extractHalf1C(d2, pre2Slots);
          const post2Info = extractHalf1C(d2, post2Slots);
          if (!pre2Info || !post2Info || pre2Info.blocks.length + post2Info.blocks.length > 10) continue;
          const d2Merged = normalizeDayBlocks([...pre2Info.blocks, ...post2Info.blocks]);
          const d2Counts = new Map<string, number>(d2Merged.map((b) => [b.subjSc, b.cells.length]));
          d2Cache4C.set(d2, {
            reg2,
            pre2Slots,
            post2Slots,
            pre2Info,
            post2Info,
            d2Merged,
            d2Counts,
            beforeD24C: getDayLayoutBreakdown(g, d2),
          });
        }

        const outCands1 = d1Merged.filter((b) => {
          if (b.subjSc === 'PK' || b.subjSc === 'PN' || b.subjSc === 'PJ') return false;
          if (sp.kind === 'DISTINCT_CAP') {
            return b.cells.length === 1 && !isPmPaiCodeFast(b.subjSc);
          }
          if (sp.kind === 'CROSS_RECESS' || sp.kind === 'NON_CONTIG') {
            if (isPmPaiCodeFast(b.subjSc)) return b.subjSc === targetScU && b.cells.length === 1;
            return b.subjSc === targetScU || b.cells.length <= 2;
          }
          return b.subjSc === targetScU && b.cells.length > getRepairDailyCap(g, b.subjSc);
        });

        let ops4C = 0;
        for (const outB1 of outCands1) {
          if (fixedIssue || ops4C > 360 || Date.now() - phase1CStart > budgetMs) break;
          const outSc = outB1.subjSc;
          const outCell = outB1.cells[outB1.cells.length - 1];
          const outCap = getRepairDailyCap(g, outSc);

          for (const [d2, info2] of d2Cache4C.entries()) {
            if (fixedIssue || ops4C > 360) break;
            const { pre2Slots, post2Slots, pre2Info, post2Info, d2Merged, d2Counts, beforeD24C } = info2;
            const outOnD2 = d2Counts.get(outSc) || 0;
            const d2DistinctRoom = beforeD24C.distinctExcess === 0 && d2Counts.size < distinctLimitG;
            if (outOnD2 + 1 > outCap) continue;
            if (outOnD2 === 0 && beforeD24C.distinctExcess > 0) continue;

            const inCands2 = d2Merged
              .filter((b) => {
                if (b.subjSc === outSc || b.subjSc === 'PK' || b.subjSc === 'PN' || b.subjSc === 'PJ') return false;
                if (isPmPaiCodeFast(b.subjSc) && b.cells.length >= 2) return false;
                const inOnD1 = d1Counts.get(b.subjSc) || 0;
                if (sp.kind === 'DISTINCT_CAP') {
                  if (inOnD1 === 0) return false;
                  if (outOnD2 === 0 && !d2DistinctRoom && b.cells.length > 1) return false;
                }
                if (outOnD2 === 0 && !d2DistinctRoom && b.cells.length > 1) return false;
                if (inOnD1 + 1 > getRepairDailyCap(g, b.subjSc)) return false;
                if (inOnD1 === 0 && d1Counts.size >= distinctLimitG) return false;
                return true;
              })
              .sort((a, b) => (d1Counts.get(b.subjSc) || 0) - (d1Counts.get(a.subjSc) || 0));

            for (const inB2 of inCands2) {
              if (fixedIssue || ++ops4C > 360) break;
              const inSc = inB2.subjSc;
              const inCell = inB2.cells[inB2.cells.length - 1];

              const newD1Blocks = normalizeDayBlocks([
                ...d1Merged
                  .map((b) => (b.subjSc === outSc ? { ...b, cells: b.cells.slice(0, -1) } : b))
                  .filter((b) => b.cells.length > 0),
                { subjSc: inSc, cells: [inCell], teachers: getCellTeachersFast(inCell) },
              ]);
              const newD2Blocks = normalizeDayBlocks([
                ...d2Merged
                  .map((b) => (b.subjSc === inSc ? { ...b, cells: b.cells.slice(0, -1) } : b))
                  .filter((b) => b.cells.length > 0),
                { subjSc: outSc, cells: [outCell], teachers: getCellTeachersFast(outCell) },
              ]);
              if (newD1Blocks.some((b) => b.cells.length > getRepairDailyCap(g, b.subjSc))) continue;
              if (newD2Blocks.some((b) => b.cells.length > getRepairDailyCap(g, b.subjSc))) continue;

              let layouts1 = buildDayLayouts1C(d1, pre1Info, post1Info, newD1Blocks, 4);
              if (layouts1.length === 0) {
                const pre1Slid = makePjSlidPreInfo1C(d1, pre1Info);
                if (pre1Slid) layouts1 = buildDayLayouts1C(d1, pre1Slid, post1Info, newD1Blocks, 4);
              }
              if (layouts1.length === 0) continue;
              let layouts2 = buildDayLayouts1C(d2, pre2Info, post2Info, newD2Blocks, 4);
              if (layouts2.length === 0) {
                const pre2Slid = makePjSlidPreInfo1C(d2, pre2Info);
                if (pre2Slid) layouts2 = buildDayLayouts1C(d2, pre2Slid, post2Info, newD2Blocks, 4);
              }
              if (layouts2.length === 0) continue;

              const aff4C = Array.from(
                new Set([
                  ...d1Merged.flatMap((b) => b.teachers),
                  ...d2Merged.flatMap((b) => b.teachers),
                  ...(pre1Info.origCells[1] ? getCellTeachersFast(pre1Info.origCells[1]) : []),
                  ...(pre2Info.origCells[1] ? getCellTeachersFast(pre2Info.origCells[1]) : []),
                ])
              );
              const snap4C = captureTeacherSafetySnap(aff4C, [d1, d2]);

              for (const l1 of layouts1) {
                if (fixedIssue) break;
                pre1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = l1.pre[k]; });
                post1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = l1.post[k]; });
                for (const l2 of layouts2) {
                  pre2Slots.forEach((s, k) => { grid[g][d2][s.slotId] = l2.pre[k]; });
                  post2Slots.forEach((s, k) => { grid[g][d2][s.slotId] = l2.post[k]; });
                  const afterD14C = getDayLayoutBreakdown(g, d1);
                  const afterD24C = getDayLayoutBreakdown(g, d2);
                  const layoutOk4C =
                    afterD14C.total + afterD24C.total < beforeD14C.total + beforeD24C.total &&
                    afterD14C.dailyCapExcess <= beforeD14C.dailyCapExcess &&
                    afterD14C.distinctExcess <= beforeD14C.distinctExcess &&
                    afterD14C.nonContig <= beforeD14C.nonContig &&
                    afterD14C.crossRecess <= beforeD14C.crossRecess &&
                    isDayLayoutNonWorsening([beforeD24C], [afterD24C]) &&
                    getPjPkPenaltyForGrade(grid, g) <= beforePj4C;
                  if (
                    layoutOk4C &&
                    isStreak6OrOver8Safe(aff4C, [d1, d2], snap4C.over8, snap4C.streak6, snap4C.excess)
                  ) {
                    fixedCount += beforeD14C.total + beforeD24C.total - (afterD14C.total + afterD24C.total);
                    fixedIssue = true;
                    break;
                  }
                }
                if (!fixedIssue) {
                  pre2Slots.forEach((s, k) => { grid[g][d2][s.slotId] = pre2Info.origCells[k]; });
                  post2Slots.forEach((s, k) => { grid[g][d2][s.slotId] = post2Info.origCells[k]; });
                }
              }
              if (!fixedIssue) {
                pre1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = pre1Info.origCells[k]; });
                post1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = post1Info.origCells[k]; });
              }
            }
          }
        }

        // 2-for-2 Block Merge Trade for stubborn DISTINCT_CAP: trade two 1p blocks (bA, bB) on d1 for a 2p block b2 on d2
        // where b2.subjSc === bA.subjSc (or already on d1) so d1 distinct count drops cleanly by >= 1
        if (!fixedIssue && sp.kind === 'DISTINCT_CAP' && Date.now() - phase1CStart <= budgetMs) {
          const singleCands1 = d1Merged.filter(
            (b) => b.cells.length === 1 && b.subjSc !== 'PK' && b.subjSc !== 'PN' && b.subjSc !== 'PJ' && !isPmPaiCodeFast(b.subjSc)
          );
          for (let ai = 0; ai < singleCands1.length && !fixedIssue; ai++) {
            for (let bi = ai + 1; bi < singleCands1.length && !fixedIssue; bi++) {
              const bA = singleCands1[ai];
              const bB = singleCands1[bi];
              for (const [d2, info2] of d2Cache4C.entries()) {
                if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
                const { pre2Slots, post2Slots, pre2Info, post2Info, d2Merged, d2Counts, beforeD24C } = info2;
                if (beforeD24C.distinctExcess > 0) continue;
                const aOnD2 = d2Counts.get(bA.subjSc) || 0;
                const bOnD2 = d2Counts.get(bB.subjSc) || 0;
                for (const b2 of d2Merged) {
                  if (fixedIssue) break;
                  if (b2.cells.length !== 2 || b2.subjSc === 'PK' || b2.subjSc === 'PN' || b2.subjSc === 'PJ' || isPmPaiCodeFast(b2.subjSc)) continue;
                  const inOnD1 = d1Counts.get(b2.subjSc) || 0;
                  const targetD1Count =
                    b2.subjSc === bA.subjSc || b2.subjSc === bB.subjSc ? inOnD1 + 1 : inOnD1 + 2;
                  if (targetD1Count > getRepairDailyCap(g, b2.subjSc)) continue;
                  if (inOnD1 === 0) continue; // Only merge into a subject already on d1!
                  const aNext = aOnD2 + (b2.subjSc === bA.subjSc ? -1 : 1);
                  const bNext = bOnD2 + (b2.subjSc === bB.subjSc ? -1 : 1);
                  if (aNext > getRepairDailyCap(g, bA.subjSc) || bNext > getRepairDailyCap(g, bB.subjSc)) continue;
                  const addedDistOnD2 =
                    (b2.subjSc !== bA.subjSc && aOnD2 === 0 ? 1 : 0) +
                    (b2.subjSc !== bB.subjSc && bOnD2 === 0 ? 1 : 0) -
                    (b2.subjSc !== bA.subjSc && b2.subjSc !== bB.subjSc ? 1 : 0);
                  if (d2Counts.size + addedDistOnD2 > distinctLimitG) continue;

                  const newD1Blocks2 = normalizeDayBlocks([
                    ...d1Merged.filter((b) => b.subjSc !== bA.subjSc && b.subjSc !== bB.subjSc),
                    b2,
                  ]);
                  const newD2Blocks2 = normalizeDayBlocks([
                    ...d2Merged.filter((b) => b.subjSc !== b2.subjSc),
                    bA,
                    bB,
                  ]);
                  let layouts1 = buildDayLayouts1C(d1, pre1Info, post1Info, newD1Blocks2, 6);
                  if (layouts1.length === 0) {
                    const pre1Slid = makePjSlidPreInfo1C(d1, pre1Info);
                    if (pre1Slid) {
                      layouts1 = buildDayLayouts1C(d1, pre1Slid, post1Info, newD1Blocks2, 6);
                    }
                  }
                  if (layouts1.length === 0) continue;
                  const layouts2 = buildDayLayouts1C(d2, pre2Info, post2Info, newD2Blocks2, 6);
                  if (layouts2.length === 0) continue;

                  const aff2 = Array.from(new Set([
                    ...d1Merged.flatMap((b) => b.teachers),
                    ...d2Merged.flatMap((b) => b.teachers),
                    ...(pre1Info.origCells[1] ? getCellTeachersFast(pre1Info.origCells[1]) : []),
                  ]));
                  const snap2 = captureTeacherSafetySnap(aff2, [d1, d2]);
                  for (const l1 of layouts1) {
                    if (fixedIssue) break;
                    pre1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = l1.pre[k]; });
                    post1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = l1.post[k]; });
                    for (const l2 of layouts2) {
                      pre2Slots.forEach((s, k) => { grid[g][d2][s.slotId] = l2.pre[k]; });
                      post2Slots.forEach((s, k) => { grid[g][d2][s.slotId] = l2.post[k]; });
                      const afterD1 = getDayLayoutBreakdown(g, d1);
                      const afterD2 = getDayLayoutBreakdown(g, d2);
                      if (
                        afterD1.total + afterD2.total < beforeD14C.total + beforeD24C.total &&
                        afterD1.distinctExcess < beforeD14C.distinctExcess &&
                        afterD1.dailyCapExcess <= beforeD14C.dailyCapExcess &&
                        afterD1.nonContig <= beforeD14C.nonContig &&
                        afterD1.crossRecess <= beforeD14C.crossRecess &&
                        isDayLayoutNonWorsening([beforeD24C], [afterD2]) &&
                        getPjPkPenaltyForGrade(grid, g) <= beforePj4C &&
                        isStreak6OrOver8Safe(aff2, [d1, d2], snap2.over8, snap2.streak6, snap2.excess)
                      ) {
                        fixedCount += beforeD14C.total + beforeD24C.total - (afterD1.total + afterD2.total);
                        fixedIssue = true;
                        break;
                      }
                    }
                    if (!fixedIssue) {
                      pre2Slots.forEach((s, k) => { grid[g][d2][s.slotId] = pre2Info.origCells[k]; });
                      post2Slots.forEach((s, k) => { grid[g][d2][s.slotId] = post2Info.origCells[k]; });
                    }
                  }
                  if (!fixedIssue) {
                    pre1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = pre1Info.origCells[k]; });
                    post1Slots.forEach((s, k) => { grid[g][d1][s.slotId] = post1Info.origCells[k]; });
                  }
                }
              }
            }
          }
        }
      }
    }

    // Tier 5: Intra-day slide + cross-day swap (merges [W1:BC, W5:BC] or 4p BC by shifting d2's partner adjacent first)
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      const beforePj5 = getPjPkPenaltyForGrade(grid, sp.grade);
      for (const s1 of getMoveCandidates(sp)) {
        if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
        const c1 = grid[sp.grade]?.[sp.day]?.[s1.slotId];
        if (!c1 || c1.isLocked || c1.subjectCode === 'PN' || c1.subjectCode === 'PJ') continue;
        const c1Sc = (c1.subjectCode || '').trim().toUpperCase();
        const c1Cap = getRepairDailyCap(sp.grade, c1Sc);
        if (c1.subjectCode === 'PK') continue;
        for (const d2 of DAYS_OF_WEEK) {
          if (fixedIssue || d2 === sp.day) continue;
          const reg2 = getRegSlotsCached(sp.grade, d2);
          const d2Partners = reg2.filter((s) => (grid[sp.grade]?.[d2]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === c1Sc);
          if (d2Partners.length === 0 || d2Partners.length >= c1Cap) continue;
          const beforeD1 = getDayLayoutBreakdown(sp.grade, sp.day);
          const beforeD2 = getDayLayoutBreakdown(sp.grade, d2);
          // Sub-strategy 5A: d2 has 1 partner `p` -> slide `p` into slot `s2a` adjacent to `s2b` (`s1 <-> s2b`, `p <-> s2a`)
          if (d2Partners.length === 1) {
            const pSlot = d2Partners[0];
            const pCell = grid[sp.grade][d2][pSlot.slotId]!;
            if (pCell.isLocked) continue;
            for (let j = 0; j + 1 < reg2.length && !fixedIssue; j++) {
              const s2a = reg2[j];
              const s2b = reg2[j + 1];
              if ((s2a.endMinutes <= 585) !== (s2b.endMinutes <= 585)) continue;
              if (s2a.slotId === pSlot.slotId || s2b.slotId === pSlot.slotId) continue;
              if (d2 === 'SELASA' && (s2a.slotId === 'W1' || s2b.slotId === 'W1')) continue;
              for (const [toPartner, toC1] of [[s2a, s2b], [s2b, s2a]] as const) {
                if (fixedIssue) break;
                const cToPartner = grid[sp.grade]?.[d2]?.[toPartner.slotId];
                const cToC1 = grid[sp.grade]?.[d2]?.[toC1.slotId];
                if (!cToPartner || !cToC1 || cToPartner.isLocked || cToC1.isLocked) continue;
                if (cToPartner.subjectCode === 'PN' || cToPartner.subjectCode === 'PJ' || cToPartner.subjectCode === 'PK') continue;
                if (cToC1.subjectCode === 'PN' || cToC1.subjectCode === 'PJ' || (cToC1.subjectCode === 'PK' && !getGradePJDays(grid, sp.grade).includes(sp.day))) continue;
                if (isBreakingTwoPeriodPmPaiFast(sp.grade, d2, cToPartner) || isBreakingTwoPeriodPmPaiFast(sp.grade, d2, cToC1)) continue;

                const coords = [
                  { grade: sp.grade, day: sp.day, slot: s1 },
                  { grade: sp.grade, day: d2, slot: pSlot },
                  { grade: sp.grade, day: d2, slot: toPartner },
                  { grade: sp.grade, day: d2, slot: toC1 },
                ];
                const bLoc = sumLocalClashes(coords);
                const aff = Array.from(new Set([c1, pCell, cToPartner, cToC1].flatMap((c) => getAllCellTeacherCodes(c, normalizedPemCode))));
                const snap5 = captureTeacherSafetySnap(aff, [sp.day, d2]);

                grid[sp.grade][d2][toPartner.slotId] = pCell;
                grid[sp.grade][d2][pSlot.slotId] = cToPartner;
                grid[sp.grade][d2][toC1.slotId] = c1;
                grid[sp.grade][sp.day][s1.slotId] = cToC1;

                const aD1 = getDayLayoutBreakdown(sp.grade, sp.day);
                const aD2 = getDayLayoutBreakdown(sp.grade, d2);
                const pjOk = getPjPkPenaltyForGrade(grid, sp.grade) <= beforePj5;
                const totOk =
                  aD1.total + aD2.total < beforeD1.total + beforeD2.total &&
                  aD1.dailyCapExcess <= beforeD1.dailyCapExcess &&
                  aD1.distinctExcess <= beforeD1.distinctExcess &&
                  aD1.crossRecess <= beforeD1.crossRecess &&
                  isDayLayoutNonWorsening([beforeD2], [aD2]);
                const aLoc = pjOk && totOk ? sumLocalClashes(coords) : 9999;

                if (pjOk && totOk && aLoc <= bLoc && isStreak6OrOver8Safe(aff, [sp.day, d2], snap5.over8, snap5.streak6, snap5.excess)) {
                  fixedCount += beforeD1.total + beforeD2.total - (aD1.total + aD2.total);
                  fixedIssue = true;
                  break;
                }
                grid[sp.grade][sp.day][s1.slotId] = c1;
                grid[sp.grade][d2][pSlot.slotId] = pCell;
                grid[sp.grade][d2][toPartner.slotId] = cToPartner;
                grid[sp.grade][d2][toC1.slotId] = cToC1;
              }
            }
          }
        }
      }
    }

    // Tier 6A: Same-Day 3-for-3 Half-Day Partition Exchange (also supports placing `cellsA` at opposite end of `halfB` by sliding `restB`, plus W1<->W2 PJ slide & 1-unit cross-grade liberation)
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      if (sp.kind !== 'CROSS_RECESS' && sp.kind !== 'NON_CONTIG') continue;
      const regD = getRegSlotsCached(sp.grade, sp.day);
      const preD = regD.filter((s) => s.endMinutes <= 585);
      const postD = regD.filter((s) => s.startMinutes >= 615);
      if (preD.length < 3 || postD.length < 3) continue;
      const beforePj6A = getPjPkPenaltyForGrade(grid, sp.grade);
      const bDay6A = getDayLayoutBreakdown(sp.grade, sp.day);

      const slideOpts = [false];
      if (sp.day !== 'SELASA' && preD.length >= 4) {
        const w1c = grid[sp.grade]?.[sp.day]?.[preD[0].slotId];
        const w2c = grid[sp.grade]?.[sp.day]?.[preD[1].slotId];
        if (
          w1c &&
          w2c &&
          !w1c.isLocked &&
          !w2c.isLocked &&
          (w2c.subjectCode || '').toUpperCase() === 'PJ' &&
          w1c.subjectCode !== 'PN' &&
          w1c.subjectCode !== 'PJ' &&
          w1c.subjectCode !== 'PK'
        ) {
          slideOpts.push(true);
        }
      }

      for (const doPjSlide of slideOpts) {
        if (fixedIssue) break;
        const origPre0 = doPjSlide ? grid[sp.grade][sp.day][preD[0].slotId] : null;
        const origPre1 = doPjSlide ? grid[sp.grade][sp.day][preD[1].slotId] : null;
        if (doPjSlide) {
          grid[sp.grade][sp.day][preD[0].slotId] = origPre1;
          grid[sp.grade][sp.day][preD[1].slotId] = origPre0;
        }
        const halves: Array<[SlotTimeInfo[], SlotTimeInfo[]]> = [
          [preD, postD],
          [postD, preD],
        ];
        for (const [halfA, halfB] of halves) {
          if (fixedIssue) break;
          for (let iA = 0; iA + 3 <= halfA.length && !fixedIssue; iA++) {
            const winA = halfA.slice(iA, iA + 3);
            const cellsA = winA.map((s) => grid[sp.grade]?.[sp.day]?.[s.slotId]);
            if (cellsA.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK')) continue;
            const scA = (cellsA[0]!.subjectCode || '').trim().toUpperCase();
            if (!cellsA.every((c) => (c!.subjectCode || '').trim().toUpperCase() === scA)) continue;
            if (iA > 0 && (grid[sp.grade]?.[sp.day]?.[halfA[iA - 1].slotId]?.subjectCode || '').trim().toUpperCase() === scA) continue;
            if (iA + 3 < halfA.length && (grid[sp.grade]?.[sp.day]?.[halfA[iA + 3].slotId]?.subjectCode || '').trim().toUpperCase() === scA) continue;

            for (let iB = 0; iB + 3 <= halfB.length && !fixedIssue; iB++) {
              const winB = halfB.slice(iB, iB + 3);
              const cellsB = winB.map((s) => grid[sp.grade]?.[sp.day]?.[s.slotId]);
              if (cellsB.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK')) continue;
              const prevB = iB > 0 ? (grid[sp.grade]?.[sp.day]?.[halfB[iB - 1].slotId]?.subjectCode || '').trim().toUpperCase() : '';
              const nextB = iB + 3 < halfB.length ? (grid[sp.grade]?.[sp.day]?.[halfB[iB + 3].slotId]?.subjectCode || '').trim().toUpperCase() : '';
              if (prevB && prevB === (cellsB[0]!.subjectCode || '').trim().toUpperCase()) continue;
              if (nextB && nextB === (cellsB[2]!.subjectCode || '').trim().toUpperCase()) continue;

              const bOrderings: TimetableCell[][] = [
                cellsB as TimetableCell[],
                ...(cellsB[0]!.subjectCode !== cellsB[2]!.subjectCode ? [[cellsB[2]!, cellsB[1]!, cellsB[0]!], [cellsB[1]!, cellsB[2]!, cellsB[0]!]] : []),
              ];
              // Also build opposite-end placement in halfB when halfB has extra movable blocks (e.g. halfB=[MT,MT,BM,BC,BC,BC] -> [BC,BC,BC,SN,SN,SN])
              const halfBOrigCells = halfB.map((s) => grid[sp.grade]?.[sp.day]?.[s.slotId]);
              const halfBRestLeft = iB === 0 ? halfBOrigCells.slice(3) : null;
              const halfBRestRight = iB + 3 === halfB.length ? halfBOrigCells.slice(0, iB) : null;
              const canShiftHalfBRest = (rest: Array<TimetableCell | null> | null): rest is TimetableCell[] =>
                Boolean(rest && rest.length > 0 && rest.every((c) => c && !c.isLocked && c.subjectCode !== 'PN' && c.subjectCode !== 'PJ' && c.subjectCode !== 'PK'));

              for (const bOrd of bOrderings) {
                if (fixedIssue) break;
                const halfBArrangements: Array<{ targetSlots: SlotTimeInfo[]; targetCells: TimetableCell[]; origHalfB: TimetableCell[] }> = [
                  { targetSlots: winB, targetCells: cellsA as TimetableCell[], origHalfB: cellsB as TimetableCell[] },
                ];
                if (canShiftHalfBRest(halfBRestLeft)) {
                  halfBArrangements.push({
                    targetSlots: halfB,
                    targetCells: [...halfBRestLeft, ...(cellsA as TimetableCell[])],
                    origHalfB: halfBOrigCells as TimetableCell[],
                  });
                } else if (canShiftHalfBRest(halfBRestRight)) {
                  halfBArrangements.push({
                    targetSlots: halfB,
                    targetCells: [...(cellsA as TimetableCell[]), ...halfBRestRight],
                    origHalfB: halfBOrigCells as TimetableCell[],
                  });
                }

                for (const hArr of halfBArrangements) {
                  if (fixedIssue) break;
                  const coords6A = [
                    ...(doPjSlide ? [{ grade: sp.grade, day: sp.day, slot: preD[0] }, { grade: sp.grade, day: sp.day, slot: preD[1] }] : []),
                    ...winA.map((s) => ({ grade: sp.grade, day: sp.day, slot: s })),
                    ...hArr.targetSlots.map((s) => ({ grade: sp.grade, day: sp.day, slot: s })),
                  ];
                  if (doPjSlide) {
                    grid[sp.grade][sp.day][preD[0].slotId] = origPre0;
                    grid[sp.grade][sp.day][preD[1].slotId] = origPre1;
                  }
                  const bLoc6A = sumLocalClashes(coords6A);
                  const apply6A = () => {
                    if (doPjSlide) {
                      grid[sp.grade][sp.day][preD[0].slotId] = origPre1;
                      grid[sp.grade][sp.day][preD[1].slotId] = origPre0;
                    }
                    winA.forEach((s, k) => { grid[sp.grade][sp.day][s.slotId] = bOrd[k]; });
                    hArr.targetSlots.forEach((s, k) => { grid[sp.grade][sp.day][s.slotId] = hArr.targetCells[k]; });
                  };
                  const restore6A = () => {
                    hArr.targetSlots.forEach((s, k) => { grid[sp.grade][sp.day][s.slotId] = hArr.origHalfB[k]; });
                    winA.forEach((s, k) => { grid[sp.grade][sp.day][s.slotId] = cellsA[k]!; });
                    if (doPjSlide) {
                      grid[sp.grade][sp.day][preD[0].slotId] = origPre0;
                      grid[sp.grade][sp.day][preD[1].slotId] = origPre1;
                    }
                  };
                  apply6A();

                  const aDay6A = getDayLayoutBreakdown(sp.grade, sp.day);
                  const layoutOk6A =
                    aDay6A.total < bDay6A.total &&
                    aDay6A.crossRecess <= bDay6A.crossRecess &&
                    (sp.kind !== 'CROSS_RECESS' || aDay6A.crossRecess < bDay6A.crossRecess) &&
                    getPjPkPenaltyForGrade(grid, sp.grade) <= beforePj6A;

                  if (layoutOk6A) {
                    const aLoc6A = sumLocalClashes(coords6A);
                    const aff6A = Array.from(
                      new Set(
                        [...(doPjSlide ? [origPre0!, origPre1!] : []), ...cellsA, ...bOrd, ...hArr.origHalfB].flatMap((c) => getCellTeachersFast(c!))
                      )
                    );
                    if (aLoc6A <= bLoc6A) {
                      restore6A();
                      const snap6A = captureTeacherSafetySnap(aff6A, [sp.day]);
                      apply6A();
                      if (isStreak6OrOver8Safe(aff6A, [sp.day], snap6A.over8, snap6A.streak6, snap6A.excess)) {
                        fixedCount += bDay6A.total - aDay6A.total;
                        fixedIssue = true;
                        break;
                      }
                    } else {
                      const bks6A: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
                      const seen6A = new Set<string>();
                      coords6A.forEach((co) => {
                        const mc = grid[sp.grade]?.[sp.day]?.[co.slot.slotId];
                        if (!mc || mc.subjectCode === 'PN') return;
                        const ts = getCellTeachersFast(mc);
                        for (const { og, os } of getOverlappingSlotsCached(sp.grade, sp.day, co.slot)) {
                          const oc = grid[og]?.[sp.day]?.[os.slotId];
                          if (!oc || oc.subjectCode === 'PN') continue;
                          if (ts.some((t) => getCellTeachersFast(oc).includes(t))) {
                            const bk = `${og}_${sp.day}_${os.slotId}`;
                            if (!seen6A.has(bk)) { seen6A.add(bk); bks6A.push({ og, day: sp.day, os, oc }); }
                          }
                        }
                      });
                      if (tryLiberateSingleUnitBlocker1C(bks6A, restore6A, apply6A, aff6A, [sp.day], bDay6A.total - aDay6A.total, coords6A)) {
                        break;
                      }
                    }
                  }
                  restore6A();
                }
              }
            }
          }
        }
        if (!fixedIssue && doPjSlide) {
          grid[sp.grade][sp.day][preD[0].slotId] = origPre0;
          grid[sp.grade][sp.day][preD[1].slotId] = origPre1;
        }
      }
    }

    // Tier 6B: Parity Trade for all-even 2+2+2+2+2 CROSS_RECESS days (with single-unit cross-grade liberation fallback)
    for (const sp of issues) {
      if (fixedIssue || Date.now() - phase1CStart > budgetMs) break;
      if (sp.kind !== 'CROSS_RECESS') continue;
      const bDay1 = getDayLayoutBreakdown(sp.grade, sp.day);
      const beforePj6B = getPjPkPenaltyForGrade(grid, sp.grade);
      const reg1 = getRegSlotsCached(sp.grade, sp.day);
      for (const sA of sp.slots) {
        if (fixedIssue) break;
        const cA = grid[sp.grade]?.[sp.day]?.[sA.slotId];
        if (!cA || cA.isLocked || cA.subjectCode === 'PN' || cA.subjectCode === 'PJ' || cA.subjectCode === 'PK') continue;
        const scA = (cA.subjectCode || '').trim().toUpperCase();
        const partnerSameSub = sp.slots.find((s) => s.slotId !== sA.slotId && (s.endMinutes <= 585) !== (sA.endMinutes <= 585)) || null;
        for (const d2 of DAYS_OF_WEEK) {
          if (fixedIssue || d2 === sp.day) continue;
          const bDay2 = getDayLayoutBreakdown(sp.grade, d2);
          const reg2 = getRegSlotsCached(sp.grade, d2);
          for (const s2 of reg2) {
            if (fixedIssue) break;
            if (d2 === 'SELASA' && s2.slotId === 'W1') continue;
            const cB = grid[sp.grade]?.[d2]?.[s2.slotId];
            if (!cB || cB.isLocked || cB.subjectCode === 'PN' || cB.subjectCode === 'PJ' || cB.subjectCode === 'PK') continue;
            const scB = (cB.subjectCode || '').trim().toUpperCase();
            if (scB === scA || isBreakingTwoPeriodPmPaiFast(sp.grade, d2, cB)) continue;
            const bSlotsOnD1 = reg1.filter((rs) => (grid[sp.grade]?.[sp.day]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase() === scB);
            if (bSlotsOnD1.length === 0 || bSlotsOnD1.length + 1 > getRepairDailyCap(sp.grade, scB)) continue;

            const cMateA = partnerSameSub ? grid[sp.grade][sp.day][partnerSameSub.slotId] : null;
            const doPostSlide = Boolean(partnerSameSub && bSlotsOnD1.every((bs) => (bs.endMinutes <= 585) !== (sA.endMinutes <= 585)) && cMateA && !cMateA.isLocked);

            const coordsB = [
              { grade: sp.grade, day: sp.day, slot: sA },
              ...(doPostSlide && partnerSameSub ? [{ grade: sp.grade, day: sp.day, slot: partnerSameSub }] : []),
              { grade: sp.grade, day: d2, slot: s2 },
            ];

            grid[sp.grade][d2][s2.slotId] = cA;
            if (doPostSlide && partnerSameSub) {
              grid[sp.grade][sp.day][sA.slotId] = cMateA;
              grid[sp.grade][sp.day][partnerSameSub.slotId] = cB;
            } else {
              grid[sp.grade][sp.day][sA.slotId] = cB;
            }

            const packRecs6B: Array<{ day: DayOfWeek; slots: SlotTimeInfo[]; orig: Array<TimetableCell | null> }> = [];
            for (const cand of getHalfDaySplitPackCandidates(sp.grade, sp.day, doPostSlide && partnerSameSub ? partnerSameSub : sA, scB)) {
              const orig = cand.slots.map((sl) => grid[sp.grade][sp.day][sl.slotId]);
              cand.slots.forEach((sl, k) => { grid[sp.grade][sp.day][sl.slotId] = cand.shiftedCells[k]; });
              packRecs6B.push({ day: sp.day, slots: cand.slots, orig });
              break;
            }
            for (const cand of getHalfDaySplitPackCandidates(sp.grade, d2, s2, scA)) {
              const orig = cand.slots.map((sl) => grid[sp.grade][d2][sl.slotId]);
              cand.slots.forEach((sl, k) => { grid[sp.grade][d2][sl.slotId] = cand.shiftedCells[k]; });
              packRecs6B.push({ day: d2, slots: cand.slots, orig });
              break;
            }
            const revertPacks6B = () => {
              for (let p = packRecs6B.length - 1; p >= 0; p--) {
                const pk = packRecs6B[p];
                pk.slots.forEach((sl, k) => { grid[sp.grade][pk.day][sl.slotId] = pk.orig[k]; });
              }
            };

            const aDay1 = getDayLayoutBreakdown(sp.grade, sp.day);
            const aDay2 = getDayLayoutBreakdown(sp.grade, d2);
            const layoutOk6B =
              aDay1.crossRecess < bDay1.crossRecess &&
              aDay1.dailyCapExcess <= bDay1.dailyCapExcess &&
              aDay1.distinctExcess <= bDay1.distinctExcess &&
              aDay1.total + aDay2.total < bDay1.total + bDay2.total &&
              isDayLayoutNonWorsening([bDay2], [aDay2]) &&
              getPjPkPenaltyForGrade(grid, sp.grade) <= beforePj6B;

            if (layoutOk6B) {
              const allC6B = [...coordsB, ...packRecs6B.flatMap((pk) => pk.slots.map((sl) => ({ grade: sp.grade, day: pk.day, slot: sl })))];
              const aLoc6B = sumLocalClashes(allC6B);
              const aff6B = Array.from(new Set([cA, cB, ...(cMateA ? [cMateA] : []), ...packRecs6B.flatMap((pk) => pk.orig.filter((x): x is TimetableCell => Boolean(x)))].flatMap((c) => getCellTeachersFast(c))));
              const pkSnapFinal = packRecs6B.map((pk) => pk.slots.map((sl) => grid[sp.grade][pk.day][sl.slotId]));
              const restore6B = () => {
                revertPacks6B();
                if (doPostSlide && partnerSameSub) grid[sp.grade][sp.day][partnerSameSub.slotId] = cMateA;
                grid[sp.grade][sp.day][sA.slotId] = cA;
                grid[sp.grade][d2][s2.slotId] = cB;
              };
              const apply6B = () => {
                grid[sp.grade][d2][s2.slotId] = cA;
                if (doPostSlide && partnerSameSub) {
                  grid[sp.grade][sp.day][sA.slotId] = cMateA;
                  grid[sp.grade][sp.day][partnerSameSub.slotId] = cB;
                } else {
                  grid[sp.grade][sp.day][sA.slotId] = cB;
                }
                packRecs6B.forEach((pk, pi) => pk.slots.forEach((sl, k) => { grid[sp.grade][pk.day][sl.slotId] = pkSnapFinal[pi][k]; }));
              };
              restore6B();
              const bBase6B = sumLocalClashes(allC6B);
              if (aLoc6B <= bBase6B) {
                const snap6B = captureTeacherSafetySnap(aff6B, [sp.day, d2]);
                apply6B();
                if (isStreak6OrOver8Safe(aff6B, [sp.day, d2], snap6B.over8, snap6B.streak6, snap6B.excess)) {
                  fixedCount += bDay1.total + bDay2.total - (aDay1.total + aDay2.total);
                  fixedIssue = true;
                  break;
                }
              } else {
                apply6B();
                const bks6B: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
                const seen6B = new Set<string>();
                allC6B.forEach((co) => {
                  const mc = grid[sp.grade]?.[co.day]?.[co.slot.slotId];
                  if (!mc || mc.subjectCode === 'PN') return;
                  const ts = getCellTeachersFast(mc);
                  for (const { og, os } of getOverlappingSlotsCached(sp.grade, co.day, co.slot)) {
                    const oc = grid[og]?.[co.day]?.[os.slotId];
                    if (!oc || oc.subjectCode === 'PN') continue;
                    if (ts.some((t) => getCellTeachersFast(oc).includes(t))) {
                      const bk = `${og}_${co.day}_${os.slotId}`;
                      if (!seen6B.has(bk)) { seen6B.add(bk); bks6B.push({ og, day: co.day, os, oc }); }
                    }
                  }
                });
                if (tryLiberateSingleUnitBlocker1C(bks6B, restore6B, apply6B, aff6B, [sp.day, d2], bDay1.total + bDay2.total - (aDay1.total + aDay2.total), allC6B)) {
                  break;
                }
              }
            }
            revertPacks6B();
            if (doPostSlide && partnerSameSub) grid[sp.grade][sp.day][partnerSameSub.slotId] = cMateA;
            grid[sp.grade][sp.day][sA.slotId] = cA;
            grid[sp.grade][d2][s2.slotId] = cB;
          }
        }
      }
    }
      }
    }
    if (!fixedIssue) break;
    }
  };
  runPhase1CLayoutRepair(PHASE1C_BUDGET_MS, 50);

  // Phase 1D: Fix any remaining PJ (W1/W2 or gap >= 1 day) or PK-not-same-day-as-PJ violations (0 clashes, 0 empty slots)
  {
    const phase1DStart = Date.now();
    const PHASE1D_BUDGET_MS = 700;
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
          !(g === 1 && d !== 'JUMAAT' && s.slotId === 'W5')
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

    // 1D-A: Fix any PJ cell sitting in W3..W11 or violating >=1-day gap
    for (const allowStrandedPk1D of [false, true]) {
    for (let pass = 0; pass < 10; pass++) {
      if (Date.now() - phase1DStart > PHASE1D_BUDGET_MS) break;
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
                if (d1 !== d2 && c2 && isBreakingTwoPeriodPmPaiFast(grade, d2, c2)) continue;

                grid[grade][d1][s1.slotId] = c2;
                grid[grade][d2][s2.slotId] = c1;
                const ok =
                  !isPjPlacementInvalid(grid, grade, d2, s2.slotId, c1) &&
                  (allowStrandedPk1D || isSwapSafeForPJ(grid, grade, d1, s1.slotId, c2, d2, s2.slotId, c1)) &&
                  isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear, weeklyCountsMap) &&
                  (d1 === d2 || isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear, weeklyCountsMap)) &&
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
                      isGradeDaySubjectLayoutClean(grid, grade, d1, academicYear, weeklyCountsMap) &&
                      (d1 === d2 || isGradeDaySubjectLayoutClean(grid, grade, d2, academicYear, weeklyCountsMap)) &&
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
                      if (isBreakingTwoPeriodPmPaiFast(grade, d2, c2) || isBreakingTwoPeriodPmPaiFast(grade, d3, c3))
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
                  if (d1 !== d2 && c2 && isBreakingTwoPeriodPmPaiFast(grade, d2, c2)) continue;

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
                  if (blk.oc.isLocked || isBreakingTwoPeriodPmPaiFast(blk.og, d2, blk.oc)) continue;

                  for (const dAlt of DAYS_OF_WEEK) {
                    if (fixedPj) break;
                    for (const sAlt of getRegIds(blk.og, dAlt)) {
                      if (dAlt === d2 && sAlt.slotId === blk.os.slotId) continue;
                      if (dAlt === 'SELASA' && sAlt.slotId === 'W1') continue;
                      if (blk.oc.subjectCode === 'PJ' && sAlt.slotId !== 'W1' && sAlt.slotId !== 'W2') continue;
                      const cAlt = grid[blk.og]?.[dAlt]?.[sAlt.slotId] || null;
                      if (cAlt && (cAlt.isLocked || cAlt.subjectCode === 'PN' || cAlt.subjectCode === 'PK')) continue;
                      if (cAlt && dAlt !== d2 && isBreakingTwoPeriodPmPaiFast(blk.og, dAlt, cAlt)) continue;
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
    }

    // 1D-B: Move any PK cell that is on a non-PJ day onto one of that grade's PJ days
    // First pass avoids creating >=6 streaks; second pass allows temporary >=6 streaks (which Phase 2 fixes right after).
    for (const allowTempStreak6Pk of [false, true]) {
      for (let grade = 1; grade <= 6; grade++) {
        if (Date.now() - phase1DStart > PHASE1D_BUDGET_MS + 250) break;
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
              const bPk = getDayLayoutBreakdown(grade, dPk);
              const bPj = getDayLayoutBreakdown(grade, dPj);
              for (const sPj of getRegIds(grade, dPj)) {
                const c2 = grid[grade]?.[dPj]?.[sPj.slotId] || null;
                if (
                  c2 &&
                  (c2.isLocked ||
                    c2.subjectCode === 'PN' ||
                    c2.subjectCode === 'PJ' ||
                    c2.subjectCode === 'PK' ||
                    isBreakingTwoPeriodPmPaiFast(grade, dPj, c2))
                )
                  continue;

                const coords = [
                  { grade, day: dPk, slot: sPk },
                  { grade, day: dPj, slot: sPj },
                ];
                const pkAff1 = Array.from(new Set([...getAllCellTeacherCodes(pkCell, normalizedPemCode), ...(c2 ? getAllCellTeacherCodes(c2, normalizedPemCode) : [])]));
                const pkSnap1 = captureTeacherSafetySnap(pkAff1, [dPk, dPj]);
                const beforeLoc = sumLocalClashes(coords);
                grid[grade][dPk][sPk.slotId] = c2;
                grid[grade][dPj][sPj.slotId] = pkCell;

                const aPk = getDayLayoutBreakdown(grade, dPk);
                const aPj = getDayLayoutBreakdown(grade, dPj);
                const clean = isDayLayoutNonWorsening([bPk, bPj], [aPk, aPj]);
                if (clean && sumLocalClashes(coords) <= beforeLoc && isStreak6OrOver8Safe(pkAff1, [dPk, dPj], pkSnap1.over8, pkSnap1.streak6, pkSnap1.excess, allowTempStreak6Pk)) {
                  fixedCount++;
                  fixedPk = true;
                  break;
                }
                // If swapping c2 onto dPk only failed due to non-contiguous same-subject cells (e.g. RBT at W9 + MZ at W10 + RBT at W11),
                // pack c2 adjacent to its half-day mate by sliding the intervening cell into sPk!
                if (c2 && aPk.nonContig > bPk.nonContig && aPk.crossRecess <= bPk.crossRecess) {
                  const regPkDay = getRegIds(grade, dPk);
                  const halfPk = sPk.endMinutes <= 585 ? regPkDay.filter((s) => s.endMinutes <= 585) : regPkDay.filter((s) => s.startMinutes >= 615);
                  const idxPk = halfPk.findIndex((s) => s.slotId === sPk.slotId);
                  const c2ScU = (c2.subjectCode || '').trim().toUpperCase();
                  let packed = false;
                  for (const adjOff of [-1, 1]) {
                    const adjSlot = idxPk >= 0 ? halfPk[idxPk + adjOff] : undefined;
                    if (!adjSlot) continue;
                    const adjCell = grid[grade]?.[dPk]?.[adjSlot.slotId];
                    if (!adjCell || adjCell.isLocked || adjCell.subjectCode === 'PN' || adjCell.subjectCode === 'PJ' || adjCell.subjectCode === 'PK') continue;
                    if ((adjCell.subjectCode || '').trim().toUpperCase() === c2ScU) continue;
                    const nextIdx = idxPk + 2 * adjOff;
                    if (nextIdx < 0 || nextIdx >= halfPk.length) continue;
                    if ((grid[grade]?.[dPk]?.[halfPk[nextIdx].slotId]?.subjectCode || '').trim().toUpperCase() !== c2ScU) continue;
                    const packAff = Array.from(new Set([...pkAff1, ...getAllCellTeacherCodes(adjCell, normalizedPemCode)]));
                    const packSnap = captureTeacherSafetySnap(packAff, [dPk, dPj]);
                    const packCoords = [...coords, { grade, day: dPk, slot: adjSlot }];
                    grid[grade][dPk][sPk.slotId] = adjCell;
                    grid[grade][dPk][adjSlot.slotId] = c2;
                    const cleanPack = isDayLayoutNonWorsening([bPk, bPj], [getDayLayoutBreakdown(grade, dPk), getDayLayoutBreakdown(grade, dPj)]);
                    if (cleanPack && sumLocalClashes(packCoords) <= beforeLoc && isStreak6OrOver8Safe(packAff, [dPk, dPj], packSnap.over8, packSnap.streak6, packSnap.excess, allowTempStreak6Pk)) {
                      fixedCount++;
                      fixedPk = true;
                      packed = true;
                      break;
                    }
                    grid[grade][dPk][sPk.slotId] = c2;
                    grid[grade][dPk][adjSlot.slotId] = adjCell;
                  }
                  if (packed) break;
                }
                grid[grade][dPk][sPk.slotId] = pkCell;
                grid[grade][dPj][sPj.slotId] = c2;
              }
            }

            // 2-hop cycle [PK@(dPk,sPk) -> (dPj,sPj), c2@(dPj,sPj) -> (d3,s3), c3@(d3,s3) -> (dPk,sPk)] when direct 1-swap fails
            if (!fixedPk) {
              let cycleOps = 0;
              for (const dPj of pjDays) {
                if (fixedPk || cycleOps > 2400) break;
                for (const sPj of getRegIds(grade, dPj)) {
                  if (fixedPk || cycleOps > 2400) break;
                  const c2 = grid[grade]?.[dPj]?.[sPj.slotId];
                  if (
                    !c2 ||
                    c2.isLocked ||
                    c2.subjectCode === 'PN' ||
                    c2.subjectCode === 'PJ' ||
                    c2.subjectCode === 'PK' ||
                    isBreakingTwoPeriodPmPaiFast(grade, dPj, c2)
                  )
                    continue;

                  for (const d3 of DAYS_OF_WEEK) {
                    if (fixedPk || cycleOps > 2400) break;
                    if (d3 === dPj) continue;
                    const bPk = getDayLayoutBreakdown(grade, dPk);
                    const bPj = getDayLayoutBreakdown(grade, dPj);
                    const bD3 = d3 === dPk ? null : getDayLayoutBreakdown(grade, d3);
                    for (const s3 of getRegIds(grade, d3)) {
                      if (++cycleOps > 2400) break;
                      if (d3 === dPk && s3.slotId === sPk.slotId) continue;
                      const c3 = grid[grade]?.[d3]?.[s3.slotId] || null;
                      if (
                        c3 &&
                        (c3.isLocked ||
                          c3.subjectCode === 'PN' ||
                          c3.subjectCode === 'PJ' ||
                          c3.subjectCode === 'PK' ||
                          isBreakingTwoPeriodPmPaiFast(grade, d3, c3))
                      )
                        continue;

                      const coords = [
                        { grade, day: dPk, slot: sPk },
                        { grade, day: dPj, slot: sPj },
                        { grade, day: d3, slot: s3 },
                      ];
                      const pkTouch2 = d3 === dPk ? [dPk, dPj] : [dPk, dPj, d3];
                      const pkAff2 = Array.from(new Set([...getAllCellTeacherCodes(pkCell, normalizedPemCode), ...getAllCellTeacherCodes(c2, normalizedPemCode), ...(c3 ? getAllCellTeacherCodes(c3, normalizedPemCode) : [])]));
                      const pkSnap2 = captureTeacherSafetySnap(pkAff2, pkTouch2);
                      const beforeLoc = sumLocalClashes(coords);
                      grid[grade][dPj][sPj.slotId] = pkCell;
                      grid[grade][d3][s3.slotId] = c2;
                      grid[grade][dPk][sPk.slotId] = c3;

                      const aPk = getDayLayoutBreakdown(grade, dPk);
                      const aPj = getDayLayoutBreakdown(grade, dPj);
                      const aD3 = d3 === dPk ? null : getDayLayoutBreakdown(grade, d3);
                      const beforeBList = bD3 ? [bPk, bPj, bD3] : [bPk, bPj];
                      const afterAList = aD3 ? [aPk, aPj, aD3] : [aPk, aPj];
                      const clean = isDayLayoutNonWorsening(beforeBList, afterAList);
                      if (clean && sumLocalClashes(coords) <= beforeLoc && isStreak6OrOver8Safe(pkAff2, pkTouch2, pkSnap2.over8, pkSnap2.streak6, pkSnap2.excess, allowTempStreak6Pk)) {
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

            // Cross-Grade 1-Blocker Liberation for PK -> PJ day
            if (!fixedPk) {
              let pkLibOps = 0;
              const pkTs = getAllCellTeacherCodes(pkCell, normalizedPemCode);
              for (const dPj of pjDays) {
                if (fixedPk || pkLibOps > 1200) break;
                const bPk = getDayLayoutBreakdown(grade, dPk);
                const bPj = getDayLayoutBreakdown(grade, dPj);
                for (const sPj of getRegIds(grade, dPj)) {
                  if (fixedPk || pkLibOps > 1200) break;
                  const c2 = grid[grade]?.[dPj]?.[sPj.slotId] || null;
                  if (
                    c2 &&
                    (c2.isLocked ||
                      c2.subjectCode === 'PN' ||
                      c2.subjectCode === 'PJ' ||
                      c2.subjectCode === 'PK' ||
                      isBreakingTwoPeriodPmPaiFast(grade, dPj, c2))
                  )
                    continue;

                  grid[grade][dPk][sPk.slotId] = c2;
                  grid[grade][dPj][sPj.slotId] = pkCell;
                  const aPkBase = getDayLayoutBreakdown(grade, dPk);
                  const aPjBase = getDayLayoutBreakdown(grade, dPj);
                  let cleanBase = isDayLayoutNonWorsening([bPk, bPj], [aPkBase, aPjBase]);
                  let packAdjSlot: SlotTimeInfo | null = null;
                  let packAdjCell: TimetableCell | null = null;
                  if (!cleanBase && c2 && aPkBase.nonContig > bPk.nonContig && aPkBase.crossRecess <= bPk.crossRecess) {
                    const regPkDay = getRegIds(grade, dPk);
                    const halfPk = sPk.endMinutes <= 585 ? regPkDay.filter((s) => s.endMinutes <= 585) : regPkDay.filter((s) => s.startMinutes >= 615);
                    const idxPk = halfPk.findIndex((s) => s.slotId === sPk.slotId);
                    const c2ScU = (c2.subjectCode || '').trim().toUpperCase();
                    for (const adjOff of [-1, 1]) {
                      const candAdj = idxPk >= 0 ? halfPk[idxPk + adjOff] : undefined;
                      if (!candAdj) continue;
                      const candCell = grid[grade]?.[dPk]?.[candAdj.slotId];
                      if (!candCell || candCell.isLocked || candCell.subjectCode === 'PN' || candCell.subjectCode === 'PJ' || candCell.subjectCode === 'PK') continue;
                      if ((candCell.subjectCode || '').trim().toUpperCase() === c2ScU) continue;
                      const nextIdx = idxPk + 2 * adjOff;
                      if (nextIdx < 0 || nextIdx >= halfPk.length) continue;
                      if ((grid[grade]?.[dPk]?.[halfPk[nextIdx].slotId]?.subjectCode || '').trim().toUpperCase() !== c2ScU) continue;
                      grid[grade][dPk][sPk.slotId] = candCell;
                      grid[grade][dPk][candAdj.slotId] = c2;
                      const okPack = isDayLayoutNonWorsening([bPk, bPj], [getDayLayoutBreakdown(grade, dPk), getDayLayoutBreakdown(grade, dPj)]);
                      grid[grade][dPk][candAdj.slotId] = candCell;
                      grid[grade][dPk][sPk.slotId] = c2;
                      if (okPack) {
                        cleanBase = true;
                        packAdjSlot = candAdj;
                        packAdjCell = candCell;
                        break;
                      }
                    }
                  }
                  grid[grade][dPk][sPk.slotId] = pkCell;
                  grid[grade][dPj][sPj.slotId] = c2;
                  if (!cleanBase) continue;

                  const blockers: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
                  const seenPkBlk = new Set<string>();
                  const checkBlk = (day: DayOfWeek, slot: SlotTimeInfo, cell: TimetableCell | null) => {
                    if (!cell || cell.subjectCode === 'PN') return;
                    const ts = cell === pkCell ? pkTs : getAllCellTeacherCodes(cell, normalizedPemCode);
                    for (let og = 1; og <= 6; og++) {
                      if (og === grade) continue;
                      for (const os of getAllActiveSlotsCached(og, day)) {
                        if (Math.max(os.startMinutes, slot.startMinutes) >= Math.min(os.endMinutes, slot.endMinutes)) continue;
                        const oc = grid[og]?.[day]?.[os.slotId];
                        if (!oc || oc.subjectCode === 'PN') continue;
                        if (ts.some((t) => getAllCellTeacherCodes(oc, normalizedPemCode).includes(t))) {
                          const bk = `${og}_${day}_${os.slotId}`;
                          if (!seenPkBlk.has(bk)) {
                            seenPkBlk.add(bk);
                            blockers.push({ og, day, os, oc });
                          }
                        }
                      }
                    }
                  };
                  checkBlk(dPj, sPj, pkCell);
                  if (packAdjSlot && packAdjCell) {
                    checkBlk(dPk, sPk, packAdjCell);
                    checkBlk(dPk, packAdjSlot, c2);
                  } else {
                    checkBlk(dPk, sPk, c2);
                  }
                  if (blockers.length === 0) continue;
                  const blkOg = blockers[0].og;
                  const blkDay = blockers[0].day;
                  const blkSubU = (blockers[0].oc.subjectCode || '').trim().toUpperCase();
                  if (!blockers.every((b) => b.og === blkOg && b.day === blkDay && (b.oc.subjectCode || '').trim().toUpperCase() === blkSubU)) {
                    continue;
                  }
                  const regOgPk = getRegIds(blkOg, blkDay);
                  const blkPkIdxs = blockers.map((b) => regOgPk.findIndex((s) => s.slotId === b.os.slotId));
                  if (blkPkIdxs.some((x) => x < 0)) continue;
                  let pMin = Math.min(...blkPkIdxs);
                  let pMax = Math.max(...blkPkIdxs);
                  const pHalf = regOgPk[pMin].endMinutes <= 585;
                  if (regOgPk.slice(pMin, pMax + 1).some((s) => (s.endMinutes <= 585) !== pHalf)) continue;
                  while (pMin > 0 && (regOgPk[pMin - 1].endMinutes <= 585) === pHalf && (grid[blkOg]?.[blkDay]?.[regOgPk[pMin - 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkSubU) pMin--;
                  while (pMax + 1 < regOgPk.length && (regOgPk[pMax + 1].endMinutes <= 585) === pHalf && (grid[blkOg]?.[blkDay]?.[regOgPk[pMax + 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkSubU) pMax++;
                  const blkSlots = regOgPk.slice(pMin, pMax + 1);
                  const blkLen = blkSlots.length;
                  if (blkLen < 1 || blkLen > 3) continue;
                  const blkCells = blkSlots.map((s) => grid[blkOg]?.[blkDay]?.[s.slotId]);
                  if (
                    blkCells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK') ||
                    (blkDay === 'SELASA' && blkSlots.some((s) => s.slotId === 'W1')) ||
                    (blkOg === 1 && blkDay !== 'JUMAAT' && blkSlots.some((s) => s.slotId === 'W5'))
                  ) {
                    continue;
                  }

                  const beforePjOg = getPjPkPenaltyForGrade(grid, blkOg);
                  for (const d3 of DAYS_OF_WEEK) {
                    if (fixedPk || pkLibOps > 1200) break;
                    if (blkLen === 1 && d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, blkDay, blkCells[0])) continue;
                    const reg3 = getRegIds(blkOg, d3);
                    const bOg1 = getDayLayoutBreakdown(blkOg, blkDay);
                    const bOg2 = d3 === blkDay ? null : getDayLayoutBreakdown(blkOg, d3);
                    for (let j3 = 0; j3 + blkLen - 1 < reg3.length; j3++) {
                      if (++pkLibOps > 1200) break;
                      const dstSlots = reg3.slice(j3, j3 + blkLen);
                      if (dstSlots.some((s, idx) => idx > 0 && (s.endMinutes <= 585) !== (dstSlots[0].endMinutes <= 585))) continue;
                      if (d3 === blkDay && dstSlots.some((s) => blkSlots.some((bs) => bs.slotId === s.slotId))) continue;
                      if (d3 === 'SELASA' && dstSlots.some((s) => s.slotId === 'W1')) continue;
                      const dstCells = dstSlots.map((s) => grid[blkOg]?.[d3]?.[s.slotId] || null);
                      if (
                        dstCells.some(
                          (c) =>
                            c &&
                            (c.isLocked ||
                              c.subjectCode === 'PN' ||
                              c.subjectCode === 'PJ' ||
                              c.subjectCode === 'PK' ||
                              (d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, d3, c)))
                        )
                      ) {
                        continue;
                      }
                      if (blkLen >= 2) {
                        const prevDst = j3 > 0 && (reg3[j3 - 1].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) ? (grid[blkOg]?.[d3]?.[reg3[j3 - 1].slotId]?.subjectCode || '').trim().toUpperCase() : '';
                        const nextDst = j3 + blkLen < reg3.length && (reg3[j3 + blkLen].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) ? (grid[blkOg]?.[d3]?.[reg3[j3 + blkLen].slotId]?.subjectCode || '').trim().toUpperCase() : '';
                        if (prevDst && dstCells[0] && prevDst === (dstCells[0].subjectCode || '').trim().toUpperCase()) continue;
                        if (nextDst && dstCells[blkLen - 1] && nextDst === (dstCells[blkLen - 1]!.subjectCode || '').trim().toUpperCase()) continue;
                      }
                      const coords = [
                        { grade, day: dPk, slot: sPk },
                        ...(packAdjSlot ? [{ grade, day: dPk, slot: packAdjSlot }] : []),
                        { grade, day: dPj, slot: sPj },
                        ...blkSlots.map((bs) => ({ grade: blkOg, day: blkDay, slot: bs })),
                        ...dstSlots.map((ds) => ({ grade: blkOg, day: d3, slot: ds })),
                      ];
                      const pkAff3 = Array.from(new Set([
                        ...pkTs,
                        ...(c2 ? getAllCellTeacherCodes(c2, normalizedPemCode) : []),
                        ...(packAdjCell ? getAllCellTeacherCodes(packAdjCell, normalizedPemCode) : []),
                        ...blkCells.flatMap((c) => getAllCellTeacherCodes(c!, normalizedPemCode)),
                        ...dstCells.flatMap((c) => (c ? getAllCellTeacherCodes(c, normalizedPemCode) : [])),
                      ]));
                      const pkTouch3 = Array.from(new Set([dPk, dPj, blkDay, d3]));
                      const pkSnap3 = captureTeacherSafetySnap(pkAff3, pkTouch3);
                      const bLoc = sumLocalClashes(coords);
                      if (packAdjSlot && packAdjCell) {
                        grid[grade][dPk][sPk.slotId] = packAdjCell;
                        grid[grade][dPk][packAdjSlot.slotId] = c2;
                      } else {
                        grid[grade][dPk][sPk.slotId] = c2;
                      }
                      grid[grade][dPj][sPj.slotId] = pkCell;
                      blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = dstCells[idx]; });
                      dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = blkCells[idx]!; });
                      const aOg1 = getDayLayoutBreakdown(blkOg, blkDay);
                      const aOg2 = d3 === blkDay ? null : getDayLayoutBreakdown(blkOg, d3);
                      const ogOk =
                        isDayLayoutNonWorsening([bPk, bPj], [getDayLayoutBreakdown(grade, dPk), getDayLayoutBreakdown(grade, dPj)]) &&
                        isDayLayoutNonWorsening(bOg2 ? [bOg1, bOg2] : [bOg1], aOg2 ? [aOg1, aOg2] : [aOg1]) &&
                        getPjPkPenaltyForGrade(grid, blkOg) <= beforePjOg;
                      if (ogOk && sumLocalClashes(coords) <= bLoc && isStreak6OrOver8Safe(pkAff3, pkTouch3, pkSnap3.over8, pkSnap3.streak6, pkSnap3.excess, allowTempStreak6Pk)) {
                        fixedCount++;
                        fixedPk = true;
                        break;
                      }
                      grid[grade][dPk][sPk.slotId] = pkCell;
                      if (packAdjSlot && packAdjCell) {
                        grid[grade][dPk][packAdjSlot.slotId] = packAdjCell;
                      }
                      grid[grade][dPj][sPj.slotId] = c2;
                      blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = blkCells[idx]!; });
                      dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = dstCells[idx]; });
                    }
                  }
                }
              }
            }

            // Fallback: Relocate one of `grade`'s PJ periods (keeping W1/W2 & >=1-day gap) onto `dPk` so PK is on a PJ day!
            if (!fixedPk && pjDays.length <= 2) {
              for (const dPjSrc of pjDays) {
                if (fixedPk) break;
                const regPjSrc = getRegIds(grade, dPjSrc);
                const sPjSrc = regPjSrc.find((s) => (grid[grade]?.[dPjSrc]?.[s.slotId]?.subjectCode || '').toUpperCase() === 'PJ');
                const pjCellSrc = sPjSrc ? grid[grade]?.[dPjSrc]?.[sPjSrc.slotId] : null;
                if (!sPjSrc || !pjCellSrc) continue;
                const bSrc = getDayLayoutBreakdown(grade, dPjSrc);
                const bPkDay = getDayLayoutBreakdown(grade, dPk);
                const regPkW = getRegIds(grade, dPk).filter((s) => s.slotId === 'W1' || s.slotId === 'W2');
                for (const sTarget of regPkW) {
                  if (fixedPk) break;
                  if (dPk === 'SELASA' && sTarget.slotId === 'W1') continue;
                  const occTarget = grid[grade]?.[dPk]?.[sTarget.slotId] || null;
                  if (
                    occTarget &&
                    (occTarget.isLocked ||
                      occTarget.subjectCode === 'PN' ||
                      occTarget.subjectCode === 'PJ' ||
                      occTarget.subjectCode === 'PK' ||
                      isBreakingTwoPeriodPmPaiFast(grade, dPk, occTarget))
                  )
                    continue;
                  const coordsPj = [
                    { grade, day: dPjSrc, slot: sPjSrc },
                    { grade, day: dPk, slot: sTarget },
                  ];
                  const pjAff = Array.from(new Set([...getAllCellTeacherCodes(pjCellSrc, normalizedPemCode), ...(occTarget ? getAllCellTeacherCodes(occTarget, normalizedPemCode) : [])]));
                  const pjSnap = captureTeacherSafetySnap(pjAff, [dPjSrc, dPk]);
                  const bLoc = sumLocalClashes(coordsPj);
                  grid[grade][dPjSrc][sPjSrc.slotId] = occTarget;
                  grid[grade][dPk][sTarget.slotId] = pjCellSrc;
                  const cleanPj =
                    !isPjPlacementInvalid(grid, grade, dPk, sTarget.slotId, pjCellSrc) &&
                    getPjPkPenaltyForGrade(grid, grade) === 0 &&
                    isDayLayoutNonWorsening([bSrc, bPkDay], [getDayLayoutBreakdown(grade, dPjSrc), getDayLayoutBreakdown(grade, dPk)]);
                  if (cleanPj && sumLocalClashes(coordsPj) <= bLoc && isStreak6OrOver8Safe(pjAff, [dPjSrc, dPk], pjSnap.over8, pjSnap.streak6, pjSnap.excess, allowTempStreak6Pk)) {
                    fixedCount++;
                    fixedPk = true;
                    break;
                  }
                  grid[grade][dPjSrc][sPjSrc.slotId] = pjCellSrc;
                  grid[grade][dPk][sTarget.slotId] = occTarget;
                }
              }
            }
          }
        }
      }
    }
  }

  // Phase 1E: Consolidate fragmented PM/PAI singles ([1]+[1] -> [2]) without increasing clashes, streaks >=6, or layout/PJ violations
  {
    const phase1EStart = Date.now();
    const PHASE1E_BUDGET_MS = 350;
    const isPmPaiCode = (raw: string | undefined): boolean => {
      const u = (raw || '').trim().toUpperCase();
      return u === 'PM/PAI' || u === 'PM' || u === 'PAI';
    };

    for (let pass = 0; pass < 12; pass++) {
      if (Date.now() - phase1EStart > PHASE1E_BUDGET_MS) break;
      let consolidated = false;

      for (let grade = 1; grade <= 6 && !consolidated; grade++) {
        const singlePmDays: Array<{ day: DayOfWeek; slot: SlotTimeInfo; regIdx: number; cell: TimetableCell }> = [];
        for (const d of DAYS_OF_WEEK) {
          const reg = getRegSlotsCached(grade, d);
          const pmSlots: Array<{ slot: SlotTimeInfo; regIdx: number; cell: TimetableCell }> = [];
          reg.forEach((s, idx) => {
            const c = grid[grade]?.[d]?.[s.slotId];
            if (c && isPmPaiCode(c.subjectCode)) pmSlots.push({ slot: s, regIdx: idx, cell: c });
          });
          if (pmSlots.length === 1) {
            singlePmDays.push({ day: d, ...pmSlots[0] });
          }
        }
        if (singlePmDays.length < 2) continue;

        const beforePj = getPjPkPenaltyForGrade(grid, grade);

        // Pass 1E-A: Move single PM/PAI from d2 adjacent to single PM/PAI on d1
        for (let a = 0; a < singlePmDays.length && !consolidated; a++) {
          const p1 = singlePmDays[a];
          const reg1 = getRegSlotsCached(grade, p1.day);
          const adjIndices = [p1.regIdx - 1, p1.regIdx + 1].filter(
            (idx) =>
              idx >= 0 &&
              idx < reg1.length &&
              (reg1[idx].endMinutes <= 585) === (p1.slot.endMinutes <= 585)
          );
          for (const adjIdx of adjIndices) {
            if (consolidated) break;
            const sAdj = reg1[adjIdx];
            if (p1.day === 'SELASA' && sAdj.slotId === 'W1') continue;
            const cAdj = grid[grade]?.[p1.day]?.[sAdj.slotId] || null;
            if (cAdj && (cAdj.isLocked || cAdj.subjectCode === 'PN' || cAdj.subjectCode === 'PJ' || cAdj.subjectCode === 'PK'))
              continue;

            for (let b = 0; b < singlePmDays.length && !consolidated; b++) {
              if (b === a) continue;
              const p2 = singlePmDays[b];
              const beforeB1 = getDayLayoutBreakdown(grade, p1.day);
              const beforeB2 = getDayLayoutBreakdown(grade, p2.day);
              const coords = [
                { grade, day: p1.day, slot: sAdj },
                { grade, day: p2.day, slot: p2.slot },
              ];
              const beforeLocal = sumLocalClashes(coords);
              const affTeachers = Array.from(
                new Set([
                  ...getAllCellTeacherCodes(p2.cell, normalizedPemCode),
                  ...(cAdj ? getAllCellTeacherCodes(cAdj, normalizedPemCode) : []),
                ])
              );
              const snap1eA = captureTeacherSafetySnap(affTeachers, [p1.day, p2.day]);

              grid[grade][p1.day][sAdj.slotId] = p2.cell;
              grid[grade][p2.day][p2.slot.slotId] = cAdj;

              const layoutOk = isDayLayoutNonWorsening(
                [beforeB1, beforeB2],
                [getDayLayoutBreakdown(grade, p1.day), getDayLayoutBreakdown(grade, p2.day)]
              );
              const pjAfter = getPjPkPenaltyForGrade(grid, grade);
              const afterLocal = layoutOk && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

              if (
                layoutOk &&
                pjAfter <= beforePj &&
                afterLocal <= beforeLocal &&
                isStreak6OrOver8Safe(affTeachers, [p1.day, p2.day], snap1eA.over8, snap1eA.streak6, snap1eA.excess)
              ) {
                fixedCount++;
                consolidated = true;
                break;
              }

              grid[grade][p1.day][sAdj.slotId] = cAdj;
              grid[grade][p2.day][p2.slot.slotId] = p2.cell;
            }
          }
        }

        // Pass 1E-B: Relocate two single PM/PAI cells (d1,s1) & (d2,s2) together into a clean 2-slot window (d3, a3, b3)
        if (!consolidated) {
          const p1 = singlePmDays[0];
          const p2 = singlePmDays[1];
          const daySubCounts = new Map<string, number>();
          for (const d of DAYS_OF_WEEK) {
            for (const s of getRegSlotsCached(grade, d)) {
              const sc = (grid[grade]?.[d]?.[s.slotId]?.subjectCode || '').trim().toUpperCase();
              if (sc) daySubCounts.set(`${d}_${sc}`, (daySubCounts.get(`${d}_${sc}`) || 0) + 1);
            }
          }

          for (const d3 of DAYS_OF_WEEK) {
            if (consolidated || Date.now() - phase1EStart > PHASE1E_BUDGET_MS) break;
            if ((daySubCounts.get(`${d3}_PM/PAI`) || 0) > 0 || (daySubCounts.get(`${d3}_PM`) || 0) > 0 || (daySubCounts.get(`${d3}_PAI`) || 0) > 0)
              continue;
            const reg3 = getRegSlotsCached(grade, d3);
            for (let k = 0; k + 1 < reg3.length && !consolidated; k++) {
              const a3 = reg3[k];
              const b3 = reg3[k + 1];
              if ((a3.endMinutes <= 585) !== (b3.endMinutes <= 585)) continue;
              if (d3 === 'SELASA' && a3.slotId === 'W1') continue;
              const ca = grid[grade]?.[d3]?.[a3.slotId] || null;
              const cb = grid[grade]?.[d3]?.[b3.slotId] || null;
              if (ca && (ca.isLocked || ca.subjectCode === 'PN' || ca.subjectCode === 'PJ' || ca.subjectCode === 'PK'))
                continue;
              if (cb && (cb.isLocked || cb.subjectCode === 'PN' || cb.subjectCode === 'PJ' || cb.subjectCode === 'PK'))
                continue;
              if (ca && (daySubCounts.get(`${d3}_${ca.subjectCode.trim().toUpperCase()}`) || 0) >= 2) continue;
              if (cb && (daySubCounts.get(`${d3}_${cb.subjectCode.trim().toUpperCase()}`) || 0) >= 2) continue;

              const daySet = Array.from(new Set([p1.day, p2.day, d3]));
              const beforeBreakdowns = daySet.map((d) => getDayLayoutBreakdown(grade, d));
              const coords = [
                { grade, day: p1.day, slot: p1.slot },
                { grade, day: p2.day, slot: p2.slot },
                { grade, day: d3, slot: a3 },
                { grade, day: d3, slot: b3 },
              ];
              const beforeLocal = sumLocalClashes(coords);
              const affTeachers = Array.from(
                new Set([
                  ...getAllCellTeacherCodes(p1.cell, normalizedPemCode),
                  ...getAllCellTeacherCodes(p2.cell, normalizedPemCode),
                  ...(ca ? getAllCellTeacherCodes(ca, normalizedPemCode) : []),
                  ...(cb ? getAllCellTeacherCodes(cb, normalizedPemCode) : []),
                ])
              );
              const snap1eB = captureTeacherSafetySnap(affTeachers, daySet);

              const arrangements: Array<[TimetableCell | null, TimetableCell | null]> =
                ca?.subjectCode === cb?.subjectCode ? [[ca, cb]] : [[ca, cb], [cb, ca]];

              for (const [toP1, toP2] of arrangements) {
                grid[grade][d3][a3.slotId] = p1.cell;
                grid[grade][d3][b3.slotId] = p2.cell;
                grid[grade][p1.day][p1.slot.slotId] = toP1;
                grid[grade][p2.day][p2.slot.slotId] = toP2;

                const layoutOk = isDayLayoutNonWorsening(
                  beforeBreakdowns,
                  daySet.map((d) => getDayLayoutBreakdown(grade, d))
                );
                const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                const afterLocal = layoutOk && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                if (
                  layoutOk &&
                  pjAfter <= beforePj &&
                  afterLocal <= beforeLocal &&
                  isStreak6OrOver8Safe(affTeachers, daySet, snap1eB.over8, snap1eB.streak6, snap1eB.excess)
                ) {
                  fixedCount++;
                  consolidated = true;
                  break;
                }

                grid[grade][p1.day][p1.slot.slotId] = p1.cell;
                grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                grid[grade][d3][a3.slotId] = ca;
                grid[grade][d3][b3.slotId] = cb;
              }
            }
          }
        }

        // Pass 1E-A2: If p1 on p1.day is trapped next to a 2p block, slide a same-half-day 2p block on p1.day to open an adjacent slot, then swap p2 into it
        if (!consolidated) {
          for (let a = 0; a < singlePmDays.length && !consolidated; a++) {
            const p1 = singlePmDays[a];
            const reg1 = getRegSlotsCached(grade, p1.day);
            const p1Pre = p1.slot.endMinutes <= 585;
            const halfIndices = reg1.map((s, idx) => ({ s, idx })).filter((x) => (x.s.endMinutes <= 585) === p1Pre);
            if (halfIndices.length < 3) continue;
            const halfPos = halfIndices.findIndex((x) => x.idx === p1.regIdx);
            if (halfPos < 0) continue;

            for (const dir of [-1, 1] as const) {
              if (consolidated) break;
              const adj1Pos = halfPos + dir;
              const adj2Pos = halfPos + dir * 2;
              const adj3Pos = halfPos + dir * 3;
              if (adj2Pos < 0 || adj2Pos >= halfIndices.length) continue;
              const s1Adj = halfIndices[adj1Pos].s;
              const s2Adj = halfIndices[adj2Pos].s;
              if (p1.day === 'SELASA' && (s1Adj.slotId === 'W1' || s2Adj.slotId === 'W1')) continue;
              const c1Adj = grid[grade]?.[p1.day]?.[s1Adj.slotId] || null;
              const c2Adj = grid[grade]?.[p1.day]?.[s2Adj.slotId] || null;
              if (!c1Adj || !c2Adj || c1Adj.isLocked || c2Adj.isLocked || c1Adj.subjectCode === 'PN' || c2Adj.subjectCode === 'PN')
                continue;
              if (c1Adj.subjectCode !== c2Adj.subjectCode || c1Adj.subjectCode === 'PJ' || c1Adj.subjectCode === 'PK')
                continue;

              // Case i: 2p block [s1Adj, s2Adj], check adjacent single/empty slot s3Adj to receive shifted 2p block [s2Adj, s3Adj] while p2 takes s1Adj!
              if (adj3Pos >= 0 && adj3Pos < halfIndices.length) {
                const s3Adj = halfIndices[adj3Pos].s;
                const c3Adj = grid[grade]?.[p1.day]?.[s3Adj.slotId] || null;
                const canUseC3 =
                  !(p1.day === 'SELASA' && s3Adj.slotId === 'W1') &&
                  (!c3Adj ||
                    (!c3Adj.isLocked &&
                      c3Adj.subjectCode !== 'PN' &&
                      c3Adj.subjectCode !== 'PJ' &&
                      c3Adj.subjectCode !== 'PK' &&
                      !isBreakingTwoPeriodPmPaiFast(grade, p1.day, c3Adj) &&
                      c3Adj.subjectCode !== c1Adj.subjectCode));
                if (canUseC3) {
                  for (let b = 0; b < singlePmDays.length && !consolidated; b++) {
                    if (b === a) continue;
                    const p2 = singlePmDays[b];
                    const beforeViol =
                      countDaySubjectLayoutViolations(grade, p1.day) + countDaySubjectLayoutViolations(grade, p2.day);
                    const coords = [
                      { grade, day: p1.day, slot: s1Adj },
                      { grade, day: p1.day, slot: s2Adj },
                      { grade, day: p1.day, slot: s3Adj },
                      { grade, day: p2.day, slot: p2.slot },
                    ];
                    const beforeLocal = sumLocalClashes(coords);
                    const affTeachers = Array.from(
                      new Set([
                        ...getAllCellTeacherCodes(p2.cell, normalizedPemCode),
                        ...getAllCellTeacherCodes(c1Adj, normalizedPemCode),
                        ...(c3Adj ? getAllCellTeacherCodes(c3Adj, normalizedPemCode) : []),
                      ])
                    );
                    const snap1eA2i = captureTeacherSafetySnap(affTeachers, [p1.day, p2.day]);

                    grid[grade][p1.day][s1Adj.slotId] = p2.cell;
                    grid[grade][p1.day][s2Adj.slotId] = c1Adj;
                    grid[grade][p1.day][s3Adj.slotId] = c2Adj;
                    grid[grade][p2.day][p2.slot.slotId] = c3Adj;

                    const afterViol =
                      countDaySubjectLayoutViolations(grade, p1.day) + countDaySubjectLayoutViolations(grade, p2.day);
                    const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                    const afterLocal =
                      afterViol <= beforeViol && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                    if (
                      afterViol <= beforeViol &&
                      pjAfter <= beforePj &&
                      afterLocal <= beforeLocal &&
                      isStreak6OrOver8Safe(affTeachers, [p1.day, p2.day], snap1eA2i.over8, snap1eA2i.streak6, snap1eA2i.excess)
                    ) {
                      fixedCount++;
                      consolidated = true;
                      break;
                    }

                    grid[grade][p1.day][s1Adj.slotId] = c1Adj;
                    grid[grade][p1.day][s2Adj.slotId] = c2Adj;
                    grid[grade][p1.day][s3Adj.slotId] = c3Adj;
                    grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                  }
                }
              }

              // Case ii: Shift 2p block [s1Adj, s2Adj] onto [p1.slot, s1Adj] so p1 sits at s2Adj next to s3Adj (or end), OR swap p1 across [s1Adj, s2Adj] so p1 lands next to s3Adj!
              if (!consolidated && adj3Pos >= 0 && adj3Pos < halfIndices.length) {
                const s3Adj = halfIndices[adj3Pos].s;
                const c3Adj = grid[grade]?.[p1.day]?.[s3Adj.slotId] || null;
                if (
                  !(p1.day === 'SELASA' && s3Adj.slotId === 'W1') &&
                  (!c3Adj ||
                    (!c3Adj.isLocked &&
                      c3Adj.subjectCode !== 'PN' &&
                      c3Adj.subjectCode !== 'PJ' &&
                      c3Adj.subjectCode !== 'PK' &&
                      !isBreakingTwoPeriodPmPaiFast(grade, p1.day, c3Adj)))
                ) {
                  for (let b = 0; b < singlePmDays.length && !consolidated; b++) {
                    if (b === a) continue;
                    const p2 = singlePmDays[b];
                    const beforeViol =
                      countDaySubjectLayoutViolations(grade, p1.day) + countDaySubjectLayoutViolations(grade, p2.day);
                    const coords = [
                      { grade, day: p1.day, slot: p1.slot },
                      { grade, day: p1.day, slot: s1Adj },
                      { grade, day: p1.day, slot: s2Adj },
                      { grade, day: p1.day, slot: s3Adj },
                      { grade, day: p2.day, slot: p2.slot },
                    ];
                    const beforeLocal = sumLocalClashes(coords);
                    const affTeachers = Array.from(
                      new Set([
                        ...getAllCellTeacherCodes(p1.cell, normalizedPemCode),
                        ...getAllCellTeacherCodes(p2.cell, normalizedPemCode),
                        ...getAllCellTeacherCodes(c1Adj, normalizedPemCode),
                        ...(c3Adj ? getAllCellTeacherCodes(c3Adj, normalizedPemCode) : []),
                      ])
                    );
                    const snap1eA2ii = captureTeacherSafetySnap(affTeachers, [p1.day, p2.day]);

                    grid[grade][p1.day][p1.slot.slotId] = c1Adj;
                    grid[grade][p1.day][s1Adj.slotId] = c2Adj;
                    grid[grade][p1.day][s2Adj.slotId] = p1.cell;
                    grid[grade][p1.day][s3Adj.slotId] = p2.cell;
                    grid[grade][p2.day][p2.slot.slotId] = c3Adj;

                    const afterViol =
                      countDaySubjectLayoutViolations(grade, p1.day) + countDaySubjectLayoutViolations(grade, p2.day);
                    const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                    const afterLocal =
                      afterViol <= beforeViol && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                    if (
                      afterViol <= beforeViol &&
                      pjAfter <= beforePj &&
                      afterLocal <= beforeLocal &&
                      isStreak6OrOver8Safe(affTeachers, [p1.day, p2.day], snap1eA2ii.over8, snap1eA2ii.streak6, snap1eA2ii.excess)
                    ) {
                      fixedCount++;
                      consolidated = true;
                      break;
                    }

                    grid[grade][p1.day][p1.slot.slotId] = p1.cell;
                    grid[grade][p1.day][s1Adj.slotId] = c1Adj;
                    grid[grade][p1.day][s2Adj.slotId] = c2Adj;
                    grid[grade][p1.day][s3Adj.slotId] = c3Adj;
                    grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                  }
                }
              }
            }
          }
        }

        // Pass 1E-C: 3-way cycle [p1@(d1,s1)->(d2,sAdj), cAdj@(d2,sAdj)->(d3,s3), c3@(d3,s3)->(d1,s1)] when direct 1E-A hits subject daily cap on d1
        if (!consolidated) {
          let ops1e = 0;
          for (let a = 0; a < singlePmDays.length && !consolidated && ops1e < 600; a++) {
            const p1 = singlePmDays[a];
            for (let b = 0; b < singlePmDays.length && !consolidated && ops1e < 600; b++) {
              if (b === a) continue;
              const p2 = singlePmDays[b];
              const reg2 = getRegSlotsCached(grade, p2.day);
              const adjIndices = [p2.regIdx - 1, p2.regIdx + 1].filter(
                (idx) =>
                  idx >= 0 &&
                  idx < reg2.length &&
                  (reg2[idx].endMinutes <= 585) === (p2.slot.endMinutes <= 585)
              );
              for (const adjIdx of adjIndices) {
                if (consolidated || ops1e >= 600) break;
                const sAdj = reg2[adjIdx];
                if (p2.day === 'SELASA' && sAdj.slotId === 'W1') continue;
                const cAdj = grid[grade]?.[p2.day]?.[sAdj.slotId] || null;
                if (
                  !cAdj ||
                  cAdj.isLocked ||
                  cAdj.subjectCode === 'PN' ||
                  cAdj.subjectCode === 'PJ' ||
                  cAdj.subjectCode === 'PK' ||
                  isBreakingTwoPeriodPmPaiFast(grade, p2.day, cAdj)
                ) {
                  continue;
                }
                for (const d3 of DAYS_OF_WEEK) {
                  if (consolidated || ops1e >= 600) break;
                  if (d3 === p1.day || d3 === p2.day) continue;
                  for (const s3 of getRegSlotsCached(grade, d3)) {
                    if (++ops1e > 600) break;
                    if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                    const c3 = grid[grade]?.[d3]?.[s3.slotId] || null;
                    if (
                      c3 &&
                      (c3.isLocked ||
                        c3.subjectCode === 'PN' ||
                        c3.subjectCode === 'PJ' ||
                        c3.subjectCode === 'PK' ||
                        isPmPaiCodeFast(c3.subjectCode))
                    ) {
                      continue;
                    }
                    const daySet: DayOfWeek[] = [p1.day, p2.day, d3];
                    const beforeViol = daySet.reduce((acc, d) => acc + countDaySubjectLayoutViolations(grade, d), 0);
                    const coords = [
                      { grade, day: p1.day, slot: p1.slot },
                      { grade, day: p2.day, slot: sAdj },
                      { grade, day: d3, slot: s3 },
                    ];
                    const beforeLocal = sumLocalClashes(coords);
                    const affTeachers = Array.from(
                      new Set([
                        ...getAllCellTeacherCodes(p1.cell, normalizedPemCode),
                        ...getAllCellTeacherCodes(cAdj, normalizedPemCode),
                        ...(c3 ? getAllCellTeacherCodes(c3, normalizedPemCode) : []),
                      ])
                    );
                    const snap1eC = captureTeacherSafetySnap(affTeachers, daySet);

                    grid[grade][p2.day][sAdj.slotId] = p1.cell;
                    grid[grade][d3][s3.slotId] = cAdj;
                    grid[grade][p1.day][p1.slot.slotId] = c3;

                    const afterViol = daySet.reduce((acc, d) => acc + countDaySubjectLayoutViolations(grade, d), 0);
                    const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                    const afterLocal =
                      afterViol <= beforeViol && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                    if (
                      afterViol <= beforeViol &&
                      pjAfter <= beforePj &&
                      afterLocal <= beforeLocal &&
                      isStreak6OrOver8Safe(affTeachers, daySet, snap1eC.over8, snap1eC.streak6, snap1eC.excess)
                    ) {
                      fixedCount++;
                      consolidated = true;
                      break;
                    }

                    grid[grade][p1.day][p1.slot.slotId] = p1.cell;
                    grid[grade][p2.day][sAdj.slotId] = cAdj;
                    grid[grade][d3][s3.slotId] = c3;
                  }
                }
              }
            }
          }
        }
      }
      if (!consolidated) break;
    }
  }

  // Pass 1E-5P: Enforce Strict 2+3 Split for 5-Period Subjects (PM/PAI, PM, PAI, BI, SN, AM, BM, MT)
  {
    const phase5pStart = Date.now();
    const PHASE5P_BUDGET_MS = 550;
    const normalize5pKey = (raw: string | undefined): string => {
      const u = (raw || '').trim().toUpperCase();
      if (u === 'PM' || u === 'PAI' || u === 'PM/PAI') return 'PM/PAI';
      return u;
    };
    const prioritySubjects = new Set(['PM/PAI', 'BI', 'SN', 'AM', 'BM', 'MT']);
    for (let pass5p = 0; pass5p < 14; pass5p++) {
      if (Date.now() - phase5pStart > PHASE5P_BUDGET_MS) break;
      let consolidated5p = false;

      for (let grade = 1; grade <= 6 && !consolidated5p; grade++) {
        const bySubj = new Map<string, Array<{ day: DayOfWeek; slot: SlotTimeInfo; regIdx: number; cell: TimetableCell }>>();
        for (const d of DAYS_OF_WEEK) {
          const reg = getRegSlotsCached(grade, d);
          reg.forEach((s, regIdx) => {
            const c = grid[grade]?.[d]?.[s.slotId];
            if (!c || c.isLocked || c.subjectCode === 'PN') return;
            const key = normalize5pKey(c.subjectCode);
            if (!prioritySubjects.has(key)) return;
            const list = bySubj.get(key) || [];
            list.push({ day: d, slot: s, regIdx, cell: c });
            bySubj.set(key, list);
          });
        }

        const orderedKeys = Array.from(bySubj.keys()).sort((a, b) => {
          const pa = a === 'PM/PAI' ? 0 : a === 'BI' ? 1 : 2;
          const pb = b === 'PM/PAI' ? 0 : b === 'BI' ? 1 : 2;
          return pa - pb;
        });

        for (const subjKey of orderedKeys) {
          if (consolidated5p) break;
          const allEntries = bySubj.get(subjKey) || [];
          if (allEntries.length !== 5) continue;

          const dayMap = new Map<DayOfWeek, Array<{ day: DayOfWeek; slot: SlotTimeInfo; regIdx: number; cell: TimetableCell }>>();
          for (const ent of allEntries) {
            const arr = dayMap.get(ent.day) || [];
            arr.push(ent);
            dayMap.set(ent.day, arr);
          }

          const daySizes = Array.from(dayMap.entries()).map(([d, arr]) => ({ day: d, entries: arr, len: arr.length }));
          // Ideal is exactly 2 days with lengths [3, 2]
          if (daySizes.length === 2 && daySizes.every((ds) => ds.len === 2 || ds.len === 3)) continue;

          // Sort donor days smallest first (1-period day first, or 2-period day)
          const donors = [...daySizes]
            .filter((ds) => ds.len <= 2)
            .sort((a, b) => a.len - b.len);
          // Target days: prefer len === 2 (turning 2->3), or len === 1 (turning 1->2)
          const targets = [...daySizes]
            .filter((ds) => ds.len >= 1 && ds.len <= 2)
            .sort((a, b) => b.len - a.len);

          const beforePj = getPjPkPenaltyForGrade(grid, grade);

          for (const donor of donors) {
            if (consolidated5p) break;
            // Only move an edge slot if donor has 2 periods so we don't break contiguity
            const donorSlots =
              donor.entries.length === 1
                ? [donor.entries[0]]
                : [donor.entries[0], donor.entries[donor.entries.length - 1]];

            for (const p1 of donorSlots) {
              if (consolidated5p) break;
              for (const tgt of targets) {
                if (consolidated5p) break;
                if (tgt.day === donor.day) continue;
                const d2 = tgt.day;
                const reg2 = getRegSlotsCached(grade, d2);
                const sortedTgt = [...tgt.entries].sort((a, b) => a.regIdx - b.regIdx);
                const minIdx = sortedTgt[0].regIdx;
                const maxIdx = sortedTgt[sortedTgt.length - 1].regIdx;
                const tgtIsPre = sortedTgt[0].slot.endMinutes <= 585;

                const adjIndices = [minIdx - 1, maxIdx + 1].filter(
                  (idx) => idx >= 0 && idx < reg2.length && (reg2[idx].endMinutes <= 585) === tgtIsPre
                );

                for (const adjIdx of adjIndices) {
                  if (consolidated5p) break;
                  const sAdj = reg2[adjIdx];
                  if (d2 === 'SELASA' && sAdj.slotId === 'W1') continue;
                  const cAdj = grid[grade]?.[d2]?.[sAdj.slotId] || null;
                  if (
                    cAdj &&
                    (cAdj.isLocked ||
                      cAdj.subjectCode === 'PN' ||
                      cAdj.subjectCode === 'PJ' ||
                      cAdj.subjectCode === 'PK' ||
                      normalize5pKey(cAdj.subjectCode) === subjKey ||
                      isBreakingTwoPeriodPmPaiFast(grade, d2, cAdj))
                  ) {
                    continue;
                  }

                  // Attempt 1: Direct 1-slot swap p1@(donor.day, p1.slot) <-> cAdj@(d2, sAdj)
                  const beforeB1 = getDayLayoutBreakdown(grade, donor.day);
                  const beforeB2 = getDayLayoutBreakdown(grade, d2);
                  const coords = [
                    { grade, day: donor.day, slot: p1.slot },
                    { grade, day: d2, slot: sAdj },
                  ];
                  const beforeLocal = sumLocalClashes(coords);
                  const affTeachers = Array.from(
                    new Set([
                      ...getAllCellTeacherCodes(p1.cell, normalizedPemCode),
                      ...(cAdj ? getAllCellTeacherCodes(cAdj, normalizedPemCode) : []),
                    ])
                  );
                  const snap5pA = captureTeacherSafetySnap(affTeachers, [donor.day, d2]);

                  grid[grade][donor.day][p1.slot.slotId] = cAdj;
                  grid[grade][d2][sAdj.slotId] = p1.cell;

                  const layoutOk5p = isDayLayoutNonWorsening(
                    [beforeB1, beforeB2],
                    [getDayLayoutBreakdown(grade, donor.day), getDayLayoutBreakdown(grade, d2)]
                  );
                  const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                  const afterLocal = layoutOk5p && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                  if (
                    layoutOk5p &&
                    pjAfter <= beforePj &&
                    afterLocal <= beforeLocal &&
                    isStreak6OrOver8Safe(affTeachers, [donor.day, d2], snap5pA.over8, snap5pA.streak6, snap5pA.excess)
                  ) {
                    fixedCount++;
                    consolidated5p = true;
                    break;
                  }

                  // Attempt 2: Cross-Grade 1-Blocker Liberation if swap created exactly 1 cross-grade clash
                  if (layoutOk5p && pjAfter <= beforePj && afterLocal > beforeLocal) {
                    const crossBlockers: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
                    const gatherBlk = (day: DayOfWeek, slot: SlotTimeInfo, cell: TimetableCell | null) => {
                      if (!cell || cell.subjectCode === 'PN') return;
                      const ts = getAllCellTeacherCodes(cell, normalizedPemCode);
                      for (let og = 1; og <= 6; og++) {
                        if (og === grade) continue;
                        for (const os of getAllActiveSlotsCached(og, day)) {
                          if (Math.max(os.startMinutes, slot.startMinutes) >= Math.min(os.endMinutes, slot.endMinutes))
                            continue;
                          const oc = grid[og]?.[day]?.[os.slotId];
                          if (!oc || oc.subjectCode === 'PN') continue;
                          if (ts.some((t) => getAllCellTeacherCodes(oc, normalizedPemCode).includes(t))) {
                            crossBlockers.push({ og, day, os, oc });
                          }
                        }
                      }
                    };
                    gatherBlk(d2, sAdj, p1.cell);
                    gatherBlk(donor.day, p1.slot, cAdj);

                    grid[grade][donor.day][p1.slot.slotId] = p1.cell;
                    grid[grade][d2][sAdj.slotId] = cAdj;

                    if (crossBlockers.length === 1) {
                      const blk = crossBlockers[0];
                      if (
                        !blk.oc.isLocked &&
                        blk.oc.subjectCode !== 'PN' &&
                        blk.oc.subjectCode !== 'PJ' &&
                        blk.oc.subjectCode !== 'PK' &&
                        !(blk.day === 'SELASA' && blk.os.slotId === 'W1') &&
                        !(blk.og === 1 && blk.day !== 'JUMAAT' && blk.os.slotId === 'W5') &&
                        !isBreakingTwoPeriodPmPaiFast(blk.og, blk.day, blk.oc)
                      ) {
                        const beforePjOg = getPjPkPenaltyForGrade(grid, blk.og);
                        let ops5pLib = 0;
                        for (const d3 of DAYS_OF_WEEK) {
                          if (consolidated5p || ops5pLib > 350) break;
                          if (d3 === blk.day) continue;
                          const beforeViolOg =
                            countDaySubjectLayoutViolations(blk.og, blk.day) + countDaySubjectLayoutViolations(blk.og, d3);
                          for (const s3 of getRegSlotsCached(blk.og, d3)) {
                            if (++ops5pLib > 350) break;
                            if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                            const c3 = grid[blk.og]?.[d3]?.[s3.slotId] || null;
                            if (
                              c3 &&
                              (c3.isLocked ||
                                c3.subjectCode === 'PN' ||
                                c3.subjectCode === 'PJ' ||
                                c3.subjectCode === 'PK' ||
                                isBreakingTwoPeriodPmPaiFast(blk.og, d3, c3))
                            ) {
                              continue;
                            }
                            const libCoords = [
                              ...coords,
                              { grade: blk.og, day: blk.day, slot: blk.os },
                              { grade: blk.og, day: d3, slot: s3 },
                            ];
                            const libAff = Array.from(
                              new Set([
                                ...affTeachers,
                                ...getAllCellTeacherCodes(blk.oc, normalizedPemCode),
                                ...(c3 ? getAllCellTeacherCodes(c3, normalizedPemCode) : []),
                              ])
                            );
                            const touchDays = Array.from(new Set([donor.day, d2, blk.day, d3]));
                            const snap5pLib = captureTeacherSafetySnap(libAff, touchDays);
                            const beforeLibLocal = sumLocalClashes(libCoords);

                            grid[grade][donor.day][p1.slot.slotId] = cAdj;
                            grid[grade][d2][sAdj.slotId] = p1.cell;
                            grid[blk.og][blk.day][blk.os.slotId] = c3;
                            grid[blk.og][d3][s3.slotId] = blk.oc;

                            const afterViolOg =
                              countDaySubjectLayoutViolations(blk.og, blk.day) + countDaySubjectLayoutViolations(blk.og, d3);
                            const pjAfterOg = getPjPkPenaltyForGrade(grid, blk.og);
                            const afterLibLocal =
                              afterViolOg <= beforeViolOg && pjAfterOg <= beforePjOg ? sumLocalClashes(libCoords) : 9999;

                            if (
                              afterViolOg <= beforeViolOg &&
                              pjAfterOg <= beforePjOg &&
                              afterLibLocal <= beforeLibLocal &&
                              isStreak6OrOver8Safe(libAff, touchDays, snap5pLib.over8, snap5pLib.streak6, snap5pLib.excess)
                            ) {
                              fixedCount++;
                              consolidated5p = true;
                              break;
                            }

                            grid[grade][donor.day][p1.slot.slotId] = p1.cell;
                            grid[grade][d2][sAdj.slotId] = cAdj;
                            grid[blk.og][blk.day][blk.os.slotId] = blk.oc;
                            grid[blk.og][d3][s3.slotId] = c3;
                          }
                        }
                        if (consolidated5p) break;
                      }
                    }
                  } else {
                    grid[grade][donor.day][p1.slot.slotId] = p1.cell;
                    grid[grade][d2][sAdj.slotId] = cAdj;
                  }

                  // Attempt 3: 3-way cycle [p1@(donor.day, p1.slot)->(d2, sAdj), cAdj@(d2, sAdj)->(d3, s3), c3@(d3, s3)->(donor.day, p1.slot)]
                  if (cAdj) {
                    let cycOps5p = 0;
                    for (const d3 of DAYS_OF_WEEK) {
                      if (consolidated5p || cycOps5p > 350) break;
                      if (d3 === donor.day || d3 === d2) continue;
                      for (const s3 of getRegSlotsCached(grade, d3)) {
                        if (++cycOps5p > 350) break;
                        if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                        const c3 = grid[grade]?.[d3]?.[s3.slotId] || null;
                        if (
                          c3 &&
                          (c3.isLocked ||
                            c3.subjectCode === 'PN' ||
                            c3.subjectCode === 'PJ' ||
                            c3.subjectCode === 'PK' ||
                            normalize5pKey(c3.subjectCode) === subjKey)
                        ) {
                          continue;
                        }
                        const daySet: DayOfWeek[] = [donor.day, d2, d3];
                        const beforeCycBreakdowns = daySet.map((d) => getDayLayoutBreakdown(grade, d));
                        const cycCoords = [
                          { grade, day: donor.day, slot: p1.slot },
                          { grade, day: d2, slot: sAdj },
                          { grade, day: d3, slot: s3 },
                        ];
                        const beforeCycLocal = sumLocalClashes(cycCoords);
                        const cycAff = Array.from(
                          new Set([
                            ...getAllCellTeacherCodes(p1.cell, normalizedPemCode),
                            ...getAllCellTeacherCodes(cAdj, normalizedPemCode),
                            ...(c3 ? getAllCellTeacherCodes(c3, normalizedPemCode) : []),
                          ])
                        );
                        const snap5pCyc = captureTeacherSafetySnap(cycAff, daySet);

                        grid[grade][d2][sAdj.slotId] = p1.cell;
                        grid[grade][d3][s3.slotId] = cAdj;
                        grid[grade][donor.day][p1.slot.slotId] = c3;

                        const cycLayoutOk = isDayLayoutNonWorsening(
                          beforeCycBreakdowns,
                          daySet.map((d) => getDayLayoutBreakdown(grade, d))
                        );
                        const pjAfterCyc = getPjPkPenaltyForGrade(grid, grade);
                        const afterCycLocal = cycLayoutOk && pjAfterCyc <= beforePj ? sumLocalClashes(cycCoords) : 9999;

                        if (
                          cycLayoutOk &&
                          pjAfterCyc <= beforePj &&
                          afterCycLocal <= beforeCycLocal &&
                          isStreak6OrOver8Safe(cycAff, daySet, snap5pCyc.over8, snap5pCyc.streak6, snap5pCyc.excess)
                        ) {
                          fixedCount++;
                          consolidated5p = true;
                          break;
                        }

                        grid[grade][donor.day][p1.slot.slotId] = p1.cell;
                        grid[grade][d2][sAdj.slotId] = cAdj;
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
      if (!consolidated5p) break;
    }
  }

  // Phase 1F: Consolidate fragmented 2-period blocks ([1]+[1] -> [2]) for PSV, RBT, SEJ, MT
  // Guarantees 2-period blocks stay contiguous without increasing clashes, streaks >=6, cross-recess, or PJ/PK violations
  const consolidateTwoPeriodPairSubjects = (budgetMs: number = 650) => {
    const phase1FStart = Date.now();
    const PAIR_CONSOLIDATE_CODES = ['PSV', 'RBT', 'SEJ', 'MT'] as const;

    type PairBlock1F = {
      subjNorm: string;
      cells: TimetableCell[];
      teachers: string[];
    };
    const normSubj1F = (raw: string | undefined): string => {
      const u = (raw || '').trim().toUpperCase();
      return u === 'PM' || u === 'PAI' || u === 'PM/PAI' ? 'PM/PAI' : u;
    };
    const extractHalfFor1F = (g: number, d: DayOfWeek, halfSlots: SlotTimeInfo[], allowMovePj = false) => {
      const fixedMask = halfSlots.map((s) => {
        const c = grid[g]?.[d]?.[s.slotId];
        return !c || Boolean(c.isLocked) || c.subjectCode === 'PN' || (!allowMovePj && c.subjectCode === 'PJ');
      });
      const origCells = halfSlots.map((s) => grid[g]?.[d]?.[s.slotId] || null);
      const blocks: PairBlock1F[] = [];
      let i = 0;
      while (i < halfSlots.length) {
        if (fixedMask[i] || !origCells[i]) {
          i++;
          continue;
        }
        const sNorm = normSubj1F(origCells[i]!.subjectCode);
        let j = i;
        while (
          j + 1 < halfSlots.length &&
          !fixedMask[j + 1] &&
          origCells[j + 1] &&
          normSubj1F(origCells[j + 1]!.subjectCode) === sNorm
        ) {
          j++;
        }
        const cells = origCells.slice(i, j + 1) as TimetableCell[];
        const teachers = Array.from(new Set(cells.flatMap((c) => getCellTeachersFast(c))));
        blocks.push({ subjNorm: sNorm, cells, teachers });
        i = j + 1;
      }
      return { fixedMask, origCells, blocks };
    };
    const isConflictingAt1F = (
      teachers: string[],
      targetGrade: number,
      targetDay: DayOfWeek,
      targetSlot: SlotTimeInfo
    ): boolean => {
      for (const { og, os } of getOverlappingSlotsCached(targetGrade, targetDay, targetSlot)) {
        const c = grid[og]?.[targetDay]?.[os.slotId];
        if (!c || c.subjectCode === 'PN') continue;
        const oTeachers = getCellTeachersFast(c);
        if (teachers.some((t) => oTeachers.includes(t))) return true;
      }
      return false;
    };
    const findHalfPlacements1F = (
      g: number,
      d: DayOfWeek,
      halfSlots: SlotTimeInfo[],
      fixedMask: boolean[],
      origCells: Array<TimetableCell | null>,
      blocks: PairBlock1F[],
      enforceZeroClash: boolean,
      maxOut = 6
    ): Array<Array<TimetableCell | null>> => {
      const freeSlotCount = fixedMask.filter((f) => !f).length;
      const totalBlockCells = blocks.reduce((acc, b) => acc + b.cells.length, 0);
      if (totalBlockCells !== freeSlotCount) return [];
      const out: Array<Array<TimetableCell | null>> = [];
      const cur: Array<TimetableCell | null> = fixedMask.map((f, idx) => (f ? origCells[idx] : null));
      const used = new Array<boolean>(blocks.length).fill(false);
      const dfs = (pos: number) => {
        if (out.length >= maxOut) return;
        while (pos < halfSlots.length && (fixedMask[pos] || cur[pos] !== null)) pos++;
        if (pos >= halfSlots.length) {
          if (!used.every(Boolean)) return;
          let contigOk = true;
          const seenPos = new Map<string, number>();
          for (let k = 0; k < cur.length; k++) {
            const sc = cur[k] ? normSubj1F(cur[k]!.subjectCode) : '';
            if (!sc || sc === 'PN') continue;
            const prev = seenPos.get(sc);
            if (prev !== undefined && prev !== k - 1) {
              contigOk = false;
              break;
            }
            seenPos.set(sc, k);
          }
          if (contigOk) out.push([...cur]);
          return;
        }
        for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
          if (used[bIdx]) continue;
          const blk = blocks[bIdx];
          const len = blk.cells.length;
          if (pos + len > halfSlots.length) continue;
          let fits = true;
          for (let k = 0; k < len; k++) {
            const targetSlot = halfSlots[pos + k];
            if (fixedMask[pos + k] || cur[pos + k] !== null) {
              fits = false;
              break;
            }
            if (blk.subjNorm === 'PJ' && targetSlot.slotId !== 'W1' && targetSlot.slotId !== 'W2') {
              fits = false;
              break;
            }
            if (enforceZeroClash && isConflictingAt1F(blk.teachers, g, d, targetSlot)) {
              fits = false;
              break;
            }
          }
          if (!fits) continue;
          used[bIdx] = true;
          for (let k = 0; k < len; k++) cur[pos + k] = blk.cells[k];
          dfs(pos + len);
          for (let k = 0; k < len; k++) cur[pos + k] = null;
          used[bIdx] = false;
          if (out.length >= maxOut) return;
        }
      };
      dfs(0);
      return out;
    };
    const buildDayLayouts1F = (
      g: number,
      d: DayOfWeek,
      basePre: PairBlock1F[],
      basePost: PairBlock1F[],
      preSlots: SlotTimeInfo[],
      postSlots: SlotTimeInfo[],
      preInfo: ReturnType<typeof extractHalfFor1F>,
      postInfo: ReturnType<typeof extractHalfFor1F>,
      incomingBlk: PairBlock1F,
      allowPre: boolean,
      allowPost: boolean,
      enforceZeroClash: boolean
    ): Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> => {
      const results: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
      const incLen = incomingBlk.cells.length;
      if (allowPre) {
        const newPre = [...basePre, incomingBlk];
        const sPre = new Set(newPre.map((b) => b.subjNorm));
        if (!basePost.some((b) => sPre.has(b.subjNorm))) {
          for (const pPre of findHalfPlacements1F(g, d, preSlots, preInfo.fixedMask, preInfo.origCells, newPre, enforceZeroClash, 4)) {
            results.push({ pre: pPre, post: postInfo.origCells });
            if (results.length >= 4) return results;
          }
        }
        // Cross-half shift: put incomingBlk into Post, move matching-length block from Post to Pre
        for (let pi = 0; pi < basePost.length; pi++) {
          if (basePost[pi].cells.length !== incLen || basePost[pi].subjNorm === 'PJ') continue;
          const mv = basePost[pi];
          const shPre = [...basePre, mv];
          const shPost = [...basePost.filter((_, x) => x !== pi), incomingBlk];
          const sSet = new Set(shPre.map((b) => b.subjNorm));
          if (shPost.some((b) => sSet.has(b.subjNorm))) continue;
          const pPls = findHalfPlacements1F(g, d, preSlots, preInfo.fixedMask, preInfo.origCells, shPre, enforceZeroClash, 2);
          if (pPls.length === 0) continue;
          const qPls = findHalfPlacements1F(g, d, postSlots, postInfo.fixedMask, postInfo.origCells, shPost, enforceZeroClash, 2);
          for (const pPre of pPls) {
            for (const pPost of qPls) {
              results.push({ pre: pPre, post: pPost });
              if (results.length >= 4) return results;
            }
          }
        }
      }
      if (allowPost) {
        const newPost = [...basePost, incomingBlk];
        const sPost = new Set(newPost.map((b) => b.subjNorm));
        if (!basePre.some((b) => sPost.has(b.subjNorm))) {
          for (const pPost of findHalfPlacements1F(g, d, postSlots, postInfo.fixedMask, postInfo.origCells, newPost, enforceZeroClash, 4)) {
            results.push({ pre: preInfo.origCells, post: pPost });
            if (results.length >= 4) return results;
          }
        }
        for (let pi = 0; pi < basePre.length; pi++) {
          if (basePre[pi].cells.length !== incLen || basePre[pi].subjNorm === 'PJ') continue;
          const mv = basePre[pi];
          const shPre = [...basePre.filter((_, x) => x !== pi), incomingBlk];
          const shPost = [...basePost, mv];
          const sSet = new Set(shPre.map((b) => b.subjNorm));
          if (shPost.some((b) => sSet.has(b.subjNorm))) continue;
          const pPls = findHalfPlacements1F(g, d, preSlots, preInfo.fixedMask, preInfo.origCells, shPre, enforceZeroClash, 2);
          if (pPls.length === 0) continue;
          const qPls = findHalfPlacements1F(g, d, postSlots, postInfo.fixedMask, postInfo.origCells, shPost, enforceZeroClash, 2);
          for (const pPre of pPls) {
            for (const pPost of qPls) {
              results.push({ pre: pPre, post: pPost });
              if (results.length >= 4) return results;
            }
          }
        }
      }
      return results;
    };

    for (let pass = 0; pass < 28; pass++) {
      if (Date.now() - phase1FStart > budgetMs) break;
      const enforceZeroClash = detectScheduleClashes(grid, academicYear, normalizedPemCode).length === 0;
      let consolidated = false;

      for (let grade = 1; grade <= 6 && !consolidated; grade++) {
        const beforePj = getPjPkPenaltyForGrade(grid, grade);

        for (const targetCode of PAIR_CONSOLIDATE_CODES) {
          if (consolidated || Date.now() - phase1FStart > budgetMs) break;
          const singleDays: Array<{ day: DayOfWeek; slot: SlotTimeInfo; regIdx: number; cell: TimetableCell }> = [];
          for (const d of DAYS_OF_WEEK) {
            const reg = getRegSlotsCached(grade, d);
            const matches: Array<{ slot: SlotTimeInfo; regIdx: number; cell: TimetableCell }> = [];
            reg.forEach((s, idx) => {
              const c = grid[grade]?.[d]?.[s.slotId];
              if (c && !c.isLocked && (c.subjectCode || '').trim().toUpperCase() === targetCode) {
                matches.push({ slot: s, regIdx: idx, cell: c });
              }
            });
            if (matches.length === 1) {
              singleDays.push({ day: d, ...matches[0] });
            }
          }
          if (singleDays.length < 2) continue;

          // Pass 1F-A (+ 1-Blocker Cross-Grade Liberation): Swap p2@(p2.day, p2.slot) next to p1@(p1.day, sAdj)
          for (let a = 0; a < singleDays.length && !consolidated; a++) {
            const p1 = singleDays[a];
            const reg1 = getRegSlotsCached(grade, p1.day);
            const adjIndices = [p1.regIdx - 1, p1.regIdx + 1].filter(
              (idx) =>
                idx >= 0 &&
                idx < reg1.length &&
                (reg1[idx].endMinutes <= 585) === (p1.slot.endMinutes <= 585)
            );
            for (const adjIdx of adjIndices) {
              if (consolidated || Date.now() - phase1FStart > budgetMs) break;
              const sAdj = reg1[adjIdx];
              if (p1.day === 'SELASA' && sAdj.slotId === 'W1') continue;
              const cAdj = grid[grade]?.[p1.day]?.[sAdj.slotId] || null;
              if (
                cAdj &&
                (cAdj.isLocked ||
                  cAdj.subjectCode === 'PN' ||
                  cAdj.subjectCode === 'PJ' ||
                  cAdj.subjectCode === 'PK' ||
                  (cAdj.subjectCode || '').trim().toUpperCase() === targetCode ||
                  isBreakingTwoPeriodPmPaiFast(grade, p1.day, cAdj))
              ) {
                continue;
              }

              for (let b = 0; b < singleDays.length && !consolidated; b++) {
                if (b === a) continue;
                const p2 = singleDays[b];
                const beforeB1 = getDayLayoutBreakdown(grade, p1.day);
                const beforeB2 = getDayLayoutBreakdown(grade, p2.day);
                const coords = [
                  { grade, day: p1.day, slot: sAdj },
                  { grade, day: p2.day, slot: p2.slot },
                ];
                const beforeLocal = sumLocalClashes(coords);
                const affTeachers = Array.from(
                  new Set([
                    ...getAllCellTeacherCodes(p2.cell, normalizedPemCode),
                    ...(cAdj ? getAllCellTeacherCodes(cAdj, normalizedPemCode) : []),
                  ])
                );
                const snap1fA = captureTeacherSafetySnap(affTeachers, [p1.day, p2.day]);

                grid[grade][p1.day][sAdj.slotId] = p2.cell;
                grid[grade][p2.day][p2.slot.slotId] = cAdj;

                const layoutOk = isDayLayoutNonWorsening(
                  [beforeB1, beforeB2],
                  [getDayLayoutBreakdown(grade, p1.day), getDayLayoutBreakdown(grade, p2.day)]
                );
                const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                const afterLocal = layoutOk && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                if (
                  layoutOk &&
                  pjAfter <= beforePj &&
                  afterLocal <= beforeLocal &&
                  isStreak6OrOver8Safe(affTeachers, [p1.day, p2.day], snap1fA.over8, snap1fA.streak6, snap1fA.excess)
                ) {
                  fixedCount++;
                  consolidated = true;
                  break;
                }

                // Cross-grade 1-blocker liberation if direct swap only failed due to 1 cross-grade clash
                if (layoutOk && pjAfter <= beforePj && afterLocal > beforeLocal) {
                  const crossBlockers: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
                  const gatherBlk = (day: DayOfWeek, slot: SlotTimeInfo, cell: TimetableCell | null) => {
                    if (!cell || cell.subjectCode === 'PN') return;
                    const ts = getAllCellTeacherCodes(cell, normalizedPemCode);
                    for (let og = 1; og <= 6; og++) {
                      if (og === grade) continue;
                      for (const os of getAllActiveSlotsCached(og, day)) {
                        if (Math.max(os.startMinutes, slot.startMinutes) >= Math.min(os.endMinutes, slot.endMinutes)) continue;
                        const oc = grid[og]?.[day]?.[os.slotId];
                        if (!oc || oc.subjectCode === 'PN') continue;
                        if (ts.some((t) => getAllCellTeacherCodes(oc, normalizedPemCode).includes(t))) {
                          crossBlockers.push({ og, day, os, oc });
                        }
                      }
                    }
                  };
                  gatherBlk(p1.day, sAdj, p2.cell);
                  gatherBlk(p2.day, p2.slot, cAdj);

                  grid[grade][p1.day][sAdj.slotId] = cAdj;
                  grid[grade][p2.day][p2.slot.slotId] = p2.cell;

                  if (crossBlockers.length === 1) {
                    const blk = crossBlockers[0];
                    if (
                      !blk.oc.isLocked &&
                      blk.oc.subjectCode !== 'PN' &&
                      blk.oc.subjectCode !== 'PJ' &&
                      blk.oc.subjectCode !== 'PK' &&
                      !(blk.day === 'SELASA' && blk.os.slotId === 'W1') &&
                      !(blk.og === 1 && blk.day !== 'JUMAAT' && blk.os.slotId === 'W5') &&
                      !isBreakingTwoPeriodPmPaiFast(blk.og, blk.day, blk.oc)
                    ) {
                      const beforePjOg = getPjPkPenaltyForGrade(grid, blk.og);
                      let ops1fLib = 0;
                      for (const d3 of DAYS_OF_WEEK) {
                        if (consolidated || ops1fLib > 300) break;
                        if (d3 === blk.day) continue;
                        const beforeBlkBr = [
                          getDayLayoutBreakdown(blk.og, blk.day),
                          getDayLayoutBreakdown(blk.og, d3),
                        ];
                        for (const s3 of getRegSlotsCached(blk.og, d3)) {
                          if (++ops1fLib > 300) break;
                          if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                          const c3 = grid[blk.og]?.[d3]?.[s3.slotId] || null;
                          if (
                            c3 &&
                            (c3.isLocked ||
                              c3.subjectCode === 'PN' ||
                              c3.subjectCode === 'PJ' ||
                              c3.subjectCode === 'PK' ||
                              isBreakingTwoPeriodPmPaiFast(blk.og, d3, c3))
                          ) {
                            continue;
                          }
                          const libCoords = [
                            ...coords,
                            { grade: blk.og, day: blk.day, slot: blk.os },
                            { grade: blk.og, day: d3, slot: s3 },
                          ];
                          const libAff = Array.from(
                            new Set([
                              ...affTeachers,
                              ...getAllCellTeacherCodes(blk.oc, normalizedPemCode),
                              ...(c3 ? getAllCellTeacherCodes(c3, normalizedPemCode) : []),
                            ])
                          );
                          const touchDays = Array.from(new Set([p1.day, p2.day, blk.day, d3]));
                          const snap1fLib = captureTeacherSafetySnap(libAff, touchDays);
                          const beforeLibLocal = sumLocalClashes(libCoords);

                          grid[grade][p1.day][sAdj.slotId] = p2.cell;
                          grid[grade][p2.day][p2.slot.slotId] = cAdj;
                          grid[blk.og][blk.day][blk.os.slotId] = c3;
                          grid[blk.og][d3][s3.slotId] = blk.oc;

                          const layoutOgOk = isDayLayoutNonWorsening(beforeBlkBr, [
                            getDayLayoutBreakdown(blk.og, blk.day),
                            getDayLayoutBreakdown(blk.og, d3),
                          ]);
                          const pjAfterOg = getPjPkPenaltyForGrade(grid, blk.og);
                          const afterLibLocal =
                            layoutOgOk && pjAfterOg <= beforePjOg ? sumLocalClashes(libCoords) : 9999;

                          if (
                            layoutOgOk &&
                            pjAfterOg <= beforePjOg &&
                            afterLibLocal <= beforeLibLocal &&
                            isStreak6OrOver8Safe(libAff, touchDays, snap1fLib.over8, snap1fLib.streak6, snap1fLib.excess)
                          ) {
                            fixedCount++;
                            consolidated = true;
                            break;
                          }

                          grid[grade][p1.day][sAdj.slotId] = cAdj;
                          grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                          grid[blk.og][blk.day][blk.os.slotId] = blk.oc;
                          grid[blk.og][d3][s3.slotId] = c3;
                        }
                      }
                    }
                  }
                } else {
                  grid[grade][p1.day][sAdj.slotId] = cAdj;
                  grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                }
              }
            }
          }

          // Pass 1F-A2: Slide an adjacent 2p block inside the same half-day on p1.day to open a slot next to p1, then swap p2 into it
          if (!consolidated) {
            for (let a = 0; a < singleDays.length && !consolidated; a++) {
              const p1 = singleDays[a];
              const reg1 = getRegSlotsCached(grade, p1.day);
              const p1Pre = p1.slot.endMinutes <= 585;
              const halfIndices = reg1.map((s, idx) => ({ s, idx })).filter((x) => (x.s.endMinutes <= 585) === p1Pre);
              if (halfIndices.length < 3) continue;
              const halfPos = halfIndices.findIndex((x) => x.idx === p1.regIdx);
              if (halfPos < 0) continue;

              for (const dir of [-1, 1] as const) {
                if (consolidated) break;
                const adj1Pos = halfPos + dir;
                const adj2Pos = halfPos + dir * 2;
                const adj3Pos = halfPos + dir * 3;
                if (adj2Pos < 0 || adj2Pos >= halfIndices.length) continue;
                const s1Adj = halfIndices[adj1Pos].s;
                const s2Adj = halfIndices[adj2Pos].s;
                if (p1.day === 'SELASA' && (s1Adj.slotId === 'W1' || s2Adj.slotId === 'W1')) continue;
                const c1Adj = grid[grade]?.[p1.day]?.[s1Adj.slotId] || null;
                const c2Adj = grid[grade]?.[p1.day]?.[s2Adj.slotId] || null;
                if (!c1Adj || !c2Adj || c1Adj.isLocked || c2Adj.isLocked || c1Adj.subjectCode === 'PN' || c2Adj.subjectCode === 'PN')
                  continue;
                if (c1Adj.subjectCode !== c2Adj.subjectCode || c1Adj.subjectCode === 'PJ' || c1Adj.subjectCode === 'PK')
                  continue;

                if (adj3Pos >= 0 && adj3Pos < halfIndices.length) {
                  const s3Adj = halfIndices[adj3Pos].s;
                  const c3Adj = grid[grade]?.[p1.day]?.[s3Adj.slotId] || null;
                  const canUseC3 =
                    !(p1.day === 'SELASA' && s3Adj.slotId === 'W1') &&
                    (!c3Adj ||
                      (!c3Adj.isLocked &&
                        c3Adj.subjectCode !== 'PN' &&
                        c3Adj.subjectCode !== 'PJ' &&
                        c3Adj.subjectCode !== 'PK' &&
                        !isBreakingTwoPeriodPmPaiFast(grade, p1.day, c3Adj) &&
                        c3Adj.subjectCode !== c1Adj.subjectCode &&
                        (c3Adj.subjectCode || '').trim().toUpperCase() !== targetCode));
                  if (canUseC3) {
                    for (let b = 0; b < singleDays.length && !consolidated; b++) {
                      if (b === a) continue;
                      const p2 = singleDays[b];
                      const beforeB1 = getDayLayoutBreakdown(grade, p1.day);
                      const beforeB2 = getDayLayoutBreakdown(grade, p2.day);
                      const coords = [
                        { grade, day: p1.day, slot: s1Adj },
                        { grade, day: p1.day, slot: s2Adj },
                        { grade, day: p1.day, slot: s3Adj },
                        { grade, day: p2.day, slot: p2.slot },
                      ];
                      const beforeLocal = sumLocalClashes(coords);
                      const affTeachers = Array.from(
                        new Set([
                          ...getAllCellTeacherCodes(p2.cell, normalizedPemCode),
                          ...getAllCellTeacherCodes(c1Adj, normalizedPemCode),
                          ...(c3Adj ? getAllCellTeacherCodes(c3Adj, normalizedPemCode) : []),
                        ])
                      );
                      const snap1fA2i = captureTeacherSafetySnap(affTeachers, [p1.day, p2.day]);

                      grid[grade][p1.day][s1Adj.slotId] = p2.cell;
                      grid[grade][p1.day][s2Adj.slotId] = c1Adj;
                      grid[grade][p1.day][s3Adj.slotId] = c2Adj;
                      grid[grade][p2.day][p2.slot.slotId] = c3Adj;

                      const layoutOk = isDayLayoutNonWorsening(
                        [beforeB1, beforeB2],
                        [getDayLayoutBreakdown(grade, p1.day), getDayLayoutBreakdown(grade, p2.day)]
                      );
                      const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                      const afterLocal = layoutOk && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                      if (
                        layoutOk &&
                        pjAfter <= beforePj &&
                        afterLocal <= beforeLocal &&
                        isStreak6OrOver8Safe(affTeachers, [p1.day, p2.day], snap1fA2i.over8, snap1fA2i.streak6, snap1fA2i.excess)
                      ) {
                        fixedCount++;
                        consolidated = true;
                        break;
                      }

                      grid[grade][p1.day][s1Adj.slotId] = c1Adj;
                      grid[grade][p1.day][s2Adj.slotId] = c2Adj;
                      grid[grade][p1.day][s3Adj.slotId] = c3Adj;
                      grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                    }
                  }
                }

                if (!consolidated && adj3Pos >= 0 && adj3Pos < halfIndices.length) {
                  const s3Adj = halfIndices[adj3Pos].s;
                  const c3Adj = grid[grade]?.[p1.day]?.[s3Adj.slotId] || null;
                  if (
                    !(p1.day === 'SELASA' && s3Adj.slotId === 'W1') &&
                    (!c3Adj ||
                      (!c3Adj.isLocked &&
                        c3Adj.subjectCode !== 'PN' &&
                        c3Adj.subjectCode !== 'PJ' &&
                        c3Adj.subjectCode !== 'PK' &&
                        !isBreakingTwoPeriodPmPaiFast(grade, p1.day, c3Adj) &&
                        (c3Adj.subjectCode || '').trim().toUpperCase() !== targetCode))
                  ) {
                    for (let b = 0; b < singleDays.length && !consolidated; b++) {
                      if (b === a) continue;
                      const p2 = singleDays[b];
                      const beforeB1 = getDayLayoutBreakdown(grade, p1.day);
                      const beforeB2 = getDayLayoutBreakdown(grade, p2.day);
                      const coords = [
                        { grade, day: p1.day, slot: p1.slot },
                        { grade, day: p1.day, slot: s1Adj },
                        { grade, day: p1.day, slot: s2Adj },
                        { grade, day: p1.day, slot: s3Adj },
                        { grade, day: p2.day, slot: p2.slot },
                      ];
                      const beforeLocal = sumLocalClashes(coords);
                      const affTeachers = Array.from(
                        new Set([
                          ...getAllCellTeacherCodes(p1.cell, normalizedPemCode),
                          ...getAllCellTeacherCodes(p2.cell, normalizedPemCode),
                          ...getAllCellTeacherCodes(c1Adj, normalizedPemCode),
                          ...(c3Adj ? getAllCellTeacherCodes(c3Adj, normalizedPemCode) : []),
                        ])
                      );
                      const snap1fA2ii = captureTeacherSafetySnap(affTeachers, [p1.day, p2.day]);

                      grid[grade][p1.day][p1.slot.slotId] = c1Adj;
                      grid[grade][p1.day][s1Adj.slotId] = c2Adj;
                      grid[grade][p1.day][s2Adj.slotId] = p1.cell;
                      grid[grade][p1.day][s3Adj.slotId] = p2.cell;
                      grid[grade][p2.day][p2.slot.slotId] = c3Adj;

                      const layoutOk = isDayLayoutNonWorsening(
                        [beforeB1, beforeB2],
                        [getDayLayoutBreakdown(grade, p1.day), getDayLayoutBreakdown(grade, p2.day)]
                      );
                      const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                      const afterLocal = layoutOk && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                      if (
                        layoutOk &&
                        pjAfter <= beforePj &&
                        afterLocal <= beforeLocal &&
                        isStreak6OrOver8Safe(affTeachers, [p1.day, p2.day], snap1fA2ii.over8, snap1fA2ii.streak6, snap1fA2ii.excess)
                      ) {
                        fixedCount++;
                        consolidated = true;
                        break;
                      }

                      grid[grade][p1.day][p1.slot.slotId] = p1.cell;
                      grid[grade][p1.day][s1Adj.slotId] = c1Adj;
                      grid[grade][p1.day][s2Adj.slotId] = c2Adj;
                      grid[grade][p1.day][s3Adj.slotId] = c3Adj;
                      grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                    }
                  }
                }
              }
            }
          }

          // Pass 1F-B: Relocate two singles (p1, p2) together into a clean 2-slot half-day window on any day d3
          if (!consolidated) {
            const daySubCounts = new Map<string, number>();
            for (const d of DAYS_OF_WEEK) {
              for (const s of getRegSlotsCached(grade, d)) {
                const sc = (grid[grade]?.[d]?.[s.slotId]?.subjectCode || '').trim().toUpperCase();
                if (sc) daySubCounts.set(`${d}_${sc}`, (daySubCounts.get(`${d}_${sc}`) || 0) + 1);
              }
            }

            for (let a = 0; a < singleDays.length && !consolidated; a++) {
              for (let b = a + 1; b < singleDays.length && !consolidated; b++) {
                const p1 = singleDays[a];
                const p2 = singleDays[b];
                for (const d3 of DAYS_OF_WEEK) {
                  if (consolidated || Date.now() - phase1FStart > budgetMs) break;
                  if ((daySubCounts.get(`${d3}_${targetCode}`) || 0) > 0) continue;
                  const reg3 = getRegSlotsCached(grade, d3);
                  for (let k = 0; k + 1 < reg3.length && !consolidated; k++) {
                    const a3 = reg3[k];
                    const b3 = reg3[k + 1];
                    if ((a3.endMinutes <= 585) !== (b3.endMinutes <= 585)) continue;
                    if (d3 === 'SELASA' && a3.slotId === 'W1') continue;
                    const ca = grid[grade]?.[d3]?.[a3.slotId] || null;
                    const cb = grid[grade]?.[d3]?.[b3.slotId] || null;
                    if (
                      ca &&
                      (ca.isLocked ||
                        ca.subjectCode === 'PN' ||
                        ca.subjectCode === 'PJ' ||
                        ca.subjectCode === 'PK' ||
                        isBreakingTwoPeriodPmPaiFast(grade, d3, ca))
                    )
                      continue;
                    if (
                      cb &&
                      (cb.isLocked ||
                        cb.subjectCode === 'PN' ||
                        cb.subjectCode === 'PJ' ||
                        cb.subjectCode === 'PK' ||
                        isBreakingTwoPeriodPmPaiFast(grade, d3, cb))
                    )
                      continue;
                    if (ca && cb && ca.subjectCode.trim().toUpperCase() === cb.subjectCode.trim().toUpperCase()) continue;
                    if (ca && (daySubCounts.get(`${d3}_${ca.subjectCode.trim().toUpperCase()}`) || 0) >= 2) continue;
                    if (cb && (daySubCounts.get(`${d3}_${cb.subjectCode.trim().toUpperCase()}`) || 0) >= 2) continue;

                    const daySet = Array.from(new Set([p1.day, p2.day, d3]));
                    const beforeBreakdowns = daySet.map((d) => getDayLayoutBreakdown(grade, d));
                    const coords = [
                      { grade, day: p1.day, slot: p1.slot },
                      { grade, day: p2.day, slot: p2.slot },
                      { grade, day: d3, slot: a3 },
                      { grade, day: d3, slot: b3 },
                    ];
                    const beforeLocal = sumLocalClashes(coords);
                    const affTeachers = Array.from(
                      new Set([
                        ...getAllCellTeacherCodes(p1.cell, normalizedPemCode),
                        ...getAllCellTeacherCodes(p2.cell, normalizedPemCode),
                        ...(ca ? getAllCellTeacherCodes(ca, normalizedPemCode) : []),
                        ...(cb ? getAllCellTeacherCodes(cb, normalizedPemCode) : []),
                      ])
                    );
                    const snap1fB = captureTeacherSafetySnap(affTeachers, daySet);

                    const arrangements: Array<[TimetableCell | null, TimetableCell | null]> =
                      ca?.subjectCode === cb?.subjectCode ? [[ca, cb]] : [[ca, cb], [cb, ca]];

                    for (const [toP1, toP2] of arrangements) {
                      if (consolidated) break;
                      grid[grade][d3][a3.slotId] = p1.cell;
                      grid[grade][d3][b3.slotId] = p2.cell;
                      grid[grade][p1.day][p1.slot.slotId] = toP1;
                      grid[grade][p2.day][p2.slot.slotId] = toP2;

                      const layoutOk = isDayLayoutNonWorsening(
                        beforeBreakdowns,
                        daySet.map((d) => getDayLayoutBreakdown(grade, d))
                      );
                      const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                      const afterLocal = layoutOk && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                      if (
                        layoutOk &&
                        pjAfter <= beforePj &&
                        afterLocal <= beforeLocal &&
                        isStreak6OrOver8Safe(affTeachers, daySet, snap1fB.over8, snap1fB.streak6, snap1fB.excess)
                      ) {
                        fixedCount++;
                        consolidated = true;
                        break;
                      }

                      if (layoutOk && pjAfter <= beforePj && afterLocal > beforeLocal) {
                        const crossBlockers: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
                        const gatherB = (day: DayOfWeek, slot: SlotTimeInfo, cell: TimetableCell | null) => {
                          if (!cell || cell.subjectCode === 'PN') return;
                          const ts = getAllCellTeacherCodes(cell, normalizedPemCode);
                          for (let og = 1; og <= 6; og++) {
                            if (og === grade) continue;
                            for (const os of getAllActiveSlotsCached(og, day)) {
                              if (Math.max(os.startMinutes, slot.startMinutes) >= Math.min(os.endMinutes, slot.endMinutes)) continue;
                              const oc = grid[og]?.[day]?.[os.slotId];
                              if (!oc || oc.subjectCode === 'PN') continue;
                              if (ts.some((t) => getAllCellTeacherCodes(oc, normalizedPemCode).includes(t))) {
                                crossBlockers.push({ og, day, os, oc });
                              }
                            }
                          }
                        };
                        gatherB(d3, a3, p1.cell);
                        gatherB(d3, b3, p2.cell);
                        gatherB(p1.day, p1.slot, toP1);
                        gatherB(p2.day, p2.slot, toP2);

                        grid[grade][p1.day][p1.slot.slotId] = p1.cell;
                        grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                        grid[grade][d3][a3.slotId] = ca;
                        grid[grade][d3][b3.slotId] = cb;

                        if (crossBlockers.length === 1) {
                          const blk = crossBlockers[0];
                          if (
                            !blk.oc.isLocked &&
                            blk.oc.subjectCode !== 'PN' &&
                            blk.oc.subjectCode !== 'PJ' &&
                            blk.oc.subjectCode !== 'PK' &&
                            !(blk.day === 'SELASA' && blk.os.slotId === 'W1') &&
                            !(blk.og === 1 && blk.day !== 'JUMAAT' && blk.os.slotId === 'W5') &&
                            !isBreakingTwoPeriodPmPaiFast(blk.og, blk.day, blk.oc)
                          ) {
                            const beforePjOg = getPjPkPenaltyForGrade(grid, blk.og);
                            let opsBLib = 0;
                            for (const d4 of DAYS_OF_WEEK) {
                              if (consolidated || opsBLib > 220) break;
                              if (d4 === blk.day) continue;
                              const beforeBlkBrB = [
                                getDayLayoutBreakdown(blk.og, blk.day),
                                getDayLayoutBreakdown(blk.og, d4),
                              ];
                              for (const s4 of getRegSlotsCached(blk.og, d4)) {
                                if (++opsBLib > 220) break;
                                if (d4 === 'SELASA' && s4.slotId === 'W1') continue;
                                const c4 = grid[blk.og]?.[d4]?.[s4.slotId] || null;
                                if (
                                  c4 &&
                                  (c4.isLocked ||
                                    c4.subjectCode === 'PN' ||
                                    c4.subjectCode === 'PJ' ||
                                    c4.subjectCode === 'PK' ||
                                    isBreakingTwoPeriodPmPaiFast(blk.og, d4, c4))
                                ) {
                                  continue;
                                }
                                const libCoords = [
                                  ...coords,
                                  { grade: blk.og, day: blk.day, slot: blk.os },
                                  { grade: blk.og, day: d4, slot: s4 },
                                ];
                                const libAff = Array.from(
                                  new Set([
                                    ...affTeachers,
                                    ...getAllCellTeacherCodes(blk.oc, normalizedPemCode),
                                    ...(c4 ? getAllCellTeacherCodes(c4, normalizedPemCode) : []),
                                  ])
                                );
                                const touchDays = Array.from(new Set([...daySet, blk.day, d4]));
                                const snapBLib = captureTeacherSafetySnap(libAff, touchDays);
                                const beforeLibLocal = sumLocalClashes(libCoords);

                                grid[grade][d3][a3.slotId] = p1.cell;
                                grid[grade][d3][b3.slotId] = p2.cell;
                                grid[grade][p1.day][p1.slot.slotId] = toP1;
                                grid[grade][p2.day][p2.slot.slotId] = toP2;
                                grid[blk.og][blk.day][blk.os.slotId] = c4;
                                grid[blk.og][d4][s4.slotId] = blk.oc;

                                const layoutOgBOk = isDayLayoutNonWorsening(beforeBlkBrB, [
                                  getDayLayoutBreakdown(blk.og, blk.day),
                                  getDayLayoutBreakdown(blk.og, d4),
                                ]);
                                const pjAfterOg = getPjPkPenaltyForGrade(grid, blk.og);
                                const afterLibLocal =
                                  layoutOgBOk && pjAfterOg <= beforePjOg ? sumLocalClashes(libCoords) : 9999;

                                if (
                                  layoutOgBOk &&
                                  pjAfterOg <= beforePjOg &&
                                  afterLibLocal <= beforeLibLocal &&
                                  isStreak6OrOver8Safe(libAff, touchDays, snapBLib.over8, snapBLib.streak6, snapBLib.excess)
                                ) {
                                  fixedCount++;
                                  consolidated = true;
                                  break;
                                }

                                grid[grade][p1.day][p1.slot.slotId] = p1.cell;
                                grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                                grid[grade][d3][a3.slotId] = ca;
                                grid[grade][d3][b3.slotId] = cb;
                                grid[blk.og][blk.day][blk.os.slotId] = blk.oc;
                                grid[blk.og][d4][s4.slotId] = c4;
                              }
                            }
                          }
                        }
                      } else {
                        grid[grade][p1.day][p1.slot.slotId] = p1.cell;
                        grid[grade][p2.day][p2.slot.slotId] = p2.cell;
                        grid[grade][d3][a3.slotId] = ca;
                        grid[grade][d3][b3.slotId] = cb;
                      }
                    }
                  }
                }
              }
            }
          }

          // Pass 1F-C: 3-way same-grade cycle [p1@(d1,s1)->(d2,sAdj), cAdj@(d2,sAdj)->(d3,s3), c3@(d3,s3)->(d1,s1)]
          if (!consolidated) {
            let ops1fC = 0;
            for (let a = 0; a < singleDays.length && !consolidated && ops1fC < 600; a++) {
              const p1 = singleDays[a];
              for (let b = 0; b < singleDays.length && !consolidated && ops1fC < 600; b++) {
                if (b === a) continue;
                const p2 = singleDays[b];
                const reg2 = getRegSlotsCached(grade, p2.day);
                const adjIndices = [p2.regIdx - 1, p2.regIdx + 1].filter(
                  (idx) =>
                    idx >= 0 &&
                    idx < reg2.length &&
                    (reg2[idx].endMinutes <= 585) === (p2.slot.endMinutes <= 585)
                );
                for (const adjIdx of adjIndices) {
                  if (consolidated || ops1fC >= 600) break;
                  const sAdj = reg2[adjIdx];
                  if (p2.day === 'SELASA' && sAdj.slotId === 'W1') continue;
                  const cAdj = grid[grade]?.[p2.day]?.[sAdj.slotId] || null;
                  if (
                    !cAdj ||
                    cAdj.isLocked ||
                    cAdj.subjectCode === 'PN' ||
                    cAdj.subjectCode === 'PJ' ||
                    cAdj.subjectCode === 'PK' ||
                    (cAdj.subjectCode || '').trim().toUpperCase() === targetCode ||
                    isBreakingTwoPeriodPmPaiFast(grade, p2.day, cAdj)
                  ) {
                    continue;
                  }
                  for (const d3 of DAYS_OF_WEEK) {
                    if (consolidated || ops1fC >= 600) break;
                    if (d3 === p1.day || d3 === p2.day) continue;
                    for (const s3 of getRegSlotsCached(grade, d3)) {
                      if (++ops1fC > 600) break;
                      if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                      const c3 = grid[grade]?.[d3]?.[s3.slotId] || null;
                      if (
                        c3 &&
                        (c3.isLocked ||
                          c3.subjectCode === 'PN' ||
                          c3.subjectCode === 'PJ' ||
                          c3.subjectCode === 'PK' ||
                          (c3.subjectCode || '').trim().toUpperCase() === targetCode ||
                          isBreakingTwoPeriodPmPaiFast(grade, d3, c3))
                      ) {
                        continue;
                      }
                      const daySet: DayOfWeek[] = [p1.day, p2.day, d3];
                      const beforeBreakdownsC = daySet.map((d) => getDayLayoutBreakdown(grade, d));
                      const coords = [
                        { grade, day: p1.day, slot: p1.slot },
                        { grade, day: p2.day, slot: sAdj },
                        { grade, day: d3, slot: s3 },
                      ];
                      const beforeLocal = sumLocalClashes(coords);
                      const affTeachers = Array.from(
                        new Set([
                          ...getAllCellTeacherCodes(p1.cell, normalizedPemCode),
                          ...getAllCellTeacherCodes(cAdj, normalizedPemCode),
                          ...(c3 ? getAllCellTeacherCodes(c3, normalizedPemCode) : []),
                        ])
                      );
                      const snap1fC = captureTeacherSafetySnap(affTeachers, daySet);

                      grid[grade][p2.day][sAdj.slotId] = p1.cell;
                      grid[grade][d3][s3.slotId] = cAdj;
                      grid[grade][p1.day][p1.slot.slotId] = c3;

                      const layoutOk = isDayLayoutNonWorsening(
                        beforeBreakdownsC,
                        daySet.map((d) => getDayLayoutBreakdown(grade, d))
                      );
                      const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                      const afterLocal = layoutOk && pjAfter <= beforePj ? sumLocalClashes(coords) : 9999;

                      if (
                        layoutOk &&
                        pjAfter <= beforePj &&
                        afterLocal <= beforeLocal &&
                        isStreak6OrOver8Safe(affTeachers, daySet, snap1fC.over8, snap1fC.streak6, snap1fC.excess)
                      ) {
                        fixedCount++;
                        consolidated = true;
                        break;
                      }

                      grid[grade][p1.day][p1.slot.slotId] = p1.cell;
                      grid[grade][p2.day][sAdj.slotId] = cAdj;
                      grid[grade][d3][s3.slotId] = c3;
                    }
                  }
                }
              }
            }
          }

          // Pass 1F-D: Whole-day Half-Day Repack Swap (replace p1 + any 1p block q on d1 with [p1, p2] paired 2p,
          // placing q onto d2 via full half-day permutation + optional PJ W1<->W2 slide!)
          if (!consolidated && Date.now() - phase1FStart <= budgetMs) {
            for (const allowMovePj of [false, true]) {
              if (consolidated) break;
              for (let a = 0; a < singleDays.length && !consolidated; a++) {
                const p1 = singleDays[a];
                const d1 = p1.day;
                const reg1 = getRegSlotsCached(grade, d1);
                const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
                const post1Slots = reg1.filter((s) => s.endMinutes > 585);
                const pre1Info = extractHalfFor1F(grade, d1, pre1Slots, allowMovePj);
                const post1Info = extractHalfFor1F(grade, d1, post1Slots, allowMovePj);
                if (pre1Info.blocks.length > 5 || post1Info.blocks.length > 5) continue;

                const p1PreIdx = pre1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1PostIdx = post1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1InPre = p1PreIdx >= 0;
                const p1Idx = p1InPre ? p1PreIdx : p1PostIdx;
                if (p1Idx < 0) continue;

                const qCands: Array<{ isPre: boolean; idx: number; blk: PairBlock1F }> = [
                  ...pre1Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                  ...post1Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                ].filter(
                  (it) =>
                    it.blk.cells.length === 1 &&
                    it.blk.subjNorm !== targetCode &&
                    it.blk.subjNorm !== 'PJ' &&
                    it.blk.subjNorm !== 'PN'
                );

                for (const qItem of qCands) {
                  if (consolidated || Date.now() - phase1FStart > budgetMs) break;
                  for (let b = 0; b < singleDays.length && !consolidated; b++) {
                    if (b === a) continue;
                    const p2 = singleDays[b];
                    const d2 = p2.day;
                    const reg2 = getRegSlotsCached(grade, d2);
                    if (
                      qItem.blk.subjNorm === 'PK' &&
                      !reg2.some((s) => (grid[grade]?.[d2]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ')
                    ) {
                      continue;
                    }
                    const pre2Slots = reg2.filter((s) => s.endMinutes <= 585);
                    const post2Slots = reg2.filter((s) => s.endMinutes > 585);
                    const pre2Info = extractHalfFor1F(grade, d2, pre2Slots, allowMovePj);
                    const post2Info = extractHalfFor1F(grade, d2, post2Slots, allowMovePj);
                    if (pre2Info.blocks.length > 5 || post2Info.blocks.length > 5) continue;

                    const p2PreIdx = pre2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                    const p2PostIdx = post2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                    const p2InPre = p2PreIdx >= 0;
                    const p2Idx = p2InPre ? p2PreIdx : p2PostIdx;
                    if (p2Idx < 0) continue;

                    // Merge [p1, p2] into 2p block on d1 (replacing p1 + qItem)
                    const mergedPair: PairBlock1F = {
                      subjNorm: targetCode,
                      cells: [p1.cell, p2.cell],
                      teachers: Array.from(new Set([...getCellTeachersFast(p1.cell), ...getCellTeachersFast(p2.cell)])),
                    };
                    const base1Pre = pre1Info.blocks.filter((_, idx) => !(p1InPre && idx === p1Idx) && !(qItem.isPre && idx === qItem.idx));
                    const base1Post = post1Info.blocks.filter((_, idx) => !(!p1InPre && idx === p1Idx) && !(!qItem.isPre && idx === qItem.idx));

                    // Build d1 layouts placing mergedPair (len 2)
                    const d1Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                    if (p1InPre === qItem.isPre) {
                      const lds = buildDayLayouts1F(
                        grade, d1, base1Pre, base1Post, pre1Slots, post1Slots, pre1Info, post1Info,
                        mergedPair, p1InPre, !p1InPre, enforceZeroClash
                      );
                      d1Layouts.push(...lds);
                    } else {
                      // p1 and qItem are on opposite halves of d1: balance half lengths by moving a 1p donor from p1's half (+1) to qItem's half (-1)
                      const tgtInPre = p1InPre;
                      const donorList = tgtInPre ? base1Pre : base1Post;
                      for (let di = 0; di < donorList.length && d1Layouts.length < 4; di++) {
                        if (donorList[di].cells.length !== 1 || donorList[di].subjNorm === 'PJ') continue;
                        const sh = donorList[di];
                        const finalPre = tgtInPre
                          ? [...base1Pre.filter((_, x) => x !== di), mergedPair]
                          : [...base1Pre, sh];
                        const finalPost = tgtInPre
                          ? [...base1Post, sh]
                          : [...base1Post.filter((_, x) => x !== di), mergedPair];
                        const sPre = new Set(finalPre.map((b) => b.subjNorm));
                        if (finalPost.some((b) => sPre.has(b.subjNorm))) continue;
                        const pPls = findHalfPlacements1F(grade, d1, pre1Slots, pre1Info.fixedMask, pre1Info.origCells, finalPre, enforceZeroClash, 2);
                        if (pPls.length === 0) continue;
                        const qPls = findHalfPlacements1F(grade, d1, post1Slots, post1Info.fixedMask, post1Info.origCells, finalPost, enforceZeroClash, 2);
                        for (const pPre of pPls) {
                          for (const pPost of qPls) {
                            d1Layouts.push({ pre: pPre, post: pPost });
                            if (d1Layouts.length >= 4) break;
                          }
                          if (d1Layouts.length >= 4) break;
                        }
                      }
                    }
                    if (d1Layouts.length === 0) continue;

                    // Put qItem on d2 (if d2 already has 1 period of qItem.blk.subjNorm in a half, merge [q_d2, qItem] -> 2p!)
                    const base2Pre = pre2Info.blocks.filter((_, idx) => !(p2InPre && idx === p2Idx));
                    const base2Post = post2Info.blocks.filter((_, idx) => !(!p2InPre && idx === p2Idx));
                    const qOnPreIdx = base2Pre.findIndex((blk) => blk.subjNorm === qItem.blk.subjNorm);
                    const qOnPostIdx = base2Post.findIndex((blk) => blk.subjNorm === qItem.blk.subjNorm);
                    const d2Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                    if (qOnPreIdx >= 0 || qOnPostIdx >= 0) {
                      const qInPre2 = qOnPreIdx >= 0;
                      const qIdx2 = qInPre2 ? qOnPreIdx : qOnPostIdx;
                      const existingQ = qInPre2 ? base2Pre[qIdx2] : base2Post[qIdx2];
                      if (existingQ.cells.length + 1 > getRepairDailyCap(grade, qItem.blk.subjNorm)) continue;
                      const grownQ: PairBlock1F = {
                        subjNorm: existingQ.subjNorm,
                        cells: [...existingQ.cells, qItem.blk.cells[0]],
                        teachers: Array.from(new Set([...existingQ.teachers, ...qItem.blk.teachers])),
                      };
                      const b2PreNoQ = base2Pre.filter((_, idx) => !(qInPre2 && idx === qIdx2));
                      const b2PostNoQ = base2Post.filter((_, idx) => !(!qInPre2 && idx === qIdx2));
                      if (qInPre2 === p2InPre) {
                        const nPre = qInPre2 ? [...b2PreNoQ, grownQ] : b2PreNoQ;
                        const nPost = qInPre2 ? b2PostNoQ : [...b2PostNoQ, grownQ];
                        const pls = findHalfPlacements1F(
                          grade, d2, qInPre2 ? pre2Slots : post2Slots,
                          qInPre2 ? pre2Info.fixedMask : post2Info.fixedMask,
                          qInPre2 ? pre2Info.origCells : post2Info.origCells,
                          qInPre2 ? nPre : nPost,
                          enforceZeroClash, 4
                        );
                        for (const pHalf of pls) {
                          d2Layouts.push(qInPre2 ? { pre: pHalf, post: post2Info.origCells } : { pre: pre2Info.origCells, post: pHalf });
                        }
                      } else {
                        // Option 1: Put grownQ into p2's half (+2 - 1 = +1) and move a 1p block mv from p2's half -> q's half
                        const mvList = p2InPre ? b2PreNoQ : b2PostNoQ;
                        for (let mi = 0; mi < mvList.length && d2Layouts.length < 4; mi++) {
                          if (mvList[mi].cells.length !== 1 || mvList[mi].subjNorm === 'PJ') continue;
                          const mv = mvList[mi];
                          const nPre = p2InPre ? [...b2PreNoQ.filter((_, x) => x !== mi), grownQ] : [...b2PreNoQ, mv];
                          const nPost = p2InPre ? [...b2PostNoQ, mv] : [...b2PostNoQ.filter((_, x) => x !== mi), grownQ];
                          const sP = new Set(nPre.map((b) => b.subjNorm));
                          if (nPost.some((b) => sP.has(b.subjNorm))) continue;
                          const pPls = findHalfPlacements1F(grade, d2, pre2Slots, pre2Info.fixedMask, pre2Info.origCells, nPre, enforceZeroClash, 2);
                          if (pPls.length === 0) continue;
                          const qPls = findHalfPlacements1F(grade, d2, post2Slots, post2Info.fixedMask, post2Info.origCells, nPost, enforceZeroClash, 2);
                          for (const pPre of pPls) {
                            for (const pPost of qPls) {
                              d2Layouts.push({ pre: pPre, post: pPost });
                              if (d2Layouts.length >= 4) break;
                            }
                            if (d2Layouts.length >= 4) break;
                          }
                        }
                        // Option 2: Keep grownQ in q's half (+1) and move a 1p block mv from q's half -> p2's half
                        const mvPoolQ = qInPre2 ? b2PreNoQ : b2PostNoQ;
                        for (let mi = 0; mi < mvPoolQ.length && d2Layouts.length < 4; mi++) {
                          if (mvPoolQ[mi].cells.length !== 1 || mvPoolQ[mi].subjNorm === 'PJ') continue;
                          const mv = mvPoolQ[mi];
                          const nPre = qInPre2 ? [...b2PreNoQ.filter((_, x) => x !== mi), grownQ] : [...b2PreNoQ, mv];
                          const nPost = qInPre2 ? [...b2PostNoQ, mv] : [...b2PostNoQ.filter((_, x) => x !== mi), grownQ];
                          const sP = new Set(nPre.map((b) => b.subjNorm));
                          if (nPost.some((b) => sP.has(b.subjNorm))) continue;
                          const pPls = findHalfPlacements1F(grade, d2, pre2Slots, pre2Info.fixedMask, pre2Info.origCells, nPre, enforceZeroClash, 2);
                          if (pPls.length === 0) continue;
                          const qPls = findHalfPlacements1F(grade, d2, post2Slots, post2Info.fixedMask, post2Info.origCells, nPost, enforceZeroClash, 2);
                          for (const pPre of pPls) {
                            for (const pPost of qPls) {
                              d2Layouts.push({ pre: pPre, post: pPost });
                              if (d2Layouts.length >= 4) break;
                            }
                            if (d2Layouts.length >= 4) break;
                          }
                        }
                      }
                    } else {
                      d2Layouts.push(
                        ...buildDayLayouts1F(
                          grade, d2, base2Pre, base2Post, pre2Slots, post2Slots, pre2Info, post2Info,
                          qItem.blk, p2InPre, !p2InPre, enforceZeroClash
                        )
                      );
                    }
                    if (d2Layouts.length === 0) continue;

                    const beforeB1D = getDayLayoutBreakdown(grade, d1);
                    const beforeB2D = getDayLayoutBreakdown(grade, d2);
                    const allCoordsD = [
                      ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                      ...reg2.map((s) => ({ grade, day: d2, slot: s })),
                    ];
                    const beforeLocD = sumLocalClashes(allCoordsD);
                    const affD = Array.from(
                      new Set([
                        ...pre1Info.blocks.flatMap((x) => x.teachers),
                        ...post1Info.blocks.flatMap((x) => x.teachers),
                        ...pre2Info.blocks.flatMap((x) => x.teachers),
                        ...post2Info.blocks.flatMap((x) => x.teachers),
                      ])
                    );
                    const snapD = captureTeacherSafetySnap(affD, [d1, d2]);

                    for (const l1 of d1Layouts) {
                      if (consolidated) break;
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                      for (const l2 of d2Layouts) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });
                        const layoutOkD = isDayLayoutNonWorsening(
                          [beforeB1D, beforeB2D],
                          [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)]
                        );
                        const pjAfterD = getPjPkPenaltyForGrade(grid, grade);
                        if (
                          layoutOkD &&
                          pjAfterD <= beforePj &&
                          sumLocalClashes(allCoordsD) <= beforeLocD &&
                          isStreak6OrOver8Safe(affD, [d1, d2], snapD.over8, snapD.streak6, snapD.excess)
                        ) {
                          fixedCount++;
                          consolidated = true;
                          break;
                        }
                      }
                      if (!consolidated) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                      }
                    }
                    if (!consolidated) {
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                    }
                  }
                }
              }
            }
          }

          // Pass 1F-E: 3-Period Resize Swap ([2p X + 1p targetCode]@(d1) <-> [3p X]@(d3)),
          // either merging directly into existing p2 on d3 OR enabling immediate 1-step consolidation on d3!
          if (!consolidated && Date.now() - phase1FStart <= budgetMs) {
            for (const allowMovePjE of [false, true]) {
              if (consolidated || Date.now() - phase1FStart > budgetMs) break;
              for (const allowRelay of [false, true]) {
                if (consolidated) break;
                for (let a = 0; a < singleDays.length && !consolidated; a++) {
                  const p1 = singleDays[a];
                  const d1 = p1.day;
                  const reg1 = getRegSlotsCached(grade, d1);
                  const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
                  const post1Slots = reg1.filter((s) => s.endMinutes > 585);
                  const pre1Info = extractHalfFor1F(grade, d1, pre1Slots, allowMovePjE);
                  const post1Info = extractHalfFor1F(grade, d1, post1Slots, allowMovePjE);
                  if (pre1Info.blocks.length > 5 || post1Info.blocks.length > 5) continue;

                const p1PreIdx = pre1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1PostIdx = post1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1InPre = p1PreIdx >= 0;
                const p1Idx = p1InPre ? p1PreIdx : p1PostIdx;
                if (p1Idx < 0) continue;

                const twoBlocksD1: Array<{ isPre: boolean; idx: number; blk: PairBlock1F }> = [
                  ...pre1Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                  ...post1Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                ].filter(
                  (it) =>
                    it.blk.cells.length === 2 &&
                    it.blk.subjNorm !== targetCode &&
                    getRepairDailyCap(grade, it.blk.subjNorm) >= 3
                );

                for (const b2Item of twoBlocksD1) {
                  if (consolidated || Date.now() - phase1FStart > budgetMs) break;
                  const subjX = b2Item.blk.subjNorm;
                  for (const d3 of DAYS_OF_WEEK) {
                    if (consolidated || d3 === d1) continue;
                    const reg3 = getRegSlotsCached(grade, d3);
                    const pre3Slots = reg3.filter((s) => s.endMinutes <= 585);
                    const post3Slots = reg3.filter((s) => s.endMinutes > 585);
                    const pre3Info = extractHalfFor1F(grade, d3, pre3Slots, allowMovePjE);
                    const post3Info = extractHalfFor1F(grade, d3, post3Slots, allowMovePjE);
                    if (pre3Info.blocks.length > 5 || post3Info.blocks.length > 5) continue;

                    const c3PreIdx = pre3Info.blocks.findIndex((blk) => blk.subjNorm === subjX && blk.cells.length === 3);
                    const c3PostIdx = post3Info.blocks.findIndex((blk) => blk.subjNorm === subjX && blk.cells.length === 3);
                    const c3InPre = c3PreIdx >= 0;
                    const c3Idx = c3InPre ? c3PreIdx : c3PostIdx;
                    if (c3Idx < 0) continue;
                    const blkC3 = c3InPre ? pre3Info.blocks[c3Idx] : post3Info.blocks[c3Idx];

                    const p2OnD3 = singleDays.find((sd) => sd.day === d3);
                    if (!allowRelay && !p2OnD3) continue;
                    if (allowRelay && p2OnD3) continue;
                    const hasAnyTargetOnD3 = [...pre3Info.blocks, ...post3Info.blocks].some((blk) => blk.subjNorm === targetCode);
                    if (!p2OnD3 && hasAnyTargetOnD3) continue;

                    // If relay mode: only consider d3 if p2's day and d3 together have an immediate 1-step partner or single q
                    if (allowRelay) {
                      const d3Singles = [...pre3Info.blocks, ...post3Info.blocks].filter(
                        (blk) => blk.cells.length === 1 && blk.subjNorm !== 'PJ' && blk.subjNorm !== 'PK' && blk.subjNorm !== 'PN'
                      );
                      if (d3Singles.length === 0) continue;
                    }

                    // On d1: remove p1 (1) + b2Item (2), insert blkC3 (3)
                    const base1Pre = pre1Info.blocks.filter((_, idx) => !(p1InPre && idx === p1Idx) && !(b2Item.isPre && idx === b2Item.idx));
                    const base1Post = post1Info.blocks.filter((_, idx) => !(!p1InPre && idx === p1Idx) && !(!b2Item.isPre && idx === b2Item.idx));
                    const d1Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                    if (p1InPre === b2Item.isPre) {
                      d1Layouts.push(
                        ...buildDayLayouts1F(
                          grade, d1, base1Pre, base1Post, pre1Slots, post1Slots, pre1Info, post1Info,
                          blkC3, p1InPre, !p1InPre, enforceZeroClash
                        )
                      );
                    } else {
                      // p1 and b2Item on opposite halves of d1 -> move 1p from b2Item's half to p1's half, insert blkC3 in b2Item's half
                      const c3IntoPre = b2Item.isPre;
                      const mvPool = c3IntoPre ? base1Pre : base1Post;
                      for (let mi = 0; mi < mvPool.length && d1Layouts.length < 4; mi++) {
                        if (mvPool[mi].cells.length !== 1 || mvPool[mi].subjNorm === 'PJ') continue;
                        const mv = mvPool[mi];
                        const nPre = c3IntoPre ? [...base1Pre.filter((_, x) => x !== mi), blkC3] : [...base1Pre, mv];
                        const nPost = c3IntoPre ? [...base1Post, mv] : [...base1Post.filter((_, x) => x !== mi), blkC3];
                        const sP = new Set(nPre.map((b) => b.subjNorm));
                        if (nPost.some((b) => sP.has(b.subjNorm))) continue;
                        const pPls = findHalfPlacements1F(grade, d1, pre1Slots, pre1Info.fixedMask, pre1Info.origCells, nPre, enforceZeroClash, 2);
                        if (pPls.length === 0) continue;
                        const qPls = findHalfPlacements1F(grade, d1, post1Slots, post1Info.fixedMask, post1Info.origCells, nPost, enforceZeroClash, 2);
                        for (const pPre of pPls) {
                          for (const pPost of qPls) {
                            d1Layouts.push({ pre: pPre, post: pPost });
                            if (d1Layouts.length >= 4) break;
                          }
                          if (d1Layouts.length >= 4) break;
                        }
                      }
                    }
                    if (d1Layouts.length === 0) continue;

                    // On d3: replace blkC3 (3) with b2Item.blk (2) + p1 (1), OR merge p1 with p2OnD3 -> [2]!
                    const d3Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                    if (p2OnD3) {
                      const p2PreIdx3 = pre3Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                      const p2PostIdx3 = post3Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                      const p2InPre3 = p2PreIdx3 >= 0;
                      const p2Idx3 = p2InPre3 ? p2PreIdx3 : p2PostIdx3;
                      if (p2Idx3 < 0) continue;
                      const merged3: PairBlock1F = {
                        subjNorm: targetCode,
                        cells: [p2OnD3.cell, p1.cell],
                        teachers: Array.from(new Set([...getCellTeachersFast(p2OnD3.cell), ...getCellTeachersFast(p1.cell)])),
                      };
                      const b3Pre = pre3Info.blocks.filter((_, idx) => !(c3InPre && idx === c3Idx) && !(p2InPre3 && idx === p2Idx3));
                      const b3Post = post3Info.blocks.filter((_, idx) => !(!c3InPre && idx === c3Idx) && !(!p2InPre3 && idx === p2Idx3));
                      if (c3InPre === p2InPre3) {
                        const nPre = c3InPre ? [...b3Pre, b2Item.blk, merged3] : b3Pre;
                        const nPost = c3InPre ? b3Post : [...b3Post, b2Item.blk, merged3];
                        const pls = findHalfPlacements1F(
                          grade, d3, c3InPre ? pre3Slots : post3Slots,
                          c3InPre ? pre3Info.fixedMask : post3Info.fixedMask,
                          c3InPre ? pre3Info.origCells : post3Info.origCells,
                          c3InPre ? nPre : nPost,
                          enforceZeroClash, 4
                        );
                        for (const pH of pls) {
                          d3Layouts.push(c3InPre ? { pre: pH, post: post3Info.origCells } : { pre: pre3Info.origCells, post: pH });
                        }
                      } else {
                        // Opposite halves on d3: swap a 1p block sh3 from p2's half into c3's half (-3 + 2 + 1 = 0, -1 + 2 - 1 = 0)
                        const shPool = p2InPre3 ? b3Pre : b3Post;
                        for (let si = 0; si < shPool.length && d3Layouts.length < 4; si++) {
                          if (shPool[si].cells.length !== 1 || shPool[si].subjNorm === 'PJ') continue;
                          const sh3 = shPool[si];
                          for (const swapHalves of [false, true]) {
                            const blkC3Half = swapHalves ? merged3 : b2Item.blk;
                            const blkP2Half = swapHalves ? b2Item.blk : merged3;
                            const nPre = c3InPre
                              ? [...b3Pre.filter((_, x) => x !== si), blkC3Half, sh3]
                              : [...b3Pre.filter((_, x) => x !== si), blkP2Half];
                            const nPost = c3InPre
                              ? [...b3Post.filter((_, x) => x !== si), blkP2Half]
                              : [...b3Post.filter((_, x) => x !== si), blkC3Half, sh3];
                            const sP = new Set(nPre.map((b) => b.subjNorm));
                            if (nPost.some((b) => sP.has(b.subjNorm))) continue;
                            const pPls = findHalfPlacements1F(grade, d3, pre3Slots, pre3Info.fixedMask, pre3Info.origCells, nPre, enforceZeroClash, 2);
                            if (pPls.length === 0) continue;
                            const qPls = findHalfPlacements1F(grade, d3, post3Slots, post3Info.fixedMask, post3Info.origCells, nPost, enforceZeroClash, 2);
                            for (const pPre of pPls) {
                              for (const pPost of qPls) {
                                d3Layouts.push({ pre: pPre, post: pPost });
                                if (d3Layouts.length >= 4) break;
                              }
                              if (d3Layouts.length >= 4) break;
                            }
                          }
                        }
                      }
                    } else {
                      // Relay mode: place b2Item.blk (2) + p1 (1) inside c3's half on d3
                      const b3Pre = pre3Info.blocks.filter((_, idx) => !(c3InPre && idx === c3Idx));
                      const b3Post = post3Info.blocks.filter((_, idx) => !(!c3InPre && idx === c3Idx));
                      const p1Blk: PairBlock1F = { subjNorm: targetCode, cells: [p1.cell], teachers: getCellTeachersFast(p1.cell) };
                      const nPre = c3InPre ? [...b3Pre, b2Item.blk, p1Blk] : b3Pre;
                      const nPost = c3InPre ? b3Post : [...b3Post, b2Item.blk, p1Blk];
                      const sP = new Set(nPre.map((b) => b.subjNorm));
                      if (!nPost.some((b) => sP.has(b.subjNorm))) {
                        const pls = findHalfPlacements1F(
                          grade, d3, c3InPre ? pre3Slots : post3Slots,
                          c3InPre ? pre3Info.fixedMask : post3Info.fixedMask,
                          c3InPre ? pre3Info.origCells : post3Info.origCells,
                          c3InPre ? nPre : nPost,
                          enforceZeroClash, 4
                        );
                        for (const pH of pls) {
                          d3Layouts.push(c3InPre ? { pre: pH, post: post3Info.origCells } : { pre: pre3Info.origCells, post: pH });
                        }
                      }
                    }
                    if (d3Layouts.length === 0) continue;

                    const beforeB1E = getDayLayoutBreakdown(grade, d1);
                    const beforeB3E = getDayLayoutBreakdown(grade, d3);
                    const allCoordsE = [
                      ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                      ...reg3.map((s) => ({ grade, day: d3, slot: s })),
                    ];
                    const beforeLocE = sumLocalClashes(allCoordsE);
                    const affE = Array.from(
                      new Set([
                        ...pre1Info.blocks.flatMap((x) => x.teachers),
                        ...post1Info.blocks.flatMap((x) => x.teachers),
                        ...pre3Info.blocks.flatMap((x) => x.teachers),
                        ...post3Info.blocks.flatMap((x) => x.teachers),
                      ])
                    );
                    const snapE = captureTeacherSafetySnap(affE, [d1, d3]);

                    for (const l1 of d1Layouts) {
                      if (consolidated) break;
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                      for (const l3 of d3Layouts) {
                        pre3Slots.forEach((s, k) => { grid[grade][d3][s.slotId] = l3.pre[k]; });
                        post3Slots.forEach((s, k) => { grid[grade][d3][s.slotId] = l3.post[k]; });
                        const layoutOkE = isDayLayoutNonWorsening(
                          [beforeB1E, beforeB3E],
                          [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d3)]
                        );
                        const pjAfterE = getPjPkPenaltyForGrade(grid, grade);
                        if (
                          layoutOkE &&
                          pjAfterE <= beforePj &&
                          sumLocalClashes(allCoordsE) <= beforeLocE &&
                          isStreak6OrOver8Safe(affE, [d1, d3], snapE.over8, snapE.streak6, snapE.excess)
                        ) {
                          if (!allowRelay) {
                            fixedCount++;
                            consolidated = true;
                            break;
                          }
                          // Relay commit ONLY if it opens an immediate 1-step merge on d3 (verified with 0 net regression)
                          const newReg3 = getRegSlotsCached(grade, d3);
                          const p1New = newReg3.map((s, idx) => ({ s, idx, c: grid[grade]?.[d3]?.[s.slotId] })).find((x) => (x.c?.subjectCode || '').trim().toUpperCase() === targetCode);
                          const p2Other = singleDays.find((sd) => sd.day !== d1 && sd.day !== d3);
                          if (p1New && p2Other) {
                            const pre3B = newReg3.filter((s) => s.endMinutes <= 585);
                            const post3B = newReg3.filter((s) => s.endMinutes > 585);
                            const infoPre3B = extractHalfFor1F(grade, d3, pre3B, false);
                            const infoPost3B = extractHalfFor1F(grade, d3, post3B, false);
                            const qRelay = [
                              ...infoPre3B.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                              ...infoPost3B.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                            ].find((it) => it.blk.cells.length === 1 && it.blk.subjNorm !== targetCode && it.blk.subjNorm !== 'PJ' && it.blk.subjNorm !== 'PK' && it.blk.subjNorm !== 'PN');
                            if (qRelay) {
                              const d2R = p2Other.day;
                              const reg2R = getRegSlotsCached(grade, d2R);
                              const pre2R = reg2R.filter((s) => s.endMinutes <= 585);
                              const post2R = reg2R.filter((s) => s.endMinutes > 585);
                              const infoPre2R = extractHalfFor1F(grade, d2R, pre2R, false);
                              const infoPost2R = extractHalfFor1F(grade, d2R, post2R, false);
                              const p1InPre3B = infoPre3B.blocks.some((blk) => blk.subjNorm === targetCode);
                              const p2InPre2R = infoPre2R.blocks.some((blk) => blk.subjNorm === targetCode);
                              if (p1InPre3B === qRelay.isPre) {
                                const merged3R: PairBlock1F = {
                                  subjNorm: targetCode,
                                  cells: [p1New.c!, p2Other.cell],
                                  teachers: Array.from(new Set([...getCellTeachersFast(p1New.c!), ...getCellTeachersFast(p2Other.cell)])),
                                };
                                const base3Pre = infoPre3B.blocks.filter((blk) => blk.subjNorm !== targetCode && blk.subjNorm !== qRelay.blk.subjNorm);
                                const base3Post = infoPost3B.blocks.filter((blk) => blk.subjNorm !== targetCode && blk.subjNorm !== qRelay.blk.subjNorm);
                                const l3R = buildDayLayouts1F(grade, d3, base3Pre, base3Post, pre3B, post3B, infoPre3B, infoPost3B, merged3R, p1InPre3B, !p1InPre3B, enforceZeroClash);
                                const base2PreR = infoPre2R.blocks.filter((blk) => blk.subjNorm !== targetCode);
                                const base2PostR = infoPost2R.blocks.filter((blk) => blk.subjNorm !== targetCode);
                                const l2R = buildDayLayouts1F(grade, d2R, base2PreR, base2PostR, pre2R, post2R, infoPre2R, infoPost2R, qRelay.blk, p2InPre2R, !p2InPre2R, enforceZeroClash);
                                const b2R = getDayLayoutBreakdown(grade, d2R);
                                const b3R = getDayLayoutBreakdown(grade, d3);
                                const affR = Array.from(new Set([...affE, ...infoPre2R.blocks.flatMap((x) => x.teachers), ...infoPost2R.blocks.flatMap((x) => x.teachers)]));
                                const snapR = captureTeacherSafetySnap(affR, [d1, d2R, d3]);
                                const coordsR = [...allCoordsE, ...reg2R.map((s) => ({ grade, day: d2R, slot: s }))];
                                for (const x3 of l3R) {
                                  if (consolidated) break;
                                  pre3B.forEach((s, k) => { grid[grade][d3][s.slotId] = x3.pre[k]; });
                                  post3B.forEach((s, k) => { grid[grade][d3][s.slotId] = x3.post[k]; });
                                  for (const x2 of l2R) {
                                    pre2R.forEach((s, k) => { grid[grade][d2R][s.slotId] = x2.pre[k]; });
                                    post2R.forEach((s, k) => { grid[grade][d2R][s.slotId] = x2.post[k]; });
                                    if (
                                      isDayLayoutNonWorsening([b2R, b3R], [getDayLayoutBreakdown(grade, d2R), getDayLayoutBreakdown(grade, d3)]) &&
                                      getPjPkPenaltyForGrade(grid, grade) <= beforePj &&
                                      sumLocalClashes(coordsR) <= beforeLocE &&
                                      isStreak6OrOver8Safe(affR, [d1, d2R, d3], snapR.over8, snapR.streak6, snapR.excess)
                                    ) {
                                      fixedCount++;
                                      consolidated = true;
                                      break;
                                    }
                                  }
                                  if (!consolidated) {
                                    pre2R.forEach((s, k) => { grid[grade][d2R][s.slotId] = infoPre2R.origCells[k]; });
                                    post2R.forEach((s, k) => { grid[grade][d2R][s.slotId] = infoPost2R.origCells[k]; });
                                  }
                                }
                              }
                            }
                          }
                          if (consolidated) break;
                        }
                      }
                      if (!consolidated) {
                        pre3Slots.forEach((s, k) => { grid[grade][d3][s.slotId] = pre3Info.origCells[k]; });
                        post3Slots.forEach((s, k) => { grid[grade][d3][s.slotId] = post3Info.origCells[k]; });
                      }
                    }
                    if (!consolidated) {
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                    }
                  }
                }
              }
            }
            }
          }

          // Pass 1F-F: Asymmetric Same-Subject 1-Period Trade ([p1(1) + B(k>=1)]@(d1) <-> [p2(1) + B(m>=1)]@(d2))
          // e.g. T.5 RABU [BC(2)+PSV(1)] <-> JUMAAT [BC(1)+PSV(1)] => [BC(3)] + [PSV(2)]
          if (!consolidated && Date.now() - phase1FStart <= budgetMs) {
            for (const allowMovePjF of [false, true]) {
              if (consolidated || Date.now() - phase1FStart > budgetMs) break;
              for (let a = 0; a < singleDays.length && !consolidated; a++) {
                const p1 = singleDays[a];
                const d1 = p1.day;
                const reg1 = getRegSlotsCached(grade, d1);
                const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
                const post1Slots = reg1.filter((s) => s.endMinutes > 585);
                const pre1Info = extractHalfFor1F(grade, d1, pre1Slots, allowMovePjF);
                const post1Info = extractHalfFor1F(grade, d1, post1Slots, allowMovePjF);
                if (pre1Info.blocks.length > 5 || post1Info.blocks.length > 5) continue;

                const p1PreIdx = pre1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1PostIdx = post1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1InPre = p1PreIdx >= 0;
                const p1Idx = p1InPre ? p1PreIdx : p1PostIdx;
                if (p1Idx < 0) continue;

                const donorBPool = [
                  ...pre1Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                  ...post1Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                ].filter(
                  (it) =>
                    it.blk.cells.length >= 1 &&
                    it.blk.subjNorm !== targetCode &&
                    it.blk.subjNorm !== 'PJ' &&
                    it.blk.subjNorm !== 'PK' &&
                    it.blk.subjNorm !== 'PN' &&
                    it.blk.subjNorm !== 'PM/PAI' &&
                    (it.blk.cells.length === 1 || !PAIR_CONSOLIDATE_CODES.includes(it.blk.subjNorm as any))
                );

                for (let b = 0; b < singleDays.length && !consolidated; b++) {
                  if (b === a) continue;
                  const p2 = singleDays[b];
                  const d2 = p2.day;
                  const reg2 = getRegSlotsCached(grade, d2);
                  const pre2Slots = reg2.filter((s) => s.endMinutes <= 585);
                  const post2Slots = reg2.filter((s) => s.endMinutes > 585);
                  const pre2Info = extractHalfFor1F(grade, d2, pre2Slots, allowMovePjF);
                  const post2Info = extractHalfFor1F(grade, d2, post2Slots, allowMovePjF);
                  if (pre2Info.blocks.length > 5 || post2Info.blocks.length > 5) continue;

                  const p2PreIdx = pre2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                  const p2PostIdx = post2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                  const p2InPre = p2PreIdx >= 0;
                  const p2Idx = p2InPre ? p2PreIdx : p2PostIdx;
                  if (p2Idx < 0) continue;

                  for (const bItem of donorBPool) {
                    if (consolidated || Date.now() - phase1FStart > budgetMs) break;
                    const subjB = bItem.blk.subjNorm;
                    const b2PreIdx = pre2Info.blocks.findIndex((blk) => blk.subjNorm === subjB);
                    const b2PostIdx = post2Info.blocks.findIndex((blk) => blk.subjNorm === subjB);
                    if (b2PreIdx < 0 && b2PostIdx < 0) continue;
                    const b2InPre = b2PreIdx >= 0;
                    const b2Idx = b2InPre ? b2PreIdx : b2PostIdx;
                    const existingB2 = b2InPre ? pre2Info.blocks[b2Idx] : post2Info.blocks[b2Idx];
                    if (existingB2.cells.length + 1 > getRepairDailyCap(grade, subjB)) continue;

                    const movedCellB = bItem.blk.cells[bItem.blk.cells.length - 1];
                    const shrunkCells = bItem.blk.cells.slice(0, bItem.blk.cells.length - 1);
                    const shrunkB1: PairBlock1F | null =
                      shrunkCells.length > 0
                        ? {
                            subjNorm: subjB,
                            cells: shrunkCells,
                            teachers: Array.from(new Set(shrunkCells.flatMap((c) => getCellTeachersFast(c)))),
                          }
                        : null;
                    const grownB2: PairBlock1F = {
                      subjNorm: subjB,
                      cells: [...existingB2.cells, movedCellB],
                      teachers: Array.from(new Set([...existingB2.teachers, ...getCellTeachersFast(movedCellB)])),
                    };
                    const mergedTargetOnD1: PairBlock1F = {
                      subjNorm: targetCode,
                      cells: [p1.cell, p2.cell],
                      teachers: Array.from(new Set([...getCellTeachersFast(p1.cell), ...getCellTeachersFast(p2.cell)])),
                    };

                    // On d1: p1 (1) is replaced by mergedTargetOnD1 (2), and bItem loses 1 cell (becomes shrunkB1 or is removed)
                    const base1Pre = pre1Info.blocks.filter((_, idx) => !(p1InPre && idx === p1Idx) && !(bItem.isPre && idx === bItem.idx));
                    const base1Post = post1Info.blocks.filter((_, idx) => !(!p1InPre && idx === p1Idx) && !(!bItem.isPre && idx === bItem.idx));
                    const d1Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                    if (p1InPre === bItem.isPre) {
                      const nPre = p1InPre ? [...base1Pre, mergedTargetOnD1, ...(shrunkB1 ? [shrunkB1] : [])] : base1Pre;
                      const nPost = p1InPre ? base1Post : [...base1Post, mergedTargetOnD1, ...(shrunkB1 ? [shrunkB1] : [])];
                      const sP = new Set(nPre.map((x) => x.subjNorm));
                      if (!nPost.some((x) => sP.has(x.subjNorm))) {
                        const pls = findHalfPlacements1F(
                          grade, d1, p1InPre ? pre1Slots : post1Slots,
                          p1InPre ? pre1Info.fixedMask : post1Info.fixedMask,
                          p1InPre ? pre1Info.origCells : post1Info.origCells,
                          p1InPre ? nPre : nPost,
                          enforceZeroClash, 4
                        );
                        for (const pH of pls) {
                          d1Layouts.push(p1InPre ? { pre: pH, post: post1Info.origCells } : { pre: pre1Info.origCells, post: pH });
                        }
                      }
                    } else if (shrunkB1) {
                      const b1P = bItem.isPre ? [...base1Pre, shrunkB1] : base1Pre;
                      const b1Q = bItem.isPre ? base1Post : [...base1Post, shrunkB1];
                      d1Layouts.push(
                        ...buildDayLayouts1F(
                          grade, d1, b1P, b1Q, pre1Slots, post1Slots, pre1Info, post1Info,
                          mergedTargetOnD1, p1InPre, !p1InPre, enforceZeroClash
                        )
                      );
                    } else {
                      // p1 and removed 1p bItem on opposite halves: put mergedTargetOnD1 (2) in p1's half and shift a 1p block sh from p1's half -> bItem's half
                      const shPool = p1InPre ? base1Pre : base1Post;
                      for (let si = 0; si < shPool.length && d1Layouts.length < 4; si++) {
                        if (shPool[si].cells.length !== 1 || shPool[si].subjNorm === 'PJ') continue;
                        const sh = shPool[si];
                        const nPre = p1InPre ? [...base1Pre.filter((_, x) => x !== si), mergedTargetOnD1] : [...base1Pre, sh];
                        const nPost = p1InPre ? [...base1Post, sh] : [...base1Post.filter((_, x) => x !== si), mergedTargetOnD1];
                        const sP = new Set(nPre.map((x) => x.subjNorm));
                        if (nPost.some((x) => sP.has(x.subjNorm))) continue;
                        const pPls = findHalfPlacements1F(grade, d1, pre1Slots, pre1Info.fixedMask, pre1Info.origCells, nPre, enforceZeroClash, 2);
                        if (pPls.length === 0) continue;
                        const qPls = findHalfPlacements1F(grade, d1, post1Slots, post1Info.fixedMask, post1Info.origCells, nPost, enforceZeroClash, 2);
                        for (const pPre of pPls) {
                          for (const pPost of qPls) {
                            d1Layouts.push({ pre: pPre, post: pPost });
                            if (d1Layouts.length >= 4) break;
                          }
                          if (d1Layouts.length >= 4) break;
                        }
                      }
                    }
                    if (d1Layouts.length === 0) continue;

                    // On d2: p2 leaves (-1) and movedCellB enters (+1), growing existingB2
                    const base2Pre = pre2Info.blocks.filter((_, idx) => !(p2InPre && idx === p2Idx) && !(b2InPre && idx === b2Idx));
                    const base2Post = post2Info.blocks.filter((_, idx) => !(!p2InPre && idx === p2Idx) && !(!b2InPre && idx === b2Idx));
                    const d2Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                    if (p2InPre === b2InPre) {
                      const nPre = b2InPre ? [...base2Pre, grownB2] : base2Pre;
                      const nPost = b2InPre ? base2Post : [...base2Post, grownB2];
                      const sP = new Set(nPre.map((x) => x.subjNorm));
                      if (!nPost.some((x) => sP.has(x.subjNorm))) {
                        const pls = findHalfPlacements1F(
                          grade, d2, b2InPre ? pre2Slots : post2Slots,
                          b2InPre ? pre2Info.fixedMask : post2Info.fixedMask,
                          b2InPre ? pre2Info.origCells : post2Info.origCells,
                          b2InPre ? nPre : nPost,
                          enforceZeroClash, 4
                        );
                        for (const pH of pls) {
                          d2Layouts.push(b2InPre ? { pre: pH, post: post2Info.origCells } : { pre: pre2Info.origCells, post: pH });
                        }
                      }
                    } else {
                      // Option 1: keep grownB2 in b2InPre (+1) and move a 1p block sh2 from b2InPre -> p2InPre
                      const pool2 = b2InPre ? base2Pre : base2Post;
                      for (let si = 0; si < pool2.length && d2Layouts.length < 4; si++) {
                        if (pool2[si].cells.length !== 1 || pool2[si].subjNorm === 'PJ') continue;
                        const sh2 = pool2[si];
                        const nPre = b2InPre ? [...base2Pre.filter((_, x) => x !== si), grownB2] : [...base2Pre, sh2];
                        const nPost = b2InPre ? [...base2Post, sh2] : [...base2Post.filter((_, x) => x !== si), grownB2];
                        const sP = new Set(nPre.map((x) => x.subjNorm));
                        if (nPost.some((x) => sP.has(x.subjNorm))) continue;
                        const pPls = findHalfPlacements1F(grade, d2, pre2Slots, pre2Info.fixedMask, pre2Info.origCells, nPre, enforceZeroClash, 2);
                        if (pPls.length === 0) continue;
                        const qPls = findHalfPlacements1F(grade, d2, post2Slots, post2Info.fixedMask, post2Info.origCells, nPost, enforceZeroClash, 2);
                        for (const pPre of pPls) {
                          for (const pPost of qPls) {
                            d2Layouts.push({ pre: pPre, post: pPost });
                            if (d2Layouts.length >= 4) break;
                          }
                          if (d2Layouts.length >= 4) break;
                        }
                      }
                      // Option 2 (when existingB2 was len 1 -> grownB2 len 2): move grownB2 into p2InPre and a 1p block sh2 from p2InPre -> b2InPre
                      if (grownB2.cells.length === 2 && d2Layouts.length < 4) {
                        const pool2P = p2InPre ? base2Pre : base2Post;
                        for (let si = 0; si < pool2P.length && d2Layouts.length < 4; si++) {
                          if (pool2P[si].cells.length !== 1 || pool2P[si].subjNorm === 'PJ') continue;
                          const sh2 = pool2P[si];
                          const nPre = p2InPre ? [...base2Pre.filter((_, x) => x !== si), grownB2] : [...base2Pre, sh2];
                          const nPost = p2InPre ? [...base2Post, sh2] : [...base2Post.filter((_, x) => x !== si), grownB2];
                          const sP = new Set(nPre.map((x) => x.subjNorm));
                          if (nPost.some((x) => sP.has(x.subjNorm))) continue;
                          const pPls = findHalfPlacements1F(grade, d2, pre2Slots, pre2Info.fixedMask, pre2Info.origCells, nPre, enforceZeroClash, 2);
                          if (pPls.length === 0) continue;
                          const qPls = findHalfPlacements1F(grade, d2, post2Slots, post2Info.fixedMask, post2Info.origCells, nPost, enforceZeroClash, 2);
                          for (const pPre of pPls) {
                            for (const pPost of qPls) {
                              d2Layouts.push({ pre: pPre, post: pPost });
                              if (d2Layouts.length >= 4) break;
                            }
                            if (d2Layouts.length >= 4) break;
                          }
                        }
                      }
                    }
                    if (d2Layouts.length === 0) continue;

                    const beforeB1F = getDayLayoutBreakdown(grade, d1);
                    const beforeB2F = getDayLayoutBreakdown(grade, d2);
                    const allCoordsF = [
                      ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                      ...reg2.map((s) => ({ grade, day: d2, slot: s })),
                    ];
                    const beforeLocF = sumLocalClashes(allCoordsF);
                    const affF = Array.from(
                      new Set([
                        ...pre1Info.blocks.flatMap((x) => x.teachers),
                        ...post1Info.blocks.flatMap((x) => x.teachers),
                        ...pre2Info.blocks.flatMap((x) => x.teachers),
                        ...post2Info.blocks.flatMap((x) => x.teachers),
                      ])
                    );
                    const snapF = captureTeacherSafetySnap(affF, [d1, d2]);

                    for (const l1 of d1Layouts) {
                      if (consolidated) break;
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                      for (const l2 of d2Layouts) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });
                        const layoutOkF = isDayLayoutNonWorsening(
                          [beforeB1F, beforeB2F],
                          [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)]
                        );
                        if (
                          layoutOkF &&
                          getPjPkPenaltyForGrade(grid, grade) <= beforePj &&
                          sumLocalClashes(allCoordsF) <= beforeLocF &&
                          isStreak6OrOver8Safe(affF, [d1, d2], snapF.over8, snapF.streak6, snapF.excess)
                        ) {
                          fixedCount++;
                          consolidated = true;
                          break;
                        }
                      }
                      if (!consolidated) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                      }
                    }
                    if (!consolidated) {
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                    }
                  }
                }
              }
            }
          }

          // Pass 1F-BL: Cross-Grade Single-Blocker Liberation (len 1 or 2 blocker in og !== grade, e.g. T.1 AM(2) or T.4 PJ(1))
          if (!consolidated && enforceZeroClash && Date.now() - phase1FStart <= budgetMs) {
            let blOps = 0;
            for (const allowMovePjBL of [false, true]) {
              if (consolidated || blOps >= 450 || Date.now() - phase1FStart > budgetMs) break;
              for (let a = 0; a < singleDays.length && !consolidated; a++) {
                const p1 = singleDays[a];
                const d1 = p1.day;
                const reg1 = getRegSlotsCached(grade, d1);
                const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
                const post1Slots = reg1.filter((s) => s.endMinutes > 585);
                const pre1Info = extractHalfFor1F(grade, d1, pre1Slots, allowMovePjBL);
                const post1Info = extractHalfFor1F(grade, d1, post1Slots, allowMovePjBL);
                if (pre1Info.blocks.length > 5 || post1Info.blocks.length > 5) continue;

                const p1PreIdx = pre1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1PostIdx = post1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1InPre = p1PreIdx >= 0;
                const p1Idx = p1InPre ? p1PreIdx : p1PostIdx;
                if (p1Idx < 0) continue;

                const qCandsBL: Array<{ isPre: boolean; idx: number; blk: PairBlock1F }> = [
                  ...pre1Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                  ...post1Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                ].filter(
                  (it) =>
                    it.blk.cells.length === 1 &&
                    it.blk.subjNorm !== targetCode &&
                    it.blk.subjNorm !== 'PJ' &&
                    it.blk.subjNorm !== 'PN'
                );

                for (const qItem of qCandsBL) {
                  if (consolidated || blOps >= 450 || Date.now() - phase1FStart > budgetMs) break;
                  for (let b = 0; b < singleDays.length && !consolidated; b++) {
                    if (b === a) continue;
                    const p2 = singleDays[b];
                    const d2 = p2.day;
                    const reg2 = getRegSlotsCached(grade, d2);
                    if (
                      qItem.blk.subjNorm === 'PK' &&
                      !reg2.some((s) => (grid[grade]?.[d2]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ')
                    ) {
                      continue;
                    }
                    const pre2Slots = reg2.filter((s) => s.endMinutes <= 585);
                    const post2Slots = reg2.filter((s) => s.endMinutes > 585);
                    const pre2Info = extractHalfFor1F(grade, d2, pre2Slots, allowMovePjBL);
                    const post2Info = extractHalfFor1F(grade, d2, post2Slots, allowMovePjBL);
                    if (pre2Info.blocks.length > 5 || post2Info.blocks.length > 5) continue;

                    const p2PreIdx = pre2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                    const p2PostIdx = post2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                    const p2InPre = p2PreIdx >= 0;
                    const p2Idx = p2InPre ? p2PreIdx : p2PostIdx;
                    if (p2Idx < 0) continue;

                    const mergedPairBL: PairBlock1F = {
                      subjNorm: targetCode,
                      cells: [p1.cell, p2.cell],
                      teachers: Array.from(new Set([...getCellTeachersFast(p1.cell), ...getCellTeachersFast(p2.cell)])),
                    };
                    const base1Pre = pre1Info.blocks.filter((_, idx) => !(p1InPre && idx === p1Idx) && !(qItem.isPre && idx === qItem.idx));
                    const base1Post = post1Info.blocks.filter((_, idx) => !(!p1InPre && idx === p1Idx) && !(!qItem.isPre && idx === qItem.idx));
                    // Generate candidate layouts ignoring cross-grade clash so we can find and liberate the exact blocker!
                    const d1Raw: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                    if (p1InPre === qItem.isPre) {
                      d1Raw.push(
                        ...buildDayLayouts1F(
                          grade, d1, base1Pre, base1Post, pre1Slots, post1Slots, pre1Info, post1Info,
                          mergedPairBL, p1InPre, !p1InPre, false
                        )
                      );
                    } else {
                      const tgtInPre = p1InPre;
                      const donorList = tgtInPre ? base1Pre : base1Post;
                      for (let di = 0; di < donorList.length && d1Raw.length < 3; di++) {
                        if (donorList[di].cells.length !== 1 || donorList[di].subjNorm === 'PJ') continue;
                        const sh = donorList[di];
                        const finalPre = tgtInPre ? [...base1Pre.filter((_, x) => x !== di), mergedPairBL] : [...base1Pre, sh];
                        const finalPost = tgtInPre ? [...base1Post, sh] : [...base1Post.filter((_, x) => x !== di), mergedPairBL];
                        const sPre = new Set(finalPre.map((x) => x.subjNorm));
                        if (finalPost.some((x) => sPre.has(x.subjNorm))) continue;
                        const pPls = findHalfPlacements1F(grade, d1, pre1Slots, pre1Info.fixedMask, pre1Info.origCells, finalPre, false, 2);
                        if (pPls.length === 0) continue;
                        const qPls = findHalfPlacements1F(grade, d1, post1Slots, post1Info.fixedMask, post1Info.origCells, finalPost, false, 2);
                        for (const pPre of pPls) {
                          for (const pPost of qPls) {
                            d1Raw.push({ pre: pPre, post: pPost });
                            if (d1Raw.length >= 3) break;
                          }
                          if (d1Raw.length >= 3) break;
                        }
                      }
                    }
                    if (d1Raw.length === 0) continue;

                    const base2Pre = pre2Info.blocks.filter((_, idx) => !(p2InPre && idx === p2Idx));
                    const base2Post = post2Info.blocks.filter((_, idx) => !(!p2InPre && idx === p2Idx));
                    const d2Raw = buildDayLayouts1F(
                      grade, d2, base2Pre, base2Post, pre2Slots, post2Slots, pre2Info, post2Info,
                      qItem.blk, p2InPre, !p2InPre, false
                    );
                    if (d2Raw.length === 0) continue;

                    const beforeB1BL = getDayLayoutBreakdown(grade, d1);
                    const beforeB2BL = getDayLayoutBreakdown(grade, d2);
                    const coordsGrade = [
                      ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                      ...reg2.map((s) => ({ grade, day: d2, slot: s })),
                    ];
                    const affGrade = Array.from(
                      new Set([
                        ...pre1Info.blocks.flatMap((x) => x.teachers),
                        ...post1Info.blocks.flatMap((x) => x.teachers),
                        ...pre2Info.blocks.flatMap((x) => x.teachers),
                        ...post2Info.blocks.flatMap((x) => x.teachers),
                      ])
                    );

                    for (const l1 of d1Raw) {
                      if (consolidated || blOps >= 450) break;
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                      for (const l2 of d2Raw) {
                        if (consolidated || blOps >= 450) break;
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });

                        if (
                          !isDayLayoutNonWorsening(
                            [beforeB1BL, beforeB2BL],
                            [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)]
                          ) ||
                          getPjPkPenaltyForGrade(grid, grade) > beforePj
                        ) {
                          continue;
                        }

                        // Find unique cross-grade blocking block(s)
                        const blKeys = new Set<string>();
                        const blRaw: Array<{ og: number; day: DayOfWeek; slot: SlotTimeInfo }> = [];
                        for (const { day: ckD, slot: ckS } of coordsGrade) {
                          const ckC = grid[grade]?.[ckD]?.[ckS.slotId];
                          if (!ckC || ckC.subjectCode === 'PN') continue;
                          const ckT = getCellTeachersFast(ckC);
                          for (const { og, os } of getOverlappingSlotsCached(grade, ckD, ckS)) {
                            const oc = grid[og]?.[ckD]?.[os.slotId];
                            if (!oc || oc.subjectCode === 'PN') continue;
                            if (getCellTeachersFast(oc).some((t) => ckT.includes(t))) {
                              const k = `${og}_${ckD}_${os.slotId}`;
                              if (!blKeys.has(k)) {
                                blKeys.add(k);
                                blRaw.push({ og, day: ckD, slot: os });
                              }
                            }
                          }
                        }
                        if (blRaw.length === 0 || blRaw.length > 2) continue;
                        // Collapse blRaw into 1 contiguous same-subject block in og
                        const og0 = blRaw[0].og;
                        const dBlk = blRaw[0].day;
                        if (blRaw.some((x) => x.og !== og0 || x.day !== dBlk)) continue;
                        const regBlk = getRegSlotsCached(og0, dBlk);
                        const blIdxList = blRaw
                          .map((x) => regBlk.findIndex((rs) => rs.slotId === x.slot.slotId))
                          .filter((idx) => idx >= 0)
                          .sort((x, y) => x - y);
                        if (blIdxList.length !== blRaw.length) continue;
                        if (blIdxList.length === 2 && blIdxList[1] !== blIdxList[0] + 1) continue;
                        const blkFirst = grid[og0]?.[dBlk]?.[regBlk[blIdxList[0]].slotId];
                        if (!blkFirst) continue;
                        const blkSubj = normSubj1F(blkFirst.subjectCode);
                        let iStart = blIdxList[0];
                        let iEnd = blIdxList[blIdxList.length - 1];
                        while (
                          iStart > 0 &&
                          (regBlk[iStart - 1].endMinutes <= 585) === (regBlk[iStart].endMinutes <= 585) &&
                          normSubj1F(grid[og0]?.[dBlk]?.[regBlk[iStart - 1].slotId]?.subjectCode) === blkSubj
                        ) {
                          iStart--;
                        }
                        while (
                          iEnd + 1 < regBlk.length &&
                          (regBlk[iEnd + 1].endMinutes <= 585) === (regBlk[iEnd].endMinutes <= 585) &&
                          normSubj1F(grid[og0]?.[dBlk]?.[regBlk[iEnd + 1].slotId]?.subjectCode) === blkSubj
                        ) {
                          iEnd++;
                        }
                        const blkSlots = regBlk.slice(iStart, iEnd + 1);
                        const blkCells = blkSlots.map((s) => grid[og0]?.[dBlk]?.[s.slotId]);
                        if (
                          blkCells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PK') ||
                          (dBlk === 'SELASA' && blkSlots.some((s) => s.slotId === 'W1')) ||
                          (og0 === 1 && dBlk !== 'JUMAAT' && blkSlots.some((s) => s.slotId === 'W5'))
                        ) {
                          continue;
                        }
                        const blkLen = blkSlots.length;
                        if (blkLen > 2) continue;
                        const blkTeachers = Array.from(new Set(blkCells.flatMap((c) => getCellTeachersFast(c!))));
                        const beforePjOg = getPjPkPenaltyForGrade(grid, og0);
                        const beforeOg1 = getDayLayoutBreakdown(og0, dBlk);

                        // Try swapping blk in og0 with any same-length target window in og0 (same day or other day)
                        for (const dAlt of DAYS_OF_WEEK) {
                          if (consolidated || blOps >= 450) break;
                          if (blkSubj === 'PJ' && dAlt !== dBlk && og0 >= 2) continue;
                          const regAlt = getRegSlotsCached(og0, dAlt);
                          const beforeOg2 = dAlt === dBlk ? null : getDayLayoutBreakdown(og0, dAlt);
                          for (let j = 0; j + blkLen <= regAlt.length && !consolidated; j++) {
                            if (++blOps > 450) break;
                            const dstSlots = regAlt.slice(j, j + blkLen);
                            if (dstSlots.some((s, k) => k > 0 && (s.endMinutes <= 585) !== (dstSlots[0].endMinutes <= 585))) continue;
                            if (dAlt === dBlk && dstSlots.some((ds) => blkSlots.some((bs) => bs.slotId === ds.slotId))) continue;
                            if (blkSubj === 'PJ' && dstSlots.some((s) => s.slotId !== 'W1' && s.slotId !== 'W2')) continue;
                            if (dAlt === 'SELASA' && dstSlots.some((s) => s.slotId === 'W1')) continue;
                            if (og0 === 1 && dAlt !== 'JUMAAT' && dstSlots.some((s) => s.slotId === 'W5')) continue;
                            const dstCells = dstSlots.map((s) => grid[og0]?.[dAlt]?.[s.slotId] || null);
                            if (
                              dstCells.some(
                                (c) =>
                                  c &&
                                  (c.isLocked ||
                                    c.subjectCode === 'PN' ||
                                    c.subjectCode === 'PJ' ||
                                    c.subjectCode === 'PK' ||
                                    (dAlt !== dBlk && isBreakingTwoPeriodPmPaiFast(og0, dAlt, c)))
                              )
                            ) {
                              continue;
                            }
                            if (
                              dstCells.some((c) => c) &&
                              dstCells.some((c) => !c || normSubj1F(c.subjectCode) !== normSubj1F(dstCells[0]?.subjectCode))
                            ) {
                              continue;
                            }
                            if (dstCells[0] && normSubj1F(dstCells[0].subjectCode) === blkSubj) continue;
                            // Ensure dstCells is full same-subject run if non-null (don't split a 2p/3p block!)
                            if (dstCells[0]) {
                              const dSubj = normSubj1F(dstCells[0].subjectCode);
                              const prevSame =
                                j > 0 &&
                                (regAlt[j - 1].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) &&
                                normSubj1F(grid[og0]?.[dAlt]?.[regAlt[j - 1].slotId]?.subjectCode) === dSubj;
                              const nextSame =
                                j + blkLen < regAlt.length &&
                                (regAlt[j + blkLen].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) &&
                                normSubj1F(grid[og0]?.[dAlt]?.[regAlt[j + blkLen].slotId]?.subjectCode) === dSubj;
                              if (prevSame || nextSame) continue;
                            }
                            const dstTeachers = Array.from(new Set(dstCells.flatMap((c) => (c ? getCellTeachersFast(c) : []))));
                            const affAll = Array.from(new Set([...affGrade, ...blkTeachers, ...dstTeachers]));
                            const touchDaysAll = Array.from(new Set([d1, d2, dBlk, dAlt]));
                            // Capture teacher safety before swapping og0 (note grade already applied tentatively; restore to snapshot before capturing? Better: capture before grade? No, we capture cleanly!)
                            // Revert grade briefly to capture exact baseline safety snapshot
                            pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                            post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                            pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                            post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                            const snapBL = captureTeacherSafetySnap(affAll, touchDaysAll);

                            // Apply both (grade l1/l2) + (og0 blk<->dst)
                            pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                            post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                            pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                            post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });
                            blkSlots.forEach((bs, k) => { grid[og0][dBlk][bs.slotId] = dstCells[k]; });
                            dstSlots.forEach((ds, k) => { grid[og0][dAlt][ds.slotId] = blkCells[k]!; });

                            const ogLayoutOk = isDayLayoutNonWorsening(
                              beforeOg2 ? [beforeOg1, beforeOg2] : [beforeOg1],
                              beforeOg2
                                ? [getDayLayoutBreakdown(og0, dBlk), getDayLayoutBreakdown(og0, dAlt)]
                                : [getDayLayoutBreakdown(og0, dBlk)]
                            );
                            const allCheckCoords = [
                              ...coordsGrade,
                              ...blkSlots.map((bs) => ({ grade: og0, day: dBlk, slot: bs })),
                              ...dstSlots.map((ds) => ({ grade: og0, day: dAlt, slot: ds })),
                            ];
                            if (
                              ogLayoutOk &&
                              getPjPkPenaltyForGrade(grid, og0) <= beforePjOg &&
                              sumLocalClashes(allCheckCoords) === 0 &&
                              isStreak6OrOver8Safe(affAll, touchDaysAll, snapBL.over8, snapBL.streak6, snapBL.excess)
                            ) {
                              fixedCount++;
                              consolidated = true;
                              break;
                            }

                            blkSlots.forEach((bs, k) => { grid[og0][dBlk][bs.slotId] = blkCells[k]!; });
                            dstSlots.forEach((ds, k) => { grid[og0][dAlt][ds.slotId] = dstCells[k]; });
                          }
                        }
                      }
                      if (!consolidated) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                      }
                    }
                    if (!consolidated) {
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                    }
                  }
                }
              }
            }
          }

          // Helper for Passes 1F-G & 1F-R3: rebuild single-day layouts after removing 1 cell of `remSubj` and adding `addBlk` (len 1)
          const buildDayDeltaLayouts1F = (
            d: DayOfWeek,
            preSlots: SlotTimeInfo[],
            postSlots: SlotTimeInfo[],
            preInfo: ReturnType<typeof extractHalfFor1F>,
            postInfo: ReturnType<typeof extractHalfFor1F>,
            remIsPre: boolean,
            remBlkIdx: number,
            addCell: TimetableCell,
            addSubj: string
          ): Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> => {
            const remList = remIsPre ? preInfo.blocks : postInfo.blocks;
            const remOrig = remList[remBlkIdx];
            if (!remOrig || remOrig.cells.length === 0) return [];
            const shrunkCells = remOrig.cells.slice(0, remOrig.cells.length - 1);
            const shrunkBlk: PairBlock1F | null =
              shrunkCells.length > 0
                ? {
                    subjNorm: remOrig.subjNorm,
                    cells: shrunkCells,
                    teachers: Array.from(new Set(shrunkCells.flatMap((c) => getCellTeachersFast(c)))),
                  }
                : null;
            const basePre = preInfo.blocks
              .map((b, idx) => (remIsPre && idx === remBlkIdx ? shrunkBlk : b))
              .filter((b): b is PairBlock1F => Boolean(b));
            const basePost = postInfo.blocks
              .map((b, idx) => (!remIsPre && idx === remBlkIdx ? shrunkBlk : b))
              .filter((b): b is PairBlock1F => Boolean(b));

            const addTeachers = getCellTeachersFast(addCell);
            const exPreIdx = basePre.findIndex((b) => b.subjNorm === addSubj);
            const exPostIdx = basePost.findIndex((b) => b.subjNorm === addSubj);
            if (exPreIdx >= 0 && exPostIdx >= 0) return [];

            if (exPreIdx >= 0 || exPostIdx >= 0) {
              const targetInPre = exPreIdx >= 0;
              const targetIdx = targetInPre ? exPreIdx : exPostIdx;
              const targetOrig = targetInPre ? basePre[targetIdx] : basePost[targetIdx];
              if (targetOrig.cells.length + 1 > getRepairDailyCap(grade, addSubj)) return [];
              const grownBlk: PairBlock1F = {
                subjNorm: addSubj,
                cells: [...targetOrig.cells, addCell],
                teachers: Array.from(new Set([...targetOrig.teachers, ...addTeachers])),
              };
              const bPre = basePre.filter((_, idx) => !(targetInPre && idx === targetIdx));
              const bPost = basePost.filter((_, idx) => !(!targetInPre && idx === targetIdx));
              if (targetInPre === remIsPre) {
                return buildDayLayouts1F(
                  grade, d, bPre, bPost, preSlots, postSlots, preInfo, postInfo,
                  grownBlk, targetInPre, !targetInPre, enforceZeroClash
                );
              }
              const deltaResults: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
              // Option 1: keep grownBlk in targetInPre (+1) and move a 1p block mv from targetInPre -> remIsPre
              const tgtPool = targetInPre ? bPre : bPost;
              for (let mi = 0; mi < tgtPool.length && deltaResults.length < 4; mi++) {
                if (tgtPool[mi].cells.length !== 1 || tgtPool[mi].subjNorm === 'PJ') continue;
                const mv = tgtPool[mi];
                const nPre = targetInPre ? [...bPre.filter((_, x) => x !== mi), grownBlk] : [...bPre, mv];
                const nPost = targetInPre ? [...bPost, mv] : [...bPost.filter((_, x) => x !== mi), grownBlk];
                const sP = new Set(nPre.map((b) => b.subjNorm));
                if (nPost.some((b) => sP.has(b.subjNorm))) continue;
                const pPls = findHalfPlacements1F(grade, d, preSlots, preInfo.fixedMask, preInfo.origCells, nPre, enforceZeroClash, 2);
                if (pPls.length === 0) continue;
                const qPls = findHalfPlacements1F(grade, d, postSlots, postInfo.fixedMask, postInfo.origCells, nPost, enforceZeroClash, 2);
                for (const pPre of pPls) {
                  for (const pPost of qPls) {
                    deltaResults.push({ pre: pPre, post: pPost });
                    if (deltaResults.length >= 4) break;
                  }
                  if (deltaResults.length >= 4) break;
                }
              }
              // Option 2: if grownBlk is len 2 (targetOrig was len 1), move grownBlk into remIsPre and a 1p block mv from remIsPre -> targetInPre
              if (grownBlk.cells.length === 2 && deltaResults.length < 4) {
                const remPool = remIsPre ? bPre : bPost;
                for (let mi = 0; mi < remPool.length && deltaResults.length < 4; mi++) {
                  if (remPool[mi].cells.length !== 1 || remPool[mi].subjNorm === 'PJ') continue;
                  const mv = remPool[mi];
                  const nPre = remIsPre ? [...bPre.filter((_, x) => x !== mi), grownBlk] : [...bPre, mv];
                  const nPost = remIsPre ? [...bPost, mv] : [...bPost.filter((_, x) => x !== mi), grownBlk];
                  const sP = new Set(nPre.map((b) => b.subjNorm));
                  if (nPost.some((b) => sP.has(b.subjNorm))) continue;
                  const pPls = findHalfPlacements1F(grade, d, preSlots, preInfo.fixedMask, preInfo.origCells, nPre, enforceZeroClash, 2);
                  if (pPls.length === 0) continue;
                  const qPls = findHalfPlacements1F(grade, d, postSlots, postInfo.fixedMask, postInfo.origCells, nPost, enforceZeroClash, 2);
                  for (const pPre of pPls) {
                    for (const pPost of qPls) {
                      deltaResults.push({ pre: pPre, post: pPost });
                      if (deltaResults.length >= 4) break;
                    }
                    if (deltaResults.length >= 4) break;
                  }
                }
              }
              return deltaResults;
            } else {
              const hardDistinct = grade <= 3 ? 5 : 6;
              const distinctSet = new Set([...basePre, ...basePost].map((b) => normalizeDistinctSubjectGroup(b.subjNorm)).filter((x) => x !== 'PN' && !isKlinikAnchorCode(x)));
              distinctSet.add(normalizeDistinctSubjectGroup(addSubj));
              if (distinctSet.size > hardDistinct) return [];
              const addBlk: PairBlock1F = { subjNorm: addSubj, cells: [addCell], teachers: addTeachers };
              return buildDayLayouts1F(
                grade, d, basePre, basePost, preSlots, postSlots, preInfo, postInfo,
                addBlk, remIsPre, !remIsPre, enforceZeroClash
              );
            }
          };

          // Pass 1F-G: Two-Day 2p -> 3+3 Absorption ([X(2)+p1(1)]@(d1) + [p2(1)+X(2)]@(d2) + [X(2)+uA(1)]@(dA)
          // => [target(2)+uA(1)]@(d1) + [X(3)]@(d2) + [X(3)]@(dA)), unlocks BC(12)->[3,3,3,3], BC(10)->[3,3,2,2], BI(6)->[3,3]
          if (!consolidated && Date.now() - phase1FStart <= budgetMs) {
            let opsG = 0;
            for (const allowMovePjG of [false, true]) {
              if (consolidated || opsG >= 350 || Date.now() - phase1FStart > budgetMs) break;
              for (const subjX of ['BC', 'BI', 'SN'] as const) {
                if (consolidated || opsG >= 350 || getRepairDailyCap(grade, subjX) < 3) continue;
                for (let a = 0; a < singleDays.length && !consolidated; a++) {
                  const p1 = singleDays[a];
                  const d1 = p1.day;
                  const reg1 = getRegSlotsCached(grade, d1);
                  const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
                  const post1Slots = reg1.filter((s) => s.endMinutes > 585);
                  const pre1Info = extractHalfFor1F(grade, d1, pre1Slots, allowMovePjG);
                  const post1Info = extractHalfFor1F(grade, d1, post1Slots, allowMovePjG);
                  if (pre1Info.blocks.length > 5 || post1Info.blocks.length > 5) continue;

                  const p1PreIdx = pre1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                  const p1PostIdx = post1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                  const p1InPre = p1PreIdx >= 0;
                  const p1Idx = p1InPre ? p1PreIdx : p1PostIdx;
                  const x1PreIdx = pre1Info.blocks.findIndex((blk) => blk.subjNorm === subjX && blk.cells.length === 2);
                  const x1PostIdx = post1Info.blocks.findIndex((blk) => blk.subjNorm === subjX && blk.cells.length === 2);
                  const x1InPre = x1PreIdx >= 0;
                  const x1Idx = x1InPre ? x1PreIdx : x1PostIdx;
                  if (p1Idx < 0 || x1Idx < 0) continue;
                  const x1Blk = x1InPre ? pre1Info.blocks[x1Idx] : post1Info.blocks[x1Idx];

                  for (let b = 0; b < singleDays.length && !consolidated; b++) {
                    if (b === a) continue;
                    const p2 = singleDays[b];
                    const d2 = p2.day;
                    const reg2 = getRegSlotsCached(grade, d2);
                    const pre2Slots = reg2.filter((s) => s.endMinutes <= 585);
                    const post2Slots = reg2.filter((s) => s.endMinutes > 585);
                    const pre2Info = extractHalfFor1F(grade, d2, pre2Slots, allowMovePjG);
                    const post2Info = extractHalfFor1F(grade, d2, post2Slots, allowMovePjG);
                    if (pre2Info.blocks.length > 5 || post2Info.blocks.length > 5) continue;

                    const p2PreIdx = pre2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                    const p2PostIdx = post2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                    const p2InPre = p2PreIdx >= 0;
                    const p2Idx = p2InPre ? p2PreIdx : p2PostIdx;
                    const x2PreIdx = pre2Info.blocks.findIndex((blk) => blk.subjNorm === subjX && blk.cells.length === 2);
                    const x2PostIdx = post2Info.blocks.findIndex((blk) => blk.subjNorm === subjX && blk.cells.length === 2);
                    if (p2Idx < 0 || (x2PreIdx < 0 && x2PostIdx < 0)) continue;

                    const d2Layouts = buildDayDeltaLayouts1F(
                      d2, pre2Slots, post2Slots, pre2Info, post2Info, p2InPre, p2Idx, x1Blk.cells[0], subjX
                    );
                    if (d2Layouts.length === 0) continue;

                    for (const dA of DAYS_OF_WEEK) {
                      if (consolidated || opsG >= 350 || dA === d1 || dA === d2) continue;
                      const regA = getRegSlotsCached(grade, dA);
                      const preASlots = regA.filter((s) => s.endMinutes <= 585);
                      const postASlots = regA.filter((s) => s.endMinutes > 585);
                      const preAInfo = extractHalfFor1F(grade, dA, preASlots, allowMovePjG);
                      const postAInfo = extractHalfFor1F(grade, dA, postASlots, allowMovePjG);
                      if (preAInfo.blocks.length > 5 || postAInfo.blocks.length > 5) continue;

                      const xAPreIdx = preAInfo.blocks.findIndex((blk) => blk.subjNorm === subjX && blk.cells.length === 2);
                      const xAPostIdx = postAInfo.blocks.findIndex((blk) => blk.subjNorm === subjX && blk.cells.length === 2);
                      if (xAPreIdx < 0 && xAPostIdx < 0) continue;

                      const uCands = [
                        ...preAInfo.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                        ...postAInfo.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                      ].filter(
                        (it) =>
                          it.blk.subjNorm !== subjX &&
                          it.blk.subjNorm !== targetCode &&
                          it.blk.subjNorm !== 'PN' &&
                          it.blk.subjNorm !== 'PJ' &&
                          it.blk.subjNorm !== 'PM/PAI' &&
                          (it.blk.cells.length === 1 || (it.blk.cells.length === 3 && !PAIR_CONSOLIDATE_CODES.includes(it.blk.subjNorm as any))) &&
                          (it.blk.subjNorm !== 'PK' ||
                            reg1.some((s) => (grid[grade]?.[d1]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ'))
                      );

                      for (const uItem of uCands) {
                        if (consolidated || ++opsG > 350 || Date.now() - phase1FStart > budgetMs) break;
                        const uSubj = uItem.blk.subjNorm;
                        const uCell = uItem.blk.cells[uItem.blk.cells.length - 1];
                        const dALayouts = buildDayDeltaLayouts1F(
                          dA, preASlots, postASlots, preAInfo, postAInfo, uItem.isPre, uItem.idx, x1Blk.cells[1], subjX
                        );
                        if (dALayouts.length === 0) continue;

                        // On d1: remove p1(1) + x1(2), add mergedTarget(2) + uCell(1)
                        const mergedG: PairBlock1F = {
                          subjNorm: targetCode,
                          cells: [p1.cell, p2.cell],
                          teachers: Array.from(new Set([...getCellTeachersFast(p1.cell), ...getCellTeachersFast(p2.cell)])),
                        };
                        const base1Pre = pre1Info.blocks.filter((_, idx) => !(p1InPre && idx === p1Idx) && !(x1InPre && idx === x1Idx));
                        const base1Post = post1Info.blocks.filter((_, idx) => !(!p1InPre && idx === p1Idx) && !(!x1InPre && idx === x1Idx));
                        const exU1Pre = base1Pre.findIndex((b) => b.subjNorm === uSubj);
                        const exU1Post = base1Post.findIndex((b) => b.subjNorm === uSubj);
                        if (exU1Pre >= 0 && exU1Post >= 0) continue;

                        let u1Blk: PairBlock1F;
                        let u1PreList = base1Pre;
                        let u1PostList = base1Post;
                        let forcePreU1 = false;
                        let forcePostU1 = false;
                        if (exU1Pre >= 0 || exU1Post >= 0) {
                          const inP = exU1Pre >= 0;
                          const ui = inP ? exU1Pre : exU1Post;
                          const exU = inP ? base1Pre[ui] : base1Post[ui];
                          if (exU.cells.length + 1 > getRepairDailyCap(grade, uSubj)) continue;
                          u1Blk = { subjNorm: uSubj, cells: [...exU.cells, uCell], teachers: Array.from(new Set([...exU.teachers, ...getCellTeachersFast(uCell)])) };
                          if (inP) { u1PreList = base1Pre.filter((_, idx) => idx !== ui); forcePreU1 = true; }
                          else { u1PostList = base1Post.filter((_, idx) => idx !== ui); forcePostU1 = true; }
                        } else {
                          const hardD1 = grade <= 3 ? 5 : 6;
                          const dSet1 = new Set([...base1Pre, ...base1Post].map((b) => normalizeDistinctSubjectGroup(b.subjNorm)).filter((x) => x !== 'PN' && !isKlinikAnchorCode(x)));
                          dSet1.add(normalizeDistinctSubjectGroup(targetCode));
                          dSet1.add(normalizeDistinctSubjectGroup(uSubj));
                          if (dSet1.size > hardD1) continue;
                          u1Blk = { subjNorm: uSubj, cells: [uCell], teachers: getCellTeachersFast(uCell) };
                        }

                        const d1Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                        for (const mInPre of p1InPre === x1InPre ? [p1InPre, !p1InPre] : [true, false]) {
                          if (d1Layouts.length >= 4) break;
                          for (const uInPre of forcePreU1 ? [true] : forcePostU1 ? [false] : [true, false]) {
                            const nPre = [...u1PreList, ...(mInPre ? [mergedG] : []), ...(uInPre ? [u1Blk] : [])];
                            const nPost = [...u1PostList, ...(!mInPre ? [mergedG] : []), ...(!uInPre ? [u1Blk] : [])];
                            const preLenSum = nPre.reduce((acc, b) => acc + b.cells.length, 0);
                            const postLenSum = nPost.reduce((acc, b) => acc + b.cells.length, 0);
                            const freePre = pre1Info.fixedMask.filter((f) => !f).length;
                            const freePost = post1Info.fixedMask.filter((f) => !f).length;
                            if (preLenSum !== freePre || postLenSum !== freePost) continue;
                            const sPre = new Set(nPre.map((b) => b.subjNorm));
                            if (nPost.some((b) => sPre.has(b.subjNorm))) continue;
                            const pPls = findHalfPlacements1F(grade, d1, pre1Slots, pre1Info.fixedMask, pre1Info.origCells, nPre, enforceZeroClash, 2);
                            if (pPls.length === 0) continue;
                            const qPls = findHalfPlacements1F(grade, d1, post1Slots, post1Info.fixedMask, post1Info.origCells, nPost, enforceZeroClash, 2);
                            for (const pp of pPls) {
                              for (const qp of qPls) {
                                d1Layouts.push({ pre: pp, post: qp });
                                if (d1Layouts.length >= 4) break;
                              }
                              if (d1Layouts.length >= 4) break;
                            }
                            if (d1Layouts.length >= 4) break;
                          }
                        }
                        if (d1Layouts.length === 0) continue;

                        const b1G = getDayLayoutBreakdown(grade, d1);
                        const b2G = getDayLayoutBreakdown(grade, d2);
                        const bAG = getDayLayoutBreakdown(grade, dA);
                        const coordsG = [
                          ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                          ...reg2.map((s) => ({ grade, day: d2, slot: s })),
                          ...regA.map((s) => ({ grade, day: dA, slot: s })),
                        ];
                        const beforeLocG = sumLocalClashes(coordsG);
                        const affG = Array.from(
                          new Set([
                            ...pre1Info.blocks.flatMap((x) => x.teachers),
                            ...post1Info.blocks.flatMap((x) => x.teachers),
                            ...pre2Info.blocks.flatMap((x) => x.teachers),
                            ...post2Info.blocks.flatMap((x) => x.teachers),
                            ...preAInfo.blocks.flatMap((x) => x.teachers),
                            ...postAInfo.blocks.flatMap((x) => x.teachers),
                          ])
                        );
                        const snapG = captureTeacherSafetySnap(affG, [d1, d2, dA]);

                        for (const l1 of d1Layouts) {
                          if (consolidated) break;
                          pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                          post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                          for (const l2 of d2Layouts) {
                            if (consolidated) break;
                            pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                            post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });
                            for (const lA of dALayouts) {
                              preASlots.forEach((s, k) => { grid[grade][dA][s.slotId] = lA.pre[k]; });
                              postASlots.forEach((s, k) => { grid[grade][dA][s.slotId] = lA.post[k]; });
                              if (
                                isDayLayoutNonWorsening(
                                  [b1G, b2G, bAG],
                                  [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2), getDayLayoutBreakdown(grade, dA)]
                                ) &&
                                getPjPkPenaltyForGrade(grid, grade) <= beforePj &&
                                sumLocalClashes(coordsG) <= beforeLocG &&
                                isStreak6OrOver8Safe(affG, [d1, d2, dA], snapG.over8, snapG.streak6, snapG.excess)
                              ) {
                                fixedCount++;
                                consolidated = true;
                                break;
                              }
                            }
                            if (!consolidated) {
                              preASlots.forEach((s, k) => { grid[grade][dA][s.slotId] = preAInfo.origCells[k]; });
                              postASlots.forEach((s, k) => { grid[grade][dA][s.slotId] = postAInfo.origCells[k]; });
                            }
                          }
                          if (!consolidated) {
                            pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                            post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                          }
                        }
                        if (!consolidated) {
                          pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                          post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                        }
                      }
                    }
                  }
                }
              }
            }
          }

          // Pass 1F-R3: 3-Day 1-Period Resize/Move Ring (dMerge(-X1,+p2) <- dGive(-p2,+Y1) <- dBridge(-Y1,+X1))
          if (!consolidated && Date.now() - phase1FStart <= budgetMs) {
            let opsR3 = 0;
            for (const allowMovePjR3 of [false, true]) {
              if (consolidated || opsR3 >= 420 || Date.now() - phase1FStart > budgetMs) break;
              for (let a = 0; a < singleDays.length && !consolidated; a++) {
                const p1 = singleDays[a];
                const d1 = p1.day;
                const reg1 = getRegSlotsCached(grade, d1);
                const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
                const post1Slots = reg1.filter((s) => s.endMinutes > 585);
                const pre1Info = extractHalfFor1F(grade, d1, pre1Slots, allowMovePjR3);
                const post1Info = extractHalfFor1F(grade, d1, post1Slots, allowMovePjR3);
                if (pre1Info.blocks.length > 5 || post1Info.blocks.length > 5) continue;

                const p1PreIdx = pre1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1PostIdx = post1Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                const p1InPre = p1PreIdx >= 0;
                const p1Idx = p1InPre ? p1PreIdx : p1PostIdx;
                if (p1Idx < 0) continue;

                const xCandsR3 = [
                  ...pre1Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                  ...post1Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                ].filter(
                  (it) =>
                    it.blk.subjNorm !== targetCode &&
                    it.blk.subjNorm !== 'PN' &&
                    it.blk.subjNorm !== 'PJ' &&
                    it.blk.subjNorm !== 'PM/PAI' &&
                    !(it.blk.cells.length === 2 && PAIR_CONSOLIDATE_CODES.includes(it.blk.subjNorm as any))
                );

                for (let b = 0; b < singleDays.length && !consolidated; b++) {
                  if (b === a) continue;
                  const p2 = singleDays[b];
                  const d2 = p2.day;
                  const reg2 = getRegSlotsCached(grade, d2);
                  const pre2Slots = reg2.filter((s) => s.endMinutes <= 585);
                  const post2Slots = reg2.filter((s) => s.endMinutes > 585);
                  const pre2Info = extractHalfFor1F(grade, d2, pre2Slots, allowMovePjR3);
                  const post2Info = extractHalfFor1F(grade, d2, post2Slots, allowMovePjR3);
                  if (pre2Info.blocks.length > 5 || post2Info.blocks.length > 5) continue;

                  const p2PreIdx = pre2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                  const p2PostIdx = post2Info.blocks.findIndex((blk) => blk.subjNorm === targetCode && blk.cells.length === 1);
                  const p2InPre = p2PreIdx >= 0;
                  const p2Idx = p2InPre ? p2PreIdx : p2PostIdx;
                  if (p2Idx < 0) continue;

                  for (const xItem of xCandsR3) {
                    if (consolidated || opsR3 >= 420 || Date.now() - phase1FStart > budgetMs) break;
                    const subjX = xItem.blk.subjNorm;
                    const xCell = xItem.blk.cells[xItem.blk.cells.length - 1];
                    // d1 loses xCell and replaces p1 with mergedTarget(2)
                    const mergedR3: PairBlock1F = {
                      subjNorm: targetCode,
                      cells: [p1.cell, p2.cell],
                      teachers: Array.from(new Set([...getCellTeachersFast(p1.cell), ...getCellTeachersFast(p2.cell)])),
                    };
                    const xRemCells = xItem.blk.cells.slice(0, xItem.blk.cells.length - 1);
                    const xShrunk: PairBlock1F | null =
                      xRemCells.length > 0
                        ? { subjNorm: subjX, cells: xRemCells, teachers: Array.from(new Set(xRemCells.flatMap((c) => getCellTeachersFast(c)))) }
                        : null;
                    const base1PreR3 = pre1Info.blocks
                      .map((blk, idx) => (p1InPre && idx === p1Idx ? null : xItem.isPre && idx === xItem.idx ? xShrunk : blk))
                      .filter((blk): blk is PairBlock1F => Boolean(blk));
                    const base1PostR3 = post1Info.blocks
                      .map((blk, idx) => (!p1InPre && idx === p1Idx ? null : !xItem.isPre && idx === xItem.idx ? xShrunk : blk))
                      .filter((blk): blk is PairBlock1F => Boolean(blk));

                    let d1R3Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                    if (p1InPre === xItem.isPre || xShrunk !== null) {
                      d1R3Layouts = buildDayLayouts1F(
                        grade, d1, base1PreR3, base1PostR3, pre1Slots, post1Slots, pre1Info, post1Info,
                        mergedR3, p1InPre, !p1InPre, enforceZeroClash
                      );
                    } else {
                      const pool1 = p1InPre ? base1PreR3 : base1PostR3;
                      for (let si = 0; si < pool1.length && d1R3Layouts.length < 3; si++) {
                        if (pool1[si].cells.length !== 1 || pool1[si].subjNorm === 'PJ') continue;
                        const sh = pool1[si];
                        const nPre = p1InPre ? [...base1PreR3.filter((_, k) => k !== si), mergedR3] : [...base1PreR3, sh];
                        const nPost = p1InPre ? [...base1PostR3, sh] : [...base1PostR3.filter((_, k) => k !== si), mergedR3];
                        const sP = new Set(nPre.map((z) => z.subjNorm));
                        if (nPost.some((z) => sP.has(z.subjNorm))) continue;
                        const pp = findHalfPlacements1F(grade, d1, pre1Slots, pre1Info.fixedMask, pre1Info.origCells, nPre, enforceZeroClash, 2);
                        if (pp.length === 0) continue;
                        const qp = findHalfPlacements1F(grade, d1, post1Slots, post1Info.fixedMask, post1Info.origCells, nPost, enforceZeroClash, 2);
                        for (const pPr of pp) {
                          for (const pPo of qp) {
                            d1R3Layouts.push({ pre: pPr, post: pPo });
                            if (d1R3Layouts.length >= 3) break;
                          }
                          if (d1R3Layouts.length >= 3) break;
                        }
                      }
                    }
                    if (d1R3Layouts.length === 0) continue;

                    for (const d3 of DAYS_OF_WEEK) {
                      if (consolidated || opsR3 >= 420 || d3 === d1 || d3 === d2) continue;
                      const reg3 = getRegSlotsCached(grade, d3);
                      if (subjX === 'PK' && !reg3.some((s) => (grid[grade]?.[d3]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ')) {
                        continue;
                      }
                      const pre3Slots = reg3.filter((s) => s.endMinutes <= 585);
                      const post3Slots = reg3.filter((s) => s.endMinutes > 585);
                      const pre3Info = extractHalfFor1F(grade, d3, pre3Slots, allowMovePjR3);
                      const post3Info = extractHalfFor1F(grade, d3, post3Slots, allowMovePjR3);
                      if (pre3Info.blocks.length > 5 || post3Info.blocks.length > 5) continue;

                      const yCandsR3 = [
                        ...pre3Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                        ...post3Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                      ].filter(
                        (it) =>
                          it.blk.subjNorm !== targetCode &&
                          it.blk.subjNorm !== subjX &&
                          it.blk.subjNorm !== 'PN' &&
                          it.blk.subjNorm !== 'PJ' &&
                          it.blk.subjNorm !== 'PM/PAI' &&
                          !(it.blk.cells.length === 2 && PAIR_CONSOLIDATE_CODES.includes(it.blk.subjNorm as any)) &&
                          (it.blk.subjNorm !== 'PK' ||
                            reg2.some((s) => (grid[grade]?.[d2]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ'))
                      );

                      for (const yItem of yCandsR3) {
                        if (consolidated || ++opsR3 > 420 || Date.now() - phase1FStart > budgetMs) break;
                        const subjY = yItem.blk.subjNorm;
                        const yCell = yItem.blk.cells[yItem.blk.cells.length - 1];
                        const d2R3Layouts = buildDayDeltaLayouts1F(
                          d2, pre2Slots, post2Slots, pre2Info, post2Info, p2InPre, p2Idx, yCell, subjY
                        );
                        if (d2R3Layouts.length === 0) continue;
                        const d3R3Layouts = buildDayDeltaLayouts1F(
                          d3, pre3Slots, post3Slots, pre3Info, post3Info, yItem.isPre, yItem.idx, xCell, subjX
                        );
                        if (d3R3Layouts.length === 0) continue;

                        const b1R3 = getDayLayoutBreakdown(grade, d1);
                        const b2R3 = getDayLayoutBreakdown(grade, d2);
                        const b3R3 = getDayLayoutBreakdown(grade, d3);
                        const coordsR3 = [
                          ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                          ...reg2.map((s) => ({ grade, day: d2, slot: s })),
                          ...reg3.map((s) => ({ grade, day: d3, slot: s })),
                        ];
                        const beforeLocR3 = sumLocalClashes(coordsR3);
                        const affR3 = Array.from(
                          new Set([
                            ...pre1Info.blocks.flatMap((x) => x.teachers),
                            ...post1Info.blocks.flatMap((x) => x.teachers),
                            ...pre2Info.blocks.flatMap((x) => x.teachers),
                            ...post2Info.blocks.flatMap((x) => x.teachers),
                            ...pre3Info.blocks.flatMap((x) => x.teachers),
                            ...post3Info.blocks.flatMap((x) => x.teachers),
                          ])
                        );
                        const snapR3 = captureTeacherSafetySnap(affR3, [d1, d2, d3]);

                        for (const l1 of d1R3Layouts) {
                          if (consolidated) break;
                          pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                          post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                          for (const l2 of d2R3Layouts) {
                            if (consolidated) break;
                            pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                            post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });
                            for (const l3 of d3R3Layouts) {
                              pre3Slots.forEach((s, k) => { grid[grade][d3][s.slotId] = l3.pre[k]; });
                              post3Slots.forEach((s, k) => { grid[grade][d3][s.slotId] = l3.post[k]; });
                              if (
                                isDayLayoutNonWorsening(
                                  [b1R3, b2R3, b3R3],
                                  [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2), getDayLayoutBreakdown(grade, d3)]
                                ) &&
                                getPjPkPenaltyForGrade(grid, grade) <= beforePj &&
                                sumLocalClashes(coordsR3) <= beforeLocR3 &&
                                isStreak6OrOver8Safe(affR3, [d1, d2, d3], snapR3.over8, snapR3.streak6, snapR3.excess)
                              ) {
                                fixedCount++;
                                consolidated = true;
                                break;
                              }
                            }
                            if (!consolidated) {
                              pre3Slots.forEach((s, k) => { grid[grade][d3][s.slotId] = pre3Info.origCells[k]; });
                              post3Slots.forEach((s, k) => { grid[grade][d3][s.slotId] = post3Info.origCells[k]; });
                            }
                          }
                          if (!consolidated) {
                            pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                            post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                          }
                        }
                        if (!consolidated) {
                          pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                          post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                        }
                      }
                    }
                  }
                }
              }
            }
          }

          // Helper compaction: if a fragmented pair remains on this grade, merge fragmented SN/BI/BC [1]+[1/2] -> [2]/[3]
          // so stray 1-period islands of SN/BI/BC stop hogging 2p slots needed by PSV/RBT/SEJ/MT!
          if (!consolidated && Date.now() - phase1FStart <= budgetMs) {
            for (const hCode of ['SN', 'BI', 'BC'] as const) {
              if (consolidated || Date.now() - phase1FStart > budgetMs) break;
              const hCap = getRepairDailyCap(grade, hCode);
              if (hCap < 2) continue;
              const hSingleDays: Array<{ day: DayOfWeek; cell: TimetableCell }> = [];
              const hGrowDays: Array<{ day: DayOfWeek; len: number; cell: TimetableCell }> = [];
              for (const d of DAYS_OF_WEEK) {
                const cells = getRegSlotsCached(grade, d)
                  .map((s) => grid[grade]?.[d]?.[s.slotId])
                  .filter((c): c is TimetableCell => Boolean(c && !c.isLocked && (c.subjectCode || '').trim().toUpperCase() === hCode));
                if (cells.length === 1) hSingleDays.push({ day: d, cell: cells[0] });
                if (cells.length >= 1 && cells.length < hCap) hGrowDays.push({ day: d, len: cells.length, cell: cells[0] });
              }
              if (hSingleDays.length === 0 || hGrowDays.length < 2) continue;
              for (const hs of hSingleDays) {
                if (consolidated) break;
                const d1 = hs.day;
                const reg1 = getRegSlotsCached(grade, d1);
                const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
                const post1Slots = reg1.filter((s) => s.endMinutes > 585);
                const pre1Info = extractHalfFor1F(grade, d1, pre1Slots, false);
                const post1Info = extractHalfFor1F(grade, d1, post1Slots, false);
                if (pre1Info.blocks.length > 5 || post1Info.blocks.length > 5) continue;
                const h1Pre = pre1Info.blocks.findIndex((b) => b.subjNorm === hCode && b.cells.length === 1);
                const h1Post = post1Info.blocks.findIndex((b) => b.subjNorm === hCode && b.cells.length === 1);
                const h1InPre = h1Pre >= 0;
                const h1Idx = h1InPre ? h1Pre : h1Post;
                if (h1Idx < 0) continue;

                for (const hg of hGrowDays) {
                  if (consolidated || hg.day === d1) continue;
                  const d2 = hg.day;
                  const reg2 = getRegSlotsCached(grade, d2);
                  const pre2Slots = reg2.filter((s) => s.endMinutes <= 585);
                  const post2Slots = reg2.filter((s) => s.endMinutes > 585);
                  const pre2Info = extractHalfFor1F(grade, d2, pre2Slots, false);
                  const post2Info = extractHalfFor1F(grade, d2, post2Slots, false);
                  if (pre2Info.blocks.length > 5 || post2Info.blocks.length > 5) continue;
                  const qPool = [
                    ...pre2Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                    ...post2Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                  ].filter(
                    (it) =>
                      it.blk.cells.length === 1 &&
                      it.blk.subjNorm !== hCode &&
                      it.blk.subjNorm !== 'PN' &&
                      it.blk.subjNorm !== 'PJ' &&
                      it.blk.subjNorm !== 'PM/PAI' &&
                      (it.blk.subjNorm !== 'PK' ||
                        reg1.some((s) => (grid[grade]?.[d1]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ'))
                  );
                  for (const qH of qPool) {
                    if (consolidated) break;
                    const qCell = qH.blk.cells[0];
                    const l1H = buildDayDeltaLayouts1F(d1, pre1Slots, post1Slots, pre1Info, post1Info, h1InPre, h1Idx, qCell, qH.blk.subjNorm);
                    if (l1H.length === 0) continue;
                    const l2H = buildDayDeltaLayouts1F(d2, pre2Slots, post2Slots, pre2Info, post2Info, qH.isPre, qH.idx, hs.cell, hCode);
                    if (l2H.length === 0) continue;
                    const b1H = getDayLayoutBreakdown(grade, d1);
                    const b2H = getDayLayoutBreakdown(grade, d2);
                    const coordsH = [
                      ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                      ...reg2.map((s) => ({ grade, day: d2, slot: s })),
                    ];
                    const beforeLocH = sumLocalClashes(coordsH);
                    const affH = Array.from(new Set([
                      ...pre1Info.blocks.flatMap((x) => x.teachers),
                      ...post1Info.blocks.flatMap((x) => x.teachers),
                      ...pre2Info.blocks.flatMap((x) => x.teachers),
                      ...post2Info.blocks.flatMap((x) => x.teachers),
                    ]));
                    const snapH = captureTeacherSafetySnap(affH, [d1, d2]);
                    for (const l1 of l1H) {
                      if (consolidated) break;
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                      for (const l2 of l2H) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });
                        if (
                          isDayLayoutNonWorsening([b1H, b2H], [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)]) &&
                          getPjPkPenaltyForGrade(grid, grade) <= beforePj &&
                          sumLocalClashes(coordsH) <= beforeLocH &&
                          isStreak6OrOver8Safe(affH, [d1, d2], snapH.over8, snapH.streak6, snapH.excess)
                        ) {
                          fixedCount++;
                          consolidated = true;
                          break;
                        }
                      }
                      if (!consolidated) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                      }
                    }
                    if (!consolidated) {
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                    }
                  }
                }
              }
            }
          }
        }
      }
      if (!consolidated) break;
    }
  };

  consolidateTwoPeriodPairSubjects(650);

  // Post-1E Cleanup: Re-run full Phase 1C layout repair (including Tiers 3 & 4B) if 1D/1E/1F left any layout/cap split
  runPhase1CLayoutRepair(500, 12);

  // Phase 2: Fast Consecutive Streak & Daily Over-8 Elimination (preserves 0 clashes, 0 empty, PJ rules, PM/PAI 2p blocks & clean layout)
  const PHASE2_BUDGET_MS = 1050;

  const isTeacherConflictingAtSlot = (
    teachers: string[],
    targetGrade: number,
    targetDay: DayOfWeek,
    targetSlot: SlotTimeInfo
  ): boolean => {
    for (const { og, os } of getOverlappingSlotsCached(targetGrade, targetDay, targetSlot)) {
      const c = grid[og]?.[targetDay]?.[os.slotId];
      if (!c || c.subjectCode === 'PN') continue;
      const oTeachers = getCellTeachersFast(c);
      if (teachers.some((t) => oTeachers.includes(t))) return true;
    }
    return false;
  };

  const runPhase2StreakAndBalanceRepair = (budgetCapMs?: number) => {
  const phase2Start = Date.now();
  for (let pass = 0; pass < 36; pass++) {
    const curVal = validateTimetable(grid, academicYear, normalizedPemCode);
    const curAud = auditScheduleWorkload(grid, [], academicYear, normalizedPemCode);
    const only6PlusMode = curVal.consecutive6PlusCount > 0 || curAud.teachersOver8 > 0;
    const hasConsec5Only = curVal.consecutive5OnlyCount > 0;
    const heavyBalanceViolations = Object.values(curAud.teachers).filter(
      (tSum) => getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily) > 1e-6
    ).length;
    const hasMandatoryIssues =
      only6PlusMode || hasConsec5Only || curAud.teachersExceedingOver7Limit > 0 || heavyBalanceViolations > 0;
    const effectivePhase2Budget = Math.min(
      budgetCapMs ?? 999999,
      only6PlusMode
        ? 2400
        : hasConsec5Only
          ? 2800
          : heavyBalanceViolations > 0
            ? 2000
            : PHASE2_BUDGET_MS
    );
    if (Date.now() - phase2Start > effectivePhase2Budget) break;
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
    if (hasConsec5Only || !hasMandatoryIssues || only6PlusMode) {
      curVal.consecutive5PlusViolations.forEach((msg) => {
        if (only6PlusMode && !hasConsec5Only && !msg.includes('Melebihi 5') && !msg.includes('Melebihi had maks 5')) return;
        const m = msg.match(/^Guru\s+([^\s(]+)\s+\((ISNIN|SELASA|RABU|KHAMIS|JUMAAT)/i);
        if (m?.[1]) {
          const tU = m[1].trim().toUpperCase();
          flaggedTeachers.add(tU);
          if (m[2]) flaggedTeacherDays.add(`${tU}_${m[2].toUpperCase()}`);
        }
      });
    }
    Object.values(curAud.teachers).forEach((tSum) => {
      const tU = tSum.teacherCode.toUpperCase();
      if (only6PlusMode || hasConsec5Only) {
        if (tSum.maxDaily > 8.0) {
          flaggedTeachers.add(tU);
          DAYS_OF_WEEK.forEach((d) => {
            if ((tSum.daily[d] || 0) > 8.0 + 1e-6) {
              flaggedTeacherDays.add(`${tU}_${d}`);
            }
          });
        }
        return;
      }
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
        if (v > 8.0 + 1e-6) pen += 50_000 + Math.round((v - 8.0) * 10000);
        if (v > 7.0 + 1e-6) daysOver7++;
        sumSq += v * v;
      }
      if (daysOver7 > 2) pen += 65_000 + (daysOver7 - 2) * 20_000;
      else if (daysOver7 > 1) pen += 25;

      const wTotal = baseWeeklyTotal[t] || 0;
      if (wTotal >= 24) {
        const balDeficit = getTeacherBalanceDeficit(wTotal, newMap);
        if (balDeficit > 1e-6) {
          pen += Math.round(balDeficit * 8000);
        }
        pen += Math.round(sumSq * 4);
      }
      return pen;
    };

    let improved = false;

    // 2.0: Fixed-Target Klinik Anchor Swap (T2..T6: ISNIN W11 <-> SELASA W11 <-> JUMAAT W8) to break >=5/6 streaks or reduce over-load
    if (only6PlusMode || hasConsec5Only || heavyBalanceViolations > 0) {
      const klinikAnchors: Array<{ day: DayOfWeek; slotId: string }> = [
        { day: 'ISNIN', slotId: 'W11' },
        { day: 'SELASA', slotId: 'W11' },
        { day: 'JUMAAT', slotId: 'W8' },
      ];
      for (let grade = 2; grade <= 6 && !improved; grade++) {
        for (let a = 0; a < klinikAnchors.length && !improved; a++) {
          for (let b = a + 1; b < klinikAnchors.length && !improved; b++) {
            const tA = klinikAnchors[a];
            const tB = klinikAnchors[b];
            const sA = getRegSlotsCached(grade, tA.day).find((s) => s.slotId === tA.slotId);
            const sB = getRegSlotsCached(grade, tB.day).find((s) => s.slotId === tB.slotId);
            if (!sA || !sB) continue;
            const cA = grid[grade]?.[tA.day]?.[tA.slotId];
            const cB = grid[grade]?.[tB.day]?.[tB.slotId];
            if (!cA || !cB) continue;
            const scA = (cA.subjectCode || '').toUpperCase();
            const scB = (cB.subjectCode || '').toUpperCase();
            if ((!scA.startsWith('KLI') && scA !== 'KLINIK') || (!scB.startsWith('KLI') && scB !== 'KLINIK')) continue;
            const tAs = getAllCellTeacherCodes(cA, normalizedPemCode);
            const tBs = getAllCellTeacherCodes(cB, normalizedPemCode);
            const aff = Array.from(new Set([...tAs, ...tBs]));
            if (!aff.some((t) => flaggedTeacherDays.has(`${t}_${tA.day}`) || flaggedTeacherDays.has(`${t}_${tB.day}`))) continue;
            if (curVal.clashCount === 0) {
              if (isTeacherConflictingAtSlot(tAs, grade, tB.day, sB) || isTeacherConflictingAtSlot(tBs, grade, tA.day, sA)) continue;
            }
            const beforeLoc = sumLocalClashes([
              { grade, day: tA.day, slot: sA },
              { grade, day: tB.day, slot: sB },
            ]);
            const tASet = new Set(tAs);
            const tBSet = new Set(tBs);
            const evalKli = (isAfter: boolean) =>
              aff.reduce((acc, t) => {
                const d1Delta = !isAfter ? 0 : (tBSet.has(t) ? 1 : 0) - (tASet.has(t) ? 1 : 0);
                const d2Delta = !isAfter ? 0 : (tASet.has(t) ? 1 : 0) - (tBSet.has(t) ? 1 : 0);
                const stA = getTeacherHalfDayStreaks(t, tA.day);
                const stB = getTeacherHalfDayStreaks(t, tB.day);
                const sp = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                return acc + sp(stA.pre) + sp(stA.post) + sp(stB.pre) + sp(stB.post) + calcLoadPenalty(t, d1Delta, tA.day, d2Delta, tB.day);
              }, 0);
            const bSc = evalKli(false);
            grid[grade][tA.day][tA.slotId] = cB;
            grid[grade][tB.day][tB.slotId] = cA;
            const aLoc = sumLocalClashes([
              { grade, day: tA.day, slot: sA },
              { grade, day: tB.day, slot: sB },
            ]);
            if (aLoc <= beforeLoc && evalKli(true) < bSc) {
              fixedCount++;
              improved = true;
              break;
            }
            grid[grade][tA.day][tA.slotId] = cA;
            grid[grade][tB.day][tB.slotId] = cB;
          }
        }
      }
      // Coupled 2-Grade Klinik Anchor Permutation (when T.2 and T.3 share Klinik pairs on ISNIN/SELASA/JUMAAT)
      if (!improved) {
        for (let g1 = 2; g1 <= 6 && !improved; g1++) {
          for (let g2 = g1 + 1; g2 <= 6 && !improved; g2++) {
            for (let a1 = 0; a1 < klinikAnchors.length && !improved; a1++) {
              for (let b1 = a1 + 1; b1 < klinikAnchors.length && !improved; b1++) {
                const t1A = klinikAnchors[a1];
                const t1B = klinikAnchors[b1];
                const s1A = getRegSlotsCached(g1, t1A.day).find((s) => s.slotId === t1A.slotId);
                const s1B = getRegSlotsCached(g1, t1B.day).find((s) => s.slotId === t1B.slotId);
                const c1A = s1A ? grid[g1]?.[t1A.day]?.[t1A.slotId] : null;
                const c1B = s1B ? grid[g1]?.[t1B.day]?.[t1B.slotId] : null;
                if (!s1A || !s1B || !c1A || !c1B || !isKlinikAnchorCode(c1A.subjectCode) || !isKlinikAnchorCode(c1B.subjectCode)) continue;
                const t1As = getAllCellTeacherCodes(c1A, normalizedPemCode);
                const t1Bs = getAllCellTeacherCodes(c1B, normalizedPemCode);
                if (![...t1As, ...t1Bs].some((t) => flaggedTeacherDays.has(`${t}_${t1A.day}`) || flaggedTeacherDays.has(`${t}_${t1B.day}`))) continue;

                for (let a2 = 0; a2 < klinikAnchors.length && !improved; a2++) {
                  for (let b2 = a2 + 1; b2 < klinikAnchors.length && !improved; b2++) {
                    const t2A = klinikAnchors[a2];
                    const t2B = klinikAnchors[b2];
                    const s2A = getRegSlotsCached(g2, t2A.day).find((s) => s.slotId === t2A.slotId);
                    const s2B = getRegSlotsCached(g2, t2B.day).find((s) => s.slotId === t2B.slotId);
                    const c2A = s2A ? grid[g2]?.[t2A.day]?.[t2A.slotId] : null;
                    const c2B = s2B ? grid[g2]?.[t2B.day]?.[t2B.slotId] : null;
                    if (!s2A || !s2B || !c2A || !c2B || !isKlinikAnchorCode(c2A.subjectCode) || !isKlinikAnchorCode(c2B.subjectCode)) continue;
                    const t2As = getAllCellTeacherCodes(c2A, normalizedPemCode);
                    const t2Bs = getAllCellTeacherCodes(c2B, normalizedPemCode);
                    const affC = Array.from(new Set([...t1As, ...t1Bs, ...t2As, ...t2Bs]));
                    const touchDaysC = Array.from(new Set([t1A.day, t1B.day, t2A.day, t2B.day]));
                    const coordsC = [
                      { grade: g1, day: t1A.day, slot: s1A },
                      { grade: g1, day: t1B.day, slot: s1B },
                      { grade: g2, day: t2A.day, slot: s2A },
                      { grade: g2, day: t2B.day, slot: s2B },
                    ];
                    const beforeLocC = sumLocalClashes(coordsC);
                    const evalKliC = () => {
                      const stStats = getTeacherDailyStatsFast(affC);
                      return affC.reduce((acc, t) => {
                        let p = (stStats[t]?.daysOver8 || 0) * 50_000 + Math.round((stStats[t]?.over8Excess || 0) * 10000);
                        if ((stStats[t]?.daysOver7 || 0) > 2) p += 65_000 + ((stStats[t]?.daysOver7 || 0) - 2) * 20_000;
                        const sp = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                        for (const d of touchDaysC) {
                          const st = getTeacherHalfDayStreaks(t, d);
                          p += sp(st.pre) + sp(st.post);
                        }
                        return acc + p;
                      }, 0);
                    };
                    const bScC = evalKliC();
                    grid[g1][t1A.day][t1A.slotId] = c1B;
                    grid[g1][t1B.day][t1B.slotId] = c1A;
                    grid[g2][t2A.day][t2A.slotId] = c2B;
                    grid[g2][t2B.day][t2B.slotId] = c2A;
                    const aLocC = sumLocalClashes(coordsC);
                    if (aLocC <= beforeLocC && evalKliC() < bScC) {
                      fixedCount++;
                      improved = true;
                      break;
                    }
                    grid[g1][t1A.day][t1A.slotId] = c1A;
                    grid[g1][t1B.day][t1B.slotId] = c1B;
                    grid[g2][t2A.day][t2A.slotId] = c2A;
                    grid[g2][t2B.day][t2B.slotId] = c2B;
                  }
                }
              }
            }
          }
        }
      }
      // Tahun 1 W5 (`isAutoPKAR`) Cross-Day Anchor Swap (plus 1-unit blocker liberation) for over-8 / heavy balance / 5-streaks
      if (!improved) {
        const t1W5Slot: SlotTimeInfo = { slotId: 'W5', label: 'W5', startTime: '09:15', endTime: '09:45', startMinutes: 555, endMinutes: 585, isRecess: false };
        for (let dA = 0; dA < DAYS_OF_WEEK.length && !improved; dA++) {
          const dayA = DAYS_OF_WEEK[dA];
          if (dayA === 'JUMAAT') continue;
          const w5A = grid[1]?.[dayA]?.['W5'];
          if (!w5A || !w5A.isAutoPKAR) continue;
          const tAs = getAllCellTeacherCodes(w5A, normalizedPemCode);
          for (let dB = dA + 1; dB < DAYS_OF_WEEK.length && !improved; dB++) {
            const dayB = DAYS_OF_WEEK[dB];
            if (dayB === 'JUMAAT') continue;
            const w5B = grid[1]?.[dayB]?.['W5'];
            if (!w5B || !w5B.isAutoPKAR) continue;
            const tBs = getAllCellTeacherCodes(w5B, normalizedPemCode);
            const affW5 = Array.from(new Set([...tAs, ...tBs]));
            if (!affW5.some((t) => flaggedTeacherDays.has(`${t}_${dayA}`) || flaggedTeacherDays.has(`${t}_${dayB}`))) continue;
            const tASet = new Set(tAs);
            const tBSet = new Set(tBs);
            const evalW5 = (isAfter: boolean) =>
              affW5.reduce((acc, t) => {
                const d1Delta = !isAfter ? 0 : (tBSet.has(t) ? 1 : 0) - (tASet.has(t) ? 1 : 0);
                const d2Delta = !isAfter ? 0 : (tASet.has(t) ? 1 : 0) - (tBSet.has(t) ? 1 : 0);
                const stA = getTeacherHalfDayStreaks(t, dayA);
                const stB = getTeacherHalfDayStreaks(t, dayB);
                const sp = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                return acc + sp(stA.pre) + sp(stA.post) + sp(stB.pre) + sp(stB.post) + calcLoadPenalty(t, d1Delta, dayA, d2Delta, dayB);
              }, 0);
            const bW5Sc = evalW5(false);
            const bW5Loc = sumLocalClashes([
              { grade: 1, day: dayA, slot: t1W5Slot },
              { grade: 1, day: dayB, slot: t1W5Slot },
            ]);
            grid[1][dayA]['W5'] = w5B;
            grid[1][dayB]['W5'] = w5A;
            const aW5Loc = sumLocalClashes([
              { grade: 1, day: dayA, slot: t1W5Slot },
              { grade: 1, day: dayB, slot: t1W5Slot },
            ]);
            if (aW5Loc <= bW5Loc && evalW5(true) < bW5Sc) {
              fixedCount++;
              improved = true;
              break;
            }
            if (aW5Loc > bW5Loc && evalW5(true) < bW5Sc) {
              // Check if liberating 1 single blocker slot in another grade at W5 resolves it cleanly
              const bksW5: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
              ([
                [dayA, tBs],
                [dayB, tAs],
              ] as const).forEach(([dy, ts]) => {
                for (const { og, os } of getOverlappingSlotsCached(1, dy, t1W5Slot)) {
                  const oc = grid[og]?.[dy]?.[os.slotId];
                  if (oc && oc.subjectCode !== 'PN' && ts.some((t) => getCellTeachersFast(oc).includes(t))) {
                    bksW5.push({ og, day: dy, os, oc });
                  }
                }
              });
              if (bksW5.length === 1) {
                const blk = bksW5[0];
                if (
                  !blk.oc.isLocked &&
                  blk.oc.subjectCode !== 'PN' &&
                  blk.oc.subjectCode !== 'PJ' &&
                  blk.oc.subjectCode !== 'PK' &&
                  !(blk.day === 'SELASA' && blk.os.slotId === 'W1') &&
                  !isBreakingTwoPeriodPmPaiFast(blk.og, blk.day, blk.oc)
                ) {
                  const beforePjOg = getPjPkPenaltyForGrade(grid, blk.og);
                  const beforeOg1 = getDayLayoutBreakdown(blk.og, blk.day);
                  const blkTsW5 = getCellTeachersFast(blk.oc);
                  for (const d3 of DAYS_OF_WEEK) {
                    if (improved) break;
                    const beforeOg2 = d3 === blk.day ? null : getDayLayoutBreakdown(blk.og, d3);
                    for (const s3 of getRegSlotsCached(blk.og, d3)) {
                      if (d3 === blk.day && s3.slotId === blk.os.slotId) continue;
                      if (d3 === 'SELASA' && s3.slotId === 'W1') continue;
                      const c3 = grid[blk.og]?.[d3]?.[s3.slotId] || null;
                      if (c3 && (c3.isLocked || c3.subjectCode === 'PN' || c3.subjectCode === 'PJ' || c3.subjectCode === 'PK' || (d3 !== blk.day && isBreakingTwoPeriodPmPaiFast(blk.og, d3, c3)))) continue;
                      const c3TsW5 = c3 ? getCellTeachersFast(c3) : [];
                      if (isTeacherConflictingAtSlot(blkTsW5, blk.og, d3, s3) || (c3TsW5.length > 0 && isTeacherConflictingAtSlot(c3TsW5, blk.og, blk.day, blk.os))) continue;
                      grid[blk.og][blk.day][blk.os.slotId] = c3;
                      grid[blk.og][d3][s3.slotId] = blk.oc;
                      const ogCleanW5 =
                        isDayLayoutNonWorsening(
                          beforeOg2 ? [beforeOg1, beforeOg2] : [beforeOg1],
                          beforeOg2 ? [getDayLayoutBreakdown(blk.og, blk.day), getDayLayoutBreakdown(blk.og, d3)] : [getDayLayoutBreakdown(blk.og, blk.day)]
                        ) && getPjPkPenaltyForGrade(grid, blk.og) <= beforePjOg;
                      if (ogCleanW5) {
                        const libAffW5 = Array.from(new Set([...affW5, ...blkTsW5, ...c3TsW5]));
                        const libTouchW5 = Array.from(new Set([dayA, dayB, blk.day, d3]));
                        // Compare over8 / balance / streaks
                        const evalLibW5 = (isAfter: boolean) =>
                          libAffW5.reduce((acc, t) => {
                            const dA0 = !isAfter ? 0 : (tBSet.has(t) ? 1 : 0) - (tASet.has(t) ? 1 : 0);
                            const dB0 = !isAfter ? 0 : (tASet.has(t) ? 1 : 0) - (tBSet.has(t) ? 1 : 0);
                            const dBlk0 = !isAfter ? 0 : (c3TsW5.includes(t) ? 1 : 0) - (blkTsW5.includes(t) ? 1 : 0);
                            const d30 = !isAfter ? 0 : (blkTsW5.includes(t) ? 1 : 0) - (c3TsW5.includes(t) ? 1 : 0);
                            const row = baseDaily[t];
                            const m: Record<DayOfWeek, number> = row ? { ...row } : { ISNIN: 0, SELASA: 0, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
                            m[dayA] = (m[dayA] || 0) + dA0;
                            m[dayB] = (m[dayB] || 0) + dB0;
                            m[blk.day] = (m[blk.day] || 0) + dBlk0;
                            m[d3] = (m[d3] || 0) + d30;
                            let p = 0, o7 = 0, s2 = 0;
                            for (const dd of DAYS_OF_WEEK) {
                              const vv = m[dd] || 0;
                              if (vv > 8.0 + 1e-6) p += 50_000 + Math.round((vv - 8.0) * 10000);
                              if (vv > 7.0 + 1e-6) o7++;
                              s2 += vv * vv;
                            }
                            if (o7 > 2) p += 65_000 + (o7 - 2) * 20_000;
                            else if (o7 > 1) p += 25;
                            const wt = baseWeeklyTotal[t] || 0;
                            if (wt >= 24) {
                              const df = getTeacherBalanceDeficit(wt, m);
                              if (df > 1e-6) p += Math.round(df * 8000);
                              p += Math.round(s2 * 4);
                            }
                            const sp = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                            let stp = 0;
                            for (const td of libTouchW5) {
                              const st = getTeacherHalfDayStreaks(t, td);
                              stp += sp(st.pre) + sp(st.post);
                            }
                            return acc + p + stp;
                          }, 0);
                        const aLw5 = evalLibW5(true);
                        grid[1][dayA]['W5'] = w5A;
                        grid[1][dayB]['W5'] = w5B;
                        grid[blk.og][blk.day][blk.os.slotId] = blk.oc;
                        grid[blk.og][d3][s3.slotId] = c3;
                        if (aLw5 < evalLibW5(false)) {
                          grid[1][dayA]['W5'] = w5B;
                          grid[1][dayB]['W5'] = w5A;
                          grid[blk.og][blk.day][blk.os.slotId] = c3;
                          grid[blk.og][d3][s3.slotId] = blk.oc;
                          fixedCount++;
                          improved = true;
                          break;
                        }
                      } else {
                        grid[blk.og][blk.day][blk.os.slotId] = blk.oc;
                        grid[blk.og][d3][s3.slotId] = c3;
                      }
                    }
                  }
                }
              }
            }
            if (improved) break;
            grid[1][dayA]['W5'] = w5A;
            grid[1][dayB]['W5'] = w5B;
          }
        }
      }
    }

    // 2A: Same-Half-Day Adjacent Block Slide (e.g. [W1-2:PM/PAI, W3:X] <-> [W1:X, W2-3:PM/PAI]) to break 5/6 consecutive streaks cleanly with 0 layout/load changes
    if (!improved && (only6PlusMode || hasConsec5Only)) {
      const sameHalf2A = (a: SlotTimeInfo, b: SlotTimeInfo) => (a.endMinutes <= 585) === (b.endMinutes <= 585);
      for (let grade = 1; grade <= 6 && !improved; grade++) {
        for (const d1 of DAYS_OF_WEEK) {
          if (improved) break;
          const reg1 = getRegSlotsCached(grade, d1);
          // Collect contiguous same-subject blocks inside each half-day
          let idx = 0;
          while (idx < reg1.length && !improved) {
            const c0 = grid[grade]?.[d1]?.[reg1[idx].slotId];
            if (!c0) { idx++; continue; }
            const sc0 = (c0.subjectCode || '').trim().toUpperCase();
            let bEnd = idx;
            while (
              bEnd + 1 < reg1.length &&
              sameHalf2A(reg1[bEnd], reg1[bEnd + 1]) &&
              (grid[grade]?.[d1]?.[reg1[bEnd + 1].slotId]?.subjectCode || '').trim().toUpperCase() === sc0
            ) {
              bEnd++;
            }
            const nextStart = bEnd + 1;
            if (
              nextStart < reg1.length &&
              sameHalf2A(reg1[bEnd], reg1[nextStart]) &&
              !c0.isLocked &&
              sc0 !== 'PN' &&
              sc0 !== 'PJ' &&
              sc0 !== 'PK'
            ) {
              const cN = grid[grade]?.[d1]?.[reg1[nextStart].slotId];
              const scN = cN ? (cN.subjectCode || '').trim().toUpperCase() : '';
              if (cN && !cN.isLocked && scN !== 'PN' && scN !== 'PJ' && scN !== 'PK' && scN !== sc0) {
                let nEnd = nextStart;
                while (
                  nEnd + 1 < reg1.length &&
                  sameHalf2A(reg1[nEnd], reg1[nEnd + 1]) &&
                  (grid[grade]?.[d1]?.[reg1[nEnd + 1].slotId]?.subjectCode || '').trim().toUpperCase() === scN
                ) {
                  nEnd++;
                }
                const blkA = reg1.slice(idx, bEnd + 1);
                const blkB = reg1.slice(nextStart, nEnd + 1);
                const cellsA = blkA.map((s) => grid[grade][d1][s.slotId]!);
                const cellsB = blkB.map((s) => grid[grade][d1][s.slotId]!);
                if (!cellsA.some((c) => c.isLocked) && !cellsB.some((c) => c.isLocked)) {
                  const aff2A = Array.from(new Set([...cellsA, ...cellsB].flatMap((c) => getCellTeachersFast(c))));
                  if (aff2A.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) {
                    const winSlots = [...blkA, ...blkB];
                    const winCoords = winSlots.map((s) => ({ grade, day: d1, slot: s }));
                    const bLoc = sumLocalClashes(winCoords);
                    const pen2A = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                    const bStScore = aff2A.reduce((acc, t) => {
                      const st = getTeacherHalfDayStreaks(t, d1);
                      return acc + pen2A(st.pre) + pen2A(st.post);
                    }, 0);
                    const newCells = [...cellsB, ...cellsA];
                    winSlots.forEach((s, k) => { grid[grade][d1][s.slotId] = newCells[k]; });
                    const aLoc = sumLocalClashes(winCoords);
                    const aStScore = aLoc <= bLoc
                      ? aff2A.reduce((acc, t) => {
                          const st = getTeacherHalfDayStreaks(t, d1);
                          return acc + pen2A(st.pre) + pen2A(st.post);
                        }, 0)
                      : 999_999_999;
                    if (aLoc <= bLoc && aStScore < bStScore) {
                      fixedCount++;
                      improved = true;
                      break;
                    }
                    const origCells = [...cellsA, ...cellsB];
                    winSlots.forEach((s, k) => { grid[grade][d1][s.slotId] = origCells[k]; });
                  }
                }
              }
            }
            idx = bEnd + 1;
          }
        }
      }
    }

    // 2B: Same-Day Half-Day Block Redistribution & Permutation + 2C: Fast Cross-Day Whole-Block Swap with local half-day reorder
    if (!improved && (only6PlusMode || hasConsec5Only || heavyBalanceViolations > 0) && Date.now() - phase2Start <= effectivePhase2Budget + 200) {
      type MovableBlock2B = {
        subjNorm: string;
        cells: TimetableCell[];
        teachers: string[];
      };
      const normSubj2B = (raw: string | undefined): string => {
        const u = (raw || '').trim().toUpperCase();
        return u === 'PM' || u === 'PAI' || u === 'PM/PAI' ? 'PM/PAI' : u;
      };
      const pen2B = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);

      const extractHalfFor = (g: number, d: DayOfWeek, halfSlots: SlotTimeInfo[]) => {
        const fixedMask = halfSlots.map((s) => {
          const c = grid[g]?.[d]?.[s.slotId];
          return !c || Boolean(c.isLocked) || c.subjectCode === 'PN' || c.subjectCode === 'PJ';
        });
        const origCells = halfSlots.map((s) => grid[g]?.[d]?.[s.slotId] || null);
        const blocks: MovableBlock2B[] = [];
        let i = 0;
        while (i < halfSlots.length) {
          if (fixedMask[i] || !origCells[i]) {
            i++;
            continue;
          }
          const sNorm = normSubj2B(origCells[i]!.subjectCode);
          let j = i;
          while (
            j + 1 < halfSlots.length &&
            !fixedMask[j + 1] &&
            origCells[j + 1] &&
            normSubj2B(origCells[j + 1]!.subjectCode) === sNorm
          ) {
            j++;
          }
          const cells = origCells.slice(i, j + 1) as TimetableCell[];
          const teachers = Array.from(new Set(cells.flatMap((c) => getCellTeachersFast(c))));
          blocks.push({ subjNorm: sNorm, cells, teachers });
          i = j + 1;
        }
        return { fixedMask, origCells, blocks };
      };

      const isTeacherConflictingExceptGrade = (
        teachers: string[],
        targetGrade: number,
        targetDay: DayOfWeek,
        targetSlot: SlotTimeInfo,
        ignoreGrade?: number
      ): boolean => {
        for (const { og, os } of getOverlappingSlotsCached(targetGrade, targetDay, targetSlot)) {
          if (ignoreGrade !== undefined && og === ignoreGrade) continue;
          const c = grid[og]?.[targetDay]?.[os.slotId];
          if (!c || c.subjectCode === 'PN') continue;
          const oTeachers = getCellTeachersFast(c);
          if (teachers.some((t) => oTeachers.includes(t))) return true;
        }
        return false;
      };

      const findHalfPlacementsFor = (
        g: number,
        d: DayOfWeek,
        halfSlots: SlotTimeInfo[],
        fixedMask: boolean[],
        origCells: Array<TimetableCell | null>,
        blocks: MovableBlock2B[],
        maxOut = 6,
        ignoreGrade?: number
      ): Array<Array<TimetableCell | null>> => {
        const out: Array<Array<TimetableCell | null>> = [];
        const cur: Array<TimetableCell | null> = fixedMask.map((f, idx) => (f ? origCells[idx] : null));
        const used = new Array<boolean>(blocks.length).fill(false);

        const dfs = (pos: number) => {
          if (out.length >= maxOut) return;
          while (pos < halfSlots.length && (fixedMask[pos] || cur[pos] !== null)) pos++;
          if (pos >= halfSlots.length) {
            let contigOk = true;
            const seenPos = new Map<string, number>();
            for (let k = 0; k < cur.length; k++) {
              const sc = cur[k] ? normSubj2B(cur[k]!.subjectCode) : '';
              if (!sc || sc === 'PN') continue;
              const prev = seenPos.get(sc);
              if (prev !== undefined && prev !== k - 1) {
                contigOk = false;
                break;
              }
              seenPos.set(sc, k);
            }
            if (contigOk) out.push([...cur]);
            return;
          }
          for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
            if (used[bIdx]) continue;
            const blk = blocks[bIdx];
            const len = blk.cells.length;
            if (pos + len > halfSlots.length) continue;
            let fits = true;
            for (let k = 0; k < len; k++) {
              if (fixedMask[pos + k] || cur[pos + k] !== null) {
                fits = false;
                break;
              }
              if (
                curVal.clashCount === 0 &&
                isTeacherConflictingExceptGrade(blk.teachers, g, d, halfSlots[pos + k], ignoreGrade)
              ) {
                fits = false;
                break;
              }
            }
            if (!fits) continue;
            used[bIdx] = true;
            for (let k = 0; k < len; k++) cur[pos + k] = blk.cells[k];
            dfs(pos + len);
            for (let k = 0; k < len; k++) cur[pos + k] = null;
            used[bIdx] = false;
            if (out.length >= maxOut) return;
          }
        };
        dfs(0);
        return out;
      };

      const buildSubsets2B = (blocks: MovableBlock2B[]): number[][] => {
        const subs: number[][] = [[]];
        for (let i = 0; i < blocks.length; i++) {
          subs.push([i]);
          for (let j = i + 1; j < blocks.length; j++) subs.push([i, j]);
        }
        return subs;
      };

      if ((only6PlusMode || hasConsec5Only) && curVal.consecutive5PlusCount > 0) {
      for (let grade = 1; grade <= 6 && !improved; grade++) {
        for (const d1 of DAYS_OF_WEEK) {
          if (improved) break;
          const reg = getRegSlotsCached(grade, d1);
          if (reg.length === 0) continue;

          const dayTeachersSet = new Set<string>();
          let hasFlaggedHere = false;
          for (const s of reg) {
            const c = grid[grade]?.[d1]?.[s.slotId];
            if (!c || c.subjectCode === 'PN') continue;
            for (const t of getCellTeachersFast(c)) {
              dayTeachersSet.add(t);
              if (flaggedTeacherDays.has(`${t}_${d1}`)) hasFlaggedHere = true;
            }
          }
          if (!hasFlaggedHere) continue;

          const preSlots = reg.filter((s) => s.endMinutes <= 585);
          const postSlots = reg.filter((s) => s.endMinutes > 585);
          const preInfo = extractHalfFor(grade, d1, preSlots);
          const postInfo = extractHalfFor(grade, d1, postSlots);
          if (preInfo.blocks.length === 0 && postInfo.blocks.length === 0) continue;
          if (preInfo.blocks.length > 5 || postInfo.blocks.length > 5) continue;

          const dayTeachers = Array.from(dayTeachersSet);
          const beforeDayPen = dayTeachers.reduce((acc, t) => {
            const st = getTeacherHalfDayStreaks(t, d1);
            return acc + pen2B(st.pre) + pen2B(st.post);
          }, 0);
          const allRegCoords = reg.map((s) => ({ grade, day: d1, slot: s }));
          const beforeLocal2B = curVal.clashCount === 0 ? 0 : sumLocalClashes(allRegCoords);

          let bestPre: Array<TimetableCell | null> | null = null;
          let bestPost: Array<TimetableCell | null> | null = null;
          let bestPen = beforeDayPen;

          const preSubs = buildSubsets2B(preInfo.blocks);
          const postSubs = buildSubsets2B(postInfo.blocks);

          for (const subA of preSubs) {
            const lenA = subA.reduce((acc, idx) => acc + preInfo.blocks[idx].cells.length, 0);
            if (lenA > 4) continue;
            for (const subB of postSubs) {
              const lenB = subB.reduce((acc, idx) => acc + postInfo.blocks[idx].cells.length, 0);
              if (lenA !== lenB) continue;
              if (
                subA.length === 0 &&
                !preInfo.blocks.some((b) => b.teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) &&
                !postInfo.blocks.some((b) => b.teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`)))
              ) {
                continue;
              }
              if (
                subA.length > 0 &&
                !subA.some((idx) => preInfo.blocks[idx].teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) &&
                !subB.some((idx) => postInfo.blocks[idx].teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`)))
              ) {
                continue;
              }

              const setA = new Set(subA);
              const setB = new Set(subB);
              const newPreBlocks = [
                ...preInfo.blocks.filter((_, idx) => !setA.has(idx)),
                ...subB.map((idx) => postInfo.blocks[idx]),
              ];
              const newPostBlocks = [
                ...postInfo.blocks.filter((_, idx) => !setB.has(idx)),
                ...subA.map((idx) => preInfo.blocks[idx]),
              ];

              const preSubjSet = new Set(newPreBlocks.map((b) => b.subjNorm));
              if (newPostBlocks.some((b) => preSubjSet.has(b.subjNorm))) continue;

              const prePlacements =
                subA.length === 0 && !preInfo.blocks.some((b) => b.teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`)))
                  ? [preInfo.origCells]
                  : findHalfPlacementsFor(grade, d1, preSlots, preInfo.fixedMask, preInfo.origCells, newPreBlocks, 6);
              if (prePlacements.length === 0) continue;

              const postPlacements =
                subB.length === 0 && !postInfo.blocks.some((b) => b.teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`)))
                  ? [postInfo.origCells]
                  : findHalfPlacementsFor(grade, d1, postSlots, postInfo.fixedMask, postInfo.origCells, newPostBlocks, 6);
              if (postPlacements.length === 0) continue;

              for (const pPre of prePlacements) {
                preSlots.forEach((s, k) => {
                  grid[grade][d1][s.slotId] = pPre[k];
                });
                for (const pPost of postPlacements) {
                  postSlots.forEach((s, k) => {
                    grid[grade][d1][s.slotId] = pPost[k];
                  });
                  const aLoc = curVal.clashCount === 0 ? 0 : sumLocalClashes(allRegCoords);
                  if (aLoc <= beforeLocal2B) {
                    const aPen = dayTeachers.reduce((acc, t) => {
                      const st = getTeacherHalfDayStreaks(t, d1);
                      return acc + pen2B(st.pre) + pen2B(st.post);
                    }, 0);
                    if (aPen < bestPen) {
                      bestPen = aPen;
                      bestPre = pPre;
                      bestPost = pPost;
                    }
                  }
                }
              }
              preSlots.forEach((s, k) => {
                grid[grade][d1][s.slotId] = preInfo.origCells[k];
              });
              postSlots.forEach((s, k) => {
                grid[grade][d1][s.slotId] = postInfo.origCells[k];
              });
            }
          }

          if (bestPre && bestPost && bestPen < beforeDayPen) {
            preSlots.forEach((s, k) => {
              grid[grade][d1][s.slotId] = bestPre![k];
            });
            postSlots.forEach((s, k) => {
              grid[grade][d1][s.slotId] = bestPost![k];
            });
            fixedCount++;
            improved = true;
            break;
          }

          // 2B-Relieve: if direct 2B was blocked by 1 other grade (og) on d1, allow og's half-day to reorder simultaneously
          if (!improved && curVal.clashCount === 0) {
            for (const subA of preSubs) {
              if (improved) break;
              const lenA = subA.reduce((acc, idx) => acc + preInfo.blocks[idx].cells.length, 0);
              if (lenA === 0 || lenA > 4) continue;
              for (const subB of postSubs) {
                if (improved) break;
                const lenB = subB.reduce((acc, idx) => acc + postInfo.blocks[idx].cells.length, 0);
                if (lenA !== lenB) continue;
                if (
                  !subA.some((idx) => preInfo.blocks[idx].teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) &&
                  !subB.some((idx) => postInfo.blocks[idx].teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`)))
                ) {
                  continue;
                }
                const setA = new Set(subA);
                const setB = new Set(subB);
                const newPreBlocks = [
                  ...preInfo.blocks.filter((_, idx) => !setA.has(idx)),
                  ...subB.map((idx) => postInfo.blocks[idx]),
                ];
                const newPostBlocks = [
                  ...postInfo.blocks.filter((_, idx) => !setB.has(idx)),
                  ...subA.map((idx) => preInfo.blocks[idx]),
                ];
                const preSubjSet = new Set(newPreBlocks.map((b) => b.subjNorm));
                if (newPostBlocks.some((b) => preSubjSet.has(b.subjNorm))) continue;

                for (let og = 1; og <= 6 && !improved; og++) {
                  if (og === grade) continue;
                  const prePl = findHalfPlacementsFor(grade, d1, preSlots, preInfo.fixedMask, preInfo.origCells, newPreBlocks, 4, og);
                  if (prePl.length === 0) continue;
                  const postPl = findHalfPlacementsFor(grade, d1, postSlots, postInfo.fixedMask, postInfo.origCells, newPostBlocks, 4, og);
                  if (postPl.length === 0) continue;

                  const ogReg = getRegSlotsCached(og, d1);
                  const ogPreSlots = ogReg.filter((s) => s.endMinutes <= 585);
                  const ogPostSlots = ogReg.filter((s) => s.endMinutes > 585);
                  const ogPreInfo = extractHalfFor(og, d1, ogPreSlots);
                  const ogPostInfo = extractHalfFor(og, d1, ogPostSlots);
                  if (ogPreInfo.blocks.length > 5 || ogPostInfo.blocks.length > 5) continue;

                  const allAffTeachers = new Set<string>(dayTeachers);
                  for (const s of ogReg) {
                    const c = grid[og]?.[d1]?.[s.slotId];
                    if (c && c.subjectCode !== 'PN') getCellTeachersFast(c).forEach((t) => allAffTeachers.add(t));
                  }
                  const affList = Array.from(allAffTeachers);
                  const beforeRelievePen = affList.reduce((acc, t) => {
                    const st = getTeacherHalfDayStreaks(t, d1);
                    return acc + pen2B(st.pre) + pen2B(st.post);
                  }, 0);

                  for (const pPre of prePl) {
                    if (improved) break;
                    preSlots.forEach((s, k) => { grid[grade][d1][s.slotId] = pPre[k]; });
                    for (const pPost of postPl) {
                      if (improved) break;
                      postSlots.forEach((s, k) => { grid[grade][d1][s.slotId] = pPost[k]; });

                      const preClashWithOg = preSlots.some((s) => {
                        const c = grid[grade][d1][s.slotId];
                        return c ? isTeacherConflictingAtSlot(getCellTeachersFast(c), grade, d1, s) : false;
                      });
                      const postClashWithOg = postSlots.some((s) => {
                        const c = grid[grade][d1][s.slotId];
                        return c ? isTeacherConflictingAtSlot(getCellTeachersFast(c), grade, d1, s) : false;
                      });
                      const preStreakNeed = prePl[0] && ogPreInfo.blocks.some((b) =>
                        b.teachers.some((t) => {
                          const st = getTeacherHalfDayStreaks(t, d1);
                          return st.pre >= 5;
                        })
                      );
                      const postStreakNeed = postPl[0] && ogPostInfo.blocks.some((b) =>
                        b.teachers.some((t) => {
                          const st = getTeacherHalfDayStreaks(t, d1);
                          return st.post >= 5;
                        })
                      );

                      const ogPreCandidates = preClashWithOg || preStreakNeed
                        ? findHalfPlacementsFor(og, d1, ogPreSlots, ogPreInfo.fixedMask, ogPreInfo.origCells, ogPreInfo.blocks, 4)
                        : [ogPreInfo.origCells];
                      if (ogPreCandidates.length === 0) continue;

                      const ogPostCandidates = postClashWithOg || postStreakNeed
                        ? findHalfPlacementsFor(og, d1, ogPostSlots, ogPostInfo.fixedMask, ogPostInfo.origCells, ogPostInfo.blocks, 4)
                        : [ogPostInfo.origCells];
                      if (ogPostCandidates.length === 0) continue;

                      for (const ogPre of ogPreCandidates) {
                        if (improved) break;
                        ogPreSlots.forEach((s, k) => { grid[og][d1][s.slotId] = ogPre[k]; });
                        for (const ogPost of ogPostCandidates) {
                          ogPostSlots.forEach((s, k) => { grid[og][d1][s.slotId] = ogPost[k]; });
                          const bothCoords = [
                            ...allRegCoords,
                            ...ogReg.map((s) => ({ grade: og, day: d1, slot: s })),
                          ];
                          if (sumLocalClashes(bothCoords) === 0) {
                            const afterRelievePen = affList.reduce((acc, t) => {
                              const st = getTeacherHalfDayStreaks(t, d1);
                              return acc + pen2B(st.pre) + pen2B(st.post);
                            }, 0);
                            if (afterRelievePen < beforeRelievePen) {
                              fixedCount++;
                              improved = true;
                              break;
                            }
                          }
                        }
                        if (!improved) {
                          ogPreSlots.forEach((s, k) => { grid[og][d1][s.slotId] = ogPreInfo.origCells[k]; });
                          ogPostSlots.forEach((s, k) => { grid[og][d1][s.slotId] = ogPostInfo.origCells[k]; });
                        }
                      }
                    }
                  }
                  if (!improved) {
                    preSlots.forEach((s, k) => { grid[grade][d1][s.slotId] = preInfo.origCells[k]; });
                    postSlots.forEach((s, k) => { grid[grade][d1][s.slotId] = postInfo.origCells[k]; });
                    ogPreSlots.forEach((s, k) => { grid[og][d1][s.slotId] = ogPreInfo.origCells[k]; });
                    ogPostSlots.forEach((s, k) => { grid[og][d1][s.slotId] = ogPostInfo.origCells[k]; });
                  }
                }
              }
            }
          }
        }
      }
      } // end if ((only6PlusMode || hasConsec5Only) && curVal.consecutive5PlusCount > 0) for 2B

      // 2C: Fast Cross-Day Whole-Block Swap (len 1, 2 or 3) with local half-day reorder on d1 & d2
      if (!improved && curVal.clashCount === 0 && Date.now() - phase2Start <= effectivePhase2Budget + 200) {
        const generateDayLayoutsReplacing = (
          g: number,
          d: DayOfWeek,
          removeFromPre: number, // block index in preInfo.blocks, or -1
          removeFromPost: number, // block index in postInfo.blocks, or -1
          incomingBlk: MovableBlock2B,
          preSlots: SlotTimeInfo[],
          postSlots: SlotTimeInfo[],
          preInfo: ReturnType<typeof extractHalfFor>,
          postInfo: ReturnType<typeof extractHalfFor>,
          ignoreGrade?: number
        ): Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> => {
          const results: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
          const basePre = preInfo.blocks.filter((_, idx) => idx !== removeFromPre);
          const basePost = postInfo.blocks.filter((_, idx) => idx !== removeFromPost);
          const incLen = incomingBlk.cells.length;

          if (removeFromPre >= 0) {
            // Option 1: incoming goes into Pre (0 cross-half moves)
            const preSubj = new Set(basePre.map((b) => b.subjNorm));
            preSubj.add(incomingBlk.subjNorm);
            if (!basePost.some((b) => preSubj.has(b.subjNorm))) {
              const pPls = findHalfPlacementsFor(g, d, preSlots, preInfo.fixedMask, preInfo.origCells, [...basePre, incomingBlk], 3, ignoreGrade);
              for (const pPre of pPls) {
                results.push({ pre: pPre, post: postInfo.origCells });
                if (results.length >= 4) return results;
              }
            }
            // Option 2: incoming goes into Post, move matching-length block(s) from Post back into Pre
            for (let pi = 0; pi < basePost.length; pi++) {
              if (basePost[pi].cells.length !== incLen) continue;
              const moveToPre = basePost[pi];
              const newPre = [...basePre, moveToPre];
              const newPost = [...basePost.filter((_, x) => x !== pi), incomingBlk];
              const sPre = new Set(newPre.map((b) => b.subjNorm));
              if (newPost.some((b) => sPre.has(b.subjNorm))) continue;
              const pPls = findHalfPlacementsFor(g, d, preSlots, preInfo.fixedMask, preInfo.origCells, newPre, 2, ignoreGrade);
              if (pPls.length === 0) continue;
              const qPls = findHalfPlacementsFor(g, d, postSlots, postInfo.fixedMask, postInfo.origCells, newPost, 2, ignoreGrade);
              for (const pPre of pPls) {
                for (const pPost of qPls) {
                  results.push({ pre: pPre, post: pPost });
                  if (results.length >= 4) return results;
                }
              }
            }
          } else if (removeFromPost >= 0) {
            // Option 1: incoming goes into Post (0 cross-half moves)
            const postSubj = new Set(basePost.map((b) => b.subjNorm));
            postSubj.add(incomingBlk.subjNorm);
            if (!basePre.some((b) => postSubj.has(b.subjNorm))) {
              const qPls = findHalfPlacementsFor(g, d, postSlots, postInfo.fixedMask, postInfo.origCells, [...basePost, incomingBlk], 3, ignoreGrade);
              for (const pPost of qPls) {
                results.push({ pre: preInfo.origCells, post: pPost });
                if (results.length >= 4) return results;
              }
            }
            // Option 2: incoming goes into Pre, move matching-length block from Pre back into Post
            for (let pi = 0; pi < basePre.length; pi++) {
              if (basePre[pi].cells.length !== incLen) continue;
              const moveToPost = basePre[pi];
              const newPre = [...basePre.filter((_, x) => x !== pi), incomingBlk];
              const newPost = [...basePost, moveToPost];
              const sPre = new Set(newPre.map((b) => b.subjNorm));
              if (newPost.some((b) => sPre.has(b.subjNorm))) continue;
              const pPls = findHalfPlacementsFor(g, d, preSlots, preInfo.fixedMask, preInfo.origCells, newPre, 2, ignoreGrade);
              if (pPls.length === 0) continue;
              const qPls = findHalfPlacementsFor(g, d, postSlots, postInfo.fixedMask, postInfo.origCells, newPost, 2, ignoreGrade);
              for (const pPre of pPls) {
                for (const pPost of qPls) {
                  results.push({ pre: pPre, post: pPost });
                  if (results.length >= 4) return results;
                }
              }
            }
          }
          return results;
        };

        for (let grade = 1; grade <= 6 && !improved; grade++) {
          if (Date.now() - phase2Start > effectivePhase2Budget + 250) break;
          const beforePj2C = getPjPkPenaltyForGrade(grid, grade);
          for (const d1 of DAYS_OF_WEEK) {
            if (improved || Date.now() - phase2Start > effectivePhase2Budget + 250) break;
            const reg1 = getRegSlotsCached(grade, d1);
            const pre1Slots = reg1.filter((s) => s.endMinutes <= 585);
            const post1Slots = reg1.filter((s) => s.endMinutes > 585);
            const pre1Info = extractHalfFor(grade, d1, pre1Slots);
            const post1Info = extractHalfFor(grade, d1, post1Slots);
            const d1SubjAll = new Set([...pre1Info.blocks, ...post1Info.blocks].map((b) => b.subjNorm));

            const d1Cands: Array<{ isPre: boolean; idx: number; blk: MovableBlock2B }> = [
              ...pre1Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
              ...post1Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
            ].filter(
              (item) =>
                (item.blk.cells.length >= 1 && item.blk.cells.length <= 3) &&
                item.blk.subjNorm !== 'PJ' &&
                item.blk.subjNorm !== 'PN' &&
                (item.blk.subjNorm !== 'PK' || ((only6PlusMode || hasConsec5Only) && item.blk.cells.length === 1)) &&
                (item.blk.subjNorm !== 'PM/PAI' || item.blk.cells.length >= 2) &&
                item.blk.teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))
            );
            if (d1Cands.length === 0) continue;

            for (const c1Item of d1Cands) {
              if (improved || Date.now() - phase2Start > effectivePhase2Budget + 250) break;
              const bLen = c1Item.blk.cells.length;
              const d2Order2C = [...DAYS_OF_WEEK]
                .filter((d2) => d2 !== d1)
                .sort((a, b) => {
                  const minA = Math.min(...c1Item.blk.teachers.map((t) => baseDaily[t]?.[a] || 0));
                  const minB = Math.min(...c1Item.blk.teachers.map((t) => baseDaily[t]?.[b] || 0));
                  return minA - minB;
                });
              for (const d2 of d2Order2C) {
                if (improved || Date.now() - phase2Start > effectivePhase2Budget + 250) break;
                const reg2 = getRegSlotsCached(grade, d2);
                const pre2Slots = reg2.filter((s) => s.endMinutes <= 585);
                const post2Slots = reg2.filter((s) => s.endMinutes > 585);
                const pre2Info = extractHalfFor(grade, d2, pre2Slots);
                const post2Info = extractHalfFor(grade, d2, post2Slots);
                const d2SubjAll = new Set([...pre2Info.blocks, ...post2Info.blocks].map((b) => b.subjNorm));
                if (d2SubjAll.has(c1Item.blk.subjNorm)) {
                  // Also support (3, 2) -> (2, 3) resize when d1 has 3-block and d2 has 2-block of the same subject
                  if (bLen === 3) {
                    const match2PreIdx = pre2Info.blocks.findIndex((b) => b.subjNorm === c1Item.blk.subjNorm && b.cells.length === 2);
                    const match2PostIdx = post2Info.blocks.findIndex((b) => b.subjNorm === c1Item.blk.subjNorm && b.cells.length === 2);
                    const mIsPre = match2PreIdx >= 0;
                    const mIdx = mIsPre ? match2PreIdx : match2PostIdx;
                    if (mIdx >= 0) {
                      const mBlk = mIsPre ? pre2Info.blocks[mIdx] : post2Info.blocks[mIdx];
                      const shrunkC1: MovableBlock2B = {
                        subjNorm: c1Item.blk.subjNorm,
                        cells: c1Item.blk.cells.slice(0, 2),
                        teachers: Array.from(new Set(c1Item.blk.cells.slice(0, 2).flatMap((c) => getCellTeachersFast(c)))),
                      };
                      const grownC2: MovableBlock2B = {
                        subjNorm: mBlk.subjNorm,
                        cells: [...mBlk.cells, c1Item.blk.cells[2]],
                        teachers: Array.from(new Set([...mBlk.teachers, ...getCellTeachersFast(c1Item.blk.cells[2])])),
                      };

                      const d2TradeCands: Array<{ isPre: boolean; idx: number; blk: MovableBlock2B }> = [
                        ...pre2Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                        ...post2Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                      ].filter(
                        (it) =>
                          it.blk.subjNorm !== c1Item.blk.subjNorm &&
                          it.blk.subjNorm !== 'PJ' &&
                          it.blk.subjNorm !== 'PK' &&
                          it.blk.subjNorm !== 'PN' &&
                          !d1SubjAll.has(it.blk.subjNorm) &&
                          (it.blk.cells.length === 1 ||
                            ((only6PlusMode || hasConsec5Only) &&
                              it.blk.cells.length === 2 &&
                              it.blk.subjNorm !== 'PM/PAI' &&
                              it.blk.subjNorm !== 'PSV' &&
                              it.blk.subjNorm !== 'RBT' &&
                              it.blk.subjNorm !== 'SEJ' &&
                              it.blk.subjNorm !== 'MT' &&
                              it.blk.subjNorm !== 'BI' &&
                              it.blk.subjNorm !== 'SN' &&
                              it.blk.subjNorm !== 'AM'))
                      );

                      for (const tr of d2TradeCands) {
                        if (improved) break;
                        const xCell = tr.blk.cells[tr.blk.cells.length - 1];
                        const incoming1: MovableBlock2B = {
                          subjNorm: tr.blk.subjNorm,
                          cells: [xCell],
                          teachers: getCellTeachersFast(xCell),
                        };
                        const shrunkTr: MovableBlock2B | null =
                          tr.blk.cells.length > 1
                            ? {
                                subjNorm: tr.blk.subjNorm,
                                cells: tr.blk.cells.slice(0, tr.blk.cells.length - 1),
                                teachers: Array.from(
                                  new Set(tr.blk.cells.slice(0, tr.blk.cells.length - 1).flatMap((c) => getCellTeachersFast(c)))
                                ),
                              }
                            : null;

                        // Build candidate (pre, post) layouts for d1: shrunkC1 (2) + incoming1 (1) replace c1Item (3)
                        const d1Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                        {
                          const b1Pre = pre1Info.blocks.filter((_, idx) => !(c1Item.isPre && idx === c1Item.idx));
                          const b1Post = post1Info.blocks.filter((_, idx) => !(!c1Item.isPre && idx === c1Item.idx));
                          if (c1Item.isPre) {
                            const newPre = [...b1Pre, shrunkC1, incoming1];
                            const sPre = new Set(newPre.map((b) => b.subjNorm));
                            if (!b1Post.some((b) => sPre.has(b.subjNorm))) {
                              for (const pPre of findHalfPlacementsFor(grade, d1, pre1Slots, pre1Info.fixedMask, pre1Info.origCells, newPre, 3)) {
                                d1Layouts.push({ pre: pPre, post: post1Info.origCells });
                              }
                            }
                          } else {
                            const newPost = [...b1Post, shrunkC1, incoming1];
                            const sPost = new Set(newPost.map((b) => b.subjNorm));
                            if (!b1Pre.some((b) => sPost.has(b.subjNorm))) {
                              for (const pPost of findHalfPlacementsFor(grade, d1, post1Slots, post1Info.fixedMask, post1Info.origCells, newPost, 3)) {
                                d1Layouts.push({ pre: pre1Info.origCells, post: pPost });
                              }
                            }
                          }
                        }
                        if (d1Layouts.length === 0) continue;

                        // Build candidate (pre, post) layouts for d2
                        const d2Layouts: Array<{ pre: Array<TimetableCell | null>; post: Array<TimetableCell | null> }> = [];
                        {
                          const b2PreBase = pre2Info.blocks.filter((_, idx) => !(mIsPre && idx === mIdx) && !(tr.isPre && idx === tr.idx));
                          const b2PostBase = post2Info.blocks.filter((_, idx) => !(!mIsPre && idx === mIdx) && !(!tr.isPre && idx === tr.idx));
                          if (mIsPre === tr.isPre) {
                            if (mIsPre) {
                              const newPre = [...b2PreBase, grownC2, ...(shrunkTr ? [shrunkTr] : [])];
                              const sPre = new Set(newPre.map((b) => b.subjNorm));
                              if (!b2PostBase.some((b) => sPre.has(b.subjNorm))) {
                                for (const pPre of findHalfPlacementsFor(grade, d2, pre2Slots, pre2Info.fixedMask, pre2Info.origCells, newPre, 3)) {
                                  d2Layouts.push({ pre: pPre, post: post2Info.origCells });
                                }
                              }
                            } else {
                              const newPost = [...b2PostBase, grownC2, ...(shrunkTr ? [shrunkTr] : [])];
                              const sPost = new Set(newPost.map((b) => b.subjNorm));
                              if (!b2PreBase.some((b) => sPost.has(b.subjNorm))) {
                                for (const pPost of findHalfPlacementsFor(grade, d2, post2Slots, post2Info.fixedMask, post2Info.origCells, newPost, 3)) {
                                  d2Layouts.push({ pre: pre2Info.origCells, post: pPost });
                                }
                              }
                            }
                          } else {
                            // Different halves on d2: move one 1-period block from grownC2's half to tr's half to balance lengths
                            const donorList = mIsPre ? b2PreBase : b2PostBase;
                            for (let di = 0; di < donorList.length && d2Layouts.length < 3; di++) {
                              if (donorList[di].cells.length !== 1) continue;
                              const shiftBlk = donorList[di];
                              const newPre = mIsPre
                                ? [...b2PreBase.filter((_, x) => x !== di), grownC2]
                                : [...b2PreBase, ...(shrunkTr ? [shrunkTr] : []), shiftBlk];
                              const newPost = mIsPre
                                ? [...b2PostBase, ...(shrunkTr ? [shrunkTr] : []), shiftBlk]
                                : [...b2PostBase.filter((_, x) => x !== di), grownC2];
                              const sPre = new Set(newPre.map((b) => b.subjNorm));
                              if (newPost.some((b) => sPre.has(b.subjNorm))) continue;
                              const pPls = findHalfPlacementsFor(grade, d2, pre2Slots, pre2Info.fixedMask, pre2Info.origCells, newPre, 2);
                              if (pPls.length === 0) continue;
                              const qPls = findHalfPlacementsFor(grade, d2, post2Slots, post2Info.fixedMask, post2Info.origCells, newPost, 2);
                              for (const pPre of pPls) {
                                for (const pPost of qPls) {
                                  d2Layouts.push({ pre: pPre, post: pPost });
                                  if (d2Layouts.length >= 3) break;
                                }
                                if (d2Layouts.length >= 3) break;
                              }
                            }
                            // Cross-half fallback: place grownC2 (3) into tr's half by shifting a 2-period block from tr's half into mIsPre's half
                            if (d2Layouts.length < 3) {
                              const oppList = mIsPre ? b2PostBase : b2PreBase;
                              for (let oi = 0; oi < oppList.length && d2Layouts.length < 3; oi++) {
                                if (oppList[oi].cells.length !== 2) continue;
                                const shift2Blk = oppList[oi];
                                const newPre = mIsPre
                                  ? [...b2PreBase, shift2Blk]
                                  : [...b2PreBase.filter((_, x) => x !== oi), ...(shrunkTr ? [shrunkTr] : []), grownC2];
                                const newPost = mIsPre
                                  ? [...b2PostBase.filter((_, x) => x !== oi), ...(shrunkTr ? [shrunkTr] : []), grownC2]
                                  : [...b2PostBase, shift2Blk];
                                const sPre = new Set(newPre.map((b) => b.subjNorm));
                                if (newPost.some((b) => sPre.has(b.subjNorm))) continue;
                                const pPls = findHalfPlacementsFor(grade, d2, pre2Slots, pre2Info.fixedMask, pre2Info.origCells, newPre, 2);
                                if (pPls.length === 0) continue;
                                const qPls = findHalfPlacementsFor(grade, d2, post2Slots, post2Info.fixedMask, post2Info.origCells, newPost, 2);
                                for (const pPre of pPls) {
                                  for (const pPost of qPls) {
                                    d2Layouts.push({ pre: pPre, post: pPost });
                                    if (d2Layouts.length >= 3) break;
                                  }
                                  if (d2Layouts.length >= 3) break;
                                }
                              }
                            }
                          }
                        }
                        if (d2Layouts.length === 0) continue;

                        const aff32 = Array.from(
                          new Set([
                            ...pre1Info.blocks.flatMap((b) => b.teachers),
                            ...post1Info.blocks.flatMap((b) => b.teachers),
                            ...pre2Info.blocks.flatMap((b) => b.teachers),
                            ...post2Info.blocks.flatMap((b) => b.teachers),
                          ])
                        );
                        const movedOutTeachers = getCellTeachersFast(c1Item.blk.cells[2]);
                        const movedInTeachers = getCellTeachersFast(xCell);
                        const b32Score = aff32.reduce((acc, t) => {
                          const s1 = getTeacherHalfDayStreaks(t, d1);
                          const s2 = getTeacherHalfDayStreaks(t, d2);
                          return acc + pen2B(s1.pre) + pen2B(s1.post) + pen2B(s2.pre) + pen2B(s2.post) + calcLoadPenalty(t, 0, d1, 0, d2);
                        }, 0);

                        const before32Break = [
                          getDayLayoutBreakdown(grade, d1),
                          getDayLayoutBreakdown(grade, d2),
                        ];
                        for (const l1 of d1Layouts) {
                          if (improved) break;
                          pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                          post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                          for (const l2 of d2Layouts) {
                            pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                            post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });
                            const coords32 = [
                              ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                              ...reg2.map((s) => ({ grade, day: d2, slot: s })),
                            ];
                            if (
                              sumLocalClashes(coords32) === 0 &&
                              getPjPkPenaltyForGrade(grid, grade) <= beforePj2C &&
                              (() => {
                                const a1 = getDayLayoutBreakdown(grade, d1);
                                const a2 = getDayLayoutBreakdown(grade, d2);
                                return (
                                  a1.dailyCapExcess + a2.dailyCapExcess <= before32Break[0].dailyCapExcess + before32Break[1].dailyCapExcess &&
                                  a1.crossRecess + a2.crossRecess <= before32Break[0].crossRecess + before32Break[1].crossRecess &&
                                  a1.nonContig + a2.nonContig <= before32Break[0].nonContig + before32Break[1].nonContig
                                );
                              })()
                            ) {
                              const a32Score = aff32.reduce((acc, t) => {
                                const s1 = getTeacherHalfDayStreaks(t, d1);
                                const s2 = getTeacherHalfDayStreaks(t, d2);
                                const d1D = (movedInTeachers.includes(t) ? 1 : 0) - (movedOutTeachers.includes(t) ? 1 : 0);
                                const d2D = (movedOutTeachers.includes(t) ? 1 : 0) - (movedInTeachers.includes(t) ? 1 : 0);
                                return acc + pen2B(s1.pre) + pen2B(s1.post) + pen2B(s2.pre) + pen2B(s2.post) + calcLoadPenalty(t, d1D, d1, d2D, d2);
                              }, 0);
                              if (a32Score < b32Score) {
                                fixedCount++;
                                improved = true;
                                break;
                              }
                            }
                          }
                          if (!improved) {
                            pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                            post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                          }
                        }
                        if (!improved) {
                          pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                          post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                        }
                      }
                    }
                  }
                  continue;
                }

                const d1HasPj = reg1.some(
                  (s) => (grid[grade]?.[d1]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ'
                );
                const d2HasPj = reg2.some(
                  (s) => (grid[grade]?.[d2]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ'
                );
                const d2Cands: Array<{ isPre: boolean; idx: number; blk: MovableBlock2B }> = [
                  ...pre2Info.blocks.map((blk, idx) => ({ isPre: true, idx, blk })),
                  ...post2Info.blocks.map((blk, idx) => ({ isPre: false, idx, blk })),
                ].filter(
                  (item) =>
                    item.blk.cells.length === bLen &&
                    item.blk.subjNorm !== 'PJ' &&
                    item.blk.subjNorm !== 'PN' &&
                    (c1Item.blk.subjNorm !== 'PK' || d2HasPj) &&
                    (item.blk.subjNorm !== 'PK' || ((only6PlusMode || hasConsec5Only) && d1HasPj)) &&
                    (item.blk.subjNorm !== 'PM/PAI' || item.blk.cells.length >= 2) &&
                    !d1SubjAll.has(item.blk.subjNorm)
                );

                for (const c2Item of d2Cands) {
                  if (improved || Date.now() - phase2Start > effectivePhase2Budget + 250) break;
                  const c1LoadMap = new Map<string, number>();
                  c1Item.blk.cells.forEach((c) => getCellTeachersFast(c).forEach((t) => c1LoadMap.set(t, (c1LoadMap.get(t) || 0) + 1)));
                  const c2LoadMap = new Map<string, number>();
                  c2Item.blk.cells.forEach((c) => getCellTeachersFast(c).forEach((t) => c2LoadMap.set(t, (c2LoadMap.get(t) || 0) + 1)));
                  if (!only6PlusMode && !hasConsec5Only) {
                    const loadAff = Array.from(new Set([...c1Item.blk.teachers, ...c2Item.blk.teachers]));
                    const bLP = loadAff.reduce((acc, t) => acc + calcLoadPenalty(t, 0, d1, 0, d2), 0);
                    const aLP = loadAff.reduce((acc, t) => {
                      const d1D = (c2LoadMap.get(t) || 0) - (c1LoadMap.get(t) || 0);
                      const d2D = (c1LoadMap.get(t) || 0) - (c2LoadMap.get(t) || 0);
                      return acc + calcLoadPenalty(t, d1D, d1, d2D, d2);
                    }, 0);
                    if (aLP >= bLP) continue;
                  }
                  const layouts1 = generateDayLayoutsReplacing(
                    grade,
                    d1,
                    c1Item.isPre ? c1Item.idx : -1,
                    c1Item.isPre ? -1 : c1Item.idx,
                    c2Item.blk,
                    pre1Slots,
                    post1Slots,
                    pre1Info,
                    post1Info
                  );
                  const layouts2 = generateDayLayoutsReplacing(
                    grade,
                    d2,
                    c2Item.isPre ? c2Item.idx : -1,
                    c2Item.isPre ? -1 : c2Item.idx,
                    c1Item.blk,
                    pre2Slots,
                    post2Slots,
                    pre2Info,
                    post2Info
                  );

                  const aff2C = Array.from(
                    new Set([
                      ...pre1Info.blocks.flatMap((b) => b.teachers),
                      ...post1Info.blocks.flatMap((b) => b.teachers),
                      ...pre2Info.blocks.flatMap((b) => b.teachers),
                      ...post2Info.blocks.flatMap((b) => b.teachers),
                    ])
                  );

                  if (layouts1.length > 0 && layouts2.length > 0) {
                    const before2CScore = aff2C.reduce((acc, t) => {
                      const s1 = getTeacherHalfDayStreaks(t, d1);
                      const s2 = getTeacherHalfDayStreaks(t, d2);
                      return acc + pen2B(s1.pre) + pen2B(s1.post) + pen2B(s2.pre) + pen2B(s2.post) + calcLoadPenalty(t, 0, d1, 0, d2);
                    }, 0);

                    const before2CBreak = [
                      getDayLayoutBreakdown(grade, d1),
                      getDayLayoutBreakdown(grade, d2),
                    ];
                    for (const l1 of layouts1) {
                      if (improved) break;
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.pre[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = l1.post[k]; });
                      for (const l2 of layouts2) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.pre[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = l2.post[k]; });

                        const coords2C = [
                          ...reg1.map((s) => ({ grade, day: d1, slot: s })),
                          ...reg2.map((s) => ({ grade, day: d2, slot: s })),
                        ];
                        if (
                          sumLocalClashes(coords2C) === 0 &&
                          getPjPkPenaltyForGrade(grid, grade) <= beforePj2C &&
                          (() => {
                            const a1 = getDayLayoutBreakdown(grade, d1);
                            const a2 = getDayLayoutBreakdown(grade, d2);
                            return (
                              a1.dailyCapExcess + a2.dailyCapExcess <= before2CBreak[0].dailyCapExcess + before2CBreak[1].dailyCapExcess &&
                              a1.crossRecess + a2.crossRecess <= before2CBreak[0].crossRecess + before2CBreak[1].crossRecess &&
                              a1.nonContig + a2.nonContig <= before2CBreak[0].nonContig + before2CBreak[1].nonContig
                            );
                          })()
                        ) {
                          const after2CScore = aff2C.reduce((acc, t) => {
                            const s1 = getTeacherHalfDayStreaks(t, d1);
                            const s2 = getTeacherHalfDayStreaks(t, d2);
                            const d1D = (c2LoadMap.get(t) || 0) - (c1LoadMap.get(t) || 0);
                            const d2D = (c1LoadMap.get(t) || 0) - (c2LoadMap.get(t) || 0);
                            return acc + pen2B(s1.pre) + pen2B(s1.post) + pen2B(s2.pre) + pen2B(s2.post) + calcLoadPenalty(t, d1D, d1, d2D, d2);
                          }, 0);
                          if (after2CScore < before2CScore) {
                            fixedCount++;
                            improved = true;
                            break;
                          }
                        }
                      }
                      if (!improved) {
                        pre2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = pre2Info.origCells[k]; });
                        post2Slots.forEach((s, k) => { grid[grade][d2][s.slotId] = post2Info.origCells[k]; });
                      }
                    }
                    if (!improved) {
                      pre1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = pre1Info.origCells[k]; });
                      post1Slots.forEach((s, k) => { grid[grade][d1][s.slotId] = post1Info.origCells[k]; });
                    }
                  } else if (
                    curVal.clashCount === 0 &&
                    ((layouts1.length === 0 && layouts2.length > 0) || (layouts1.length > 0 && layouts2.length === 0))
                  ) {
                    // 2C-Relieve: one day is ready, the other is blocked by 1 grade (og) whose same-half blocks can reorder cleanly
                    const blockedIsD1 = layouts1.length === 0;
                    const blkDay = blockedIsD1 ? d1 : d2;
                    const blkReg = blockedIsD1 ? reg1 : reg2;
                    const blkPreSlots = blockedIsD1 ? pre1Slots : pre2Slots;
                    const blkPostSlots = blockedIsD1 ? post1Slots : post2Slots;
                    const blkPreInfo = blockedIsD1 ? pre1Info : pre2Info;
                    const blkPostInfo = blockedIsD1 ? post1Info : post2Info;
                    const blkRmPre = blockedIsD1 ? (c1Item.isPre ? c1Item.idx : -1) : (c2Item.isPre ? c2Item.idx : -1);
                    const blkRmPost = blockedIsD1 ? (c1Item.isPre ? -1 : c1Item.idx) : (c2Item.isPre ? -1 : c2Item.idx);
                    const blkIncoming = blockedIsD1 ? c2Item.blk : c1Item.blk;
                    const readyLayouts = blockedIsD1 ? layouts2 : layouts1;
                    const readyDay = blockedIsD1 ? d2 : d1;
                    const readyReg = blockedIsD1 ? reg2 : reg1;
                    const readyPreSlots = blockedIsD1 ? pre2Slots : pre1Slots;
                    const readyPostSlots = blockedIsD1 ? post2Slots : post1Slots;
                    const readyPreInfo = blockedIsD1 ? pre2Info : pre1Info;
                    const readyPostInfo = blockedIsD1 ? post2Info : post1Info;

                    for (let og = 1; og <= 6 && !improved; og++) {
                      if (og === grade) continue;
                      const blkRelLayouts = generateDayLayoutsReplacing(
                        grade,
                        blkDay,
                        blkRmPre,
                        blkRmPost,
                        blkIncoming,
                        blkPreSlots,
                        blkPostSlots,
                        blkPreInfo,
                        blkPostInfo,
                        og
                      );
                      if (blkRelLayouts.length === 0) continue;

                      const ogReg = getRegSlotsCached(og, blkDay);
                      const ogPreSlots = ogReg.filter((s) => s.endMinutes <= 585);
                      const ogPostSlots = ogReg.filter((s) => s.endMinutes > 585);
                      const ogPreInfo = extractHalfFor(og, blkDay, ogPreSlots);
                      const ogPostInfo = extractHalfFor(og, blkDay, ogPostSlots);
                      if (ogPreInfo.blocks.length > 5 || ogPostInfo.blocks.length > 5) continue;

                      const beforePjOg2C = getPjPkPenaltyForGrade(grid, og);
                      const affRel = Array.from(
                        new Set([
                          ...aff2C,
                          ...ogPreInfo.blocks.flatMap((b) => b.teachers),
                          ...ogPostInfo.blocks.flatMap((b) => b.teachers),
                        ])
                      );
                      const beforeRelScore = affRel.reduce((acc, t) => {
                        const s1 = getTeacherHalfDayStreaks(t, d1);
                        const s2 = getTeacherHalfDayStreaks(t, d2);
                        return acc + pen2B(s1.pre) + pen2B(s1.post) + pen2B(s2.pre) + pen2B(s2.post) + calcLoadPenalty(t, 0, d1, 0, d2);
                      }, 0);

                      const beforeRel2CBreak = [
                        getDayLayoutBreakdown(grade, d1),
                        getDayLayoutBreakdown(grade, d2),
                      ];
                      for (const lBlk of blkRelLayouts) {
                        if (improved) break;
                        blkPreSlots.forEach((s, k) => { grid[grade][blkDay][s.slotId] = lBlk.pre[k]; });
                        blkPostSlots.forEach((s, k) => { grid[grade][blkDay][s.slotId] = lBlk.post[k]; });

                        const preNeed = blkPreSlots.some((s) => {
                          const c = grid[grade][blkDay][s.slotId];
                          return c ? isTeacherConflictingAtSlot(getCellTeachersFast(c), grade, blkDay, s) : false;
                        });
                        const postNeed = blkPostSlots.some((s) => {
                          const c = grid[grade][blkDay][s.slotId];
                          return c ? isTeacherConflictingAtSlot(getCellTeachersFast(c), grade, blkDay, s) : false;
                        });
                        if (!preNeed && !postNeed) continue;

                        const ogPreCands = preNeed
                          ? findHalfPlacementsFor(og, blkDay, ogPreSlots, ogPreInfo.fixedMask, ogPreInfo.origCells, ogPreInfo.blocks, 3)
                          : [ogPreInfo.origCells];
                        if (ogPreCands.length === 0) continue;
                        const ogPostCands = postNeed
                          ? findHalfPlacementsFor(og, blkDay, ogPostSlots, ogPostInfo.fixedMask, ogPostInfo.origCells, ogPostInfo.blocks, 3)
                          : [ogPostInfo.origCells];
                        if (ogPostCands.length === 0) continue;

                        for (const lReady of readyLayouts) {
                          if (improved) break;
                          readyPreSlots.forEach((s, k) => { grid[grade][readyDay][s.slotId] = lReady.pre[k]; });
                          readyPostSlots.forEach((s, k) => { grid[grade][readyDay][s.slotId] = lReady.post[k]; });

                          for (const ogPre of ogPreCands) {
                            if (improved) break;
                            ogPreSlots.forEach((s, k) => { grid[og][blkDay][s.slotId] = ogPre[k]; });
                            for (const ogPost of ogPostCands) {
                              ogPostSlots.forEach((s, k) => { grid[og][blkDay][s.slotId] = ogPost[k]; });
                              const coordsRel = [
                                ...blkReg.map((s) => ({ grade, day: blkDay, slot: s })),
                                ...readyReg.map((s) => ({ grade, day: readyDay, slot: s })),
                                ...ogReg.map((s) => ({ grade: og, day: blkDay, slot: s })),
                              ];
                              if (
                                sumLocalClashes(coordsRel) === 0 &&
                                getPjPkPenaltyForGrade(grid, grade) <= beforePj2C &&
                                getPjPkPenaltyForGrade(grid, og) <= beforePjOg2C &&
                                (() => {
                                  const a1 = getDayLayoutBreakdown(grade, d1);
                                  const a2 = getDayLayoutBreakdown(grade, d2);
                                  return (
                                    a1.dailyCapExcess + a2.dailyCapExcess <= beforeRel2CBreak[0].dailyCapExcess + beforeRel2CBreak[1].dailyCapExcess &&
                                    a1.crossRecess + a2.crossRecess <= beforeRel2CBreak[0].crossRecess + beforeRel2CBreak[1].crossRecess &&
                                    a1.nonContig + a2.nonContig <= beforeRel2CBreak[0].nonContig + beforeRel2CBreak[1].nonContig
                                  );
                                })()
                              ) {
                                const afterRelScore = affRel.reduce((acc, t) => {
                                  const s1 = getTeacherHalfDayStreaks(t, d1);
                                  const s2 = getTeacherHalfDayStreaks(t, d2);
                                  const d1D = (c2LoadMap.get(t) || 0) - (c1LoadMap.get(t) || 0);
                                  const d2D = (c1LoadMap.get(t) || 0) - (c2LoadMap.get(t) || 0);
                                  return acc + pen2B(s1.pre) + pen2B(s1.post) + pen2B(s2.pre) + pen2B(s2.post) + calcLoadPenalty(t, d1D, d1, d2D, d2);
                                }, 0);
                                if (afterRelScore < beforeRelScore) {
                                  fixedCount++;
                                  improved = true;
                                  break;
                                }
                              }
                            }
                            if (!improved) {
                              ogPreSlots.forEach((s, k) => { grid[og][blkDay][s.slotId] = ogPreInfo.origCells[k]; });
                              ogPostSlots.forEach((s, k) => { grid[og][blkDay][s.slotId] = ogPostInfo.origCells[k]; });
                            }
                          }
                          if (!improved) {
                            readyPreSlots.forEach((s, k) => { grid[grade][readyDay][s.slotId] = readyPreInfo.origCells[k]; });
                            readyPostSlots.forEach((s, k) => { grid[grade][readyDay][s.slotId] = readyPostInfo.origCells[k]; });
                          }
                        }
                      }
                      if (!improved) {
                        blkPreSlots.forEach((s, k) => { grid[grade][blkDay][s.slotId] = blkPreInfo.origCells[k]; });
                        blkPostSlots.forEach((s, k) => { grid[grade][blkDay][s.slotId] = blkPostInfo.origCells[k]; });
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    const isPmPaiCode = (raw: string | undefined): boolean => {
      const u = (raw || '').trim().toUpperCase();
      return u === 'PM/PAI' || u === 'PM' || u === 'PAI';
    };
    const isProtectedTwoPeriodCode = (raw: string | undefined): boolean => {
      const u = (raw || '').trim().toUpperCase();
      return u === 'PM/PAI' || u === 'PM' || u === 'PAI' || u === 'PSV' || u === 'RBT' || u === 'SEJ' || u === 'MT';
    };
    const isBreakingTwoPeriodPmPai = (
      g: number,
      d: DayOfWeek,
      cell: TimetableCell | null | undefined,
      targetDay?: DayOfWeek
    ): boolean => {
      if (!cell || !isProtectedTwoPeriodCode(cell.subjectCode)) return false;
      const targetSc = (cell.subjectCode || '').trim().toUpperCase();
      const isPm = isPmPaiCode(targetSc);
      let cnt = 0;
      for (const rs of getRegSlotsCached(g, d)) {
        const rsc = (grid[g]?.[d]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase();
        if (isPm ? isPmPaiCode(rsc) : rsc === targetSc) cnt++;
      }
      if (targetDay && targetDay !== d && cnt === 3) {
        let targetCnt = 0;
        for (const rs of getRegSlotsCached(g, targetDay)) {
          const rsc = (grid[g]?.[targetDay]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase();
          if (isPm ? isPmPaiCode(rsc) : rsc === targetSc) targetCnt++;
        }
        if (targetCnt === 2) return false;
      }
      return cnt >= 2;
    };
    const protectedFiveCache = new Map<string, boolean>();
    const isProtectedFivePeriodBlock = (
      g: number,
      d: DayOfWeek,
      cell: TimetableCell | null | undefined,
      targetDay?: DayOfWeek
    ): boolean => {
      if (!cell) return false;
      const sc = (cell.subjectCode || '').trim().toUpperCase();
      const norm = sc === 'PM' || sc === 'PAI' || sc === 'PM/PAI' ? 'PM/PAI' : sc;
      if (norm !== 'PM/PAI' && norm !== 'BI' && norm !== 'SN' && norm !== 'AM') return false;
      const key = `${g}_${d}_${norm}`;
      let res = protectedFiveCache.get(key);
      if (res === undefined) {
        let onDay = 0;
        let weeklyTotal = 0;
        for (const wd of DAYS_OF_WEEK) {
          for (const rs of getRegSlotsCached(g, wd)) {
            const rsc = (grid[g]?.[wd]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase();
            const rNorm = rsc === 'PM' || rsc === 'PAI' || rsc === 'PM/PAI' ? 'PM/PAI' : rsc;
            if (rNorm === norm) {
              weeklyTotal++;
              if (wd === d) onDay++;
            }
          }
        }
        res = weeklyTotal === 5 && (onDay === 2 || onDay === 3);
        protectedFiveCache.set(key, res);
      }
      if (res && targetDay && targetDay !== d) {
        let onD = 0;
        let onTarget = 0;
        for (const rs of getRegSlotsCached(g, d)) {
          const rsc = (grid[g]?.[d]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase();
          const rNorm = rsc === 'PM' || rsc === 'PAI' || rsc === 'PM/PAI' ? 'PM/PAI' : rsc;
          if (rNorm === norm) onD++;
        }
        for (const rs of getRegSlotsCached(g, targetDay)) {
          const rsc = (grid[g]?.[targetDay]?.[rs.slotId]?.subjectCode || '').trim().toUpperCase();
          const rNorm = rsc === 'PM' || rsc === 'PAI' || rsc === 'PM/PAI' ? 'PM/PAI' : rsc;
          if (rNorm === norm) onTarget++;
        }
        if (onD === 3 && onTarget === 2) return false;
      }
      return res;
    };

    for (let grade = 1; grade <= 6 && !improved; grade++) {
      const beforePj = getPjPkPenaltyForGrade(grid, grade);
      for (const d1 of DAYS_OF_WEEK) {
        if (improved || Date.now() - phase2Start > effectivePhase2Budget) break;
        const slots1 = getRegSlotsCached(grade, d1);
        const beforeD1Breakdown = getDayLayoutBreakdown(grade, d1);
        for (const s1 of slots1) {
          if (improved || Date.now() - phase2Start > effectivePhase2Budget) break;
          const c1 = grid[grade]?.[d1]?.[s1.slotId];
          if (!c1 || c1.isLocked || c1.subjectCode === 'PN') continue;
          const c1Teachers = getCellTeachersFast(c1);
          if (!c1Teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) continue;

          const d2List1 = [...DAYS_OF_WEEK].sort((a, b) => {
            if (a === d1) return 1;
            if (b === d1) return -1;
            const minA = Math.min(...c1Teachers.map((t) => baseDaily[t]?.[a] || 0));
            const minB = Math.min(...c1Teachers.map((t) => baseDaily[t]?.[b] || 0));
            return minA - minB;
          });
          for (const d2 of d2List1) {
            if (improved || Date.now() - phase2Start > effectivePhase2Budget) break;
            const slots2 = getRegSlotsCached(grade, d2);
            const beforeP2Breakdowns =
              d1 === d2
                ? [beforeD1Breakdown]
                : [beforeD1Breakdown, getDayLayoutBreakdown(grade, d2)];
            for (const s2 of slots2) {
              if (d1 === d2 && s1.slotId === s2.slotId) continue;
              const c2 = grid[grade]?.[d2]?.[s2.slotId];
              if (!c2 || c2.isLocked || c2.subjectCode === 'PN') continue;
              if (c1.subjectCode === c2.subjectCode) continue;
              if (
                d1 !== d2 &&
                (isBreakingTwoPeriodPmPai(grade, d1, c1, d2) ||
                  isBreakingTwoPeriodPmPai(grade, d2, c2, d1) ||
                  (!only6PlusMode &&
                    (isProtectedFivePeriodBlock(grade, d1, c1, d2) || isProtectedFivePeriodBlock(grade, d2, c2, d1))))
              ) {
                continue;
              }

              const c2Teachers = getCellTeachersFast(c2);
              if (curVal.clashCount === 0 && d1 === d2) {
                if (isTeacherConflictingAtSlot(c1Teachers, grade, d2, s2)) continue;
                if (isTeacherConflictingAtSlot(c2Teachers, grade, d1, s1)) continue;
              }

              const affectedTeachers = Array.from(new Set([...c1Teachers, ...c2Teachers]));
              const c1Set = new Set(c1Teachers);
              const c2Set = new Set(c2Teachers);
              const beforeLoadPen = affectedTeachers.reduce((acc, t) => acc + calcLoadPenalty(t, 0, d1, 0, d2), 0);
              const afterLoadPen = affectedTeachers.reduce((acc, t) => {
                const d1Delta = d1 === d2 ? 0 : (c2Set.has(t) ? 1 : 0) - (c1Set.has(t) ? 1 : 0);
                const d2Delta = d1 === d2 ? 0 : (c1Set.has(t) ? 1 : 0) - (c2Set.has(t) ? 1 : 0);
                return acc + calcLoadPenalty(t, d1Delta, d1, d2Delta, d2);
              }, 0);
              // Fast prune when only repairing workload/balance (not streaks)
              if (d1 !== d2 && !only6PlusMode && curVal.consecutive5PlusCount === 0 && afterLoadPen >= beforeLoadPen) {
                continue;
              }

              grid[grade][d1][s1.slotId] = c2;
              grid[grade][d2][s2.slotId] = c1;

              let afterP2Breakdowns =
                d1 === d2
                  ? [getDayLayoutBreakdown(grade, d1)]
                  : [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)];
              const packRecsP2: Array<{ day: DayOfWeek; slots: SlotTimeInfo[]; orig: Array<TimetableCell | null> }> = [];
              const revertP2Packs = () => {
                for (let p = packRecsP2.length - 1; p >= 0; p--) {
                  const pk = packRecsP2[p];
                  pk.slots.forEach((sl, k) => { grid[grade][pk.day][sl.slotId] = pk.orig[k]; });
                }
              };
              if (!isDayLayoutNonWorsening(beforeP2Breakdowns, afterP2Breakdowns)) {
                const bD1 = beforeP2Breakdowns[0];
                const aD1 = afterP2Breakdowns[0];
                if (aD1.nonContig > bD1.nonContig && aD1.crossRecess <= bD1.crossRecess) {
                  for (const cand of getHalfDaySplitPackCandidates(grade, d1, s1, c2.subjectCode)) {
                    const orig = cand.slots.map((sl) => grid[grade][d1][sl.slotId]);
                    cand.slots.forEach((sl, k) => { grid[grade][d1][sl.slotId] = cand.shiftedCells[k]; });
                    packRecsP2.push({ day: d1, slots: cand.slots, orig });
                    break;
                  }
                }
                if (d2 !== d1) {
                  const bD2 = beforeP2Breakdowns[1];
                  const aD2 = afterP2Breakdowns[1];
                  if (aD2.nonContig > bD2.nonContig && aD2.crossRecess <= bD2.crossRecess) {
                    for (const cand of getHalfDaySplitPackCandidates(grade, d2, s2, c1.subjectCode)) {
                      const orig = cand.slots.map((sl) => grid[grade][d2][sl.slotId]);
                      cand.slots.forEach((sl, k) => { grid[grade][d2][sl.slotId] = cand.shiftedCells[k]; });
                      packRecsP2.push({ day: d2, slots: cand.slots, orig });
                      break;
                    }
                  }
                }
                if (packRecsP2.length > 0) {
                  afterP2Breakdowns =
                    d1 === d2
                      ? [getDayLayoutBreakdown(grade, d1)]
                      : [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)];
                }
              }
              if (!isDayLayoutNonWorsening(beforeP2Breakdowns, afterP2Breakdowns) || getPjPkPenaltyForGrade(grid, grade) > beforePj) {
                revertP2Packs();
                grid[grade][d1][s1.slotId] = c1;
                grid[grade][d2][s2.slotId] = c2;
                continue;
              }

              {
                const coordsP2 = [
                  { grade, day: d1, slot: s1 },
                  { grade, day: d2, slot: s2 },
                  ...packRecsP2.flatMap((pk) => pk.slots.map((sl) => ({ grade, day: pk.day, slot: sl }))),
                ];
                const afterLocal = sumLocalClashes(coordsP2);
                const snapPackP2 = packRecsP2.map((pk) => pk.slots.map((sl) => grid[grade][pk.day][sl.slotId]));
                revertP2Packs();
                grid[grade][d1][s1.slotId] = c1;
                grid[grade][d2][s2.slotId] = c2;
                const baseLocP2 = curVal.clashCount === 0 && packRecsP2.length === 0 ? 0 : sumLocalClashes(coordsP2);
                if (afterLocal > baseLocP2) continue;
                grid[grade][d1][s1.slotId] = c2;
                grid[grade][d2][s2.slotId] = c1;
                packRecsP2.forEach((pk, pi) => pk.slots.forEach((sl, k) => { grid[grade][pk.day][sl.slotId] = snapPackP2[pi][k]; }));
              }

              const penP2 = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
              const p2AffAll =
                packRecsP2.length > 0
                  ? Array.from(new Set([...affectedTeachers, ...packRecsP2.flatMap((pk) => pk.orig.filter((x): x is TimetableCell => Boolean(x)).flatMap((c) => getCellTeachersFast(c)))]))
                  : affectedTeachers;
              const afterScore = p2AffAll.reduce((acc, t) => {
                const st1 = getTeacherHalfDayStreaks(t, d1);
                const st2 = d2 === d1 ? { pre: 0, post: 0 } : getTeacherHalfDayStreaks(t, d2);
                const d1Delta = d1 === d2 ? 0 : (c2Set.has(t) ? 1 : 0) - (c1Set.has(t) ? 1 : 0);
                const d2Delta = d1 === d2 ? 0 : (c1Set.has(t) ? 1 : 0) - (c2Set.has(t) ? 1 : 0);
                return acc + penP2(st1.pre) + penP2(st1.post) + penP2(st2.pre) + penP2(st2.post) + calcLoadPenalty(t, d1Delta, d1, d2Delta, d2);
              }, 0);

              const snapPackAccepted = packRecsP2.map((pk) => pk.slots.map((sl) => grid[grade][pk.day][sl.slotId]));
              revertP2Packs();
              grid[grade][d1][s1.slotId] = c1;
              grid[grade][d2][s2.slotId] = c2;
              const beforeScore = p2AffAll.reduce((acc, t) => {
                const st1 = getTeacherHalfDayStreaks(t, d1);
                const st2 = d2 === d1 ? { pre: 0, post: 0 } : getTeacherHalfDayStreaks(t, d2);
                return acc + penP2(st1.pre) + penP2(st1.post) + penP2(st2.pre) + penP2(st2.post) + calcLoadPenalty(t, 0, d1, 0, d2);
              }, 0);

              if (afterScore < beforeScore) {
                grid[grade][d1][s1.slotId] = c2;
                grid[grade][d2][s2.slotId] = c1;
                packRecsP2.forEach((pk, pi) => pk.slots.forEach((sl, k) => { grid[grade][pk.day][sl.slotId] = snapPackAccepted[pi][k]; }));
                fixedCount++;
                improved = true;
                break;
              }
            }
          }
        }
      }
    }

    // Also try 2-period & 3-period contiguous block swaps (across days OR same-day pre<->post) when 1-slot swaps cannot fix multi-period blocks
    if (!improved && Date.now() - phase2Start <= effectivePhase2Budget) {
      for (const swapLen of [2, 3]) {
        if (improved || Date.now() - phase2Start > effectivePhase2Budget) break;
        for (let grade = 1; grade <= 6 && !improved; grade++) {
          const beforePj = getPjPkPenaltyForGrade(grid, grade);
          for (const d1 of DAYS_OF_WEEK) {
            if (improved || Date.now() - phase2Start > effectivePhase2Budget) break;
            const reg1 = getRegSlotsCached(grade, d1);
            for (let i1 = 0; i1 + swapLen - 1 < reg1.length && !improved; i1++) {
              const blk1Slots = reg1.slice(i1, i1 + swapLen);
              if (blk1Slots.some((s, idx) => idx > 0 && (s.endMinutes <= 585) !== (blk1Slots[0].endMinutes <= 585))) {
                continue;
              }
              const blk1Cells = blk1Slots.map((s) => grid[grade]?.[d1]?.[s.slotId]);
              if (blk1Cells.some((c) => !c || c.isLocked || c.subjectCode === 'PN')) continue;
              const sub1 = blk1Cells[0]!.subjectCode;
              if (sub1 === 'PJ' || !blk1Cells.every((c) => c!.subjectCode === sub1)) continue;
              // Ensure we move a whole block, not part of a 3-period block when swapLen === 2
              if (i1 > 0 && (reg1[i1 - 1].endMinutes <= 585) === (blk1Slots[0].endMinutes <= 585) && grid[grade]?.[d1]?.[reg1[i1 - 1].slotId]?.subjectCode === sub1) continue;
              if (i1 + swapLen < reg1.length && (reg1[i1 + swapLen].endMinutes <= 585) === (blk1Slots[0].endMinutes <= 585) && grid[grade]?.[d1]?.[reg1[i1 + swapLen].slotId]?.subjectCode === sub1) continue;

              const c1Teachers = Array.from(
                new Set(blk1Cells.flatMap((c) => getAllCellTeacherCodes(c!, normalizedPemCode)))
              );
              if (!c1Teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) continue;

              for (const d2 of DAYS_OF_WEEK) {
                if (improved || Date.now() - phase2Start > effectivePhase2Budget) break;
                const reg2 = getRegSlotsCached(grade, d2);
                const beforeDaysViol =
                  countDaySubjectLayoutViolations(grade, d1) +
                  (d1 === d2 ? 0 : countDaySubjectLayoutViolations(grade, d2));
                const beforeBlkBreakdowns =
                  d1 === d2
                    ? [getDayLayoutBreakdown(grade, d1)]
                    : [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)];
                for (let i2 = 0; i2 + swapLen - 1 < reg2.length; i2++) {
                  const blk2Slots = reg2.slice(i2, i2 + swapLen);
                  if (blk2Slots.some((s, idx) => idx > 0 && (s.endMinutes <= 585) !== (blk2Slots[0].endMinutes <= 585))) {
                    continue;
                  }
                  if (d2 === d1 && (blk2Slots[0].endMinutes <= 585) === (blk1Slots[0].endMinutes <= 585)) continue;
                  const blk2Cells = blk2Slots.map((s) => grid[grade]?.[d2]?.[s.slotId]);
                  if (blk2Cells.some((c) => !c || c.isLocked || c.subjectCode === 'PN')) continue;
                  const sub2 = blk2Cells[0]!.subjectCode;
                  if (blk2Cells.some((c) => c!.subjectCode === sub1 || c!.subjectCode === 'PJ' || c!.subjectCode === 'PK')) continue;
                  const isUniformBlk2 = blk2Cells.every((c) => c!.subjectCode === sub2);
                  if (d2 !== d1 && !isUniformBlk2 && (!only6PlusMode && !hasConsec5Only ? (swapLen !== 2 || blk2Cells[0]!.subjectCode === blk2Cells[1]!.subjectCode || !blk2Cells.every((c) => !isBreakingTwoPeriodPmPaiFast(grade, d2, c))) : !blk2Cells.every((c) => !isBreakingTwoPeriodPmPaiFast(grade, d2, c)))) continue;
                  if (
                    i2 > 0 &&
                    (reg2[i2 - 1].endMinutes <= 585) === (blk2Slots[0].endMinutes <= 585) &&
                    grid[grade]?.[d2]?.[reg2[i2 - 1].slotId]?.subjectCode === blk2Cells[0]!.subjectCode
                  ) {
                    continue;
                  }
                  if (
                    i2 + swapLen < reg2.length &&
                    (reg2[i2 + swapLen].endMinutes <= 585) === (blk2Slots[0].endMinutes <= 585) &&
                    grid[grade]?.[d2]?.[reg2[i2 + swapLen].slotId]?.subjectCode === blk2Cells[swapLen - 1]!.subjectCode
                  ) {
                    continue;
                  }

                  const c2Teachers = Array.from(
                    new Set(blk2Cells.flatMap((c) => getAllCellTeacherCodes(c!, normalizedPemCode)))
                  );
                  if (curVal.clashCount === 0) {
                    if (
                      blk2Slots.some((s) => isTeacherConflictingAtSlot(c1Teachers, grade, d2, s)) ||
                      blk1Slots.some((s, idx) =>
                        isTeacherConflictingAtSlot(
                          getAllCellTeacherCodes(blk2Cells[idx]!, normalizedPemCode),
                          grade,
                          d1,
                          s
                        )
                      )
                    ) {
                      continue;
                    }
                  }

                  const coords = [
                    ...blk1Slots.map((s) => ({ grade, day: d1, slot: s })),
                    ...blk2Slots.map((s) => ({ grade, day: d2, slot: s })),
                  ];
                  const beforeLocal = sumLocalClashes(coords);

                  const affected = Array.from(new Set([...c1Teachers, ...c2Teachers]));
                  const c1CountMap = new Map<string, number>();
                  blk1Cells.forEach((c) => {
                    getAllCellTeacherCodes(c!, normalizedPemCode).forEach((t) =>
                      c1CountMap.set(t, (c1CountMap.get(t) || 0) + 1)
                    );
                  });
                  const c2CountMap = new Map<string, number>();
                  blk2Cells.forEach((c) => {
                    getAllCellTeacherCodes(c!, normalizedPemCode).forEach((t) =>
                      c2CountMap.set(t, (c2CountMap.get(t) || 0) + 1)
                    );
                  });
                  const beforeSc = affected.reduce((acc, t) => {
                    const st1 = getTeacherHalfDayStreaks(t, d1);
                    const st2 = d2 === d1 ? { pre: 0, post: 0 } : getTeacherHalfDayStreaks(t, d2);
                    const pen = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                    return acc + pen(st1.pre) + pen(st1.post) + pen(st2.pre) + pen(st2.post) + calcLoadPenalty(t, 0, d1, 0, d2);
                  }, 0);

                  blk1Slots.forEach((s, idx) => {
                    grid[grade][d1][s.slotId] = blk2Cells[idx]!;
                  });
                  blk2Slots.forEach((s, idx) => {
                    grid[grade][d2][s.slotId] = blk1Cells[idx]!;
                  });

                  const afterBlkBreakdowns =
                    d1 === d2
                      ? [getDayLayoutBreakdown(grade, d1)]
                      : [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)];
                  const pjAfter = getPjPkPenaltyForGrade(grid, grade);
                  if (!isDayLayoutNonWorsening(beforeBlkBreakdowns, afterBlkBreakdowns) || pjAfter > beforePj) {
                    blk1Slots.forEach((s, idx) => {
                      grid[grade][d1][s.slotId] = blk1Cells[idx]!;
                    });
                    blk2Slots.forEach((s, idx) => {
                      grid[grade][d2][s.slotId] = blk2Cells[idx]!;
                    });
                    continue;
                  }

                  const afterLocal = sumLocalClashes(coords);
                  if (afterLocal > beforeLocal) {
                    blk1Slots.forEach((s, idx) => {
                      grid[grade][d1][s.slotId] = blk1Cells[idx]!;
                    });
                    blk2Slots.forEach((s, idx) => {
                      grid[grade][d2][s.slotId] = blk2Cells[idx]!;
                    });
                    continue;
                  }

                  const afterSc = affected.reduce((acc, t) => {
                    const st1 = getTeacherHalfDayStreaks(t, d1);
                    const st2 = d2 === d1 ? { pre: 0, post: 0 } : getTeacherHalfDayStreaks(t, d2);
                    const pen = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                    const d1Delta = d1 === d2 ? 0 : (c2CountMap.get(t) || 0) - (c1CountMap.get(t) || 0);
                    const d2Delta = d1 === d2 ? 0 : (c1CountMap.get(t) || 0) - (c2CountMap.get(t) || 0);
                    return acc + pen(st1.pre) + pen(st1.post) + pen(st2.pre) + pen(st2.post) + calcLoadPenalty(t, d1Delta, d1, d2Delta, d2);
                  }, 0);

                  if (afterSc >= beforeSc) {
                    blk1Slots.forEach((s, idx) => {
                      grid[grade][d1][s.slotId] = blk1Cells[idx]!;
                    });
                    blk2Slots.forEach((s, idx) => {
                      grid[grade][d2][s.slotId] = blk2Cells[idx]!;
                    });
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
    }

    // Fast 2-hop same-grade cycle [c1@(d1,s1)->(d2,s2), c2@(d2,s2)->(d3,s3), c3@(d3,s3)->(d1,s1)]
    if (!improved && (only6PlusMode || hasConsec5Only || heavyBalanceViolations > 0) && Date.now() - phase2Start <= effectivePhase2Budget) {
      for (let grade = 1; grade <= 6 && !improved; grade++) {
        let gradeOps = 0;
        const beforePj = getPjPkPenaltyForGrade(grid, grade);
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
          gradeDaySlots[d] = getRegSlotsCached(grade, d);
          for (const s of gradeDaySlots[d]) {
            const sc = (grid[grade]?.[d]?.[s.slotId]?.subjectCode || '').trim().toUpperCase();
            if (sc) daySubCounts[d][sc] = (daySubCounts[d][sc] || 0) + 1;
          }
        }

        for (const d1 of DAYS_OF_WEEK) {
          if (improved || Date.now() - phase2Start > effectivePhase2Budget) break;
          for (const s1 of gradeDaySlots[d1]) {
            if (improved || Date.now() - phase2Start > effectivePhase2Budget) break;
            let slotOps = 0;
            const c1 = grid[grade]?.[d1]?.[s1.slotId];
            if (!c1 || c1.isLocked || c1.subjectCode === 'PN' || c1.subjectCode === 'PJ')
              continue;
            const c1Sc = c1.subjectCode.trim().toUpperCase();
            const isPmPaiCell = (raw: string | undefined) => {
              const u = (raw || '').trim().toUpperCase();
              return u === 'PM/PAI' || u === 'PM' || u === 'PAI';
            };
            const c1OnD1 = daySubCounts[d1][c1Sc] || 0;
            const c1CanTransfer3To2 = isPmPaiCell(c1Sc) && c1OnD1 === 3;
            if (isPmPaiCell(c1Sc) && c1OnD1 >= 2 && !c1CanTransfer3To2) continue;
            const c1Teachers = getAllCellTeacherCodes(c1, normalizedPemCode);
            const flaggedC1T = c1Teachers.filter((t) => {
              if (!flaggedTeacherDays.has(`${t}_${d1}`)) return false;
              if (only6PlusMode || hasConsec5Only) return true;
              const wt = baseWeeklyTotal[t] || 0;
              return wt >= 24;
            });
            if (flaggedC1T.length === 0) continue;

            const maxC1Daily = getRepairDailyCap(grade, c1Sc);
            const candidateD2 = [
              ...(only6PlusMode || hasConsec5Only ? [d1] : []),
              ...DAYS_OF_WEEK.filter((d2) => {
                if (d2 === d1 || (daySubCounts[d2][c1Sc] || 0) >= maxC1Daily) return false;
                if (c1CanTransfer3To2 && (daySubCounts[d2][c1Sc] || 0) !== 2) return false;
                if (only6PlusMode || hasConsec5Only) return true;
                return flaggedC1T.some((t) => {
                  const targetF = Math.floor((baseWeeklyTotal[t] || 0) / 5);
                  return (baseDaily[t]?.[d2] || 0) < targetF + 0.5;
                });
              }).sort((a, b) => {
                const minA = Math.min(...flaggedC1T.map((t) => baseDaily[t]?.[a] || 0));
                const minB = Math.min(...flaggedC1T.map((t) => baseDaily[t]?.[b] || 0));
                return minA - minB;
              }),
            ];

            for (const d2 of candidateD2) {
              if (improved || slotOps >= 600) break;
              const c1CountOnD2 = daySubCounts[d2][c1Sc] || 0;
              if (c1CanTransfer3To2 && c1CountOnD2 !== 2) continue;
              for (let idx2 = 0; idx2 < gradeDaySlots[d2].length; idx2++) {
                if (improved || slotOps >= 600) break;
                const s2 = gradeDaySlots[d2][idx2];
                const c2 = grid[grade]?.[d2]?.[s2.slotId];
                if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ')
                  continue;
                const c2Sc = c2.subjectCode.trim().toUpperCase();
                if (c2Sc === c1Sc) continue;
                if (isPmPaiCell(c2Sc) && (daySubCounts[d2][c2Sc] || 0) >= 2) continue;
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
                const c2Teachers = getCellTeachersFast(c2);
                if (c2Teachers.some((t) => flaggedC1T.includes(t))) continue;
                if (curVal.clashCount === 0 && isTeacherConflictingAtSlot(c1Teachers, grade, d2, s2)) continue;

                const maxC2Daily = getRepairDailyCap(grade, c2Sc);
                const d3Order: DayOfWeek[] = [d1, ...DAYS_OF_WEEK.filter((d) => d !== d1 && d !== d2), ...(d2 !== d1 ? [d2] : [])];
                for (const d3 of d3Order) {
                  if (improved || slotOps >= 600) break;
                  if (d3 !== d2 && (daySubCounts[d3][c2Sc] || 0) >= maxC2Daily) continue;
                  for (const s3 of gradeDaySlots[d3]) {
                    slotOps++;
                    if (slotOps > 600) break;
                    if (d3 === d1 && s3.slotId === s1.slotId) continue;
                    const c3 = grid[grade]?.[d3]?.[s3.slotId];
                    if (!c3 || c3.isLocked || c3.subjectCode === 'PN' || c3.subjectCode === 'PJ')
                      continue;
                    const c3Sc = c3.subjectCode.trim().toUpperCase();
                    if (c3Sc === c1Sc || c3Sc === c2Sc) continue;
                    if (d3 !== d1 && isPmPaiCell(c3Sc) && (daySubCounts[d3][c3Sc] || 0) >= 2) continue;
                    if (d3 !== d1 && (daySubCounts[d1][c3Sc] || 0) >= getRepairDailyCap(grade, c3Sc)) continue;
                    const c3Teachers = getCellTeachersFast(c3);
                    if (curVal.clashCount === 0) {
                      if (isTeacherConflictingAtSlot(c2Teachers, grade, d3, s3)) continue;
                      if (isTeacherConflictingAtSlot(c3Teachers, grade, d1, s1)) continue;
                    }

                    const daySet = Array.from(new Set([d1, d2, d3]));
                    const beforeBreakdowns = daySet.map((d) => getDayLayoutBreakdown(grade, d));

                    grid[grade][d2][s2.slotId] = c1;
                    grid[grade][d3][s3.slotId] = c2;
                    grid[grade][d1][s1.slotId] = c3;

                    const layoutOkCyc = isDayLayoutNonWorsening(
                      beforeBreakdowns,
                      daySet.map((d) => getDayLayoutBreakdown(grade, d))
                    );
                    if (!layoutOkCyc || getPjPkPenaltyForGrade(grid, grade) > beforePj) {
                      grid[grade][d1][s1.slotId] = c1;
                      grid[grade][d2][s2.slotId] = c2;
                      grid[grade][d3][s3.slotId] = c3;
                      continue;
                    }

                    if (curVal.clashCount > 0) {
                      const coords = [
                        { grade, day: d1, slot: s1 },
                        { grade, day: d2, slot: s2 },
                        { grade, day: d3, slot: s3 },
                      ];
                      const afterLocal = sumLocalClashes(coords);
                      grid[grade][d1][s1.slotId] = c1;
                      grid[grade][d2][s2.slotId] = c2;
                      grid[grade][d3][s3.slotId] = c3;
                      if (afterLocal > sumLocalClashes(coords)) continue;
                      grid[grade][d2][s2.slotId] = c1;
                      grid[grade][d3][s3.slotId] = c2;
                      grid[grade][d1][s1.slotId] = c3;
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
                          if (v > 8.0 + 1e-6) p += 50_000 + Math.round((v - 8.0) * 10000);
                          if (v > 7.0 + 1e-6) ov7++;
                          sumSq += v * v;
                        }
                        if (ov7 > 2) p += 65_000 + (ov7 - 2) * 20_000;
                        else if (ov7 > 1) p += 25;
                        const wt = baseWeeklyTotal[t] || 0;
                        if (wt >= 24) {
                          const def = getTeacherBalanceDeficit(wt, map);
                          if (def > 1e-6) p += Math.round(def * 8000);
                          p += Math.round(sumSq * 4);
                        }
                        const st1 = getTeacherHalfDayStreaks(t, d1);
                        const st2 = getTeacherHalfDayStreaks(t, d2);
                        const st3 = getTeacherHalfDayStreaks(t, d3);
                        const sp = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                        return acc + p + sp(st1.pre) + sp(st1.post) + sp(st2.pre) + sp(st2.post) + sp(st3.pre) + sp(st3.post);
                      }, 0);

                    const afterBal = getDeltaPen(true);
                    grid[grade][d1][s1.slotId] = c1;
                    grid[grade][d2][s2.slotId] = c2;
                    grid[grade][d3][s3.slotId] = c3;
                    const beforeBal = getDeltaPen(false);
                    if (afterBal < beforeBal) {
                      grid[grade][d2][s2.slotId] = c1;
                      grid[grade][d3][s3.slotId] = c2;
                      grid[grade][d1][s1.slotId] = c3;
                      fixedCount++;
                      improved = true;
                      break;
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    // Phase 2 Cross-Grade 1-Blocker Liberation (fixes stubborn heavy-teacher daily balance / JUMAAT deficit / streaks)
    if (
      !improved &&
      (only6PlusMode || hasConsec5Only || heavyBalanceViolations > 0 || curAud.teachersExceedingOver7Limit > 0) &&
      Date.now() - phase2Start <= effectivePhase2Budget + 300
    ) {
      for (let grade = 1; grade <= 6 && !improved; grade++) {
        const beforePjG = getPjPkPenaltyForGrade(grid, grade);
        for (const d1 of DAYS_OF_WEEK) {
          if (improved || Date.now() - phase2Start > effectivePhase2Budget + 300) break;
          const reg1 = getRegSlotsCached(grade, d1);
          for (const s1 of reg1) {
            if (improved || Date.now() - phase2Start > effectivePhase2Budget + 300) break;
            let slotLibOps = 0;
            const c1 = grid[grade]?.[d1]?.[s1.slotId];
            if (!c1 || c1.isLocked || c1.subjectCode === 'PN' || c1.subjectCode === 'PJ')
              continue;
            const c1Teachers = getAllCellTeacherCodes(c1, normalizedPemCode);
            if (!c1Teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`))) continue;

            const d2LibList = [
              ...(only6PlusMode || hasConsec5Only ? [d1] : []),
              ...DAYS_OF_WEEK.filter((d2) => d2 !== d1).sort((a, b) => {
                const minA = Math.min(...c1Teachers.map((t) => baseDaily[t]?.[a] || 0));
                const minB = Math.min(...c1Teachers.map((t) => baseDaily[t]?.[b] || 0));
                return minA - minB;
              }),
            ];
            for (const d2 of d2LibList) {
              if (improved || slotLibOps > 650) break;
              const reg2 = getRegSlotsCached(grade, d2);
              for (const s2 of reg2) {
                if (improved || ++slotLibOps > 650) break;
                if (d2 === d1 && (s2.endMinutes <= 585) === (s1.endMinutes <= 585)) continue;
                const c2 = grid[grade]?.[d2]?.[s2.slotId];
                if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ')
                  continue;
                if (c1.subjectCode === c2.subjectCode) continue;
                if (d2 !== d1 && (isBreakingTwoPeriodPmPai(grade, d1, c1, d2) || isBreakingTwoPeriodPmPai(grade, d2, c2, d1))) continue;
                const c2Teachers = getCellTeachersFast(c2);

                // Collect cross-grade blockers caused by this 1-slot swap (supports 1 slot OR 1 contiguous 2p/3p block in blkOg)
                const blockers: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
                const seenBlk1 = new Set<string>();
                const collectBlk = (day: DayOfWeek, slot: SlotTimeInfo, ts: string[]) => {
                  for (const { og, os } of getOverlappingSlotsCached(grade, day, slot)) {
                    const oc = grid[og]?.[day]?.[os.slotId];
                    if (!oc || oc.subjectCode === 'PN') continue;
                    const oTs = getCellTeachersFast(oc);
                    if (ts.some((t) => oTs.includes(t))) {
                      const bk = `${og}_${day}_${os.slotId}`;
                      if (!seenBlk1.has(bk)) {
                        seenBlk1.add(bk);
                        blockers.push({ og, day, os, oc });
                      }
                    }
                  }
                };
                collectBlk(d2, s2, c1Teachers);
                collectBlk(d1, s1, c2Teachers);
                if (blockers.length === 0) continue;
                const blkOg = blockers[0].og;
                const blkDay = blockers[0].day;
                const blkScU = (blockers[0].oc.subjectCode || '').trim().toUpperCase();
                if (!blockers.every((b) => b.og === blkOg && b.day === blkDay && (b.oc.subjectCode || '').trim().toUpperCase() === blkScU)) {
                  continue;
                }
                const regOg1 = getRegSlotsCached(blkOg, blkDay);
                const idxs1 = blockers.map((b) => regOg1.findIndex((s) => s.slotId === b.os.slotId));
                if (idxs1.some((x) => x < 0)) continue;
                let bm = Math.min(...idxs1), bM = Math.max(...idxs1);
                const bh = regOg1[bm].endMinutes <= 585;
                if (regOg1.slice(bm, bM + 1).some((s) => (s.endMinutes <= 585) !== bh)) continue;
                while (bm > 0 && (regOg1[bm - 1].endMinutes <= 585) === bh && (grid[blkOg]?.[blkDay]?.[regOg1[bm - 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkScU) bm--;
                while (bM + 1 < regOg1.length && (regOg1[bM + 1].endMinutes <= 585) === bh && (grid[blkOg]?.[blkDay]?.[regOg1[bM + 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkScU) bM++;
                const blkSlots = regOg1.slice(bm, bM + 1);
                const blkLen = blkSlots.length;
                if (blkLen < 1 || blkLen > 3) continue;
                const blkCells = blkSlots.map((s) => grid[blkOg]?.[blkDay]?.[s.slotId]);
                if (
                  blkCells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK') ||
                  (blkDay === 'SELASA' && blkSlots.some((s) => s.slotId === 'W1')) ||
                  (blkOg === 1 && blkDay !== 'JUMAAT' && blkSlots.some((s) => s.slotId === 'W5'))
                ) {
                  continue;
                }

                const beforeG1 = getDayLayoutBreakdown(grade, d1);
                const beforeG2 = d2 === d1 ? null : getDayLayoutBreakdown(grade, d2);
                grid[grade][d1][s1.slotId] = c2;
                grid[grade][d2][s2.slotId] = c1;
                const cleanG = isDayLayoutNonWorsening(
                  beforeG2 ? [beforeG1, beforeG2] : [beforeG1],
                  beforeG2 ? [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)] : [getDayLayoutBreakdown(grade, d1)]
                );
                const pjAfterG = getPjPkPenaltyForGrade(grid, grade);
                grid[grade][d1][s1.slotId] = c1;
                grid[grade][d2][s2.slotId] = c2;
                if (!cleanG || pjAfterG > beforePjG) {
                  continue;
                }

                const beforePjOg = getPjPkPenaltyForGrade(grid, blkOg);
                const blkTs = Array.from(new Set(blkCells.flatMap((c) => getCellTeachersFast(c!))));
                const blkLoadMap1 = new Map<string, number>();
                blkCells.forEach((c) => getCellTeachersFast(c!).forEach((t) => blkLoadMap1.set(t, (blkLoadMap1.get(t) || 0) + 1)));
                const d3BlkOrder =
                  only6PlusMode || hasConsec5Only
                    ? DAYS_OF_WEEK
                    : DAYS_OF_WEEK.filter((d) => d !== blkDay);
                for (const d3 of d3BlkOrder) {
                  if (improved || slotLibOps > 650) break;
                  if (blkLen === 1 && d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, blkDay, blkCells[0])) continue;
                  const reg3 = getRegSlotsCached(blkOg, d3);
                  const beforeOg1 = getDayLayoutBreakdown(blkOg, blkDay);
                  const beforeOg2 = d3 === blkDay ? null : getDayLayoutBreakdown(blkOg, d3);
                  for (let i3 = 0; i3 + blkLen - 1 < reg3.length; i3++) {
                    if (++slotLibOps > 650) break;
                    const dstSlots = reg3.slice(i3, i3 + blkLen);
                    if (dstSlots.some((s, idx) => idx > 0 && (s.endMinutes <= 585) !== (dstSlots[0].endMinutes <= 585))) continue;
                    if (d3 === blkDay && (dstSlots[0].endMinutes <= 585) === (blkSlots[0].endMinutes <= 585)) continue;
                    if (d3 === 'SELASA' && dstSlots.some((s) => s.slotId === 'W1')) continue;
                    const dstCells = dstSlots.map((s) => grid[blkOg]?.[d3]?.[s.slotId] || null);
                    if (
                      dstCells.some(
                        (c) =>
                          c &&
                          (c.isLocked ||
                            c.subjectCode === 'PN' ||
                            c.subjectCode === 'PJ' ||
                            c.subjectCode === 'PK' ||
                            (d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, d3, c)))
                      )
                    ) {
                      continue;
                    }
                    if (blkLen >= 2) {
                      const prevDst = i3 > 0 && (reg3[i3 - 1].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) ? (grid[blkOg]?.[d3]?.[reg3[i3 - 1].slotId]?.subjectCode || '').trim().toUpperCase() : '';
                      const nextDst = i3 + blkLen < reg3.length && (reg3[i3 + blkLen].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) ? (grid[blkOg]?.[d3]?.[reg3[i3 + blkLen].slotId]?.subjectCode || '').trim().toUpperCase() : '';
                      if (prevDst && dstCells[0] && prevDst === (dstCells[0].subjectCode || '').trim().toUpperCase()) continue;
                      if (nextDst && dstCells[blkLen - 1] && nextDst === (dstCells[blkLen - 1]!.subjectCode || '').trim().toUpperCase()) continue;
                    }
                    const c3Ts = Array.from(new Set(dstCells.flatMap((c) => (c ? getCellTeachersFast(c) : []))));
                    if (curVal.clashCount === 0) {
                      grid[grade][d1][s1.slotId] = c2;
                      grid[grade][d2][s2.slotId] = c1;
                      const blkCl = dstSlots.some((s) => isTeacherConflictingAtSlot(blkTs, blkOg, d3, s));
                      const c3Cl = !blkCl && c3Ts.length > 0 && blkSlots.some((bs, idx) => dstCells[idx] && isTeacherConflictingAtSlot(getCellTeachersFast(dstCells[idx]!), blkOg, blkDay, bs));
                      grid[grade][d1][s1.slotId] = c1;
                      grid[grade][d2][s2.slotId] = c2;
                      if (blkCl || c3Cl) continue;
                    }

                    grid[grade][d1][s1.slotId] = c2;
                    grid[grade][d2][s2.slotId] = c1;
                    blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = dstCells[idx]; });
                    dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = blkCells[idx]!; });

                    const cleanOg = isDayLayoutNonWorsening(
                      beforeOg2 ? [beforeOg1, beforeOg2] : [beforeOg1],
                      beforeOg2 ? [getDayLayoutBreakdown(blkOg, blkDay), getDayLayoutBreakdown(blkOg, d3)] : [getDayLayoutBreakdown(blkOg, blkDay)]
                    );
                    if (!cleanOg || getPjPkPenaltyForGrade(grid, blkOg) > beforePjOg) {
                      grid[grade][d1][s1.slotId] = c1;
                      grid[grade][d2][s2.slotId] = c2;
                      blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = blkCells[idx]!; });
                      dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = dstCells[idx]; });
                      continue;
                    }
                    {
                      const coords = [
                        { grade, day: d1, slot: s1 },
                        { grade, day: d2, slot: s2 },
                        ...blkSlots.map((bs) => ({ grade: blkOg, day: blkDay, slot: bs })),
                        ...dstSlots.map((ds) => ({ grade: blkOg, day: d3, slot: ds })),
                      ];
                      const afterAllLocal = sumLocalClashes(coords);
                      grid[grade][d1][s1.slotId] = c1;
                      grid[grade][d2][s2.slotId] = c2;
                      blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = blkCells[idx]!; });
                      dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = dstCells[idx]; });
                      const beforeAllLocal = curVal.clashCount === 0 ? 0 : sumLocalClashes(coords);
                      if (afterAllLocal > beforeAllLocal) continue;
                      grid[grade][d1][s1.slotId] = c2;
                      grid[grade][d2][s2.slotId] = c1;
                      blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = dstCells[idx]; });
                      dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = blkCells[idx]!; });
                    }

                    const affected = Array.from(new Set([...c1Teachers, ...c2Teachers, ...blkTs, ...c3Ts]));
                    const touchDays = Array.from(new Set([d1, d2, blkDay, d3]));
                    const sp = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                    const c3LoadMap1 = new Map<string, number>();
                    dstCells.forEach((c) => { if (c) getCellTeachersFast(c).forEach((t) => c3LoadMap1.set(t, (c3LoadMap1.get(t) || 0) + 1)); });
                    const c1Set = new Set(c1Teachers);
                    const c2Set = new Set(c2Teachers);
                    const evalTeacherPen = (isAfter: boolean) =>
                      affected.reduce((acc, t) => {
                        const row = baseDaily[t];
                        const map: Record<DayOfWeek, number> = row
                          ? { ...row }
                          : { ISNIN: 0, SELASA: 0, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
                        if (isAfter) {
                          if (d1 !== d2) {
                            map[d1] = (map[d1] || 0) + (c2Set.has(t) ? 1 : 0) - (c1Set.has(t) ? 1 : 0);
                            map[d2] = (map[d2] || 0) + (c1Set.has(t) ? 1 : 0) - (c2Set.has(t) ? 1 : 0);
                          }
                          if (blkDay !== d3) {
                            map[blkDay] = (map[blkDay] || 0) + (c3LoadMap1.get(t) || 0) - (blkLoadMap1.get(t) || 0);
                            map[d3] = (map[d3] || 0) + (blkLoadMap1.get(t) || 0) - (c3LoadMap1.get(t) || 0);
                          }
                        }
                        let p = 0;
                        let ov7 = 0;
                        let sumSq = 0;
                        for (const d of DAYS_OF_WEEK) {
                          const v = map[d] || 0;
                          if (v > 8.0 + 1e-6) p += 50_000 + Math.round((v - 8.0) * 10000);
                          if (v > 7.0 + 1e-6) ov7++;
                          sumSq += v * v;
                        }
                        if (ov7 > 2) p += 65_000 + (ov7 - 2) * 20_000;
                        else if (ov7 > 1) p += 25;
                        const wt = baseWeeklyTotal[t] || 0;
                        if (wt >= 24) {
                          const def = getTeacherBalanceDeficit(wt, map);
                          if (def > 1e-6) p += Math.round(def * 8000);
                          p += Math.round(sumSq * 4);
                        }
                        let stPen = 0;
                        for (const td of touchDays) {
                          const st = getTeacherHalfDayStreaks(t, td);
                          stPen += sp(st.pre) + sp(st.post);
                        }
                        return acc + p + stPen;
                      }, 0);

                    const afterScore = evalTeacherPen(true);
                    grid[grade][d1][s1.slotId] = c1;
                    grid[grade][d2][s2.slotId] = c2;
                    blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = blkCells[idx]!; });
                    dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = dstCells[idx]; });
                    if (afterScore < evalTeacherPen(false)) {
                      grid[grade][d1][s1.slotId] = c2;
                      grid[grade][d2][s2.slotId] = c1;
                      blkSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = dstCells[idx]; });
                      dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = blkCells[idx]!; });
                      fixedCount++;
                      improved = true;
                      break;
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    // Targeted 2-Period & 3-Period Cross-Grade Blocker Liberation for stubborn heavy-teacher balance / consec-5 streaks
    if (!improved && (heavyBalanceViolations > 0 || only6PlusMode || hasConsec5Only) && Date.now() - phase2Start <= effectivePhase2Budget + 300) {
      for (const blkLen of [2, 3]) {
        if (improved || Date.now() - phase2Start > effectivePhase2Budget + 300) break;
        for (let grade = 1; grade <= 6 && !improved; grade++) {
          if (Date.now() - phase2Start > effectivePhase2Budget + 300) break;
          const beforePjG = getPjPkPenaltyForGrade(grid, grade);
          for (const d1 of DAYS_OF_WEEK) {
            if (improved || Date.now() - phase2Start > effectivePhase2Budget + 300) break;
            const reg1 = getRegSlotsCached(grade, d1);
            for (let i1 = 0; i1 + blkLen <= reg1.length && !improved; i1++) {
              let blk1Ops = 0;
              const blk1Slots = reg1.slice(i1, i1 + blkLen);
              if (blk1Slots.some((s, idx) => idx > 0 && (blk1Slots[0].endMinutes <= 585) !== (s.endMinutes <= 585))) continue;
              const blk1Cells = blk1Slots.map((s) => grid[grade]?.[d1]?.[s.slotId]);
              if (blk1Cells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK'))
                continue;
              const sub1 = blk1Cells[0]!.subjectCode;
              if (!blk1Cells.every((c) => c!.subjectCode === sub1)) continue;
              if (i1 > 0 && (reg1[i1 - 1].endMinutes <= 585) === (blk1Slots[0].endMinutes <= 585) && grid[grade]?.[d1]?.[reg1[i1 - 1].slotId]?.subjectCode === sub1) continue;
              if (i1 + blkLen < reg1.length && (reg1[i1 + blkLen].endMinutes <= 585) === (blk1Slots[0].endMinutes <= 585) && grid[grade]?.[d1]?.[reg1[i1 + blkLen].slotId]?.subjectCode === sub1) continue;

              const c1Teachers = Array.from(new Set(blk1Cells.flatMap((c) => getAllCellTeacherCodes(c!, normalizedPemCode))));
              const hasStreakOnD1 = c1Teachers.some((t) => {
                const st = getTeacherHalfDayStreaks(t, d1);
                return st.pre >= 6 || st.post >= 6 || (!only6PlusMode && (st.pre === 5 || st.post === 5));
              });
              if (!c1Teachers.some((t) => flaggedTeacherDays.has(`${t}_${d1}`) && (only6PlusMode || hasStreakOnD1 || (baseWeeklyTotal[t] || 0) >= 24))) continue;

              // Prioritize lightest / deficit days (like JUMAAT) first; put same-day d1 first when breaking streaks
              const d2Sorted = [
                ...(hasStreakOnD1 ? [d1] : []),
                ...DAYS_OF_WEEK.filter((d2) => d2 !== d1).sort((a, b) => {
                  const minA = Math.min(...c1Teachers.map((t) => baseDaily[t]?.[a] || 0));
                  const minB = Math.min(...c1Teachers.map((t) => baseDaily[t]?.[b] || 0));
                  return minA - minB;
                }),
              ];

              for (const d2 of d2Sorted) {
                if (improved || blk1Ops > 650) break;
                const reg2 = getRegSlotsCached(grade, d2);
                const beforeG = d1 === d2 ? [getDayLayoutBreakdown(grade, d1)] : [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)];
                for (let i2 = 0; i2 + blkLen <= reg2.length && !improved; i2++) {
                  if (++blk1Ops > 650) break;
                  const blk2Slots = reg2.slice(i2, i2 + blkLen);
                  if (blk2Slots.some((s, idx) => idx > 0 && (blk2Slots[0].endMinutes <= 585) !== (s.endMinutes <= 585))) continue;
                  if (d2 === d1 && (blk2Slots[0].endMinutes <= 585) === (blk1Slots[0].endMinutes <= 585)) continue;
                  if (d2 === 'SELASA' && blk2Slots.some((s) => s.slotId === 'W1')) continue;
                  const blk2Cells = blk2Slots.map((s) => grid[grade]?.[d2]?.[s.slotId]);
                  if (blk2Cells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK'))
                    continue;
                  if (blk2Cells.some((c) => c!.subjectCode === sub1)) continue;
                  const isUniform2 = blk2Cells.every((c) => c!.subjectCode === blk2Cells[0]!.subjectCode);
                  if (d2 !== d1 && !isUniform2 && blk2Cells.some((c) => isBreakingTwoPeriodPmPaiFast(grade, d2, c))) continue;
                  if (i2 > 0 && (reg2[i2 - 1].endMinutes <= 585) === (blk2Slots[0].endMinutes <= 585) && grid[grade]?.[d2]?.[reg2[i2 - 1].slotId]?.subjectCode === blk2Cells[0]!.subjectCode) continue;
                  if (i2 + blkLen < reg2.length && (reg2[i2 + blkLen].endMinutes <= 585) === (blk2Slots[0].endMinutes <= 585) && grid[grade]?.[d2]?.[reg2[i2 + blkLen].slotId]?.subjectCode === blk2Cells[blkLen - 1]!.subjectCode) continue;

                  const c2Teachers = Array.from(new Set(blk2Cells.flatMap((c) => getCellTeachersFast(c!))));
                  const c1LoadMap = new Map<string, number>();
                  blk1Cells.forEach((c) => getCellTeachersFast(c!).forEach((t) => c1LoadMap.set(t, (c1LoadMap.get(t) || 0) + 1)));
                  const c2LoadMap = new Map<string, number>();
                  blk2Cells.forEach((c) => getCellTeachersFast(c!).forEach((t) => c2LoadMap.set(t, (c2LoadMap.get(t) || 0) + 1)));

                  // Only pursue inter-day swaps that reduce heavy-teacher balance deficit when not breaking a streak
                  if (!hasStreakOnD1 && d2 !== d1) {
                    const gAff = Array.from(new Set([...c1Teachers, ...c2Teachers]));
                    const bPenG = gAff.reduce((acc, t) => acc + calcLoadPenalty(t, 0, d1, 0, d2), 0);
                    const aPenG = gAff.reduce((acc, t) => {
                      const dd1 = (c2LoadMap.get(t) || 0) - (c1LoadMap.get(t) || 0);
                      const dd2 = (c1LoadMap.get(t) || 0) - (c2LoadMap.get(t) || 0);
                      return acc + calcLoadPenalty(t, dd1, d1, dd2, d2);
                    }, 0);
                    if (aPenG >= bPenG) continue;
                  }

                  blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk2Cells[idx]!; });
                  blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk1Cells[idx]!; });
                  const cleanLayoutG =
                    isDayLayoutNonWorsening(
                      beforeG,
                      d1 === d2 ? [getDayLayoutBreakdown(grade, d1)] : [getDayLayoutBreakdown(grade, d1), getDayLayoutBreakdown(grade, d2)]
                    ) &&
                    getPjPkPenaltyForGrade(grid, grade) <= beforePjG;
                  blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk1Cells[idx]!; });
                  blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk2Cells[idx]!; });
                  if (!cleanLayoutG) continue;

                  // Collect cross-grade blockers caused by this block swap (supports 1 slot OR 1 contiguous 2p/3p block in blkOg)
                  const blkList: Array<{ og: number; day: DayOfWeek; os: SlotTimeInfo; oc: TimetableCell }> = [];
                  const seenBlk = new Set<string>();
                  const scanSlotBlk = (day: DayOfWeek, slot: SlotTimeInfo, ts: string[]) => {
                    for (const { og, os } of getOverlappingSlotsCached(grade, day, slot)) {
                      const oc = grid[og]?.[day]?.[os.slotId];
                      if (!oc || oc.subjectCode === 'PN') continue;
                      const oTs = getCellTeachersFast(oc);
                      if (ts.some((t) => oTs.includes(t))) {
                        const bk = `${og}_${day}_${os.slotId}`;
                        if (!seenBlk.has(bk)) {
                          seenBlk.add(bk);
                          blkList.push({ og, day, os, oc });
                        }
                      }
                    }
                  };
                  blk2Slots.forEach((s) => scanSlotBlk(d2, s, c1Teachers));
                  blk1Slots.forEach((s, idx) => scanSlotBlk(d1, s, getCellTeachersFast(blk2Cells[idx]!)));
                  if (blkList.length === 0) continue;

                  const blkOg = blkList[0].og;
                  const blkDay = blkList[0].day;
                  const blkSubU = (blkList[0].oc.subjectCode || '').trim().toUpperCase();
                  if (!blkList.every((b) => b.og === blkOg && b.day === blkDay && (b.oc.subjectCode || '').trim().toUpperCase() === blkSubU)) {
                    continue;
                  }
                  const regOg25 = getRegSlotsCached(blkOg, blkDay);
                  const blkIdxs25 = blkList.map((b) => regOg25.findIndex((s) => s.slotId === b.os.slotId));
                  if (blkIdxs25.some((x) => x < 0)) continue;
                  let mMin = Math.min(...blkIdxs25);
                  let mMax = Math.max(...blkIdxs25);
                  const mHalf = regOg25[mMin].endMinutes <= 585;
                  if (regOg25.slice(mMin, mMax + 1).some((s) => (s.endMinutes <= 585) !== mHalf)) continue;
                  while (mMin > 0 && (regOg25[mMin - 1].endMinutes <= 585) === mHalf && (grid[blkOg]?.[blkDay]?.[regOg25[mMin - 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkSubU) mMin--;
                  while (mMax + 1 < regOg25.length && (regOg25[mMax + 1].endMinutes <= 585) === mHalf && (grid[blkOg]?.[blkDay]?.[regOg25[mMax + 1].slotId]?.subjectCode || '').trim().toUpperCase() === blkSubU) mMax++;
                  const blkOgSlots = regOg25.slice(mMin, mMax + 1);
                  const blkOgLen = blkOgSlots.length;
                  if (blkOgLen < 1 || blkOgLen > 3) continue;
                  const blkOgCells = blkOgSlots.map((s) => grid[blkOg]?.[blkDay]?.[s.slotId]);
                  if (
                    blkOgCells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ' || c.subjectCode === 'PK') ||
                    (blkDay === 'SELASA' && blkOgSlots.some((s) => s.slotId === 'W1')) ||
                    (blkOg === 1 && blkDay !== 'JUMAAT' && blkOgSlots.some((s) => s.slotId === 'W5'))
                  ) {
                    continue;
                  }

                  const beforePjOg = getPjPkPenaltyForGrade(grid, blkOg);
                  const blkTs = Array.from(new Set(blkOgCells.flatMap((c) => getCellTeachersFast(c!))));
                  const blkLoadMap = new Map<string, number>();
                  blkOgCells.forEach((c) => getCellTeachersFast(c!).forEach((t) => blkLoadMap.set(t, (blkLoadMap.get(t) || 0) + 1)));
                  const d3Blk2Order = hasStreakOnD1 ? DAYS_OF_WEEK : DAYS_OF_WEEK.filter((d) => d !== blkDay);
                  for (const d3 of d3Blk2Order) {
                    if (improved || blk1Ops > 650) break;
                    if (blkOgLen === 1 && d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, blkDay, blkOgCells[0])) continue;
                    const reg3 = getRegSlotsCached(blkOg, d3);
                    const bOg1 = getDayLayoutBreakdown(blkOg, blkDay);
                    const bOg2 = d3 === blkDay ? null : getDayLayoutBreakdown(blkOg, d3);
                    const bOg = bOg2 ? [bOg1, bOg2] : [bOg1];
                    for (let j3 = 0; j3 + blkOgLen - 1 < reg3.length; j3++) {
                      const dstSlots = reg3.slice(j3, j3 + blkOgLen);
                      if (dstSlots.some((s, idx) => idx > 0 && (s.endMinutes <= 585) !== (dstSlots[0].endMinutes <= 585))) continue;
                      if (d3 === blkDay && (dstSlots[0].endMinutes <= 585) === (blkOgSlots[0].endMinutes <= 585)) continue;
                      if (d3 === 'SELASA' && dstSlots.some((s) => s.slotId === 'W1')) continue;
                      const dstCells = dstSlots.map((s) => grid[blkOg]?.[d3]?.[s.slotId] || null);
                      if (
                        dstCells.some(
                          (c) =>
                            c &&
                            (c.isLocked ||
                              c.subjectCode === 'PN' ||
                              c.subjectCode === 'PJ' ||
                              c.subjectCode === 'PK' ||
                              (d3 !== blkDay && isBreakingTwoPeriodPmPaiFast(blkOg, d3, c)))
                        )
                      ) {
                        continue;
                      }
                      if (blkOgLen >= 2) {
                        const prevDst = j3 > 0 && (reg3[j3 - 1].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) ? (grid[blkOg]?.[d3]?.[reg3[j3 - 1].slotId]?.subjectCode || '').trim().toUpperCase() : '';
                        const nextDst = j3 + blkOgLen < reg3.length && (reg3[j3 + blkOgLen].endMinutes <= 585) === (dstSlots[0].endMinutes <= 585) ? (grid[blkOg]?.[d3]?.[reg3[j3 + blkOgLen].slotId]?.subjectCode || '').trim().toUpperCase() : '';
                        if (prevDst && dstCells[0] && prevDst === (dstCells[0].subjectCode || '').trim().toUpperCase()) continue;
                        if (nextDst && dstCells[blkOgLen - 1] && nextDst === (dstCells[blkOgLen - 1]!.subjectCode || '').trim().toUpperCase()) continue;
                      }
                      const c3Ts = Array.from(new Set(dstCells.flatMap((c) => (c ? getCellTeachersFast(c) : []))));
                      if (curVal.clashCount === 0) {
                        blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk2Cells[idx]!; });
                        blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk1Cells[idx]!; });
                        const blkCl = dstSlots.some((s) => isTeacherConflictingAtSlot(blkTs, blkOg, d3, s));
                        const c3Cl = !blkCl && c3Ts.length > 0 && blkOgSlots.some((bs, idx) => dstCells[idx] && isTeacherConflictingAtSlot(getCellTeachersFast(dstCells[idx]!), blkOg, blkDay, bs));
                        blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk1Cells[idx]!; });
                        blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk2Cells[idx]!; });
                        if (blkCl || c3Cl) continue;
                      }
                      if (++blk1Ops > 650) break;

                      blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk2Cells[idx]!; });
                      blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk1Cells[idx]!; });
                      blkOgSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = dstCells[idx]; });
                      dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = blkOgCells[idx]!; });

                      const cleanOg =
                        isDayLayoutNonWorsening(
                          bOg,
                          d3 === blkDay ? [getDayLayoutBreakdown(blkOg, blkDay)] : [getDayLayoutBreakdown(blkOg, blkDay), getDayLayoutBreakdown(blkOg, d3)]
                        ) &&
                        getPjPkPenaltyForGrade(grid, blkOg) <= beforePjOg;
                      if (!cleanOg) {
                        blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk1Cells[idx]!; });
                        blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk2Cells[idx]!; });
                        blkOgSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = blkOgCells[idx]!; });
                        dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = dstCells[idx]; });
                        continue;
                      }
                      {
                        const coords = [
                          ...blk1Slots.map((s) => ({ grade, day: d1, slot: s })),
                          ...blk2Slots.map((s) => ({ grade, day: d2, slot: s })),
                          ...blkOgSlots.map((bs) => ({ grade: blkOg, day: blkDay, slot: bs })),
                          ...dstSlots.map((ds) => ({ grade: blkOg, day: d3, slot: ds })),
                        ];
                        const aLoc = sumLocalClashes(coords);
                        blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk1Cells[idx]!; });
                        blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk2Cells[idx]!; });
                        blkOgSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = blkOgCells[idx]!; });
                        dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = dstCells[idx]; });
                        const bLoc = curVal.clashCount === 0 ? 0 : sumLocalClashes(coords);
                        if (aLoc > bLoc) continue;
                        blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk2Cells[idx]!; });
                        blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk1Cells[idx]!; });
                        blkOgSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = dstCells[idx]; });
                        dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = blkOgCells[idx]!; });
                      }

                      const affected = Array.from(new Set([...c1Teachers, ...c2Teachers, ...blkTs, ...c3Ts]));
                      const touchDays = Array.from(new Set([d1, d2, blkDay, d3]));
                      const sp = (v: number) => (v >= 6 ? 200_000 + v * 1000 : v === 5 ? 45_000 : 0);
                      const c3LoadMap = new Map<string, number>();
                      dstCells.forEach((c) => { if (c) getCellTeachersFast(c).forEach((t) => c3LoadMap.set(t, (c3LoadMap.get(t) || 0) + 1)); });
                      const evalAll = (isAfter: boolean) =>
                        affected.reduce((acc, t) => {
                          const row = baseDaily[t];
                          const map: Record<DayOfWeek, number> = row
                            ? { ...row }
                            : { ISNIN: 0, SELASA: 0, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
                          if (isAfter) {
                            if (d1 !== d2) {
                              map[d1] = (map[d1] || 0) + (c2LoadMap.get(t) || 0) - (c1LoadMap.get(t) || 0);
                              map[d2] = (map[d2] || 0) + (c1LoadMap.get(t) || 0) - (c2LoadMap.get(t) || 0);
                            }
                            if (blkDay !== d3) {
                              map[blkDay] = (map[blkDay] || 0) + (c3LoadMap.get(t) || 0) - (blkLoadMap.get(t) || 0);
                              map[d3] = (map[d3] || 0) + (blkLoadMap.get(t) || 0) - (c3LoadMap.get(t) || 0);
                            }
                          }
                          let p = 0;
                          let ov7 = 0;
                          let sumSq = 0;
                          for (const d of DAYS_OF_WEEK) {
                            const v = map[d] || 0;
                            if (v > 8.0 + 1e-6) p += 50_000 + Math.round((v - 8.0) * 10000);
                            if (v > 7.0 + 1e-6) ov7++;
                            sumSq += v * v;
                          }
                          if (ov7 > 2) p += 65_000 + (ov7 - 2) * 20_000;
                          else if (ov7 > 1) p += 25;
                          const wt = baseWeeklyTotal[t] || 0;
                          if (wt >= 24) {
                            const def = getTeacherBalanceDeficit(wt, map);
                            if (def > 1e-6) p += Math.round(def * 8000);
                            p += Math.round(sumSq * 4);
                          }
                          let stP = 0;
                          for (const td of touchDays) {
                            const st = getTeacherHalfDayStreaks(t, td);
                            stP += sp(st.pre) + sp(st.post);
                          }
                          return acc + p + stP;
                        }, 0);

                      const afterAllScore = evalAll(true);
                      blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk1Cells[idx]!; });
                      blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk2Cells[idx]!; });
                      blkOgSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = blkOgCells[idx]!; });
                      dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = dstCells[idx]; });
                      if (afterAllScore < evalAll(false)) {
                        blk1Slots.forEach((s, idx) => { grid[grade][d1][s.slotId] = blk2Cells[idx]!; });
                        blk2Slots.forEach((s, idx) => { grid[grade][d2][s.slotId] = blk1Cells[idx]!; });
                        blkOgSlots.forEach((bs, idx) => { grid[blkOg][blkDay][bs.slotId] = dstCells[idx]; });
                        dstSlots.forEach((ds, idx) => { grid[blkOg][d3][ds.slotId] = blkOgCells[idx]!; });
                        fixedCount++;
                        improved = true;
                        break;
                      }
                    }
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
  };
  runPhase2StreakAndBalanceRepair();

  // Post-P2 pair consolidation + safety cleanup:
  // Run strictly guarded against creating new streak5 or worsening balance first;
  // only fall back to unguarded + quick Phase 2 cleanup if any fragmented pair remains.
  if (auditScheduleWorkload(grid, [], academicYear, normalizedPemCode).fragmentedSubjectViolations > 0) {
    postP2StrictTeacherGuard = true;
    try {
      consolidateTwoPeriodPairSubjects(650);
    } finally {
      postP2StrictTeacherGuard = false;
    }
    if (auditScheduleWorkload(grid, [], academicYear, normalizedPemCode).fragmentedSubjectViolations > 0) {
      consolidateTwoPeriodPairSubjects(450);
    }
  }
  const postP2Viols = getSameDaySubjectViolationsFast(grid, academicYear);
  let ranPostP2Layout = false;
  if (postP2Viols.some((v) => v.kind === 'CROSS_RECESS' || v.kind === 'NON_CONTIG')) {
    postP2StrictTeacherGuard = true;
    try {
      runPhase1CLayoutRepair(450, 12);
      ranPostP2Layout = true;
    } finally {
      postP2StrictTeacherGuard = false;
    }
  }
  if (
    getSameDaySubjectViolationsFast(grid, academicYear).some(
      (v) => v.kind === 'CROSS_RECESS' || v.kind === 'NON_CONTIG' || v.kind === 'DISTINCT_CAP' || v.kind === 'DAILY_CAP'
    )
  ) {
    postP2StrictTeacherGuard = true;
    try {
      runPhase1CLayoutRepair(550, 14);
      ranPostP2Layout = true;
    } finally {
      postP2StrictTeacherGuard = false;
    }
  }
  if (ranPostP2Layout && auditScheduleWorkload(grid, [], academicYear, normalizedPemCode).fragmentedSubjectViolations > 0) {
    postP2StrictTeacherGuard = true;
    try {
      consolidateTwoPeriodPairSubjects(400);
    } finally {
      postP2StrictTeacherGuard = false;
    }
    if (
      getSameDaySubjectViolationsFast(grid, academicYear).some(
        (v) => v.kind === 'CROSS_RECESS' || v.kind === 'NON_CONTIG' || v.kind === 'DISTINCT_CAP' || v.kind === 'DAILY_CAP'
      )
    ) {
      postP2StrictTeacherGuard = true;
      try {
        runPhase1CLayoutRepair(350, 10);
      } finally {
        postP2StrictTeacherGuard = false;
      }
    }
  }
  const postP2Val = validateTimetable(grid, academicYear, normalizedPemCode);
  const postP2Aud = auditScheduleWorkload(grid, [], academicYear, normalizedPemCode);
  if (
    postP2Val.consecutive5PlusCount > 0 ||
    postP2Aud.teachersOver8 > 0 ||
    postP2Aud.teachersExceedingOver7Limit > 0
  ) {
    runPhase2StreakAndBalanceRepair(650);
    if (auditScheduleWorkload(grid, [], academicYear, normalizedPemCode).fragmentedSubjectViolations > 0) {
      postP2StrictTeacherGuard = true;
      try {
        consolidateTwoPeriodPairSubjects(350);
      } finally {
        postP2StrictTeacherGuard = false;
      }
    }
  }
  // Only re-pair T1 Mon-Thu W5 or Fri PKAR if missing/empty/GPI or has a clash (never overwrite clash-free teachers)
  const w5SlotInfo: SlotTimeInfo = {
    slotId: 'W5',
    label: 'W5',
    startTime: '09:15',
    endTime: '09:45',
    startMinutes: 555,
    endMinutes: 585,
    isRecess: false,
  };
  const friPkarSlotInfo: SlotTimeInfo = {
    slotId: 'PKAR',
    label: 'PKAR (15m)',
    startTime: '09:30',
    endTime: '09:45',
    startMinutes: 570,
    endMinutes: 585,
    isRecess: false,
    isSpecialLocked: true,
  };
  const monThuW5Days: DayOfWeek[] = ['ISNIN', 'SELASA', 'RABU', 'KHAMIS'];
  const isT1AutoW5Cell = (c: TimetableCell | null | undefined): boolean =>
    Boolean(c && (c.isAutoPKAR || c.klinikSubjectCode || (c.subjectCode || '').includes('+PKAR')));
  const existingAutoW5Count = monThuW5Days.filter((d) => isT1AutoW5Cell(grid[1]?.[d]?.['W5'])).length;
  const hasExplicitRepairMatrix = Array.isArray(matrixData) && matrixData.length > 0;
  const expectedT1KlinikSlots = hasExplicitRepairMatrix
    ? Math.min(
        4,
        matrixData.reduce((acc, row) => {
          const sc = (row.subjectCode || '').trim().toUpperCase();
          if (!KLINIK_CODES.has(sc)) return acc;
          return acc + Math.max(0, Math.round(Number(row.periods?.[1] || 0)));
        }, 0)
      )
    : existingAutoW5Count;

  const needsW5Repair =
    (hasExplicitRepairMatrix && existingAutoW5Count !== expectedT1KlinikSlots) ||
    monThuW5Days.some((d) => {
      const w5c = grid[1]?.[d]?.['W5'];
      if (!w5c || !isT1AutoW5Cell(w5c)) return false;
      if (!w5c.teacherCode?.trim()) return true;
      return countLocalClashesAtSlot(1, d, w5SlotInfo) > 0;
    }) ||
    (() => {
      const friPkar = grid[1]?.['JUMAAT']?.['PKAR'];
      if (!friPkar || !friPkar.teacherCode?.trim() || isPaiOrGpiTeacher({ code: friPkar.teacherCode })) return true;
      return countLocalClashesAtSlot(1, 'JUMAAT', friPkarSlotInfo) > 0;
    })();
  if (needsW5Repair) {
    autoPairPKARInGrid(grid, academicYear, matrixData);
  }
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

export const MAX_ATTEMPTS = 10;
const AUTO_SCHEDULE_TIME_BUDGET_MS = 2400;
let autoVariationCounter = 0;

export function generateAutoSchedule(
  matrixData: SubjectAllocationRow[],
  classTeachers: Record<number, string> = {},
  academicYear: string = '2027',
  variationSeed?: number,
  guruPemulihanCode?: string | Record<string, string>,
  teacherPositions?: Record<string, string>
): { grid: ScheduleGrid; clashes: TimetableClash[]; unplaced: string[]; validation: TimetableValidationReport } {
  const effectiveSeed = variationSeed !== undefined ? variationSeed : autoVariationCounter++;
  const cleanMatrix: SubjectAllocationRow[] = JSON.parse(JSON.stringify(matrixData));
  const resolvedPositions: Record<string, string> | undefined =
    typeof guruPemulihanCode === 'object' && guruPemulihanCode !== null
      ? guruPemulihanCode
      : teacherPositions;
  const normalizedPemCode =
    typeof guruPemulihanCode === 'string' ? sanitizePemulihanCode(guruPemulihanCode) : undefined;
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
    if (attempt >= 2 && Date.now() - startTime >= AUTO_SCHEDULE_TIME_BUDGET_MS) {
      break;
    }
    const seed = effectiveSeed * 9973 + attempt * 613 + 17;
    const cand = runSingleScheduleAttempt(
      cleanMatrix,
      classTeachers,
      academicYear,
      seed,
      normalizedPemCode,
      resolvedPositions
    );
    const candVal = validateTimetable(cand.grid, academicYear, normalizedPemCode);
    const emptyCount = candVal.emptyRegularSlots.length;

    const zeroClashes = cand.clashes.length === 0;
    const zeroEmpty = cand.unplaced.length === 0 && emptyCount === 0 && cand.audit.middleGaps === 0;
    const unevenHeavyViolations = Object.values(cand.audit.teachers).filter(
      (tSum) => getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily) > 1e-6
    ).length;
    const totalBalDeficit = Object.values(cand.audit.teachers).reduce(
      (acc, tSum) => acc + getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily),
      0
    );
    const score =
      (zeroClashes && zeroEmpty ? 2_000_000_000 : 0) +
      (zeroClashes ? 500_000_000 : -cand.clashes.length * 500_000_000) +
      (zeroEmpty ? 500_000_000 : -(cand.unplaced.length + emptyCount + cand.audit.middleGaps) * 500_000_000) +
      (cand.audit.consecutive6PlusViolations === 0
        ? 100_000_000
        : -cand.audit.consecutive6PlusViolations * 50_000_000) -
      cand.audit.pmPaiCrossRecessCount * 60_000_000 -
      cand.audit.pmPaiBlockViolations * 45_000_000 -
      cand.audit.pmPaiFragmentedDays * 35_000_000 -
      cand.audit.crossRecessViolations * 40_000_000 -
      cand.audit.nonContiguousSameDayViolations * 35_000_000 -
      cand.audit.teachersOver8 * 30_000_000 -
      cand.audit.teachersExceedingOver7Limit * 28_000_000 -
      cand.audit.subjectDailyPeriodCapViolations * 25_000_000 -
      cand.audit.pjConsecutiveViolations * 25_000_000 -
      cand.audit.tahap2SubjectCapViolations * 22_000_000 -
      cand.audit.tahap1Over5Days * 22_000_000 -
      Math.round(totalBalDeficit * 22_000_000) -
      unevenHeavyViolations * 12_000_000 -
      cand.audit.pjSlotViolations * 20_000_000 -
      cand.audit.fragmentedSubjectViolations * 15_000_000 -
      cand.audit.pkNotSameDayAsPjViolations * 10_000_000 +
      (cand.audit.consecutive5OnlyViolations === 0
        ? 10_000_000
        : -cand.audit.consecutive5OnlyViolations * 8_000_000) +
      cand.audit.intactBlockBonus * 100 -
      cand.audit.spreadPenalty * 10;

    if (!best || score > best.score) best = { ...cand, emptyCount, score };
    if (
      zeroClashes &&
      zeroEmpty &&
      cand.audit.teachersOver8 === 0 &&
      cand.audit.teachersExceedingOver7Limit === 0 &&
      cand.audit.pmPaiBlockViolations === 0 &&
      cand.audit.pmPaiFragmentedDays === 0 &&
      cand.audit.fragmentedSubjectViolations === 0 &&
      cand.audit.crossRecessViolations === 0 &&
      cand.audit.nonContiguousSameDayViolations === 0 &&
      cand.audit.subjectDailyPeriodCapViolations === 0 &&
      cand.audit.tahap2SubjectCapViolations === 0 &&
      cand.audit.tahap1Over5Days === 0 &&
      cand.audit.consecutive5PlusViolations === 0 &&
      cand.audit.pjConsecutiveViolations === 0 &&
      cand.audit.pjSlotViolations === 0 &&
      cand.audit.pkNotSameDayAsPjViolations === 0 &&
      unevenHeavyViolations === 0
    ) {
      break;
    }
  }

  const tryFinalizeCandidate = (cand: NonNullable<typeof best>) => {
    let gridOut = cand.grid;
    let valOut = validateTimetable(gridOut, academicYear, normalizedPemCode);
    const aud0 = auditScheduleWorkload(gridOut, [], academicYear, normalizedPemCode);
    const sameDay0 = getSameDaySubjectViolationsFast(gridOut, academicYear).length > 0;
    const uneven0 = Object.values(aud0.teachers).filter(
      (tSum) => getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily) > 1e-6
    ).length;
    const fiveFrag0 = (() => {
      for (let g = 1; g <= 6; g++) {
        for (const sc of ['BI', 'PM/PAI']) {
          const dayCnt = new Map<DayOfWeek, number>();
          let total = 0;
          for (const d of DAYS_OF_WEEK) {
            for (const s of getGradeDaySlots(g, d, academicYear)) {
              if (
                s.isRecess ||
                s.isSpecialLocked ||
                s.slotId === 'PKAR' ||
                s.slotId === 'MEMBACA' ||
                s.slotId === 'TASMIK' ||
                (g === 1 && d !== 'JUMAAT' && s.slotId === 'W5')
              ) {
                continue;
              }
              const c = gridOut[g]?.[d]?.[s.slotId];
              if (!c) continue;
              const u = (c.subjectCode || '').trim().toUpperCase();
              const norm = u === 'PM' || u === 'PAI' || u === 'PM/PAI' ? 'PM/PAI' : u;
              if (norm === sc) {
                total++;
                dayCnt.set(d, (dayCnt.get(d) || 0) + 1);
              }
            }
          }
          if (total === 5 && dayCnt.size > 2) return true;
        }
      }
      return false;
    })();
    if (
      !valOut.isValid ||
      valOut.consecutive5OnlyCount > 0 ||
      valOut.crossRecessCount > 0 ||
      sameDay0 ||
      fiveFrag0 ||
      aud0.pmPaiFragmentedDays > 0 ||
      aud0.fragmentedSubjectViolations > 0 ||
      aud0.tahap1Over5Days > 0 ||
      aud0.tahap2SubjectCapViolations > 0 ||
      aud0.subjectDailyPeriodCapViolations > 0 ||
      aud0.teachersOver8 > 0 ||
      aud0.teachersExceedingOver7Limit > 0 ||
      aud0.pjSlotViolations > 0 ||
      aud0.pjConsecutiveViolations > 0 ||
      aud0.pkNotSameDayAsPjViolations > 0 ||
      uneven0 > 0
    ) {
      const repaired = repairScheduleViolations(gridOut, academicYear, normalizedPemCode, cleanMatrix);
      gridOut = repaired.grid;
      valOut = repaired.validation;
    }
    const compOut = auditMatrixCompliance(gridOut, cleanMatrix, academicYear);
    const finalAud = auditScheduleWorkload(gridOut, [], academicYear, normalizedPemCode);
    const finalBalDeficit = Object.values(finalAud.teachers).reduce(
      (acc, tSum) => acc + getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily),
      0
    );
    const finalUnevenCount = Object.values(finalAud.teachers).filter(
      (tSum) => getTeacherBalanceDeficit(tSum.weeklyTotal, tSum.daily) > 1e-6
    ).length;
    const isHardClean =
      compOut.excessCount === 0 &&
      valOut.isValid &&
      valOut.clashes.length === 0 &&
      valOut.emptyRegularSlots.length === 0 &&
      valOut.consecutive5PlusCount === 0 &&
      valOut.crossRecessCount === 0 &&
      finalAud.teachersOver8 === 0 &&
      finalAud.teachersExceedingOver7Limit === 0 &&
      finalAud.pmPaiCrossRecessCount === 0 &&
      finalAud.pmPaiBlockViolations === 0 &&
      finalAud.fragmentedSubjectViolations === 0 &&
      finalAud.tahap1Over5Days === 0 &&
      finalAud.tahap2SubjectCapViolations === 0 &&
      finalAud.subjectDailyPeriodCapViolations === 0 &&
      finalAud.pjSlotViolations === 0 &&
      finalAud.pjConsecutiveViolations === 0 &&
      finalAud.pkNotSameDayAsPjViolations === 0 &&
      finalUnevenCount === 0;
    const rankScore =
      (isHardClean ? 1_000_000_000 : 0) -
      compOut.excessCount * 200_000_000 -
      valOut.clashes.length * 100_000_000 -
      (cand.unplaced.length + valOut.emptyRegularSlots.length + finalAud.middleGaps) * 50_000_000 -
      valOut.consecutive6PlusCount * 10_000_000 -
      valOut.consecutive5PlusCount * 2_000_000 -
      valOut.crossRecessCount * 5_000_000 -
      finalAud.teachersOver8 * 3_000_000 -
      finalAud.teachersExceedingOver7Limit * 2_000_000 -
      finalAud.tahap1Over5Days * 2_000_000 -
      finalAud.tahap2SubjectCapViolations * 2_000_000 -
      finalAud.subjectDailyPeriodCapViolations * 2_000_000 -
      finalAud.pkNotSameDayAsPjViolations * 3_000_000 -
      finalAud.pjSlotViolations * 3_000_000 -
      finalAud.pjConsecutiveViolations * 3_000_000 -
      finalAud.pmPaiBlockViolations * 1_500_000 -
      Math.round(finalBalDeficit * 4_500_000) -
      finalUnevenCount * 2_500_000 -
      finalAud.fragmentedSubjectViolations * 3_000_000;
    return {
      grid: gridOut,
      clashes: valOut.clashes,
      unplaced: cand.unplaced,
      validation: valOut,
      isHardClean,
      rankScore,
    };
  };

  let resolved = tryFinalizeCandidate(best!);
  if (!resolved.isHardClean) {
    for (let extra = 0; extra < 4 && !resolved.isHardClean; extra++) {
      if (Date.now() - startTime >= 8500) break;
      const seed = effectiveSeed * 9973 + (MAX_ATTEMPTS + extra) * 613 + 31;
      const cand = runSingleScheduleAttempt(
        cleanMatrix,
        classTeachers,
        academicYear,
        seed,
        normalizedPemCode,
        resolvedPositions
      );
      const candVal = validateTimetable(cand.grid, academicYear, normalizedPemCode);
      const nextResolved = tryFinalizeCandidate({
        ...cand,
        emptyCount: candVal.emptyRegularSlots.length,
        score: 0,
      });
      if (nextResolved.rankScore > resolved.rankScore) {
        resolved = nextResolved;
      }
    }
  }

  return {
    grid: resolved.grid,
    clashes: resolved.clashes,
    unplaced: resolved.unplaced,
    validation: resolved.validation,
  };
}

export function reconcileGridTeachersWithMatrix(
  inputGrid: ScheduleGrid,
  matrixData: SubjectAllocationRow[],
  academicYear: string = '2027',
  onlyFixInvalidOrGpi: boolean = false
): ScheduleGrid {
  const grid: ScheduleGrid = JSON.parse(JSON.stringify(inputGrid));
  const pmRow = matrixData.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PM');
  const paiRow = matrixData.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PAI');
  const rowByCode = new Map<string, SubjectAllocationRow>();
  matrixData.forEach((r) => {
    const code = (r.subjectCode || '').trim().toUpperCase();
    if (code) rowByCode.set(code, r);
  });

  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    DAYS_OF_WEEK.forEach((day) => {
      const daySlots = grid[grade]?.[day];
      if (!daySlots) return;
      Object.entries(daySlots).forEach(([slotId, cell]) => {
        if (!cell || slotId === 'REHAT' || slotId === 'MEMBACA' || slotId === 'TASMIK' || slotId === 'PKAR') return;
        const sc = (cell.subjectCode || '').trim().toUpperCase();
        if (!sc || sc === 'PN') return;

        if (cell.pemulihanTeacherCode && isPaiOrGpiTeacher({ code: cell.pemulihanTeacherCode })) {
          cell.pemulihanTeacherCode = '';
          cell.pemulihanManualOverride = false;
          cell.isPemulihan = false;
        }

        const isKlinikSubject =
          KLINIK_CODES.has(sc) ||
          sc.includes('+PKAR') ||
          (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0);
        const isPaiTeaching =
          sc === 'PM' || sc === 'PAI' || sc === 'PM/PAI' || sc === 'TASMIK' || sc === 'TAS' || sc === 'MEMBACA' || sc === 'KEROHANIAN';
        const hasAnyGpi = (raw?: string) =>
          Boolean(
            raw &&
              raw
                .split(/[\/,&+]/)
                .map((p) => p.trim())
                .some((p) => Boolean(p) && isPaiOrGpiTeacher({ code: p }))
          );
        const stripGpiParts = (raw?: string) =>
          (raw || '')
            .split(/[\/,&+]/)
            .map((p) => p.trim())
            .filter((p) => Boolean(p) && !isPaiOrGpiTeacher({ code: p }))
            .join('/');

        if (!isPaiTeaching && !isKlinikSubject && cell.secondaryTeacherCode && hasAnyGpi(cell.secondaryTeacherCode)) {
          cell.secondaryTeacherCode = stripGpiParts(cell.secondaryTeacherCode) || undefined;
        }

        if (grade === 1 && day !== 'JUMAAT' && slotId === 'W5' && sc.includes('+PKAR')) {
          const baseKli = sc.replace(/\+PKAR$/, '');
          const kRow = rowByCode.get(baseKli);
          const expectedTeacher = (kRow?.teachers?.[grade] || '').trim().toUpperCase();
          if (expectedTeacher && (!onlyFixInvalidOrGpi || !cell.teacherCode?.trim())) {
            cell.teacherCode = expectedTeacher;
            cell.teacherName = expectedTeacher;
            cell.secondaryTeacherCode = undefined;
          }
          return;
        }

        if (sc === 'PM/PAI') {
          if (onlyFixInvalidOrGpi) {
            const existingCombined = Array.from(
              new Set([
                ...(cell.teacherCode || '').split(/[\/,&+]/).map((x) => x.trim().toUpperCase()).filter(Boolean),
                ...(cell.secondaryTeacherCode || '').split(/[\/,&+]/).map((x) => x.trim().toUpperCase()).filter(Boolean),
              ])
            );
            if (existingCombined.length > 0) {
              cell.teacherCode = existingCombined.join('/');
              cell.teacherName = existingCombined.join('/');
              cell.secondaryTeacherCode = existingCombined.slice(1).join('/') || undefined;
              cell.isCoTeaching = false;
            }
            return;
          }
          const pmT = (pmRow?.teachers?.[grade] || '').trim();
          const paiT = (paiRow?.teachers?.[grade] || '').trim();
          const combined = Array.from(
            new Set(
              [pmT, paiT]
                .flatMap((x) => x.split(/[\/,&+]/))
                .map((x) => x.trim().toUpperCase())
                .filter(Boolean)
            )
          );
          if (combined.length > 0) {
            cell.teacherCode = combined.join('/');
            cell.teacherName = combined.join('/');
            cell.secondaryTeacherCode = combined.slice(1).join('/') || undefined;
            cell.isCoTeaching = false;
          }
          return;
        }

        // Reconcile Tahun 2-3 paired Klinik cells (e.g. KLIBM+KLIBI with klinikHalfEntries)
        if (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0) {
          let changed = false;
          const nextTeachers: string[] = [];
          cell.klinikHalfEntries.forEach((entry) => {
            const eCode = (entry.code || '').trim().toUpperCase();
            const kRow = rowByCode.get(eCode);
            const expectedT = (kRow?.teachers?.[grade] || '').trim().toUpperCase();
            if (expectedT && (!onlyFixInvalidOrGpi || !entry.teacherCode?.trim())) {
              if (entry.teacherCode !== expectedT) {
                entry.teacherCode = expectedT;
                changed = true;
              }
            }
            if (entry.teacherCode?.trim()) {
              nextTeachers.push(entry.teacherCode.trim().toUpperCase());
            }
          });
          if (changed || cell.secondaryTeacherCode) {
            const combined = Array.from(new Set(nextTeachers)).join('/');
            cell.teacherCode = combined;
            cell.teacherName = combined;
            delete cell.secondaryTeacherCode;
            delete cell.secondaryTeacherId;
            cell.isCoTeaching = false;
          }
          return;
        }

        const matched = rowByCode.get(sc);
        const rawT1 = (matched?.teachers?.[grade] || '').trim();
        const t1 = matched ? (isKlinikSubject ? rawT1 : stripGpiParts(rawT1)) : '';
        const t2 = matched && sc === 'AM' ? stripGpiParts((matched.secondaryTeachers?.[grade] || '').trim()) : '';

        const curHasGpi = !isPaiTeaching && !isKlinikSubject && (hasAnyGpi(cell.teacherCode) || hasAnyGpi(cell.secondaryTeacherCode));
        const curEmpty = !cell.teacherCode?.trim();

        if (t1 && (!onlyFixInvalidOrGpi || curHasGpi || curEmpty)) {
          cell.teacherCode = t2 && t2 !== t1 ? `${t1}/${t2}` : t1;
          cell.teacherName = cell.teacherCode;
          if (t2 && t2 !== t1) {
            cell.secondaryTeacherCode = t2;
            cell.isCoTeaching = true;
          } else {
            delete cell.secondaryTeacherCode;
            delete cell.secondaryTeacherId;
            cell.isCoTeaching = false;
          }
        } else if (curHasGpi) {
          const cleaned = stripGpiParts(cell.teacherCode);
          cell.teacherCode = cleaned;
          cell.teacherName = cleaned;
          delete cell.secondaryTeacherCode;
          delete cell.secondaryTeacherId;
          cell.isCoTeaching = false;
        } else if (matched && !t2 && (cell.secondaryTeacherCode || cell.isCoTeaching)) {
          delete cell.secondaryTeacherCode;
          delete cell.secondaryTeacherId;
          cell.isCoTeaching = false;
        }
      });
    });
  });

  autoPairPKARInGrid(grid, academicYear, matrixData, !onlyFixInvalidOrGpi);
  return grid;
}

export function smartAutoRepairSchedule(params: {
  schedule: ScheduleGrid;
  matrixData?: SubjectAllocationRow[];
  classTeachers?: Record<number, string>;
  academicYear?: string;
  guruPemulihanCode?: string;
  teacherPositions?: Record<string, string>;
}): {
  grid: ScheduleGrid;
  fixedCount: number;
  remainingViolations: string[];
  validation: TimetableValidationReport;
  usedMatrixSync?: boolean;
  usedRegeneration?: boolean;
} {
  const { schedule, matrixData = [], classTeachers = {}, academicYear = '2027', guruPemulihanCode, teacherPositions } = params;
  const safePemCode = sanitizePemulihanCode(guruPemulihanCode);

  const sanitizedInput = hydrateSchedulePemulihanLinks(JSON.parse(JSON.stringify(schedule)), safePemCode);
  const initialClean =
    matrixData.length > 0 && hasAnyTeacherAssigned(matrixData)
      ? hydrateSchedulePemulihanLinks(
          reconcileGridTeachersWithMatrix(sanitizedInput, matrixData, academicYear, true),
          safePemCode
        )
      : sanitizedInput;
  const initialVal = validateTimetable(initialClean, academicYear, safePemCode);
  const directRep = repairScheduleViolations(initialClean, academicYear, safePemCode, matrixData);
  directRep.grid = hydrateSchedulePemulihanLinks(directRep.grid, safePemCode);
  directRep.validation = validateTimetable(directRep.grid, academicYear, safePemCode);

  const scoreReport = (g: ScheduleGrid, v: TimetableValidationReport) => {
    const aud = auditScheduleWorkload(g, [], academicYear, safePemCode);
    const comp = matrixData.length > 0 ? auditMatrixCompliance(g, matrixData, academicYear) : null;
    const matrixPenalty = comp
      ? comp.excessCount * 50_000_000 + comp.missingCount * 5_000_000
      : 0;
    return (
      matrixPenalty +
      v.clashCount * 1_000_000 +
      v.emptyRegularSlots.length * 1_000_000 +
      v.consecutive6PlusCount * 100_000 +
      v.crossRecessCount * 10_000 +
      aud.teachersOver8 * 15_000 +
      aud.subjectDailyPeriodCapViolations * 8_000 +
      aud.pmPaiBlockViolations * 8_000 +
      aud.pmPaiFragmentedDays * 5_000 +
      v.consecutive5OnlyCount * 200
    );
  };

  let bestGrid = directRep.grid;
  let bestVal = directRep.validation;
  let bestRemaining = directRep.remainingViolations;
  let bestScore = scoreReport(bestGrid, bestVal);
  let usedMatrixSync = false;
  let usedRegeneration = false;

  const hasHardIssues = (g: ScheduleGrid, v: TimetableValidationReport) =>
    v.clashCount > 0 ||
    v.emptyRegularSlots.length > 0 ||
    v.consecutive6PlusCount > 0 ||
    v.crossRecessCount > 0 ||
    (matrixData.length > 0 && !auditMatrixCompliance(g, matrixData, academicYear).isCompliant);

  if (hasHardIssues(bestGrid, bestVal) && matrixData.length > 0 && hasAnyTeacherAssigned(matrixData)) {
    // Stage A: Reconcile mismatched/corrupted cell teachers with matrixData + swap-repair (only when hard issues exist)
    const syncedGrid = hydrateSchedulePemulihanLinks(
      reconcileGridTeachersWithMatrix(initialClean, matrixData, academicYear, false),
      safePemCode
    );
    const syncedRep = repairScheduleViolations(syncedGrid, academicYear, safePemCode, matrixData);
    syncedRep.grid = hydrateSchedulePemulihanLinks(syncedRep.grid, safePemCode);
    syncedRep.validation = validateTimetable(syncedRep.grid, academicYear, safePemCode);
    const syncedScore = scoreReport(syncedRep.grid, syncedRep.validation);
    if (syncedScore < bestScore) {
      bestGrid = syncedRep.grid;
      bestVal = syncedRep.validation;
      bestRemaining = syncedRep.remainingViolations;
      bestScore = syncedScore;
      usedMatrixSync = true;
    }

    // Stage B: Only if hard clashes/empty/6+ streaks/cross-recess STILL remain, run clean generation preserving MEMBACA & TASMIK
    if (hasHardIssues(bestGrid, bestVal)) {
      for (const trySeed of [1, 0, 2]) {
        const gen = generateAutoSchedule(matrixData, classTeachers, academicYear, trySeed, safePemCode, teacherPositions);
        const genGrid: ScheduleGrid = JSON.parse(JSON.stringify(gen.grid));

        // Preserve user-customized MEMBACA (except T1 Jumaat) and TASMIK slots
        [1, 2, 3, 4, 5, 6].forEach((grade) => {
          DAYS_OF_WEEK.forEach((day) => {
            if (grade === 1 && day === 'JUMAAT') {
              if (genGrid[1]?.['JUMAAT']?.['MEMBACA']) {
                delete genGrid[1]['JUMAAT']['MEMBACA'];
              }
            } else {
              const prevMemb = schedule[grade]?.[day]?.['MEMBACA'];
              if (
                prevMemb &&
                (prevMemb.teacherCode?.trim() ||
                  (prevMemb.subjectCode !== 'MEMBACA' && prevMemb.subjectCode !== 'KEROHANIAN'))
              ) {
                if (!genGrid[grade]) genGrid[grade] = {} as any;
                if (!genGrid[grade][day]) genGrid[grade][day] = {};
                genGrid[grade][day]['MEMBACA'] = {
                  ...JSON.parse(JSON.stringify(prevMemb)),
                  periodLength: 0,
                };
              }
            }
            const prevDay = schedule[grade]?.[day];
            if (prevDay) {
              Object.entries(prevDay).forEach(([slotId, prevCell]) => {
                if (!prevCell) return;
                if ((prevCell.subjectCode || '').toUpperCase() === 'TASMIK' && prevCell.teacherCode?.trim()) {
                  if (!genGrid[grade]) genGrid[grade] = {} as any;
                  if (!genGrid[grade][day]) genGrid[grade][day] = {};
                  const clonedTasmik: TimetableCell = JSON.parse(JSON.stringify(prevCell));
                  const dayDefaultTasmik = day === 'RABU' || day === 'KHAMIS' ? '14:15-15:15' : '14:30-15:30';
                  if (!clonedTasmik.customTime) clonedTasmik.customTime = dayDefaultTasmik;
                  if (
                    (clonedTasmik.customTime === '14:30-15:30' ||
                      clonedTasmik.customTime === '14:15-15:15' ||
                      clonedTasmik.customTime === '14:00-15:00') &&
                    (!clonedTasmik.periodLength || clonedTasmik.periodLength < 2)
                  ) {
                    clonedTasmik.periodLength = 2;
                  }
                  if (slotId === 'TASMIK') {
                    genGrid[grade][day]['TASMIK'] = clonedTasmik;
                  } else if (!genGrid[grade][day]['TASMIK']?.teacherCode?.trim()) {
                    genGrid[grade][day]['TASMIK'] = clonedTasmik;
                  }
                }
              });
            }
          });
        });

        let hydratedGen = hydrateSchedulePemulihanLinks(genGrid, safePemCode);
        let genVal = validateTimetable(hydratedGen, academicYear, safePemCode);
        if (hasHardIssues(hydratedGen, genVal)) {
          const genRep = repairScheduleViolations(hydratedGen, academicYear, safePemCode, matrixData);
          hydratedGen = hydrateSchedulePemulihanLinks(genRep.grid, safePemCode);
          genVal = validateTimetable(hydratedGen, academicYear, safePemCode);
        }
        const genScore = scoreReport(hydratedGen, genVal);
        if (genScore < bestScore) {
          bestGrid = hydratedGen;
          bestVal = genVal;
          bestScore = genScore;
          bestRemaining = [
            ...genVal.clashes.map((c) => c.message),
            ...genVal.emptyRegularSlots.map((e) => `Slot Kosong: ${e.label}`),
            ...genVal.consecutive5PlusViolations,
          ];
          usedRegeneration = true;
        }
        if (!hasHardIssues(bestGrid, bestVal) && bestVal.consecutive5OnlyCount === 0) break;
      }
    }
  }

  const fixedCount = Math.max(
    directRep.fixedCount,
    initialVal.clashCount -
      bestVal.clashCount +
      (initialVal.consecutive6PlusCount - bestVal.consecutive6PlusCount) +
      (initialVal.crossRecessCount - bestVal.crossRecessCount)
  );

  return {
    grid: bestGrid,
    fixedCount: Math.max(0, fixedCount),
    remainingViolations: bestRemaining,
    validation: bestVal,
    usedMatrixSync,
    usedRegeneration,
  };
}

/**
 * Localized micro-repair after 1–2 manual cell edits.
 * Temporarily locks `editedCoords` so the user's intended placement stays put while
 * colliding/violating neighbors adjust minimally (never wiping/regenerating the schedule).
 */
export function repairAfterManualEdit(
  inputGrid: ScheduleGrid,
  editedCoords: Array<{ grade: number; day: DayOfWeek; slotId: string }>,
  academicYear: string = '2027',
  guruPemulihanCode?: string,
  matrixData?: SubjectAllocationRow[]
): { grid: ScheduleGrid; fixedCount: number; validation: TimetableValidationReport } {
  const safePemCode = sanitizePemulihanCode(guruPemulihanCode);
  const workGrid: ScheduleGrid = JSON.parse(JSON.stringify(inputGrid));
  const savedLocks: Array<{ grade: number; day: DayOfWeek; slotId: string; prevLocked?: boolean }> = [];

  editedCoords.forEach(({ grade, day, slotId }) => {
    const cell = workGrid[grade]?.[day]?.[slotId];
    if (cell) {
      savedLocks.push({ grade, day, slotId, prevLocked: cell.isLocked });
      cell.isLocked = true;
    }
  });

  const rep = repairScheduleViolations(workGrid, academicYear, safePemCode, matrixData);

  savedLocks.forEach(({ grade, day, slotId, prevLocked }) => {
    const cell = rep.grid[grade]?.[day]?.[slotId];
    if (cell) {
      if (prevLocked === undefined) {
        delete cell.isLocked;
      } else {
        cell.isLocked = prevLocked;
      }
    }
  });

  rep.grid = hydrateSchedulePemulihanLinks(rep.grid, safePemCode);
  const validation = validateTimetable(rep.grid, academicYear, safePemCode);
  return { grid: rep.grid, fixedCount: rep.fixedCount, validation };
}

export interface MatrixComplianceMismatch {
  grade: number;
  subjectCode: string;
  subjectName: string;
  expected: number;
  actual: number;
  diff: number;
  kind: 'EXCESS' | 'MISSING';
}

export interface MatrixComplianceReport {
  isCompliant: boolean;
  mismatches: MatrixComplianceMismatch[];
  excessCount: number;
  missingCount: number;
  summaryMessages: string[];
}

export function auditMatrixCompliance(
  grid: ScheduleGrid,
  matrixData: SubjectAllocationRow[],
  academicYear: string = '2027'
): MatrixComplianceReport {
  if (!Array.isArray(matrixData) || matrixData.length === 0) {
    return { isCompliant: true, mismatches: [], excessCount: 0, missingCount: 0, summaryMessages: [] };
  }

  const pmRow = matrixData.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PM');
  const paiRow = matrixData.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PAI');
  const pmPaiRow = matrixData.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PM/PAI');
  const pnRow = matrixData.find((r) => (r.subjectCode || '').trim().toUpperCase() === 'PN');

  const mismatches: MatrixComplianceMismatch[] = [];
  const NON_TIMETABLE_CODES = new Set(['MEMBACA', 'KEROHANIAN', 'TASMIK', 'TAS', 'PKAR']);

  for (let grade = 1; grade <= 6; grade++) {
    const expectedMap = new Map<string, { name: string; count: number }>();

    if (pnRow) {
      expectedMap.set('PN', {
        name: pnRow.subjectName || 'Perhimpunan',
        count: Math.max(0, Number(pnRow.periods?.[grade] || 0)),
      });
    }

    const pmP = Number(pmRow?.periods?.[grade] || 0);
    const paiP = Number(paiRow?.periods?.[grade] || 0);
    const pmPaiP = Number(pmPaiRow?.periods?.[grade] || 0);
    if ((pmP > 0 && paiP > 0) || pmPaiP > 0) {
      expectedMap.set('PM/PAI', {
        name: 'Pendidikan Moral / Pendidikan Islam',
        count: Math.max(pmP, paiP, pmPaiP),
      });
    } else if (pmP > 0) {
      expectedMap.set('PM', { name: pmRow?.subjectName || 'Pendidikan Moral', count: pmP });
    } else if (paiP > 0) {
      expectedMap.set('PAI', { name: paiRow?.subjectName || 'Pendidikan Islam', count: paiP });
    }

    matrixData.forEach((row) => {
      const sc = (row.subjectCode || '').trim().toUpperCase();
      if (!sc || sc === 'PN' || sc === 'PM' || sc === 'PAI' || sc === 'PM/PAI' || sc.startsWith('PKAR') || NON_TIMETABLE_CODES.has(sc)) {
        return;
      }
      const p = Number(row.periods?.[grade] || 0);
      if (p > 0) {
        const prev = expectedMap.get(sc);
        expectedMap.set(sc, {
          name: row.subjectName || sc,
          count: (prev?.count || 0) + p,
        });
      }
    });

    const actualMap = new Map<string, number>();
    const addActual = (code: string, amount: number) => {
      const c = code.trim().toUpperCase();
      if (!c) return;
      actualMap.set(c, Math.round(((actualMap.get(c) || 0) + amount) * 100) / 100);
    };

    for (const day of DAYS_OF_WEEK) {
      for (const s of getGradeDaySlots(grade, day, academicYear)) {
        if (s.isRecess || s.slotId === 'PKAR' || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK') {
          continue;
        }
        const cell = grid[grade]?.[day]?.[s.slotId];
        if (!cell || !cell.subjectCode) continue;

        if (grade === 1 && day !== 'JUMAAT' && s.slotId === 'W5') {
          const isAutoW5 = Boolean(cell.isAutoPKAR || cell.klinikSubjectCode || (cell.subjectCode || '').includes('+PKAR'));
          if (isAutoW5) {
            const kCode = (cell.klinikSubjectCode || cell.subjectCode.replace(/\+PKAR$/, '')).trim().toUpperCase();
            if (KLINIK_CODES.has(kCode)) {
              addActual(kCode, cell.periodLength ?? 1);
            }
          } else {
            const regSc = cell.subjectCode.trim().toUpperCase();
            if (regSc && !NON_TIMETABLE_CODES.has(regSc)) {
              addActual(regSc, 1);
            }
          }
          continue;
        }

        if (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0) {
          cell.klinikHalfEntries.forEach((entry) => {
            if (entry.code) addActual(entry.code, Number(entry.len || 0.5));
          });
          continue;
        }

        if (cell.isPemulihan && cell.pemulihanSubjectCode) {
          const pemCode = cell.pemulihanSubjectCode.trim().toUpperCase();
          if (pemCode.startsWith('KLI')) {
            addActual(pemCode, cell.pemulihanPeriodLength ?? 0.5);
          }
        }

        const sc = cell.subjectCode.trim().toUpperCase();
        if (!sc || sc.startsWith('PKAR') || NON_TIMETABLE_CODES.has(sc)) continue;
        if (sc.startsWith('KLI')) {
          addActual(sc, cell.periodLength ?? 1);
        } else {
          addActual(sc, 1);
        }
      }
    }

    const allCodes = new Set<string>([...expectedMap.keys(), ...actualMap.keys()]);
    allCodes.forEach((sc) => {
      if (sc === 'PN' && !pnRow) return;
      const expEntry = expectedMap.get(sc);
      const expected = expEntry?.count || 0;
      const actual = actualMap.get(sc) || 0;
      const diff = Math.round((actual - expected) * 100) / 100;
      if (Math.abs(diff) > 1e-6) {
        mismatches.push({
          grade,
          subjectCode: sc,
          subjectName: expEntry?.name || getSubjectFullName(sc, sc),
          expected,
          actual,
          diff,
          kind: diff > 0 ? 'EXCESS' : 'MISSING',
        });
      }
    });
  }

  let excessCount = 0;
  let missingCount = 0;
  const summaryMessages = mismatches.map((m) => {
    if (m.kind === 'EXCESS') {
      excessCount += m.diff;
      return `Tahun ${m.grade} · Subjek [${m.subjectCode}] terlebih (+${m.diff}w): Agihan=${m.expected}w, Jadual=${m.actual}w`;
    }
    missingCount += Math.abs(m.diff);
    return `Tahun ${m.grade} · Subjek [${m.subjectCode}] kurang (${m.diff}w): Agihan=${m.expected}w, Jadual=${m.actual}w`;
  });

  return {
    isCompliant: mismatches.length === 0,
    mismatches,
    excessCount: Math.round(excessCount * 100) / 100,
    missingCount: Math.round(missingCount * 100) / 100,
    summaryMessages,
  };
}

export interface ScheduleHealthDiagnostic {
  validation: TimetableValidationReport;
  audit: ScheduleAuditReport;
  compliance: MatrixComplianceReport;
  matrixConflicts: string[];
  clashDetails: string[];
  crossRecessDetails: string[];
  streak6Details: string[];
  emptySlotDetails: string[];
}

/**
 * Systematic root-cause diagnostics across both the current ScheduleGrid and Agihan Mengajar matrixData.
 */
export function diagnoseScheduleHealth(
  grid: ScheduleGrid,
  matrixData: SubjectAllocationRow[] = [],
  academicYear: string = '2027',
  guruPemulihanCode?: string
): ScheduleHealthDiagnostic {
  const safePem = sanitizePemulihanCode(guruPemulihanCode);
  const validation = validateTimetable(grid, academicYear, safePem);
  const audit = auditScheduleWorkload(grid, [], academicYear, safePem);
  const compliance = auditMatrixCompliance(grid, matrixData, academicYear);

  const matrixConflicts: string[] = [];
  if (!compliance.isCompliant) {
    compliance.summaryMessages.forEach((msg) => matrixConflicts.push(msg));
  }
  if (matrixData.length > 0 && hasAnyTeacherAssigned(matrixData)) {
    const teacherWeekly = new Map<string, number>();
    const t23KlinikPerGradeTeacher = new Map<string, number>();

    matrixData.forEach((row) => {
      const sc = (row.subjectCode || '').trim().toUpperCase();
      if (!sc || sc === 'PN' || sc === 'TASMIK' || sc === 'MEMBACA' || sc === 'KEROHANIAN') return;
      for (let g = 1; g <= 6; g++) {
        const p = Number(row.periods?.[g] || 0);
        if (p <= 0) continue;
        const primary = (row.teachers?.[g] || '').trim();
        const secondary = sc === 'AM' ? (row.secondaryTeachers?.[g] || '').trim() : '';
        const teachers = Array.from(
          new Set(
            [primary, secondary]
              .flatMap((x) => x.split(/[\/,&+]/))
              .map((x) => x.trim().toUpperCase())
              .filter(Boolean)
          )
        );
        teachers.forEach((t) => {
          teacherWeekly.set(t, (teacherWeekly.get(t) || 0) + p);
          if ((g === 2 || g === 3) && KLINIK_CODES.has(sc)) {
            const key = `${t}__${g}`;
            t23KlinikPerGradeTeacher.set(key, (t23KlinikPerGradeTeacher.get(key) || 0) + p);
          }
        });
      }
    });

    const t23KlinikSlots = new Map<string, number>();
    t23KlinikPerGradeTeacher.forEach((sumP, key) => {
      const t = key.split('__')[0];
      const slotsInGrade = Math.max(1, Math.ceil(sumP - 1e-6));
      t23KlinikSlots.set(t, (t23KlinikSlots.get(t) || 0) + slotsInGrade);
    });

    t23KlinikSlots.forEach((count, t) => {
      if (count > 3) {
        matrixConflicts.push(
          `Agihan Klinik T.2+T.3 Guru [${t}] = ${count} sesi, melebihi 3 slot anchor Klinik dibenarkan (Isnin W11, Selasa W11, Jumaat W8) — punca bertindih!`
        );
      }
    });

    teacherWeekly.forEach((w, t) => {
      if (w > 40) {
        matrixConflicts.push(
          `Agihan Mingguan Guru [${t}] = ${w.toFixed(1)}w melebihi had maksimum 40w/minggu (8w × 5 hari).`
        );
      }
    });
  }

  const clashDetails = validation.clashes.map((c) => {
    const cellA = grid[c.gradeA]?.[c.day]?.[c.slotA];
    const cellB = grid[c.gradeB]?.[c.day]?.[c.slotB];
    const sA = cellA?.subjectCode || '-';
    const sB = cellB?.subjectCode || '-';
    const timeStr = c.timeA === c.timeB ? c.timeA : `${c.timeA} / ${c.timeB}`;
    return `Guru [${c.teacherCode}] · ${c.day} · T.${c.gradeA} ${c.slotA} (${sA}) ↔ T.${c.gradeB} ${c.slotB} (${sB}) [${timeStr}]`;
  });

  const sameDayIssues = getSameDaySubjectViolationsFast(grid, academicYear);
  const crossRecessDetails = sameDayIssues
    .filter((i) => i.kind === 'CROSS_RECESS')
    .map(
      (i) =>
        `Tahun ${i.grade} · ${i.day} · Subjek [${i.subjectCode}] terpecah Sebelum & Selepas Rehat (${i.preSlots.map((s) => s.slotId).join(',')} / ${i.postSlots.map((s) => s.slotId).join(',')})`
    );

  const streak6Details = validation.consecutive5PlusViolations.filter(
    (msg) => msg.includes('Melebihi 5') || msg.includes('Melebihi had maks 5')
  );

  const emptySlotDetails = validation.emptyRegularSlots.map((e) => e.label);

  return {
    validation,
    audit,
    compliance,
    matrixConflicts,
    clashDetails,
    crossRecessDetails,
    streak6Details,
    emptySlotDetails,
  };
}
