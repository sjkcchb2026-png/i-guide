/**
 * iSEPADU AI — Auto-Scheduling Engine for 2027 Dual-Track Timetable
 * Implements strict KPM pedagogical constraints, minute-level collision detection,
 * absolute hard cap of <= 8.0 periods/day per teacher, max 2 days > 7.0 periods/week,
 * PJ Period 1 priority & 1-day gap (Tahun 2-6), and 80-attempt stochastic balancing solver.
 */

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
  MAX_TEACHER_DAILY_PERIODS,
  getTeacherPersonalDailyCap,
  getTeacherMinDailyTarget,
  isPJConsecutiveDayViolated,
  getMaxSubjectsPerDay,
  getMaxDailyPeriodsForSubject,
  isMajorLanguageSubject,
  normalizeDistinctSubjectGroup,
  countDistinctSubjectsOnDay,
  decomposeSubjectCompactly,
  decomposeSubjectBlocks,
  canAddSubjectToClassDay,
  canClassAcceptSubjectOnDay,
  canSafelyAssignBlockToDay,
  hasThreeConsecutiveSameSubject,
  doesPositionGroupCrossRecess,
  getMaxConsecutiveTeachingStreakInHalfDay,
  wouldTeacherExceedFourConsecutivePeriods,
  canAssignYear1Period4,
  computeScheduleSignature,
  isSignificantlyDifferentFromPrevious,
  getPreviousScheduleSignature,
  setPreviousScheduleSignature,
  resetScheduleSignature,
} from '../../utils/timetableEngine';
import { getAllCellTeacherCodes, parseTeacherCodes } from '../../utils/lampiranData';

function isDisallowedThreeConsecutive(
  subjectCode: string,
  existingPositions: number[],
  candidatePositions: number[] = []
): boolean {
  const sc = (subjectCode || '').trim().toUpperCase();
  // BC, SN, EST, ESD, AM require 3 consecutive periods in the same half-day
  if (sc === 'BC' || sc === 'SN' || sc === 'EST' || sc === 'ESD' || sc === 'AM') {
    return false;
  }
  return hasThreeConsecutiveSameSubject(existingPositions, candidatePositions);
}

export {
  computeScheduleSignature,
  isSignificantlyDifferentFromPrevious,
  getPreviousScheduleSignature,
  setPreviousScheduleSignature,
  resetScheduleSignature,
};

// --------------------------------------------------------------------------
// 1. 真实时钟重叠检测器：彻底杜绝 T.1 (W8 11:45-12:15) 与 T.6 (W9 11:45-12:15) 错位撞课
// --------------------------------------------------------------------------
export interface TimeInterval {
  day: string;
  startMinutes: number; // 例如 11:45 = 11 * 60 + 45 = 705
  endMinutes: number;   // 例如 12:15 = 12 * 60 + 15 = 735
  classId: string;
  subjectCode: string;
}

export function isTeacherBusyInTimeRange(
  teacherIntervals: TimeInterval[],
  day: string,
  targetStartMin: number,
  targetEndMin: number,
  candidateSubjectCode: string
): boolean {
  for (const interval of teacherIntervals) {
    if (interval.day !== day) continue;

    const hasOverlap =
      Math.max(interval.startMinutes, targetStartMin) <
      Math.min(interval.endMinutes, targetEndMin);

    if (hasOverlap) {
      // 特例豁免：如果是放学后的 TASMIK，允许同一位宗教老师跨班合班 (Gabung Kelas)
      if (
        (interval.subjectCode === 'TASMIK' || interval.subjectCode === 'TAS') &&
        (candidateSubjectCode === 'TASMIK' || candidateSubjectCode === 'TAS')
      ) {
        continue;
      }
      return true;
    }
  }
  return false;
}

// --------------------------------------------------------------------------
// 2. 连堂课寻优评分函数：100% 禁止跨越 Rehat (P5 -> Rehat -> P6)
// --------------------------------------------------------------------------
export function scoreDoubleSlotCandidate(
  p1: number,
  p2: number,
  recessAfterPeriod: number = 5
): number {
  const crossesRecess = p1 <= recessAfterPeriod && p2 > recessAfterPeriod;
  return crossesRecess ? -999999 : 100;
}

export interface SubjectDayRequirement {
  rowId: string;
  subjectCode: string;
  subjectName: string;
  teacherCode: string;
  teacherName?: string;
  grade: number;
  blockLengths: number[];
}

export function getSubjectBlockDistribution(
  subjectCode: string,
  totalPeriods: number,
  classLevel: number = 4
): number[] {
  if (totalPeriods <= 0) return [];
  return decomposeSubjectCompactly(subjectCode, totalPeriods, classLevel);
}

/**
 * Auto-pairs PKAR (0.5 period) ONLY for Year 1 (Tahun 1) to the teacher in the pre-recess period (W4, 09:00 - 09:30).
 * PKAR is 09:30 - 09:45, followed by Recess at 09:45.
 */
export function autoPairPKARInGrid(grid: ScheduleGrid, academicYear: string = '2027'): void {
  const isKP2027Year1 = !academicYear || parseInt(academicYear, 10) >= 2027;
  if (!isKP2027Year1) {
    [1, 2, 3, 4, 5, 6].forEach((g) => {
      DAYS_OF_WEEK.forEach((d) => {
        if (grid[g]?.[d]?.['PKAR']) {
          delete grid[g][d]['PKAR'];
        }
      });
    });
    return;
  }
  const grade = 1;
  DAYS_OF_WEEK.forEach((day) => {
    const preRecessSlot = 'W4';
    const preRecessCell = grid[grade]?.[day]?.[preRecessSlot];
    const pkarSlot = getGradeDaySlots(grade, day, academicYear).find((s) => s.slotId === 'PKAR');
    if (pkarSlot) {
      if (!grid[grade]) grid[grade] = {} as any;
      if (!grid[grade][day]) grid[grade][day] = {};

      if (preRecessCell && preRecessCell.teacherCode && preRecessCell.teacherCode.trim() !== '') {
        grid[grade][day]['PKAR'] = {
          subjectId: 'pkar',
          subjectCode: 'PKAR',
          subjectName: 'Program Pembentukan Karakter (15 Min)',
          teacherCode: preRecessCell.teacherCode,
          teacherName: preRecessCell.teacherName,
          periodLength: 0.5,
          isLocked: true,
          isAutoPKAR: true,
        };
      } else {
        grid[grade][day]['PKAR'] = {
          subjectId: 'pkar',
          subjectCode: 'PKAR',
          subjectName: 'Program Pembentukan Karakter (15 Min)',
          teacherCode: '',
          teacherName: '',
          periodLength: 0.5,
          isLocked: true,
          isAutoPKAR: true,
        };
      }
    }
  });

  // 严格确保二到六年级完全没有 PKAR 记录
  [2, 3, 4, 5, 6].forEach((g) => {
    DAYS_OF_WEEK.forEach((d) => {
      if (grid[g]?.[d]?.['PKAR']) {
        delete grid[g][d]['PKAR'];
      }
    });
  });
}

export function createEmptyScheduleGrid(academicYear: string = '2027'): ScheduleGrid {
  const grid: ScheduleGrid = {};
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    grid[grade] = {
      ISNIN: {},
      SELASA: {},
      RABU: {},
      KHAMIS: {},
      JUMAAT: {},
    };
    DAYS_OF_WEEK.forEach((day) => {
      const slots = getGradeDaySlots(grade, day, academicYear);
      slots.forEach((s) => {
        if (s.slotId === 'MEMBACA' && grade === 1) {
          grid[grade][day][s.slotId] = {
            subjectId: 'membaca',
            subjectCode: 'MEMBACA',
            subjectName: 'Program Membaca',
            teacherCode: '',
            teacherName: 'Klik untuk pilih guru',
            periodLength: 0.5,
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
  const clashes: TimetableClash[] = [];

  DAYS_OF_WEEK.forEach((day) => {
    const dayAssignments: Array<{
      teacherCodes: string[];
      subjectCode: string;
      grade: number;
      slotId: string;
      startMin: number;
      endMin: number;
      timeStr: string;
    }> = [];

    [1, 2, 3, 4, 5, 6].forEach((grade) => {
      const slots = getGradeDaySlots(grade, day, academicYear);
      slots.forEach((s) => {
        if (s.isRecess) return;
        const cell = grid[grade]?.[day]?.[s.slotId];
        if (!cell) return;
        const allTeachers = getAllCellTeacherCodes(cell, guruPemulihanCode);
        if (allTeachers.length > 0) {
          dayAssignments.push({
            teacherCodes: allTeachers,
            subjectCode: cell.subjectCode || '',
            grade,
            slotId: s.slotId,
            startMin: s.startMinutes,
            endMin: s.endMinutes,
            timeStr: `${s.startTime}-${s.endTime}`,
          });
        }
      });
    });

    for (let i = 0; i < dayAssignments.length; i++) {
      for (let j = i + 1; j < dayAssignments.length; j++) {
        const a = dayAssignments[i];
        const b = dayAssignments[j];

        if (a.subjectCode === 'PN' || b.subjectCode === 'PN') continue;
        if (
          (a.subjectCode === 'TASMIK' || a.subjectCode === 'TAS' || a.slotId === 'TASMIK') &&
          (b.subjectCode === 'TASMIK' || b.subjectCode === 'TAS' || b.slotId === 'TASMIK')
        ) {
          continue;
        }
        if (a.slotId === 'MEMBACA' || b.slotId === 'MEMBACA') continue;
        if (a.grade === b.grade && a.slotId === b.slotId) continue;

        const overlappingTeacher = a.teacherCodes.find((at) => b.teacherCodes.includes(at));

        if (overlappingTeacher && a.grade !== b.grade) {
          if (checkIntervalOverlap(a.startMin, a.endMin, b.startMin, b.endMin)) {
            clashes.push({
              teacherCode: overlappingTeacher,
              day,
              gradeA: a.grade,
              slotA: a.slotId,
              timeA: a.timeStr,
              gradeB: b.grade,
              slotB: b.slotId,
              timeB: b.timeStr,
              message: `Guru [${overlappingTeacher}] bertembung pada hari ${day}: T.${a.grade} (${a.slotId} ${a.timeStr}) & T.${b.grade} (${b.slotId} ${b.timeStr})`,
            });
          }
        }
      }
    }
  });

  return clashes;
}

// --------------------------------------------------------------------------
// 3. WORKLOAD & PJ POST-GENERATION AUDIT ENGINE
// --------------------------------------------------------------------------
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
  consecutive5PlusViolations: number;
  tahap1SubjectExcessDays: number;
  tahap1Over5Days: number;
  tahap2SubjectCapViolations: number;
  subjectDailyPeriodCapViolations: number;
  fragmentedSubjectViolations: number;
  totalDistinctSubjectDays: number;
  middleGaps: number;
  spreadPenalty: number;
  isValidWorkload: boolean;
  violations: string[];
}

export function auditScheduleWorkload(
  grid: ScheduleGrid,
  extraTeachers: string[] = [],
  academicYear: string = '2027',
  guruPemulihanCode?: string
): ScheduleAuditReport {
  const teacherSet = new Set<string>(extraTeachers.filter(Boolean));
  if (guruPemulihanCode && guruPemulihanCode.trim()) {
    teacherSet.add(guruPemulihanCode.trim().toUpperCase());
  }

  // Discover all teacher codes present in the grid (mainstream + Pemulihan)
  [1, 2, 3, 4, 5, 6].forEach((g) => {
    DAYS_OF_WEEK.forEach((d) => {
      const daySlots = grid[g]?.[d];
      if (!daySlots) return;
      Object.values(daySlots).forEach((cell) => {
        getAllCellTeacherCodes(cell, guruPemulihanCode).forEach((t) => teacherSet.add(t));
      });
    });
  });

  const dailyMap: Record<string, Record<DayOfWeek, number>> = {};
  const teacherDayTeachingIntervals = new Map<
    string,
    Array<{ startMinutes: number; endMinutes: number; subjectCode: string }>
  >();
  teacherSet.forEach((t) => {
    // SELASA W1 PN (+1.0) applies to all active teachers
    dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
  });

  let pjConsecutiveViolations = 0;
  let pjSlotViolations = 0;
  let pjW2Count = 0;
  let pkNotSameDayAsPjViolations = 0;
  let crossRecessViolations = 0;
  let consecutive5PlusViolations = 0;
  let tahap1SubjectExcessDays = 0;
  let tahap1Over5Days = 0;
  let tahap2SubjectCapViolations = 0;
  let subjectDailyPeriodCapViolations = 0;
  let fragmentedSubjectViolations = 0;
  let totalDistinctSubjectDays = 0;
  const violations: string[] = [];

  const compactDoubleSubjects = new Set(['PSV', 'RBT', 'SEJ']);
  const gradeSubjectTotal = new Map<string, number>();
  const gradeSubjectDaySet = new Map<string, Set<DayOfWeek>>();
  const gradeSubjectDaySizes = new Map<string, number[]>();
  const seenTasmikKeys = new Set<string>();

  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const pjDays: string[] = [];
    const pkDays: string[] = [];

    DAYS_OF_WEEK.forEach((day) => {
      const slots = getGradeDaySlots(grade, day, academicYear);
      let pjCountToday = 0;
      let hasPkToday = false;
      const regularSlots = slots.filter(
        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
      );
      const daySubPositions = new Map<string, number[]>();

      slots.forEach((s) => {
        if (s.isRecess) return;
        const cell = grid[grade]?.[day]?.[s.slotId];
        if (!cell) return;

        if (cell.subjectCode?.toUpperCase() === 'PJ') {
          pjCountToday++;
          if (s.slotId !== 'W1' && s.slotId !== 'W2') {
            pjSlotViolations++;
            violations.push(`PJ T.${grade} ${day} berada pada ${s.slotId} (hanya W1/W2 dibenarkan)`);
          }
          if (s.slotId === 'W2') {
            pjW2Count++;
          }
        }
        if (cell.subjectCode?.toUpperCase() === 'PK') {
          hasPkToday = true;
        }

        const regIdx = regularSlots.findIndex((rs) => rs.slotId === s.slotId);
        if (regIdx !== -1 && cell.subjectCode) {
          const sCode = cell.subjectCode.toUpperCase();
          if (sCode !== 'PN' && sCode !== 'MEMBACA' && sCode !== 'TASMIK' && !sCode.startsWith('PKAR')) {
            const arr = daySubPositions.get(sCode) || [];
            arr.push(regIdx);
            daySubPositions.set(sCode, arr);

            const gKey = `${grade}_${sCode}`;
            gradeSubjectTotal.set(gKey, (gradeSubjectTotal.get(gKey) || 0) + 1);
            const dSet = gradeSubjectDaySet.get(gKey) || new Set<DayOfWeek>();
            dSet.add(day);
            gradeSubjectDaySet.set(gKey, dSet);
          }
        }

        if (cell.subjectCode === 'PN') return; // Already counted on SELASA (+1)
        const tList = getAllCellTeacherCodes(cell, guruPemulihanCode);
        if (tList.length === 0) return;

        const isTasmikCell = s.slotId === 'TASMIK' || cell.subjectCode?.toUpperCase() === 'TASMIK';
        const len = cell.periodLength ?? (s.slotId === 'PKAR' || s.slotId === 'MEMBACA' ? 0.5 : 1);
        tList.forEach((t) => {
          if (!dailyMap[t]) {
            dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
          }
          if (isTasmikCell) {
            const tasmikKey = `${t}__${day}__${s.startMinutes}`;
            if (seenTasmikKeys.has(tasmikKey)) return;
            seenTasmikKeys.add(tasmikKey);
          } else if (s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA') {
            const tdKey = `${t}__${day}`;
            const list = teacherDayTeachingIntervals.get(tdKey) || [];
            list.push({
              startMinutes: s.startMinutes,
              endMinutes: s.endMinutes,
              subjectCode: cell.subjectCode || '',
            });
            teacherDayTeachingIntervals.set(tdKey, list);
          }
          dailyMap[t][day] += len;
        });
      });

      const distinctGroupsToday = new Set<string>(
        Array.from(daySubPositions.keys()).map((k) => normalizeDistinctSubjectGroup(k))
      );
      const distinctCount = distinctGroupsToday.size;
      totalDistinctSubjectDays += distinctCount;
      if (hasPkToday) {
        pkDays.push(day);
      }
      const maxSubjectsAllowed = getMaxSubjectsPerDay(grade);
      if (grade <= 3) {
        if (distinctCount > maxSubjectsAllowed) {
          tahap1SubjectExcessDays++;
          if (distinctCount > 5) {
            tahap1Over5Days++;
            violations.push(`T.${grade} ${day} mempunyai ${distinctCount} subjek berbeza (Tahap 1 sasaran ≤ 4, mutlak ≤ 5)`);
          }
        }
      } else {
        if (distinctCount > maxSubjectsAllowed) {
          tahap2SubjectCapViolations++;
          violations.push(`T.${grade} ${day} mempunyai ${distinctCount} subjek berbeza (Tahap 2 maksimum 6)`);
        }
      }

      const preRecessCount = regularSlots.filter((rs) => rs.endMinutes <= 585).length;
      daySubPositions.forEach((positions, sCode) => {
        const gKey = `${grade}_${sCode}`;
        const sizesArr = gradeSubjectDaySizes.get(gKey) || [];
        sizesArr.push(positions.length);
        gradeSubjectDaySizes.set(gKey, sizesArr);

        const maxDaily = getMaxDailyPeriodsForSubject(sCode);
        if (positions.length > maxDaily) {
          subjectDailyPeriodCapViolations++;
          violations.push(`T.${grade} ${day} ${sCode} mempunyai ${positions.length} waktu (had maksimum ${maxDaily})`);
        }
        const sorted = [...positions].sort((a, b) => a - b);

        // HARD RULE: Any 2-period or 3-period block MUST fall cleanly before Rehat or after Rehat (never cross Rehat!)
        if (sorted.length >= 2 && doesPositionGroupCrossRecess(sorted, grade, preRecessCount)) {
          crossRecessViolations++;
          violations.push(`T.${grade} ${day} ${sCode} (${sorted.length} waktu) terputus merentasi Rehat`);
        }

        const requiresContiguousTriple =
          sCode === 'BC' || sCode === 'SN' || sCode === 'EST' || sCode === 'ESD';
        if (sorted.length === 3) {
          const isStrictlyContiguous3 =
            sorted[1] - sorted[0] === 1 && sorted[2] - sorted[1] === 1;
          if (requiresContiguousTriple) {
            if (!isStrictlyContiguous3) {
              fragmentedSubjectViolations++;
              violations.push(`T.${grade} ${day} ${sCode} (3 waktu) mesti 3 waktu berturutan tanpa terpisah`);
            }
          } else {
            const hasAdjacentPair = sorted[1] - sorted[0] === 1 || sorted[2] - sorted[1] === 1;
            const hasThreeConsec = hasThreeConsecutiveSameSubject(sorted, []);
            if (!hasAdjacentPair) {
              fragmentedSubjectViolations++;
              violations.push(`T.${grade} ${day} ${sCode} berpecah 1+1+1 tanpa连堂`);
            } else if (hasThreeConsec && sCode !== 'AM') {
              fragmentedSubjectViolations++;
              violations.push(`T.${grade} ${day} ${sCode} berbaris 3 waktu berturutan (mesti 2+1 terpisah)`);
            }
          }
        } else if (sorted.length === 2) {
          if (sorted[1] - sorted[0] !== 1) {
            fragmentedSubjectViolations++;
            violations.push(`T.${grade} ${day} ${sCode} berpecah 1+1 tidak berturutan`);
          }
        }
      });

      if (pjCountToday > 0) {
        if (pjCountToday > 1) {
          pjSlotViolations++;
          violations.push(`PJ T.${grade} ${day} mempunyai ${pjCountToday} waktu (maksimum 1/hari)`);
        }
        pjDays.push(day);
      }
    });

    // Check SN (5p) strictly [3, 2] distribution across 2 different days
    const snSizes = (gradeSubjectDaySizes.get(`${grade}_SN`) || []).slice().sort((a, b) => b - a);
    const snTotal = snSizes.reduce((acc, n) => acc + n, 0);
    if (snTotal === 5 && (snSizes.length !== 2 || snSizes[0] !== 3 || snSizes[1] !== 2)) {
      fragmentedSubjectViolations++;
      violations.push(`T.${grade} SN (5 waktu) mesti taburan [3, 2] pada 2 hari berlainan, bukan [${snSizes.join('+')}]`);
    }

    // Check 2-period PSV/RBT/SEJ never split across 2 different days
    compactDoubleSubjects.forEach((sub) => {
      const gKey = `${grade}_${sub}`;
      const tot = gradeSubjectTotal.get(gKey) || 0;
      const daysUsed = gradeSubjectDaySet.get(gKey)?.size || 0;
      if (tot === 2 && daysUsed > 1) {
        fragmentedSubjectViolations++;
        violations.push(`T.${grade} ${sub} (2w) dipecah kepada ${daysUsed} hari (mesti 1 hari berkembar [2])`);
      }
    });

    // Check Tahun 2-6 strict 1-day gap between PJ days
    if (grade >= 2 && pjDays.length >= 2 && pjDays.length <= 3) {
      const idxs = pjDays.map((d) => DAYS_OF_WEEK.indexOf(d as DayOfWeek)).sort((a, b) => a - b);
      for (let i = 1; i < idxs.length; i++) {
        if (idxs[i] - idxs[i - 1] < 2) {
          pjConsecutiveViolations++;
          violations.push(
            `PJ T.${grade} berturut-turut pada ${DAYS_OF_WEEK[idxs[i - 1]]} & ${DAYS_OF_WEEK[idxs[i]]} (mesti selang ≥ 1 hari)`
          );
        }
      }
    }

    // Check PK MUST be scheduled on the same day as one of the class's PJ periods
    if (pjDays.length > 0 && pkDays.length > 0) {
      pkDays.forEach((pkDay) => {
        if (!pjDays.includes(pkDay)) {
          pkNotSameDayAsPjViolations++;
          violations.push(
            `PK T.${grade} pada ${pkDay} tidak sama hari dengan PJ (${pjDays.join(', ')})`
          );
        }
      });
    }
  });

  const teachersSummary: Record<string, TeacherWorkloadSummary> = {};
  let teachersOver8 = 0;
  let teachersExceedingOver7Limit = 0;
  let totalDaysOver7 = 0;
  let spreadPenalty = 0;

  teacherSet.forEach((t) => {
    const dMap = dailyMap[t];
    const loads = DAYS_OF_WEEK.map((d) => dMap[d]);
    const weeklyTotal = loads.reduce((sum, v) => sum + v, 0);
    const maxDaily = Math.max(...loads);
    const minDaily = Math.min(...loads);
    const daysOver8 = loads.filter((v) => v > 8.0 + 1e-6).length;
    const daysOver7 = loads.filter((v) => v > 7.0 + 1e-6).length;

    if (daysOver8 > 0) {
      teachersOver8 += daysOver8;
      DAYS_OF_WEEK.forEach((d) => {
        if (dMap[d] > 8.0 + 1e-6) {
          violations.push(`Guru [${t}] melebihi had mutlak 8 waktu pada ${d}: ${dMap[d]} waktu`);
        }
      });
    }

    const maxAllowedOver7 = weeklyTotal <= 36 ? 1 : Math.min(5, Math.ceil(weeklyTotal - 35));
    if (daysOver7 > maxAllowedOver7) {
      teachersExceedingOver7Limit++;
      violations.push(
        `Guru [${t}] (${weeklyTotal}w) mempunyai ${daysOver7} hari melebihi 7 waktu (maksimum dibenarkan: ${maxAllowedOver7} hari)`
      );
    }

    totalDaysOver7 += daysOver7;

    if (weeklyTotal >= 15) {
      const range = maxDaily - minDaily;
      const mean = weeklyTotal / 5;
      const variance = loads.reduce((acc, v) => acc + (v - mean) * (v - mean), 0);
      const minTarget = getTeacherMinDailyTarget(weeklyTotal);
      let lowPenalty = 0;
      if (minTarget > 0) {
        loads.forEach((v) => {
          if (v < minTarget) {
            lowPenalty += (minTarget - v) * 300_000;
          }
        });
      }
      const rangeSpike = weeklyTotal >= 25 && range > 2.5 ? (range - 2.5) * 8_000 : 0;
      const maxRangeViolation = weeklyTotal >= 25 && range > 3.0 + 1e-6 ? 250_000 + (range - 3.0) * 30_000 : 0;
      const fridayLowPenalty = weeklyTotal >= 25 && dMap['JUMAAT'] < Math.floor(weeklyTotal / 5) - 1 ? 5_000 : 0;

      spreadPenalty += range * range * 60 + variance * 25 + lowPenalty + rangeSpike + maxRangeViolation + fridayLowPenalty;
    }

    teachersSummary[t] = {
      teacherCode: t,
      daily: dMap,
      weeklyTotal,
      maxDaily,
      minDaily,
      daysOver7,
      daysOver8,
    };

    // HARD CHECK: Teacher consecutive teaching periods in any half-day (pre-recess or post-recess) MUST BE < 5
    DAYS_OF_WEEK.forEach((d) => {
      const dayInts = teacherDayTeachingIntervals.get(`${t}__${d}`) || [];
      if (dayInts.length < 5) return;
      const pre = dayInts.filter((i) => i.endMinutes <= 585);
      const post = dayInts.filter((i) => i.startMinutes >= 615);
      const preStreak = getMaxConsecutiveTeachingStreakInHalfDay(pre);
      const postStreak = getMaxConsecutiveTeachingStreakInHalfDay(post);
      if (preStreak >= 5) {
        consecutive5PlusViolations++;
        violations.push(`Guru [${t}] mengajar ${preStreak} waktu berturut-turut (Sebelum Rehat) pada hari ${d}`);
      }
      if (postStreak >= 5) {
        consecutive5PlusViolations++;
        violations.push(`Guru [${t}] mengajar ${postStreak} waktu berturut-turut (Selepas Rehat) pada hari ${d}`);
      }
    });
  });

  // Verify strict PM/PAI consecutive double-period block integrity ([2,2,1] / [2,2] / [2,1] on separate days)
  let pmPaiBlockViolations = 0;
  let pmPaiCrossRecessCount = 0;
  for (let g = 1; g <= 6; g++) {
    const dayBlockSizes: number[] = [];
    for (const d of DAYS_OF_WEEK) {
      const regularSlots = getGradeDaySlots(g, d, academicYear).filter(
        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
      );
      const pmIndices: number[] = [];
      regularSlots.forEach((s, idx) => {
        const c = grid[g]?.[d]?.[s.slotId];
        if (c && (c.subjectCode === 'PM/PAI' || c.subjectCode === 'PM' || c.subjectCode === 'PAI')) {
          pmIndices.push(idx);
        }
      });
      if (pmIndices.length > 0) {
        // Must be contiguous if 2 periods (or more), and max 1 block per day
        let isContiguous = true;
        for (let i = 1; i < pmIndices.length; i++) {
          if (pmIndices[i] !== pmIndices[i - 1] + 1) {
            isContiguous = false;
            break;
          }
        }
        if (!isContiguous || pmIndices.length > 2) {
          pmPaiBlockViolations++;
          violations.push(`PM/PAI T.${g} ${d} tidak berturutan / melebihi 2 waktu sehari`);
        } else if (pmIndices.length === 2) {
          const s1 = regularSlots[pmIndices[0]];
          const s2 = regularSlots[pmIndices[1]];
          if (s1.endMinutes <= 585 && s2.startMinutes >= 615) {
            pmPaiCrossRecessCount++;
          }
        }
        dayBlockSizes.push(pmIndices.length);
      }
    }
    const totalPmPai = dayBlockSizes.reduce((a, b) => a + b, 0);
    if (totalPmPai > 0) {
      const expected = [...decomposeSubjectCompactly('PM/PAI', totalPmPai, g)].sort((a, b) => b - a);
      const actual = [...dayBlockSizes].sort((a, b) => b - a);
      if (expected.length !== actual.length || expected.some((v, i) => v !== actual[i])) {
        pmPaiBlockViolations++;
        violations.push(`PM/PAI T.${g} terpecah: [${actual.join('+')}] berbanding [${expected.join('+')}]`);
      }
    }
  }

  let middleGaps = 0;
  for (let g = 1; g <= 6; g++) {
    for (const d of DAYS_OF_WEEK) {
      const slots = getGradeDaySlots(g, d, academicYear);
      const mSlots = slots.filter((s) => !s.isRecess && s.endMinutes <= 600 && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA');
      const aSlots = slots.filter((s) => !s.isRecess && s.startMinutes >= 615 && s.slotId !== 'PKAR' && s.slotId !== 'TASMIK');
      const anyAfter = aSlots.some((s) => grid[g]?.[d]?.[s.slotId] !== null);
      for (let i = 0; i < mSlots.length; i++) {
        if (grid[g]?.[d]?.[mSlots[i].slotId] === null) {
          if (mSlots.slice(i + 1).some((s) => grid[g]?.[d]?.[s.slotId] !== null) || anyAfter) {
            middleGaps++;
          }
        }
      }
      for (let i = 0; i < aSlots.length; i++) {
        if (grid[g]?.[d]?.[aSlots[i].slotId] === null) {
          if (aSlots.slice(i + 1).some((s) => grid[g]?.[d]?.[s.slotId] !== null)) {
            middleGaps++;
          }
        }
      }
    }
  }

  const isValidWorkload =
    teachersOver8 === 0 &&
    teachersExceedingOver7Limit === 0 &&
    pjConsecutiveViolations === 0 &&
    pjSlotViolations === 0 &&
    pkNotSameDayAsPjViolations === 0 &&
    pmPaiBlockViolations === 0 &&
    crossRecessViolations === 0 &&
    consecutive5PlusViolations === 0 &&
    tahap2SubjectCapViolations === 0 &&
    subjectDailyPeriodCapViolations === 0 &&
    fragmentedSubjectViolations === 0;

  return {
    teachers: teachersSummary,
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
    consecutive5PlusViolations,
    tahap1SubjectExcessDays,
    tahap1Over5Days,
    tahap2SubjectCapViolations,
    subjectDailyPeriodCapViolations,
    fragmentedSubjectViolations,
    totalDistinctSubjectDays,
    middleGaps,
    spreadPenalty,
    isValidWorkload,
    violations,
  };
}

interface BlockToSchedule {
  id: string;
  grade: number;
  subjectCode: string;
  subjectName: string;
  teacherCode: string;
  secondaryTeacherCode?: string;
  length: number; // 1, 2, or 3
  priority: number; // Lower = higher priority (Most-Constrained First)
  isMorningOnly?: boolean;
  allowUnmergedSingle?: boolean;
}

// Fast deterministic LCG PRNG for reproducible yet diverse 80-attempt exploration
function createSeededRng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Single trial attempt with strict daily workload caps, PJ rules, zero-collision & zero-gap compaction
 */
function runSingleScheduleAttempt(
  cleanMatrix: SubjectAllocationRow[],
  classTeachers: Record<number, string>,
  academicYear: string,
  attemptSeed: number,
  guruPemulihanCode?: string
): {
  grid: ScheduleGrid;
  clashes: TimetableClash[];
  unplaced: string[];
  audit: ScheduleAuditReport;
} {
  const rng = createSeededRng(attemptSeed + 137);
  const isKP2027Year1 = !academicYear || parseInt(academicYear, 10) >= 2027;
  const grid = createEmptyScheduleGrid(academicYear);
  const unplacedBlocks: string[] = [];
  const unplacedBlockItems: BlockToSchedule[] = [];
  const normalizedPemCode = (guruPemulihanCode || '').trim().toUpperCase();

  // Gather all active teachers & compute their weekly expected periods (including Tuesday PN +1.0)
  const allTeacherCodesSet = new Set<string>();
  Object.values(classTeachers).forEach((c) => {
    parseTeacherCodes(c).forEach((tc) => allTeacherCodesSet.add(tc));
  });
  if (normalizedPemCode) {
    allTeacherCodesSet.add(normalizedPemCode);
  }

  const teacherTotalWorkload = new Map<string, number>();
  cleanMatrix.forEach((r) => {
    const code = r.subjectCode.toUpperCase();
    const skipLoad = code === 'PN' || code === 'TASMIK' || code.startsWith('PKAR') || code === 'MEMBACA';
    [1, 2, 3, 4, 5, 6].forEach((g) => {
      const p = Number(r.periods[g] || 0);
      const t1List = parseTeacherCodes(r.teachers[g]);
      const t2List = parseTeacherCodes(r.secondaryTeachers?.[g]);
      const combined = Array.from(new Set([...t1List, ...t2List]));
      combined.forEach((tc) => {
        allTeacherCodesSet.add(tc);
        if (!skipLoad && p > 0) {
          teacherTotalWorkload.set(tc, (teacherTotalWorkload.get(tc) || 0) + p);
        }
      });
    });
  });

  // Account for +1.0 PN period on SELASA in weekly totals for every teacher
  allTeacherCodesSet.forEach((t) => {
    teacherTotalWorkload.set(t, (teacherTotalWorkload.get(t) || 0) + 1);
  });

  // Track teacher clock-time intervals: teacherCode -> TimeInterval[]
  const teacherIntervals = new Map<string, TimeInterval[]>();
  const addTeacherInterval = (teacherCode: string, interval: TimeInterval) => {
    const norm = teacherCode.trim().toUpperCase();
    if (!norm) return;
    const list = teacherIntervals.get(norm) || [];
    list.push(interval);
    teacherIntervals.set(norm, list);
  };
  const removeTeacherInterval = (teacherCode: string, interval: TimeInterval) => {
    const norm = teacherCode.trim().toUpperCase();
    if (!norm) return;
    const list = teacherIntervals.get(norm) || [];
    const idx = list.findIndex(
      (i) =>
        i.day === interval.day &&
        i.startMinutes === interval.startMinutes &&
        i.endMinutes === interval.endMinutes &&
        i.classId === interval.classId
    );
    if (idx !== -1) list.splice(idx, 1);
  };

  // Track teacher regular daily periods (PN +1 on SELASA initialized upfront!)
  const teacherDayLoads = new Map<string, number>();
  const incTeacherDay = (teacherCode: string, day: string, amount: number = 1) => {
    const norm = teacherCode.trim().toUpperCase();
    if (!norm) return;
    const key = `${norm}_${day}`;
    teacherDayLoads.set(key, (teacherDayLoads.get(key) || 0) + amount);
  };
  const decTeacherDay = (teacherCode: string, day: string, amount: number = 1) => {
    const norm = teacherCode.trim().toUpperCase();
    if (!norm) return;
    const key = `${norm}_${day}`;
    teacherDayLoads.set(key, Math.max(0, (teacherDayLoads.get(key) || 0) - amount));
  };

  // CRITICAL PLUG #1: Pre-count Tuesday (SELASA) Perhimpunan (PN = +1.0 period) for ALL teachers BEFORE scheduling!
  allTeacherCodesSet.forEach((t) => {
    incTeacherDay(t, 'SELASA', 1);
  });

  // Rebuild teacherIntervals & teacherDayLoads directly from `grid` so multi-step speculative passes can NEVER drift!
  const syncTeacherTrackingFromGrid = () => {
    teacherIntervals.clear();
    teacherDayLoads.clear();
    allTeacherCodesSet.forEach((t) => {
      incTeacherDay(t, 'SELASA', 1);
    });
    for (let g = 1; g <= 6; g++) {
      for (const d of DAYS_OF_WEEK) {
        const daySlots = getGradeDaySlots(g, d, academicYear);
        for (const s of daySlots) {
          if (s.isRecess) continue;
          const cell = grid[g]?.[d]?.[s.slotId];
          if (!cell || !cell.subjectCode || cell.subjectCode === 'PN') continue;
          if (s.slotId === 'MEMBACA' || s.slotId === 'TASMIK' || s.slotId === 'PKAR') continue;
          const teachers = getAllCellTeacherCodes(cell, normalizedPemCode);
          teachers.forEach((t) => {
            allTeacherCodesSet.add(t);
            addTeacherInterval(t, {
              day: d,
              startMinutes: s.startMinutes,
              endMinutes: s.endMinutes,
              classId: `T${g}`,
              subjectCode: cell.subjectCode,
            });
            incTeacherDay(t, d, cell.periodLength ?? 1);
          });
        }
      }
    }
  };

  // Effective daily load = scheduled regular lessons (incl. SELASA PN +1) + auto PKAR (+0.5 if teaching Year 1 W4 on that day)
  const getEffectiveTeacherDayLoad = (t: string, day: DayOfWeek): number => {
    const normT = t.trim().toUpperCase();
    let load = teacherDayLoads.get(`${normT}_${day}`) || 0;
    const y1w4 = grid[1]?.[day]?.['W4'];
    if (y1w4) {
      const w4Teachers = getAllCellTeacherCodes(y1w4, normalizedPemCode);
      if (w4Teachers.includes(normT)) {
        load += 0.5;
      }
    }
    return load;
  };

  // Strict hard-cap & workload check (NO tier bypasses 8.0 or >1 day >7.0!)
  const isSlotFreeForTeacher = (
    teacherCode: string,
    day: DayOfWeek,
    slots: SlotTimeInfo[],
    subjectCode: string,
    grade: number,
    options?: {
      dailyCapOverride?: number;
      enforceBreaks?: boolean;
      allowSingleDayOver7?: boolean;
    }
  ): boolean => {
    if (!teacherCode) return true;
    const teachers = parseTeacherCodes(teacherCode);
    const hitsYear1W4 = isKP2027Year1 && grade === 1 && slots.some((s) => s.slotId === 'W4') && subjectCode !== 'PKAR';
    const extraPkarCost = hitsYear1W4 ? 0.5 : 0;

    for (const t of teachers) {
      const intervals = teacherIntervals.get(t) || [];

      // HARD CONSTRAINT: Absolute Zero Clock Overlap (including auto-paired Year 1 PKAR 09:30-09:45 window!)
      for (const s of slots) {
        if (isTeacherBusyInTimeRange(intervals, day, s.startMinutes, s.endMinutes, subjectCode)) {
          return false;
        }
      }
      if (hitsYear1W4 && isTeacherBusyInTimeRange(intervals, day, 570, 585, 'PKAR')) {
        return false;
      }

      const curLoad = getEffectiveTeacherDayLoad(t, day);
      const blockCost = slots.length + extraPkarCost;
      const projectedLoad = curLoad + blockCost;

      // ABSOLUTE HARD CAP: NEVER > 8.0 periods/day
      if (projectedLoad > MAX_TEACHER_DAILY_PERIODS + 1e-6) {
        return false;
      }

      // Target daily cap override (e.g., personalCap or <= 7)
      if (options?.dailyCapOverride !== undefined && projectedLoad > options.dailyCapOverride + 1e-6) {
        return false;
      }

      // AT MOST ONE DAY > 7.0 periods/week (for teachers <= 36w; never >= 2 days of 8 periods)
      if (projectedLoad > 7.0 + 1e-6) {
        if (!options?.allowSingleDayOver7) {
          return false;
        }
        const weeklyTotal = teacherTotalWorkload.get(t) || 0;
        const maxOver7 = weeklyTotal <= 36 ? 1 : Math.min(5, Math.ceil(weeklyTotal - 35));
        const otherDaysOver7 = DAYS_OF_WEEK.filter(
          (d) => d !== day && getEffectiveTeacherDayLoad(t, d) > 7.0 + 1e-6
        ).length;
        if (otherDaysOver7 >= maxOver7) {
          return false;
        }
      }

      // HARD CONSTRAINT: Teacher consecutive teaching periods in any half-day (pre-recess or post-recess) MUST BE < 5
      const intervalsOnDay = intervals.filter((i) => i.day === day);
      if (wouldTeacherExceedFourConsecutivePeriods(intervalsOnDay, slots, subjectCode)) {
        return false;
      }

      // Teacher rest break check (when requested)
      if (options?.enforceBreaks) {
        const pnMorning = day === 'SELASA' ? 1 : 0;
        const curMorning = intervals.filter((i) => i.day === day && i.endMinutes <= 585).length + pnMorning;
        const newMorning = slots.filter((s) => s.endMinutes <= 585).length;
        if (curMorning + newMorning > 4) {
          return false;
        }

        // Afternoon break on days with >1 afternoon slot
        const totalAfternoonInGrade = day === 'JUMAAT' ? (grade >= 4 ? 3 : 2) : (day === 'ISNIN' || day === 'SELASA' ? 6 : 5);
        if (totalAfternoonInGrade > 2) {
          const curAfter = intervals.filter((i) => i.day === day && i.startMinutes >= 615).length;
          const newAfter = slots.filter((s) => s.startMinutes >= 615).length;
          if (curAfter + newAfter >= totalAfternoonInGrade) {
            return false;
          }
        }
      }
    }

    return true;
  };

  // Book slots cleanly
  const bookSlots = (
    grade: number,
    day: DayOfWeek,
    slots: SlotTimeInfo[],
    cellData: Omit<TimetableCell, 'periodLength'>
  ) => {
    const teachers = getAllCellTeacherCodes(cellData as TimetableCell, normalizedPemCode);

    slots.forEach((s) => {
      if (grid[grade][day][s.slotId] !== null) {
        unbookSlots(grade, day, [s]);
      }
      grid[grade][day][s.slotId] = {
        ...cellData,
        periodLength: s.slotId === 'PKAR' ? 0.5 : 1,
      };

      teachers.forEach((t) => {
        addTeacherInterval(t, {
          day,
          startMinutes: s.startMinutes,
          endMinutes: s.endMinutes,
          classId: `T${grade}`,
          subjectCode: cellData.subjectCode,
        });
        incTeacherDay(t, day, s.slotId === 'PKAR' ? 0.5 : 1);
      });
    });
  };

  const unbookSlots = (grade: number, day: DayOfWeek, slots: SlotTimeInfo[]) => {
    slots.forEach((s) => {
      const cell = grid[grade][day][s.slotId];
      if (!cell) return;
      const teachers = getAllCellTeacherCodes(cell, normalizedPemCode);
      teachers.forEach((t) => {
        removeTeacherInterval(t, {
          day,
          startMinutes: s.startMinutes,
          endMinutes: s.endMinutes,
          classId: `T${grade}`,
          subjectCode: cell.subjectCode,
        });
        decTeacherDay(t, day, s.slotId === 'PKAR' ? 0.5 : 1);
      });
      grid[grade][day][s.slotId] = null;
    });
  };

  // --------------------------------------------------------------------------
  // STEP 1: MANDATORY LOCKED SLOTS (SELASA W1 PN & Year 1 MEMBACA)
  // --------------------------------------------------------------------------
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const s = getGradeDaySlots(grade, 'SELASA', academicYear).find((sl) => sl.slotId === 'W1');
    if (s) {
      bookSlots(grade, 'SELASA', [s], {
        subjectId: 'pn',
        subjectCode: 'PN',
        subjectName: 'PERHIMPUNAN RASMI',
        teacherCode: '',
        isLocked: true,
      });
    }
  });

  if (isKP2027Year1) {
    DAYS_OF_WEEK.forEach((day) => {
      const s = getGradeDaySlots(1, day, academicYear).find((sl) => sl.slotId === 'MEMBACA');
      if (s) {
        grid[1][day]['MEMBACA'] = {
          subjectId: 'membaca',
          subjectCode: 'MEMBACA',
          subjectName: 'Program Membaca',
          teacherCode: '',
          teacherName: 'Klik untuk pilih guru',
          periodLength: 0.5,
          isLocked: false,
          isManualSlot: true,
        };
      }
    });
  }

  // --------------------------------------------------------------------------
  // STEP 2: BUILD PRIORITY QUEUE OF ALL SUBJECT BLOCKS
  // --------------------------------------------------------------------------
  const blocks: BlockToSchedule[] = [];

  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    // 1. PJ (Period 1 priority, Period 2 overflow, T2-6 min 1-day gap) — immediately after PN
    const pjRow = cleanMatrix.find((r) => r.subjectCode.toUpperCase() === 'PJ');
    const pjPeriods = Number(pjRow?.periods[grade] || 0);
    if (pjPeriods > 0) {
      const t = parseTeacherCodes(pjRow?.teachers[grade]).join('/');
      for (let i = 0; i < pjPeriods; i++) {
        blocks.push({
          id: `pj_${grade}_${i}`,
          grade,
          subjectCode: 'PJ',
          subjectName: 'PENDIDIKAN JASMANI',
          teacherCode: t,
          length: 1,
          priority: 1,
          isMorningOnly: true,
        });
      }
    }

    // 2. Parallel PM / PAI blocks (Top priority immediately after PN & PJ; strict [2,2,1] / [2,2] / [2,1])
    const pmRow = cleanMatrix.find((r) => r.subjectCode.toUpperCase() === 'PM');
    const paiRow = cleanMatrix.find((r) => r.subjectCode.toUpperCase() === 'PAI');
    const pmPeriods = Number(pmRow?.periods[grade] || 0);
    const paiPeriods = Number(paiRow?.periods[grade] || 0);
    const pmTeacher = parseTeacherCodes(pmRow?.teachers[grade]).join('/');
    const paiTeacher = parseTeacherCodes(paiRow?.teachers[grade]).join('/');

    if (pmPeriods > 0 && paiPeriods > 0) {
      const totalP = Math.max(pmPeriods, paiPeriods);
      const combinedTeacher = Array.from(
        new Set([...parseTeacherCodes(pmTeacher), ...parseTeacherCodes(paiTeacher)])
      ).join('/');
      const bLengths = decomposeSubjectCompactly('PM/PAI', totalP, grade);
      bLengths.forEach((len, bIdx) => {
        blocks.push({
          id: `pm_pai_${grade}_${bIdx}`,
          grade,
          subjectCode: 'PM/PAI',
          subjectName: 'PENDIDIKAN MORAL / ISLAM',
          teacherCode: combinedTeacher,
          length: len,
          priority: 2,
        });
      });
    }

    // 3. AM Co-Teaching (Year 1 / Year 2 KP2027)
    const amRow = cleanMatrix.find((r) => r.subjectCode.toUpperCase() === 'AM');
    const amPeriods = Number(amRow?.periods[grade] || 0);
    if (amPeriods > 0) {
      const t1List = parseTeacherCodes(amRow?.teachers[grade]);
      const t2List = parseTeacherCodes(amRow?.secondaryTeachers?.[grade]);
      const combined = Array.from(new Set([...t1List, ...t2List])).join('/');
      const t2 = t2List.join('/');
      const amSub = decomposeSubjectCompactly('AM', amPeriods, grade);
      amSub.forEach((len, idx) => {
        blocks.push({
          id: `am_${grade}_${idx}`,
          grade,
          subjectCode: 'AM',
          subjectName: 'ALAM DAN MANUSIA (CO-TEACHING)',
          teacherCode: combined,
          ...(t2 ? { secondaryTeacherCode: t2 } : {}),
          length: len,
          priority: 3,
        });
      });
    }

    // 4. Core academic subjects & KP2027 modules (excluding special handled ones)
    const handledCodes = new Set(['PN', 'PM', 'PAI', 'PJ', 'AM', 'TASMIK', 'MEMBACA']);
    cleanMatrix.forEach((row) => {
      const code = row.subjectCode.toUpperCase();
      if (handledCodes.has(code) || code.startsWith('PKAR')) return;
      const pCount = Number(row.periods[grade] || 0);
      if (pCount <= 0) return;

      const tPrimary = parseTeacherCodes(row.teachers[grade]);
      const tSecondary = parseTeacherCodes(row.secondaryTeachers?.[grade]);
      const teacher = Array.from(new Set([...tPrimary, ...tSecondary])).join('/');
      const isMinorSingleSubject = code === 'PK' || code === 'MZ';

      const subBlocks = decomposeSubjectCompactly(code, pCount, grade);
      subBlocks.forEach((len, bIdx) => {
        // Priority inside length tiers:
        // Tier 3 (len=3): BC 3-period, SN 3-period
        // Tier 2 (len=2): PM/PAI, AM, BC, SN, BM, BI, MT, PSV, RBT, SEJ
        // Tier 1 (len=1): PJ first, then PM/PAI, AM, core singles, PK, MZ
        const isElectiveDouble = ['PSV', 'RBT', 'SEJ'].includes(code);
        const pri =
          len >= 2
            ? code === 'BC' && pCount === 12
              ? 3.5
              : isElectiveDouble
              ? 5
              : 4
            : code === 'PK'
            ? 6.5
            : isMinorSingleSubject
            ? 7
            : 6;
        blocks.push({
          id: `${code.toLowerCase()}_${grade}_${bIdx}`,
          grade,
          subjectCode: code,
          subjectName: row.subjectName,
          teacherCode: teacher,
          length: len,
          priority: pri,
        });
      });
    });
  });

  // Tie-break noise per block so consecutive attempts find genuinely different layouts
  const blockJitter = new Map<string, number>();
  blocks.forEach((b) => blockJitter.set(b.id, rng()));

  const getMaxTeacherWeeklyLoad = (tCode: string) => {
    if (!tCode) return 0;
    const parts = parseTeacherCodes(tCode);
    return Math.max(0, ...parts.map((p) => teacherTotalWorkload.get(p) || 0));
  };

  blocks.sort((a, b) => {
    // HARD PLACEMENT ORDER (Most-Constrained First):
    // 1) ALL 3-period blocks (BC 3p, SN 3p) FIRST
    // 2) ALL 2-period blocks (BM, BI, MT, SEJ, RBT, PSV, PM/PAI, AM, SN 2p, BC 2p) SECOND
    // 3) ALL 1-period single blocks (PJ -> PM/PAI -> core -> PK -> MZ) LAST
    if (a.length !== b.length) {
      return b.length - a.length;
    }
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    const loadA = getMaxTeacherWeeklyLoad(a.teacherCode);
    const loadB = getMaxTeacherWeeklyLoad(b.teacherCode);
    if (attemptSeed % 3 === 0) {
      // Pure heaviest-teacher-first with slight jitter
      if (Math.abs(loadB - loadA) > 2) return loadB - loadA;
    } else {
      if (loadB !== loadA) return loadB - loadA;
    }
    return (blockJitter.get(a.id) || 0) - (blockJitter.get(b.id) || 0);
  });

  const getSubjectWeeklyTotal = (grade: number, subjectCode: string): number => {
    const code = subjectCode.toUpperCase();
    if (code === 'PM/PAI') {
      const pmP = Number(cleanMatrix.find((r) => r.subjectCode.toUpperCase() === 'PM')?.periods[grade] || 0);
      const paiP = Number(cleanMatrix.find((r) => r.subjectCode.toUpperCase() === 'PAI')?.periods[grade] || 0);
      return Math.max(pmP, paiP);
    }
    return Number(cleanMatrix.find((r) => r.subjectCode.toUpperCase() === code)?.periods[grade] || 0);
  };

  // Full regular day inspection helper for distinct-subject caps & contiguous-slot checks
  const getGradeDayRegularInfo = (
    grade: number,
    day: DayOfWeek,
    subjectCode: string,
    excludeSlotIds?: Set<string>
  ) => {
    const regularSlots = getGradeDaySlots(grade, day, academicYear).filter(
      (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
    );
    const lessonsList: Array<{ subjectCode: string }> = [];
    const existingPositions: number[] = [];
    const targetCode = subjectCode.trim().toUpperCase();

    regularSlots.forEach((s, idx) => {
      if (excludeSlotIds?.has(s.slotId)) return;
      const c = grid[grade]?.[day]?.[s.slotId];
      if (!c || !c.subjectCode) return;
      lessonsList.push({ subjectCode: c.subjectCode });
      if (c.subjectCode.trim().toUpperCase() === targetCode) {
        existingPositions.push(idx);
      }
    });

    const distinctCount = countDistinctSubjectsOnDay(lessonsList);
    return { regularSlots, lessonsList, existingPositions, distinctCount };
  };

  // Helper: Sort candidate days — merge major language [1] into existing [2] day FIRST, else stay under maxSubjects & balance teacher loads!
  const sortCandidateDaysForBlock = (
    candidateDays: DayOfWeek[],
    block: BlockToSchedule,
    maxSubjectsAllowed?: number
  ): DayOfWeek[] => {
    const teachers = parseTeacherCodes(block.teacherCode);
    const maxWeekly = Math.max(0, ...teachers.map((t) => teacherTotalWorkload.get(t) || 0));
    const isMajorSingle = block.length === 1 && isMajorLanguageSubject(block.subjectCode);
    const capSubjects = maxSubjectsAllowed ?? getMaxSubjectsPerDay(block.grade);

    // Precompute tiny jitter per day for variety across attempts
    const dayNoise: Record<string, number> = {};
    candidateDays.forEach((d) => {
      dayNoise[d] = (rng() - 0.5) * (maxWeekly >= 25 ? 0.35 : 0.8);
    });

    return [...candidateDays].sort((dayA, dayB) => {
      const infoA = getGradeDayRegularInfo(block.grade, dayA, block.subjectCode);
      const infoB = getGradeDayRegularInfo(block.grade, dayB, block.subjectCode);
      const cntA = infoA.existingPositions.length;
      const cntB = infoB.existingPositions.length;

      if (isMajorSingle) {
        // 优先并入当天已有连堂 [2] 的三大语文科日子 (构成 2+1=3 绝不浪费新科目名额)
        const mergeScoreA = cntA === 2 ? 0 : cntA === 0 ? 1 : 2;
        const mergeScoreB = cntB === 2 ? 0 : cntB === 0 ? 1 : 2;
        if (mergeScoreA !== mergeScoreB) return mergeScoreA - mergeScoreB;
      } else {
        const subRankA = cntA > 0 ? 1 : 0;
        const subRankB = cntB > 0 ? 1 : 0;
        if (subRankA !== subRankB) return subRankA - subRankB;
      }

      // Prefer days still strictly under maxSubjects when opening a new subject on that day
      if (cntA === 0 && cntB === 0) {
        const overA = infoA.distinctCount >= capSubjects ? 1 : 0;
        const overB = infoB.distinctCount >= capSubjects ? 1 : 0;
        if (overA !== overB) return overA - overB;
      }

      const loadA = teachers.length > 0 ? Math.max(...teachers.map((t) => getEffectiveTeacherDayLoad(t, dayA))) : 0;
      const loadB = teachers.length > 0 ? Math.max(...teachers.map((t) => getEffectiveTeacherDayLoad(t, dayB))) : 0;

      // Parity alignment for odd-length blocks ([1] non-merge or [3]) AND even [2]-blocks!
      let parityBiasA = 0;
      let parityBiasB = 0;
      const getSessionEmptyStats = (d: DayOfWeek): Array<{ totalEmpty: number; runs: number[] }> => {
        const allReg = getGradeDaySlots(block.grade, d, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        const stats: Array<{ totalEmpty: number; runs: number[] }> = [];
        for (const sess of [allReg.filter((s) => s.endMinutes <= 585), allReg.filter((s) => s.startMinutes >= 615)]) {
          let totalEmpty = 0;
          const runs: number[] = [];
          let run = 0;
          for (const sl of sess) {
            if (grid[block.grade][d][sl.slotId] === null) {
              totalEmpty++;
              run++;
            } else {
              if (run > 0) runs.push(run);
              run = 0;
            }
          }
          if (run > 0) runs.push(run);
          stats.push({ totalEmpty, runs });
        }
        return stats;
      };
      if (block.length % 2 === 1) {
        const scoreOdd = (d: DayOfWeek) => {
          const stats = getSessionEmptyStats(d);
          // Only give [3]-block bonus if a session has a contiguous 3-run (e.g., W3-5 after W2 PJ) or odd-sized remainder >= 3
          if (block.length === 3) {
            if (stats.some((st) => st.runs.some((r) => r === 3))) return -10.0;
            if (stats.some((st) => st.totalEmpty % 2 === 1 && st.runs.some((r) => r >= 3))) return -5.0;
            return 0;
          }
          return stats.some((st) => st.runs.some((r) => r >= block.length && r % 2 === 1))
            ? -4.0
            : 0;
        };
        parityBiasA = scoreOdd(dayA);
        parityBiasB = scoreOdd(dayB);
      } else if (block.length === 2) {
        const scoreEven = (d: DayOfWeek) => {
          const stats = getSessionEmptyStats(d);
          return stats.some((st) => st.totalEmpty % 2 === 0 && st.runs.some((r) => r >= 2 && r % 2 === 0)) ? -2.5 : 0;
        };
        parityBiasA = scoreEven(dayA);
        parityBiasB = scoreEven(dayB);
      }

      // Prioritize Friday when Friday is light / close to lowest day load
      const friBiasA = dayA === 'JUMAAT' && maxWeekly >= 24 ? -0.45 : 0;
      const friBiasB = dayB === 'JUMAAT' && maxWeekly >= 24 ? -0.45 : 0;

      // For heavy teachers (>=25w), weight daily load strongly so light days (3-4w) fill before heavy days reach 6-7w
      const loadWeight = maxWeekly >= 25 ? 1.8 : 1.0;

      // Gentle tie-breaker toward fewer distinct subjects on that day
      const subjTieA = cntA === 0 ? infoA.distinctCount * 0.15 : 0;
      const subjTieB = cntB === 0 ? infoB.distinctCount * 0.15 : 0;

      return (loadA * loadWeight + parityBiasA + friBiasA + subjTieA + dayNoise[dayA]) - (loadB * loadWeight + parityBiasB + friBiasB + subjTieB + dayNoise[dayB]);
    });
  };

  // Helper: Check PJ day & PK same-day-as-PJ constraints
  const getScheduledPJDaysForGrade = (grade: number): DayOfWeek[] => {
    return DAYS_OF_WEEK.filter((d) =>
      Object.values(grid[grade]?.[d] || {}).some((c) => c && c.subjectCode.toUpperCase() === 'PJ')
    );
  };

  const gradeHasPJ = (grade: number): boolean =>
    cleanMatrix.some((r) => r.subjectCode.toUpperCase() === 'PJ' && Number(r.periods[grade] || 0) > 0);

  const getScheduledPKDaysForGrade = (grade: number): DayOfWeek[] => {
    return DAYS_OF_WEEK.filter((d) =>
      Object.values(grid[grade]?.[d] || {}).some((c) => c && c.subjectCode.toUpperCase() === 'PK')
    );
  };

  const isDayAllowedForSubject = (grade: number, day: DayOfWeek, subjectCode: string): boolean => {
    const code = subjectCode.trim().toUpperCase();
    if (code === 'PK' && gradeHasPJ(grade)) {
      return getScheduledPJDaysForGrade(grade).includes(day);
    }
    return true;
  };

  const canPlacePJOnDay = (grade: number, day: DayOfWeek, strictYear1Gap: boolean): boolean => {
    const existingPjDays = getScheduledPJDaysForGrade(grade);
    if (existingPjDays.includes(day)) return false;
    if (grade >= 2 || strictYear1Gap) {
      return !isPJConsecutiveDayViolated(Math.max(2, grade), existingPjDays, day);
    }
    return true;
  };

  // --------------------------------------------------------------------------
  // STEP 3: SCHEDULE ALL BLOCKS WITH STRICT DAILY CAPS & COMPACT SUBJECT GROUPING
  // --------------------------------------------------------------------------
  let adjustedForW2Pj = false;
  for (let bIndex = 0; bIndex < blocks.length; bIndex++) {
    // Once all Priority 1 PJ blocks finish, compensate zero-slack 50-slot classes that received PJ at W2:
    // Every W2 PJ isolates W1 / forces 2 extra odd blocks in that morning session (+2 odd parity needed),
    // so converting ONE [2]-block of BI (or BC/BM if needed) into two [1] blocks at Priority 6 keeps
    // PSV/RBT/SEJ/MT/SN/PM-PAI 100% intact doubles with 0 fragmentation & <= 6 subjects/day!
    if (!adjustedForW2Pj && blocks[bIndex].length === 1 && blocks[bIndex].priority > 1) {
      adjustedForW2Pj = true;
      let addedSplit = false;
      [4, 5, 6].forEach((grade) => {
        const w2PjCount = DAYS_OF_WEEK.filter((d) => grid[grade]?.[d]?.['W2']?.subjectCode === 'PJ').length;
        if (w2PjCount <= 0) return;
        const totalAcademicP = blocks
          .slice(bIndex)
          .filter((bk) => bk.grade === grade)
          .reduce((acc, bk) => acc + bk.length, 0) +
          DAYS_OF_WEEK.filter((d) => grid[grade]?.[d]?.['W1']?.subjectCode === 'PJ' || grid[grade]?.[d]?.['W2']?.subjectCode === 'PJ').length;
        // Also add PN (1) => 49 academic + 1 PN = 50 slots
        if (totalAcademicP < 48) return;

        for (let k = 0; k < w2PjCount; k++) {
          let splitIdx = -1;
          for (const prefSub of ['BI', 'BC', 'BM']) {
            splitIdx = blocks.findIndex(
              (bk, idx) => idx >= bIndex && bk.grade === grade && bk.subjectCode === prefSub && bk.length === 2
            );
            if (splitIdx !== -1) break;
          }
          if (splitIdx !== -1) {
            const orig = blocks[splitIdx];
            blocks.splice(
              splitIdx,
              1,
              { ...orig, id: `${orig.id}_w2a`, length: 1, priority: 8, allowUnmergedSingle: true },
              { ...orig, id: `${orig.id}_w2b`, length: 1, priority: 8, allowUnmergedSingle: true }
            );
            addedSplit = true;
          }
        }
      });
      if (addedSplit) {
        const tail = blocks.slice(bIndex).sort((a, b) => a.priority - b.priority);
        blocks.splice(bIndex, tail.length, ...tail);
      }
    }

    const block = blocks[bIndex];
    let placed = false;

    const teachers = parseTeacherCodes(block.teacherCode);
    const maxTeacherWeekly = Math.max(0, ...teachers.map((t) => teacherTotalWorkload.get(t) || 0));
    const personalCap = Math.min(7, getTeacherPersonalDailyCap(maxTeacherWeekly));
    const baseMaxSubjects = getMaxSubjectsPerDay(block.grade);

    // Special dedicated PJ loop: Strictly Period 1 (W1) first across all valid days -> Period 2 (W2) overflow
    if (block.subjectCode === 'PJ') {
      const pjCapStages = [
        { cap: Math.min(7, Math.max(4, personalCap)), allowOver7: false, strictY1Gap: true, maxSubjects: baseMaxSubjects },
        { cap: 7, allowOver7: false, strictY1Gap: true, maxSubjects: baseMaxSubjects },
        { cap: 7, allowOver7: false, strictY1Gap: false, maxSubjects: baseMaxSubjects },
        { cap: 8, allowOver7: true, strictY1Gap: false, maxSubjects: baseMaxSubjects },
        { cap: 8, allowOver7: true, strictY1Gap: false, maxSubjects: baseMaxSubjects + 1 },
      ];

      for (const stage of pjCapStages) {
        if (placed) break;
        const daysOrdered = sortCandidateDaysForBlock([...DAYS_OF_WEEK], block, stage.maxSubjects);

        // Pass 1: Check W1 across ALL valid candidate days FIRST!
        // Pass 2: Check W2 across ALL valid candidate days ONLY if W1 could not take it!
        for (const targetSlotId of ['W1', 'W2'] as const) {
          if (placed) break;

          for (const day of daysOrdered) {
            if (!canPlacePJOnDay(block.grade, day, stage.strictY1Gap)) continue;

            const info = getGradeDayRegularInfo(block.grade, day, 'PJ');
            if (
              !canAddSubjectToClassDay(info.lessonsList, 'PJ', 1, block.grade, {
                maxSubjectsOverride: stage.maxSubjects,
              })
            ) {
              continue;
            }

            const allSlots = getGradeDaySlots(block.grade, day, academicYear);
            const targetSlot = allSlots.find((s) => s.slotId === targetSlotId);
            if (!targetSlot) continue;
            if (grid[block.grade][day][targetSlot.slotId] !== null) continue;

            if (
              isSlotFreeForTeacher(block.teacherCode, day, [targetSlot], 'PJ', block.grade, {
                dailyCapOverride: stage.cap,
                enforceBreaks: stage.cap <= 7,
                allowSingleDayOver7: stage.allowOver7,
              })
            ) {
              bookSlots(block.grade, day, [targetSlot], {
                subjectId: block.id,
                subjectCode: 'PJ',
                subjectName: block.subjectName,
                teacherCode: block.teacherCode,
              });
              placed = true;
              break;
            }
          }
        }
      }
    } else {
      // Non-PJ Subjects: Two-Step Daily Cap Preference + Compact Distinct Subject Cap (4 for T1-3, 6 for T4-6)
      // Stages 1-6 strictly enforce baseMaxSubjects (4 for Tahap 1, 6 for Tahap 2) with Day-Capacity Feasibility check;
      // Stages 7-8 allow +1 distinct subject overflow ONLY when mathematically needed so ZERO academic slots are left empty!
      const overflowMaxSubjects = baseMaxSubjects + 1;
      const stage1Cap = Math.max(personalCap, block.length >= 3 ? Math.min(7, block.length + 1) : personalCap);
      // HARD RECESS PARTITION: allowCrossRecess is ALWAYS false in every stage!
      const capStages = [
        { dailyCap: stage1Cap, enforceBreaks: true, allowCrossRecess: false, allowOver7: false, strictY1P4: true, maxSubjects: baseMaxSubjects, preferMergeOnly: true, checkFeasible: true },
        { dailyCap: stage1Cap, enforceBreaks: true, allowCrossRecess: false, allowOver7: false, strictY1P4: true, maxSubjects: baseMaxSubjects, preferMergeOnly: false, checkFeasible: true },
        { dailyCap: 7, enforceBreaks: true, allowCrossRecess: false, allowOver7: false, strictY1P4: true, maxSubjects: baseMaxSubjects, preferMergeOnly: true, checkFeasible: true },
        { dailyCap: 7, enforceBreaks: false, allowCrossRecess: false, allowOver7: false, strictY1P4: false, maxSubjects: baseMaxSubjects, preferMergeOnly: false, checkFeasible: true },
        { dailyCap: 8, enforceBreaks: false, allowCrossRecess: false, allowOver7: true, strictY1P4: false, maxSubjects: baseMaxSubjects, preferMergeOnly: false, checkFeasible: false },
        { dailyCap: 7, enforceBreaks: false, allowCrossRecess: false, allowOver7: false, strictY1P4: false, maxSubjects: baseMaxSubjects, preferMergeOnly: false, checkFeasible: false },
        { dailyCap: 8, enforceBreaks: false, allowCrossRecess: false, allowOver7: true, strictY1P4: false, maxSubjects: baseMaxSubjects, preferMergeOnly: false, checkFeasible: false },
        { dailyCap: 7, enforceBreaks: true, allowCrossRecess: false, allowOver7: false, strictY1P4: true, maxSubjects: overflowMaxSubjects, preferMergeOnly: false, checkFeasible: false },
        { dailyCap: 8, enforceBreaks: false, allowCrossRecess: false, allowOver7: true, strictY1P4: false, maxSubjects: overflowMaxSubjects, preferMergeOnly: false, checkFeasible: false },
      ];

      const isMajorSingleBlock = block.length === 1 && isMajorLanguageSubject(block.subjectCode) && !block.allowUnmergedSingle;
      const remainingSubjectPeriodsInGrade = new Map<string, number>();
      for (let ri = bIndex; ri < blocks.length; ri++) {
        const rb = blocks[ri];
        if (rb.grade !== block.grade) continue;
        const rc = rb.subjectCode.toUpperCase();
        remainingSubjectPeriodsInGrade.set(rc, (remainingSubjectPeriodsInGrade.get(rc) || 0) + rb.length);
      }

      for (const stage of capStages) {
        if (placed) break;
        const daysOrder = sortCandidateDaysForBlock([...DAYS_OF_WEEK], block, stage.maxSubjects);

        for (const day of daysOrder) {
          if (placed) break;
          if (!isDayAllowedForSubject(block.grade, day, block.subjectCode)) continue;

          const dayInfo = getGradeDayRegularInfo(block.grade, day, block.subjectCode);

          // 三大语文科单节 [1] 在优先阶段仅允许并入已有连续 [2] 的日子 (构成 2+1=3 分离，绝不 3 连堂)
          if (
            stage.preferMergeOnly &&
            isMajorSingleBlock &&
            dayInfo.existingPositions.length === 0 &&
            DAYS_OF_WEEK.some((d) => getGradeDayRegularInfo(block.grade, d, block.subjectCode).existingPositions.length === 2)
          ) {
            continue;
          }

          const w1EmptyWithW2Pj =
            stage.strictY1P4 &&
            block.length >= 2 &&
            grid[block.grade]?.[day]?.['W1'] === null &&
            grid[block.grade]?.[day]?.['W2']?.subjectCode === 'PJ';
          const effectiveStageMaxSubjects = w1EmptyWithW2Pj
            ? Math.max(1, stage.maxSubjects - 1)
            : stage.maxSubjects;

          if (
            !canAddSubjectToClassDay(dayInfo.lessonsList, block.subjectCode, block.length, block.grade, {
              maxSubjectsOverride: effectiveStageMaxSubjects,
              existingPeriodPositions: dayInfo.existingPositions,
            })
          ) {
            continue;
          }

          const allSlots = getGradeDaySlots(block.grade, day, academicYear);
          const candidateSlots = allSlots.filter(
            (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
          );

          if (
            stage.checkFeasible &&
            !canSafelyAssignBlockToDay({
              dayMaxPeriods: candidateSlots.length,
              currentDayLessons: dayInfo.lessonsList,
              candidateSubjectCode: block.subjectCode,
              blockLength: block.length,
              classLevel: block.grade,
              maxSubjectsOverride: effectiveStageMaxSubjects,
              remainingSubjectPeriodsInWeek: remainingSubjectPeriodsInGrade,
            })
          ) {
            continue;
          }

          const validSlots = block.isMorningOnly
            ? candidateSlots.filter((s) => s.endMinutes <= 585)
            : candidateSlots;

          const numCandidates = validSlots.length - block.length + 1;
          if (numCandidates <= 0) continue;

          // Score & order slot indices: prefer non-cross-recess and avoid splitting an even empty run into isolated 1-slot holes!
          const slotIndices = Array.from({ length: numCandidates }, (_, i) => i);
          if (block.length >= 2) {
            slotIndices.sort((i1, i2) => {
              const sg1 = validSlots.slice(i1, i1 + block.length);
              const sg2 = validSlots.slice(i2, i2 + block.length);
              const cross1 = sg1[0].endMinutes <= 585 && sg1[sg1.length - 1].startMinutes >= 615 ? 1 : 0;
              const cross2 = sg2[0].endMinutes <= 585 && sg2[sg2.length - 1].startMinutes >= 615 ? 1 : 0;
              if (cross1 !== cross2) return cross1 - cross2;

              // Count odd-slot islands created BEFORE sIdx or AFTER sIdx+length within the same session (morning/afternoon)
              const islandScore = (startIdx: number) => {
                const sFirst = validSlots[startIdx];
                const isMorn = sFirst.endMinutes <= 585;
                let leftEmpty = 0;
                for (let k = startIdx - 1; k >= 0; k--) {
                  if ((validSlots[k].endMinutes <= 585) !== isMorn) break;
                  if (grid[block.grade][day][validSlots[k].slotId] !== null) break;
                  leftEmpty++;
                }
                let rightEmpty = 0;
                for (let k = startIdx + block.length; k < validSlots.length; k++) {
                  if ((validSlots[k].endMinutes <= 585) !== isMorn) break;
                  if (grid[block.grade][day][validSlots[k].slotId] !== null) break;
                  rightEmpty++;
                }
                const contiguousRunLen = leftEmpty + block.length + rightEmpty;
                // Strongly avoid leaving a standalone 1-slot hole on an edge when touching another side leaves 0 holes
                let penalty = 0;
                if (block.length % 2 === 1 && contiguousRunLen % 2 === 0) penalty += 6; // e.g., [3]-block prefers odd run (3 or 5) over cutting an even run (4)!
                if (block.length === 2 && (leftEmpty + rightEmpty) % 2 === 1) penalty += 3; // [2]-block prefers even empty run (2/4/6) over stranding 1 hole in an odd run (3/5)
                if (leftEmpty === 1 && rightEmpty > 0) penalty += 3;
                if (rightEmpty === 1 && leftEmpty > 0) penalty += 3;
                if (leftEmpty % 2 === 1 && rightEmpty % 2 === 1) penalty += 4;
                if (leftEmpty === 0 || rightEmpty === 0) penalty -= 1; // pack snugly against start/end/existing block
                // Preserve morning W1/W2 slots for PJ (Priority 1 single placed in tier 3) when grade still needs PJ
                if (gradeHasPJ(block.grade)) {
                  const pjTarget = Number(cleanMatrix.find((r) => r.subjectCode.toUpperCase() === 'PJ')?.periods[block.grade] || 0);
                  const pjDone = getScheduledPJDaysForGrade(block.grade).length;
                  if (pjDone < pjTarget) {
                    const touchesW1W2 = validSlots.slice(startIdx, startIdx + block.length).some((s) => s.slotId === 'W1' || s.slotId === 'W2');
                    if (touchesW1W2) penalty += 5;
                  }
                }
                return penalty;
              };

              const pen1 = islandScore(i1);
              const pen2 = islandScore(i2);
              if (pen1 !== pen2) return pen1 - pen2;

              return ((i1 + attemptSeed + bIndex) % numCandidates) - ((i2 + attemptSeed + bIndex) % numCandidates);
            });
          } else if (dayInfo.existingPositions.length === 2) {
            // For 3-period language day (2 + 1 separated): NEVER place adjacent to existing [2]; prefer opposite side of Recess!
            const existingFirstSlot = dayInfo.regularSlots[dayInfo.existingPositions[0]];
            const existingIsMorning = existingFirstSlot ? existingFirstSlot.endMinutes <= 585 : true;
            slotIndices.sort((i1, i2) => {
              const opp1 = (validSlots[i1].endMinutes <= 585) !== existingIsMorning ? 0 : 1;
              const opp2 = (validSlots[i2].endMinutes <= 585) !== existingIsMorning ? 0 : 1;
              if (opp1 !== opp2) return opp1 - opp2;
              return ((i1 + attemptSeed + bIndex) % numCandidates) - ((i2 + attemptSeed + bIndex) % numCandidates);
            });
          } else if (dayInfo.existingPositions.length === 1) {
            // 1 + 1 pair: merge right next to existing single slot of the same subject
            slotIndices.sort((i1, i2) => {
              const adj1 = Math.abs(dayInfo.existingPositions[0] - i1) === 1 ? 1 : 0;
              const adj2 = Math.abs(dayInfo.existingPositions[0] - i2) === 1 ? 1 : 0;
              if (adj1 !== adj2) return adj2 - adj1;
              return ((i1 + attemptSeed + bIndex) % numCandidates) - ((i2 + attemptSeed + bIndex) % numCandidates);
            });
          } else {
            // For standalone single blocks: place snugly against an edge of a contiguous empty run so [2]-runs don't get chopped into 1-slot holes!
            slotIndices.sort((i1, i2) => {
              const singleHolePen = (idx: number) => {
                const sFirst = validSlots[idx];
                const isMorn = sFirst.endMinutes <= 585;
                let leftEmpty = 0;
                for (let k = idx - 1; k >= 0; k--) {
                  if ((validSlots[k].endMinutes <= 585) !== isMorn) break;
                  if (grid[block.grade][day][validSlots[k].slotId] !== null) break;
                  leftEmpty++;
                }
                let rightEmpty = 0;
                for (let k = idx + 1; k < validSlots.length; k++) {
                  if ((validSlots[k].endMinutes <= 585) !== isMorn) break;
                  if (grid[block.grade][day][validSlots[k].slotId] !== null) break;
                  rightEmpty++;
                }
                const contiguousRunLen = leftEmpty + 1 + rightEmpty;
                let pen = 0;
                if (contiguousRunLen % 2 === 0) pen += 6; // strongly avoid chopping an even contiguous run into an odd remainder!
                if (leftEmpty > 0 && rightEmpty > 0) pen += 4; // never cut through middle of an empty run
                if (leftEmpty % 2 === 1 && rightEmpty % 2 === 1) pen += 4;
                if (leftEmpty === 1 || rightEmpty === 1) pen += 2;
                const hasW2PjDay = grid[block.grade]?.[day]?.['W2']?.subjectCode === 'PJ';
                if (hasW2PjDay && sFirst.slotId === 'W1') {
                  if (block.subjectCode === 'PK' || block.subjectCode === 'MZ') pen -= 25;
                  else if (block.allowUnmergedSingle) pen += 25;
                }
                return pen;
              };
              const p1 = singleHolePen(i1);
              const p2 = singleHolePen(i2);
              if (p1 !== p2) return p1 - p2;
              return ((i1 + attemptSeed * 3 + bIndex) % numCandidates) - ((i2 + attemptSeed * 3 + bIndex) % numCandidates);
            });
          }

          for (const sIdx of slotIndices) {
            const slotGroup = validSlots.slice(sIdx, sIdx + block.length);
            if (!slotGroup.every((s) => grid[block.grade][day][s.slotId] === null)) continue;

            if (!stage.allowCrossRecess && block.length >= 2) {
              const s1 = slotGroup[0];
              const sEnd = slotGroup[slotGroup.length - 1];
              if (s1.endMinutes <= 585 && sEnd.startMinutes >= 615) continue;
            }

            // In Stage 1 (strictest pass), odd-length blocks ([3] or standalone [1]) strictly avoid chopping an EVEN-length contiguous empty run!
            if (stage.preferMergeOnly && (block.length === 3 || (block.length === 1 && !isMajorSingleBlock))) {
              const isMornSlot = slotGroup[0].endMinutes <= 585;
              let runLen = block.length;
              for (let k = sIdx - 1; k >= 0; k--) {
                if ((validSlots[k].endMinutes <= 585) !== isMornSlot) break;
                if (grid[block.grade][day][validSlots[k].slotId] !== null) break;
                runLen++;
              }
              for (let k = sIdx + block.length; k < validSlots.length; k++) {
                if ((validSlots[k].endMinutes <= 585) !== isMornSlot) break;
                if (grid[block.grade][day][validSlots[k].slotId] !== null) break;
                runLen++;
              }
              if (runLen % 2 === 0) continue;
            }

            const candidatePositions = slotGroup.map((sg) =>
              dayInfo.regularSlots.findIndex((rs) => rs.slotId === sg.slotId)
            );
            if (
              !canAddSubjectToClassDay(dayInfo.lessonsList, block.subjectCode, block.length, block.grade, {
                maxSubjectsOverride: stage.maxSubjects,
                existingPeriodPositions: dayInfo.existingPositions,
                candidatePeriodPositions: candidatePositions,
              })
            ) {
              continue;
            }

            if (
              !isSlotFreeForTeacher(block.teacherCode, day, slotGroup, block.subjectCode, block.grade, {
                dailyCapOverride: stage.dailyCap,
                enforceBreaks: stage.enforceBreaks,
                allowSingleDayOver7: stage.allowOver7,
              })
            ) {
              continue;
            }

            // Year 1 Period 4 (W4) anti-repetition check (KP2027 Tahun 1 only)
            if (isKP2027Year1 && block.grade === 1 && slotGroup.some((s) => s.slotId === 'W4')) {
              const existingYear1W4 = DAYS_OF_WEEK.map((d) => {
                const cell = grid[1]?.[d]?.['W4'];
                return cell ? { day: d, subjectCode: cell.subjectCode, teacherId: cell.teacherCode } : null;
              }).filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;

              if (
                !canAssignYear1Period4(
                  1,
                  4,
                  block.subjectCode,
                  block.teacherCode,
                  existingYear1W4,
                  stage.strictY1P4
                )
              ) {
                continue;
              }
            }

            bookSlots(block.grade, day, slotGroup, {
              subjectId: block.id,
              subjectCode: block.subjectCode,
              subjectName: block.subjectName,
              teacherCode: block.teacherCode,
              ...(block.secondaryTeacherCode
                ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                : {}),
            });

            placed = true;
            break;
          }
        }
      }
    }

    // Tier 2.5: Generalized Same-Day Slide-Open for [2]-blocks (unites any two empty slots separated by intact blocks)
    if (!placed && block.length === 2 && block.subjectCode !== 'PJ') {
      const daysOrder = sortCandidateDaysForBlock([...DAYS_OF_WEEK], block, baseMaxSubjects);
      for (const day of daysOrder) {
        if (placed) break;
        const dayInfo = getGradeDayRegularInfo(block.grade, day, block.subjectCode);
        if (
          !canAddSubjectToClassDay(dayInfo.lessonsList, block.subjectCode, block.length, block.grade, {
            maxSubjectsOverride: baseMaxSubjects + 1,
            existingPeriodPositions: dayInfo.existingPositions,
          })
        ) {
          continue;
        }

        const allSlots = getGradeDaySlots(block.grade, day, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        const sessions = block.isMorningOnly
          ? [allSlots.filter((s) => s.endMinutes <= 585)]
          : [allSlots.filter((s) => s.endMinutes <= 585), allSlots.filter((s) => s.startMinutes >= 615)];

        for (const sess of sessions) {
          if (placed) break;
          // Find any empty e1 and empty e2 > e1+1 with all slots strictly between e1..e2 occupied & safely shiftable together
          for (let e1 = 0; e1 < sess.length; e1++) {
            if (placed) break;
            if (grid[block.grade][day][sess[e1].slotId] !== null) continue;
            for (let e2 = e1 + 2; e2 < sess.length; e2++) {
              if (placed) break;
              if (grid[block.grade][day][sess[e2].slotId] !== null) continue;
              const unitSlots = sess.slice(e1 + 1, e2);
              if (unitSlots.some((s) => grid[block.grade][day][s.slotId] === null)) continue;
              const uCells = unitSlots.map((s) => grid[block.grade][day][s.slotId]!);
              if (uCells.some((c) => c.isLocked || c.subjectCode === 'PJ')) continue;
              // Ensure outer neighbors don't merge/split an identical consecutive run across e1 or e2
              const leftNeighbor = e1 > 0 ? grid[block.grade][day][sess[e1 - 1].slotId] : null;
              const rightNeighbor = e2 + 1 < sess.length ? grid[block.grade][day][sess[e2 + 1].slotId] : null;
              if (leftNeighbor && leftNeighbor.subjectCode === uCells[0].subjectCode) continue;
              if (rightNeighbor && rightNeighbor.subjectCode === uCells[uCells.length - 1].subjectCode) continue;

              // Try BOTH directions: shift unit LEFT into [e1..e2-2] (pair at [e2-1, e2]) OR shift RIGHT into [e1+2..e2] (pair at [e1, e1+1])
              const attempts = [
                { destUnitSlots: sess.slice(e1, e2 - 1), targetPair: sess.slice(e2 - 1, e2 + 1) },
                { destUnitSlots: sess.slice(e1 + 2, e2 + 1), targetPair: sess.slice(e1, e1 + 2) },
              ];

              for (const att of attempts) {
                const { destUnitSlots, targetPair } = att;
                if (isKP2027Year1 && block.grade === 1 && (destUnitSlots.some((s) => s.slotId === 'W4') || targetPair.some((s) => s.slotId === 'W4'))) {
                  continue;
                }
                // Check cross-recess integrity for any shifted PM/PAI double block
                const breaksPmCrossRecess = uCells.some((c, idx) => {
                  if (c.subjectCode !== 'PM/PAI') return false;
                  const destS = destUnitSlots[idx];
                  const hasNextSame = idx + 1 < uCells.length && uCells[idx + 1].subjectCode === 'PM/PAI';
                  return hasNextSame && destS.endMinutes <= 585 && destUnitSlots[idx + 1].startMinutes >= 615;
                });
                if (breaksPmCrossRecess) continue;

                unbookSlots(block.grade, day, unitSlots);
                const canShift = unitSlots.every((_us, idx) =>
                  isSlotFreeForTeacher(uCells[idx].teacherCode, day, [destUnitSlots[idx]], uCells[idx].subjectCode, block.grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  })
                );
                if (!canShift) {
                  unitSlots.forEach((s, idx) => bookSlots(block.grade, day, [s], uCells[idx]));
                  continue;
                }
                destUnitSlots.forEach((s, idx) => bookSlots(block.grade, day, [s], uCells[idx]));

                const newPos = targetPair.map((sg) => dayInfo.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
                const newInfo = getGradeDayRegularInfo(block.grade, day, block.subjectCode);
                if (
                  canAddSubjectToClassDay(newInfo.lessonsList, block.subjectCode, 2, block.grade, {
                    maxSubjectsOverride: baseMaxSubjects + 1,
                    existingPeriodPositions: newInfo.existingPositions,
                    candidatePeriodPositions: newPos,
                  }) &&
                  isSlotFreeForTeacher(block.teacherCode, day, targetPair, block.subjectCode, block.grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  })
                ) {
                  bookSlots(block.grade, day, targetPair, {
                    subjectId: block.id,
                    subjectCode: block.subjectCode,
                    subjectName: block.subjectName,
                    teacherCode: block.teacherCode,
                    ...(block.secondaryTeacherCode
                      ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                      : {}),
                  });
                  placed = true;
                  break;
                } else {
                  unbookSlots(block.grade, day, destUnitSlots);
                  unitSlots.forEach((s, idx) => bookSlots(block.grade, day, [s], uCells[idx]));
                }
              }
            }
          }
        }
      }
    }

    // Tier 3: Safe Slot Swap within class (STRICTLY preserves <= 8.0, max 1 day > 7.0, compact subject caps & PJ rules!)
    if (!placed) {
      const swapMaxSubjects = baseMaxSubjects + 1;
      const daysOrder = sortCandidateDaysForBlock([...DAYS_OF_WEEK], block, swapMaxSubjects);

      for (const day of daysOrder) {
        if (placed) break;
        if (block.subjectCode === 'PJ' && !canPlacePJOnDay(block.grade, day, false)) continue;
        if (!isDayAllowedForSubject(block.grade, day, block.subjectCode)) continue;

        const allSlots = getGradeDaySlots(block.grade, day, academicYear);
        const candidateSlots = allSlots.filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        let validSlots = candidateSlots;
        if (block.subjectCode === 'PJ') {
          validSlots = [
            candidateSlots.find((s) => s.slotId === 'W1'),
            candidateSlots.find((s) => s.slotId === 'W2'),
          ].filter(Boolean) as SlotTimeInfo[];
        } else if (block.isMorningOnly) {
          validSlots = candidateSlots.filter((s) => s.endMinutes <= 585);
        }

        for (let sIdx = 0; sIdx <= validSlots.length - block.length; sIdx++) {
          const slotGroup = validSlots.slice(sIdx, sIdx + block.length);
          const cells = slotGroup.map((s) => grid[block.grade][day][s.slotId]);
          if (
            cells.some(
              (c) =>
                !c ||
                c.isLocked ||
                c.subjectCode === 'PM/PAI' ||
                c.subjectCode.toUpperCase() === block.subjectCode.toUpperCase() ||
                (c.subjectCode.toUpperCase() === 'PJ' && getScheduledPKDaysForGrade(block.grade).includes(day))
            )
          ) {
            continue;
          }

          // Never evict half of an existing consecutive [2]/[3] block (prevents breaking SEJ/MT/PSV/RBT/languages!)
          const evictsPartOfDouble = slotGroup.some((sg, i) => {
            const c = cells[i];
            if (!c) return false;
            const rIdx = candidateSlots.findIndex((cs) => cs.slotId === sg.slotId);
            const prevOut =
              rIdx > 0 &&
              !slotGroup.some((x) => x.slotId === candidateSlots[rIdx - 1].slotId) &&
              grid[block.grade][day][candidateSlots[rIdx - 1].slotId]?.subjectCode === c.subjectCode;
            const nextOut =
              rIdx + 1 < candidateSlots.length &&
              !slotGroup.some((x) => x.slotId === candidateSlots[rIdx + 1].slotId) &&
              grid[block.grade][day][candidateSlots[rIdx + 1].slotId]?.subjectCode === c.subjectCode;
            return prevOut || nextOut;
          });
          if (evictsPartOfDouble) continue;

          if (block.subjectCode === 'PM/PAI' && block.length === 2) {
            const s1 = slotGroup[0];
            const sEnd = slotGroup[slotGroup.length - 1];
            if (s1.endMinutes <= 585 && sEnd.startMinutes >= 615) continue;
          }

          unbookSlots(block.grade, day, slotGroup);

          const excludeSet = new Set(slotGroup.map((sg) => sg.slotId));
          const dayInfo = getGradeDayRegularInfo(block.grade, day, block.subjectCode, excludeSet);
          const candPos = slotGroup.map((sg) => dayInfo.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));

          const t3Y1W4Ok =
            !(isKP2027Year1 && block.grade === 1 && slotGroup.some((s) => s.slotId === 'W4')) ||
            canAssignYear1Period4(
              1,
              4,
              block.subjectCode,
              block.teacherCode,
              DAYS_OF_WEEK.filter((d) => d !== day)
                .map((d) => {
                  const cw4 = grid[1]?.[d]?.['W4'];
                  return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
                })
                .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
              false
            );

          if (
            !t3Y1W4Ok ||
            !canAddSubjectToClassDay(dayInfo.lessonsList, block.subjectCode, block.length, block.grade, {
              maxSubjectsOverride: swapMaxSubjects,
              existingPeriodPositions: dayInfo.existingPositions,
              candidatePeriodPositions: candPos,
            }) ||
            !isSlotFreeForTeacher(block.teacherCode, day, slotGroup, block.subjectCode, block.grade, {
              dailyCapOverride: 8,
              enforceBreaks: false,
              allowSingleDayOver7: true,
            })
          ) {
            slotGroup.forEach((s, idx) => {
              if (cells[idx]) bookSlots(block.grade, day, [s], cells[idx]!);
            });
            continue;
          }

          let allEvictedMoved = true;
          const movedCells: Array<{ day: DayOfWeek; slot: SlotTimeInfo; cell: TimetableCell }> = [];

          // If both evicted cells belong to the same consecutive [2]-block, move them INTACT as a [2]-block onto altDay!
          if (slotGroup.length === 2 && cells[0]!.subjectCode === cells[1]!.subjectCode) {
            let pairMoved = false;
            const pairCell = cells[0]!;
            const altDaysSorted = sortCandidateDaysForBlock(
              DAYS_OF_WEEK.filter((d) => d !== day),
              { ...block, teacherCode: pairCell.teacherCode, subjectCode: pairCell.subjectCode, length: 2 },
              swapMaxSubjects
            );

            for (const altDay of altDaysSorted) {
              if (pairMoved) break;
              const altSlots = getGradeDaySlots(block.grade, altDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              const altInfo = getGradeDayRegularInfo(block.grade, altDay, pairCell.subjectCode);
              for (let j = 0; j < altSlots.length - 1; j++) {
                const pairAlt = [altSlots[j], altSlots[j + 1]];
                if (pairAlt.some((s) => grid[block.grade][altDay][s.slotId] !== null)) continue;
                if (pairAlt[0].endMinutes <= 585 && pairAlt[1].startMinutes >= 615) continue;
                const pairPos = pairAlt.map((sg) => altInfo.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));

                const pairY1W4Ok =
                  !(isKP2027Year1 && block.grade === 1 && pairAlt.some((s) => s.slotId === 'W4')) ||
                  canAssignYear1Period4(
                    1,
                    4,
                    pairCell.subjectCode,
                    pairCell.teacherCode,
                    DAYS_OF_WEEK.filter((d) => d !== altDay)
                      .map((d) => {
                        if (d === day && slotGroup.some((s) => s.slotId === 'W4')) {
                          return { day: d, subjectCode: block.subjectCode, teacherId: block.teacherCode };
                        }
                        const cw4 = grid[1]?.[d]?.['W4'];
                        return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
                      })
                      .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
                    false
                  );

                if (
                  pairY1W4Ok &&
                  canAddSubjectToClassDay(altInfo.lessonsList, pairCell.subjectCode, 2, block.grade, {
                    maxSubjectsOverride: swapMaxSubjects,
                    existingPeriodPositions: altInfo.existingPositions,
                    candidatePeriodPositions: pairPos,
                  }) &&
                  isSlotFreeForTeacher(pairCell.teacherCode, altDay, pairAlt, pairCell.subjectCode, block.grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  })
                ) {
                  bookSlots(block.grade, altDay, [pairAlt[0]], cells[0]!);
                  bookSlots(block.grade, altDay, [pairAlt[1]], cells[1]!);
                  movedCells.push({ day: altDay, slot: pairAlt[0], cell: cells[0]! });
                  movedCells.push({ day: altDay, slot: pairAlt[1], cell: cells[1]! });
                  pairMoved = true;
                  break;
                }
              }
            }
            allEvictedMoved = pairMoved;
          } else {
            for (let i = 0; i < slotGroup.length; i++) {
              const evictedCell = cells[i]!;
              let evictedPlaced = false;

              const altDaysSorted = sortCandidateDaysForBlock(
                DAYS_OF_WEEK.filter((d) => d !== day),
                { ...block, teacherCode: evictedCell.teacherCode, subjectCode: evictedCell.subjectCode, length: 1 },
                swapMaxSubjects
              );

              for (const altDay of altDaysSorted) {
                if (evictedPlaced) break;
                if (evictedCell.subjectCode === 'PJ' && !canPlacePJOnDay(block.grade, altDay, false)) continue;
                if (!isDayAllowedForSubject(block.grade, altDay, evictedCell.subjectCode)) continue;

                const altSlots = getGradeDaySlots(block.grade, altDay, academicYear).filter(
                  (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                );
                const filteredAltSlots =
                  evictedCell.subjectCode === 'PJ'
                    ? ([altSlots.find((s) => s.slotId === 'W1'), altSlots.find((s) => s.slotId === 'W2')].filter(Boolean) as SlotTimeInfo[])
                    : altSlots;

                const altInfo = getGradeDayRegularInfo(block.grade, altDay, evictedCell.subjectCode);

                for (const altS of filteredAltSlots) {
                  if (grid[block.grade][altDay][altS.slotId] !== null) continue;
                  const altPos = altInfo.regularSlots.findIndex((rs) => rs.slotId === altS.slotId);

                  const altSY1W4Ok =
                    !(isKP2027Year1 && block.grade === 1 && altS.slotId === 'W4') ||
                    canAssignYear1Period4(
                      1,
                      4,
                      evictedCell.subjectCode,
                      evictedCell.teacherCode,
                      DAYS_OF_WEEK.filter((d) => d !== altDay)
                        .map((d) => {
                          if (d === day && slotGroup.some((s) => s.slotId === 'W4')) {
                            return { day: d, subjectCode: block.subjectCode, teacherId: block.teacherCode };
                          }
                          const cw4 = grid[1]?.[d]?.['W4'];
                          return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
                        })
                        .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
                      false
                    );

                  if (
                    altSY1W4Ok &&
                    canAddSubjectToClassDay(altInfo.lessonsList, evictedCell.subjectCode, 1, block.grade, {
                      maxSubjectsOverride: swapMaxSubjects,
                      existingPeriodPositions: altInfo.existingPositions,
                      candidatePeriodPositions: [altPos],
                    }) &&
                    isSlotFreeForTeacher(evictedCell.teacherCode, altDay, [altS], evictedCell.subjectCode, block.grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    })
                  ) {
                    bookSlots(block.grade, altDay, [altS], evictedCell);
                    movedCells.push({ day: altDay, slot: altS, cell: evictedCell });
                    evictedPlaced = true;
                    break;
                  }
                }
              }

              if (!evictedPlaced) {
                allEvictedMoved = false;
                break;
              }
            }
          }

          if (allEvictedMoved) {
            const afterInfo = getGradeDayRegularInfo(block.grade, day, block.subjectCode);
            if (
              !canAddSubjectToClassDay(afterInfo.lessonsList, block.subjectCode, block.length, block.grade, {
                maxSubjectsOverride: swapMaxSubjects,
                existingPeriodPositions: afterInfo.existingPositions,
                candidatePeriodPositions: candPos,
              })
            ) {
              allEvictedMoved = false;
            }
          }

          if (allEvictedMoved) {
            bookSlots(block.grade, day, slotGroup, {
              subjectId: block.id,
              subjectCode: block.subjectCode,
              subjectName: block.subjectName,
              teacherCode: block.teacherCode,
              ...(block.secondaryTeacherCode
                ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                : {}),
            });
            placed = true;
            break;
          } else {
            movedCells.forEach((m) => unbookSlots(block.grade, m.day, [m.slot]));
            slotGroup.forEach((s, idx) => {
              if (cells[idx]) bookSlots(block.grade, day, [s], cells[idx]!);
            });
          }
        }
      }
    }

    // Tier 4: Split unplaced double/triple blocks — STRICTLY protect BC/SN/AM 3-period blocks and core doubles!
    const totalWeeklySub = getSubjectWeeklyTotal(block.grade, block.subjectCode);
    const upperSub = block.subjectCode.toUpperCase();
    const isProtectedThree =
      block.length === 3 &&
      (upperSub === 'BC' || upperSub === 'SN' || upperSub === 'EST' || upperSub === 'ESD' || upperSub === 'AM');
    const isProtectedDouble =
      isProtectedThree ||
      upperSub === 'PM/PAI' ||
      upperSub === 'PM' ||
      upperSub === 'PAI' ||
      upperSub === 'AM' ||
      upperSub === 'MT' ||
      upperSub === 'SN' ||
      (upperSub === 'BM' && totalWeeklySub <= 8) ||
      (['PSV', 'RBT', 'SEJ'].includes(upperSub) && totalWeeklySub === 2);
    if (!placed && block.length === 3 && !isProtectedDouble) {
      blocks.splice(
        bIndex + 1,
        0,
        { ...block, id: `${block.id}_split2`, length: 2, priority: block.priority },
        { ...block, id: `${block.id}_split1`, length: 1, priority: block.priority }
      );
      placed = true;
    } else if (!placed && block.length === 2 && !isProtectedDouble) {
      blocks.splice(
        bIndex + 1,
        0,
        { ...block, id: `${block.id}_split1`, length: 1, priority: block.priority },
        { ...block, id: `${block.id}_split2`, length: 1, priority: block.priority }
      );
      placed = true;
    }

    // Step 3.5: 1-Hop Augmenting Swap for unplaced single blocks (STRICTLY enforcing <= 8.0, max 1 day > 7.0, compact subject caps & PJ rules)
    if (!placed && block.length === 1) {
      const hopMaxSubjects = baseMaxSubjects + 1;
      const targetDaysSorted = sortCandidateDaysForBlock([...DAYS_OF_WEEK], block, hopMaxSubjects);

      for (const targetDay of targetDaysSorted) {
        if (placed) break;
        const targetAllSlots = getGradeDaySlots(block.grade, targetDay, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );

        for (const emptySlot of targetAllSlots) {
          if (placed) break;
          if (grid[block.grade][targetDay][emptySlot.slotId] !== null) continue;

          if (
            !isDayAllowedForSubject(block.grade, targetDay, block.subjectCode) ||
            (block.subjectCode === 'PJ' &&
              ((emptySlot.slotId !== 'W1' && emptySlot.slotId !== 'W2') || !canPlacePJOnDay(block.grade, targetDay, false)))
          ) {
            // Skip direct placement if slot/day violates PJ or PK-same-day-as-PJ rule
          } else {
            const tInfo = getGradeDayRegularInfo(block.grade, targetDay, block.subjectCode);
            const tPos = tInfo.regularSlots.findIndex((rs) => rs.slotId === emptySlot.slotId);
            const w4AllowedDirect =
              !(isKP2027Year1 && block.grade === 1 && emptySlot.slotId === 'W4') ||
              canAssignYear1Period4(
                1,
                4,
                block.subjectCode,
                block.teacherCode,
                DAYS_OF_WEEK.filter((d) => d !== targetDay)
                  .map((d) => {
                    const c = grid[1]?.[d]?.['W4'];
                    return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                  })
                  .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
                false
              );

            if (
              w4AllowedDirect &&
              canAddSubjectToClassDay(tInfo.lessonsList, block.subjectCode, block.length, block.grade, {
                maxSubjectsOverride: hopMaxSubjects,
                existingPeriodPositions: tInfo.existingPositions,
                candidatePeriodPositions: [tPos],
              }) &&
              isSlotFreeForTeacher(block.teacherCode, targetDay, [emptySlot], block.subjectCode, block.grade, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              })
            ) {
              bookSlots(block.grade, targetDay, [emptySlot], {
                subjectId: block.id,
                subjectCode: block.subjectCode,
                subjectName: block.subjectName,
                teacherCode: block.teacherCode,
                ...(block.secondaryTeacherCode
                  ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                  : {}),
              });
              placed = true;
              break;
            }
          }

          // Same-Day Session Slide for [1]-block: shift adjacent intact blocks into emptySlot so block's teacher can use the vacated clock time!
          if (block.subjectCode !== 'PJ') {
            const tInfoSlide = getGradeDayRegularInfo(block.grade, targetDay, block.subjectCode);
            const sessList = [
              targetAllSlots.filter((s) => s.endMinutes <= 585),
              targetAllSlots.filter((s) => s.startMinutes >= 615),
            ];
            for (const sess of sessList) {
              if (placed) break;
              const eIdx = sess.findIndex((s) => s.slotId === emptySlot.slotId);
              if (eIdx < 0) continue;
              for (let k = 0; k < sess.length; k++) {
                if (placed) break;
                if (k === eIdx) continue;
                const moveSlots = k < eIdx ? sess.slice(k, eIdx) : sess.slice(eIdx + 1, k + 1);
                const destSlots = k < eIdx ? sess.slice(k + 1, eIdx + 1) : sess.slice(eIdx, k);
                if (moveSlots.some((s) => grid[block.grade][targetDay][s.slotId] === null)) continue;
                const mCells = moveSlots.map((s) => grid[block.grade][targetDay][s.slotId]!);
                if (mCells.some((c) => c.isLocked || c.subjectCode === 'PJ')) continue;
                if (k < eIdx && k > 0 && grid[block.grade][targetDay][sess[k - 1].slotId]?.subjectCode === mCells[0].subjectCode) continue;
                if (k > eIdx && k + 1 < sess.length && grid[block.grade][targetDay][sess[k + 1].slotId]?.subjectCode === mCells[mCells.length - 1].subjectCode) continue;
                if (isKP2027Year1 && block.grade === 1 && (moveSlots.some((s) => s.slotId === 'W4') || destSlots.some((s) => s.slotId === 'W4') || sess[k].slotId === 'W4')) {
                  continue;
                }
                const targetSlotForBlock = sess[k];
                const tPosSlide = tInfoSlide.regularSlots.findIndex((rs) => rs.slotId === targetSlotForBlock.slotId);
                if (
                  !canAddSubjectToClassDay(tInfoSlide.lessonsList, block.subjectCode, 1, block.grade, {
                    maxSubjectsOverride: hopMaxSubjects,
                    existingPeriodPositions: tInfoSlide.existingPositions,
                    candidatePeriodPositions: [tPosSlide],
                  })
                ) {
                  continue;
                }

                unbookSlots(block.grade, targetDay, moveSlots);
                const canShiftAll = mCells.every((mc, idx) =>
                  isSlotFreeForTeacher(mc.teacherCode, targetDay, [destSlots[idx]], mc.subjectCode, block.grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  })
                );
                if (!canShiftAll) {
                  moveSlots.forEach((s, idx) => bookSlots(block.grade, targetDay, [s], mCells[idx]));
                  continue;
                }
                destSlots.forEach((s, idx) => bookSlots(block.grade, targetDay, [s], mCells[idx]));
                if (
                  isSlotFreeForTeacher(block.teacherCode, targetDay, [targetSlotForBlock], block.subjectCode, block.grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  })
                ) {
                  bookSlots(block.grade, targetDay, [targetSlotForBlock], {
                    subjectId: block.id,
                    subjectCode: block.subjectCode,
                    subjectName: block.subjectName,
                    teacherCode: block.teacherCode,
                    ...(block.secondaryTeacherCode
                      ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                      : {}),
                  });
                  placed = true;
                  break;
                } else {
                  unbookSlots(block.grade, targetDay, destSlots);
                  moveSlots.forEach((s, idx) => bookSlots(block.grade, targetDay, [s], mCells[idx]));
                }
              }
            }
            if (placed) break;
          }

          // 1-Hop Swap: move existing candCell -> emptySlot, place block -> candSlot
          for (const candDay of DAYS_OF_WEEK) {
            if (placed) break;

            const candSlots = getGradeDaySlots(block.grade, candDay, academicYear).filter(
              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
            );

            for (const candSlot of candSlots) {
              const candCell = grid[block.grade][candDay][candSlot.slotId];
              if (!candCell || candCell.isLocked || candCell.subjectCode === 'PM/PAI' || candCell.subjectCode.toUpperCase() === block.subjectCode.toUpperCase()) continue;

              // Never split an existing consecutive double/triple block when 1-hop swapping
              const candRegIdx = candSlots.findIndex((s) => s.slotId === candSlot.slotId);
              const candHasAdjSame =
                (candRegIdx > 0 && grid[block.grade][candDay][candSlots[candRegIdx - 1].slotId]?.subjectCode === candCell.subjectCode) ||
                (candRegIdx + 1 < candSlots.length && grid[block.grade][candDay][candSlots[candRegIdx + 1].slotId]?.subjectCode === candCell.subjectCode);
              if (candHasAdjSame) continue;

              // Guard block PJ & PK restrictions at candSlot
              if (block.subjectCode === 'PJ') {
                if (candSlot.slotId !== 'W1' && candSlot.slotId !== 'W2') continue;
                if (!canPlacePJOnDay(block.grade, candDay, false)) continue;
              }
              if (!isDayAllowedForSubject(block.grade, candDay, block.subjectCode)) continue;

              // Guard candCell PJ & PK restrictions at emptySlot
              if (candCell.subjectCode === 'PJ') {
                if (emptySlot.slotId !== 'W1' && emptySlot.slotId !== 'W2') continue;
                if (candDay !== targetDay) {
                  if (getScheduledPKDaysForGrade(block.grade).includes(candDay)) continue;
                  const otherPjDays = getScheduledPJDaysForGrade(block.grade).filter((d) => d !== candDay);
                  if (otherPjDays.includes(targetDay)) continue;
                  if (block.grade >= 2 && isPJConsecutiveDayViolated(block.grade, otherPjDays, targetDay)) continue;
                }
              }
              if (candDay !== targetDay && !isDayAllowedForSubject(block.grade, targetDay, candCell.subjectCode)) {
                continue;
              }

              if (candDay !== targetDay) {
                const targetCandInfo = getGradeDayRegularInfo(block.grade, targetDay, candCell.subjectCode, new Set([emptySlot.slotId]));
                const emptyPos = targetCandInfo.regularSlots.findIndex((rs) => rs.slotId === emptySlot.slotId);
                if (
                  !canAddSubjectToClassDay(targetCandInfo.lessonsList, candCell.subjectCode, 1, block.grade, {
                    maxSubjectsOverride: hopMaxSubjects,
                    existingPeriodPositions: targetCandInfo.existingPositions,
                    candidatePeriodPositions: [emptyPos],
                  })
                ) {
                  continue;
                }
              }

              // Guard KP2027 Year 1 W4 anti-repetition during 1-hop swaps
              if (isKP2027Year1 && block.grade === 1) {
                if (emptySlot.slotId === 'W4') {
                  const y1w4Excl = DAYS_OF_WEEK.filter((d) => d !== targetDay && !(candSlot.slotId === 'W4' && d === candDay))
                    .map((d) => {
                      const c = grid[1]?.[d]?.['W4'];
                      return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                    })
                    .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
                  if (!canAssignYear1Period4(1, 4, candCell.subjectCode, candCell.teacherCode, y1w4Excl, false)) {
                    continue;
                  }
                }
                if (candSlot.slotId === 'W4') {
                  const y1w4ExclCand = DAYS_OF_WEEK.filter((d) => d !== candDay)
                    .map((d) => {
                      if (d === targetDay && emptySlot.slotId === 'W4') {
                        return { day: d, subjectCode: candCell.subjectCode, teacherId: candCell.teacherCode };
                      }
                      const c = grid[1]?.[d]?.['W4'];
                      return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                    })
                    .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
                  if (!canAssignYear1Period4(1, 4, block.subjectCode, block.teacherCode, y1w4ExclCand, false)) {
                    continue;
                  }
                }
              }

              // Unbook candCell first so same-day move sees accurate loads without double counting candCell
              unbookSlots(block.grade, candDay, [candSlot]);

              const candCanMove = isSlotFreeForTeacher(
                candCell.teacherCode,
                targetDay,
                [emptySlot],
                candCell.subjectCode,
                block.grade,
                { dailyCapOverride: 8, enforceBreaks: false, allowSingleDayOver7: true }
              );

              if (!candCanMove) {
                bookSlots(block.grade, candDay, [candSlot], candCell);
                continue;
              }

              bookSlots(block.grade, targetDay, [emptySlot], candCell);

              const candAfterInfo = getGradeDayRegularInfo(block.grade, candDay, block.subjectCode, new Set([candSlot.slotId]));
              const candPos = candAfterInfo.regularSlots.findIndex((rs) => rs.slotId === candSlot.slotId);

              if (
                canAddSubjectToClassDay(candAfterInfo.lessonsList, block.subjectCode, block.length, block.grade, {
                  maxSubjectsOverride: hopMaxSubjects,
                  existingPeriodPositions: candAfterInfo.existingPositions,
                  candidatePeriodPositions: [candPos],
                }) &&
                isSlotFreeForTeacher(block.teacherCode, candDay, [candSlot], block.subjectCode, block.grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                })
              ) {
                bookSlots(block.grade, candDay, [candSlot], {
                  subjectId: block.id,
                  subjectCode: block.subjectCode,
                  subjectName: block.subjectName,
                  teacherCode: block.teacherCode,
                  ...(block.secondaryTeacherCode
                    ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                    : {}),
                });
                placed = true;
                break;
              } else {
                unbookSlots(block.grade, targetDay, [emptySlot]);
                bookSlots(block.grade, candDay, [candSlot], candCell);
              }
            }
          }
        }
      }

      // Step 3.5B-0: Teacher-conflict unblock in `otherG` on `targetDay` for any empty slot
      if (!placed && block.teacherCode) {
        const blockTeachers = parseTeacherCodes(block.teacherCode);
        if (blockTeachers.length === 1) {
          const bt = blockTeachers[0];
          for (const targetDay of targetDaysSorted) {
            if (placed) break;
            if (block.subjectCode === 'PJ' && !canPlacePJOnDay(block.grade, targetDay, false)) continue;
            if (!isDayAllowedForSubject(block.grade, targetDay, block.subjectCode)) continue;
            const targetAllSlots = getGradeDaySlots(block.grade, targetDay, academicYear).filter(
              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
            );
            const tInfo = getGradeDayRegularInfo(block.grade, targetDay, block.subjectCode);
            for (const emptySlot of targetAllSlots) {
              if (placed) break;
              if (grid[block.grade][targetDay][emptySlot.slotId] !== null) continue;
              if (block.subjectCode === 'PJ' && emptySlot.slotId !== 'W1' && emptySlot.slotId !== 'W2') continue;
              const tPos = tInfo.regularSlots.findIndex((rs) => rs.slotId === emptySlot.slotId);
              const w4Ok =
                !(isKP2027Year1 && block.grade === 1 && emptySlot.slotId === 'W4') ||
                canAssignYear1Period4(
                  1,
                  4,
                  block.subjectCode,
                  block.teacherCode,
                  DAYS_OF_WEEK.filter((d) => d !== targetDay)
                    .map((d) => {
                      const c = grid[1]?.[d]?.['W4'];
                      return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                    })
                    .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
                  false
                );
              if (
                !w4Ok ||
                !canAddSubjectToClassDay(tInfo.lessonsList, block.subjectCode, 1, block.grade, {
                  maxSubjectsOverride: hopMaxSubjects,
                  existingPeriodPositions: tInfo.existingPositions,
                  candidatePeriodPositions: [tPos],
                })
              ) {
                continue;
              }
              // Check daily cap/over7 first (without clock overlap)
              const addedPkar = isKP2027Year1 && block.grade === 1 && emptySlot.slotId === 'W4' ? 0.5 : 0;
              const newLoad = getEffectiveTeacherDayLoad(bt, targetDay) + 1 + addedPkar;
              if (newLoad > MAX_TEACHER_DAILY_PERIODS + 1e-6) continue;
              if (newLoad > 7.0 + 1e-6) {
                const wt = teacherTotalWorkload.get(bt) || 0;
                const maxO7 = wt <= 36 ? 1 : Math.min(5, Math.ceil(wt - 35));
                const otherO7 = DAYS_OF_WEEK.filter((d) => d !== targetDay && getEffectiveTeacherDayLoad(bt, d) > 7.0 + 1e-6).length;
                if (otherO7 >= maxO7) continue;
              }

              // Find exact single conflict in `otherG` on `targetDay`
              const conflicts: Array<{ og: number; cSlot: SlotTimeInfo; cCell: TimetableCell }> = [];
              for (let og = 1; og <= 6; og++) {
                if (og === block.grade) continue;
                const ogSlots = getGradeDaySlots(og, targetDay, academicYear).filter(
                  (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                );
                for (const ogs of ogSlots) {
                  const ogc = grid[og][targetDay][ogs.slotId];
                  if (!ogc || !getAllCellTeacherCodes(ogc, normalizedPemCode).includes(bt)) continue;
                  if (Math.max(ogs.startMinutes, emptySlot.startMinutes) < Math.min(ogs.endMinutes, emptySlot.endMinutes)) {
                    conflicts.push({ og, cSlot: ogs, cCell: ogc });
                  }
                }
              }
              if (conflicts.length !== 1) continue;
              const { og, cSlot, cCell } = conflicts[0];
              if (cCell.isLocked || cCell.subjectCode === 'PJ' || cCell.subjectCode === 'PM/PAI') continue;
              if (isKP2027Year1 && og === 1 && cSlot.slotId === 'W4') continue;
              const ogSlots = getGradeDaySlots(og, targetDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              const cIdx = ogSlots.findIndex((s) => s.slotId === cSlot.slotId);
              const cAdj =
                (cIdx > 0 && grid[og][targetDay][ogSlots[cIdx - 1].slotId]?.subjectCode === cCell.subjectCode) ||
                (cIdx >= 0 && cIdx + 1 < ogSlots.length && grid[og][targetDay][ogSlots[cIdx + 1].slotId]?.subjectCode === cCell.subjectCode);
              if (cAdj) continue;

              for (let pIdx = 0; pIdx < ogSlots.length; pIdx++) {
                if (pIdx === cIdx) continue;
                const pSlot = ogSlots[pIdx];
                const pCell = grid[og][targetDay][pSlot.slotId];
                if (!pCell || pCell.isLocked || pCell.subjectCode === 'PJ' || pCell.subjectCode === 'PM/PAI' || pCell.subjectCode === cCell.subjectCode) continue;
                if (isKP2027Year1 && og === 1 && pSlot.slotId === 'W4') continue;
                const pAdj =
                  (pIdx > 0 && grid[og][targetDay][ogSlots[pIdx - 1].slotId]?.subjectCode === pCell.subjectCode) ||
                  (pIdx + 1 < ogSlots.length && grid[og][targetDay][ogSlots[pIdx + 1].slotId]?.subjectCode === pCell.subjectCode);
                if (pAdj) continue;

                unbookSlots(og, targetDay, [cSlot, pSlot]);
                const okC = isSlotFreeForTeacher(cCell.teacherCode, targetDay, [pSlot], cCell.subjectCode, og, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                });
                const okP =
                  okC &&
                  isSlotFreeForTeacher(pCell.teacherCode, targetDay, [cSlot], pCell.subjectCode, og, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });
                if (!okC || !okP) {
                  bookSlots(og, targetDay, [cSlot], cCell);
                  bookSlots(og, targetDay, [pSlot], pCell);
                  continue;
                }
                bookSlots(og, targetDay, [pSlot], cCell);
                bookSlots(og, targetDay, [cSlot], pCell);

                if (
                  isSlotFreeForTeacher(block.teacherCode, targetDay, [emptySlot], block.subjectCode, block.grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  })
                ) {
                  bookSlots(block.grade, targetDay, [emptySlot], {
                    subjectId: block.id,
                    subjectCode: block.subjectCode,
                    subjectName: block.subjectName,
                    teacherCode: block.teacherCode,
                    ...(block.secondaryTeacherCode
                      ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                      : {}),
                  });
                  placed = true;
                  break;
                }

                unbookSlots(og, targetDay, [cSlot, pSlot]);
                bookSlots(og, targetDay, [cSlot], cCell);
                bookSlots(og, targetDay, [pSlot], pCell);
              }
            }
          }
        }
      }
    }

    // Step 3.5B-1: For unplaced [1]-block in full classes, swap an intact [2]-block on targetDay with a [2]-block of block.subjectCode on otherDay so block drops adjacent into targetDay's empty slot!
    if (!placed && block.length === 1 && block.subjectCode !== 'PJ' && block.subjectCode !== 'PM/PAI') {
      const hopMaxSub = baseMaxSubjects + 1;
      for (const targetDay of DAYS_OF_WEEK) {
        if (placed) break;
        const tAll = getGradeDaySlots(block.grade, targetDay, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        const emptySlots = tAll.filter((s) => grid[block.grade][targetDay][s.slotId] === null);
        if (emptySlots.length === 0) continue;

        for (let dIdx = 0; dIdx < tAll.length - 1 && !placed; dIdx++) {
          const d1 = tAll[dIdx];
          const d2 = tAll[dIdx + 1];
          if (d1.endMinutes <= 585 && d2.startMinutes >= 615) continue;
          const dc1 = grid[block.grade][targetDay][d1.slotId];
          const dc2 = grid[block.grade][targetDay][d2.slotId];
          if (!dc1 || !dc2 || dc1.isLocked || dc2.isLocked || dc1.subjectCode !== dc2.subjectCode || dc1.subjectCode === 'PM/PAI' || dc1.subjectCode === block.subjectCode) continue;
          if (dIdx > 0 && grid[block.grade][targetDay][tAll[dIdx - 1].slotId]?.subjectCode === dc1.subjectCode) continue;
          if (dIdx + 2 < tAll.length && grid[block.grade][targetDay][tAll[dIdx + 2].slotId]?.subjectCode === dc1.subjectCode) continue;
          if (isKP2027Year1 && block.grade === 1 && (d1.slotId === 'W4' || d2.slotId === 'W4')) continue;

          // Check if any emptySlot is adjacent to [d1, d2] in the same session
          const adjEmpty = emptySlots.find((es) => {
            const eIdx = tAll.findIndex((s) => s.slotId === es.slotId);
            const sameSessionLeft = eIdx + 1 === dIdx && !(es.endMinutes <= 585 && d1.startMinutes >= 615);
            const sameSessionRight = eIdx === dIdx + 2 && !(d2.endMinutes <= 585 && es.startMinutes >= 615);
            return sameSessionLeft || sameSessionRight;
          });
          if (!adjEmpty) continue;

          for (const otherDay of DAYS_OF_WEEK) {
            if (otherDay === targetDay || placed) continue;
            const oAll = getGradeDaySlots(block.grade, otherDay, academicYear).filter(
              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
            );
            for (let oIdx = 0; oIdx < oAll.length - 1 && !placed; oIdx++) {
              const o1 = oAll[oIdx];
              const o2 = oAll[oIdx + 1];
              if (o1.endMinutes <= 585 && o2.startMinutes >= 615) continue;
              const oc1 = grid[block.grade][otherDay][o1.slotId];
              const oc2 = grid[block.grade][otherDay][o2.slotId];
              if (!oc1 || !oc2 || oc1.isLocked || oc2.isLocked || oc1.subjectCode !== block.subjectCode || oc2.subjectCode !== block.subjectCode) continue;
              if (oIdx > 0 && grid[block.grade][otherDay][oAll[oIdx - 1].slotId]?.subjectCode === oc1.subjectCode) continue;
              if (oIdx + 2 < oAll.length && grid[block.grade][otherDay][oAll[oIdx + 2].slotId]?.subjectCode === oc1.subjectCode) continue;
              if (isKP2027Year1 && block.grade === 1 && (o1.slotId === 'W4' || o2.slotId === 'W4')) continue;

              unbookSlots(block.grade, targetDay, [d1, d2]);
              unbookSlots(block.grade, otherDay, [o1, o2]);

              const tInfoAfter = getGradeDayRegularInfo(block.grade, targetDay, block.subjectCode);
              const oInfoAfter = getGradeDayRegularInfo(block.grade, otherDay, dc1.subjectCode);
              const tPos = [d1, d2].map((s) => tInfoAfter.regularSlots.findIndex((rs) => rs.slotId === s.slotId));
              const oPos = [o1, o2].map((s) => oInfoAfter.regularSlots.findIndex((rs) => rs.slotId === s.slotId));

              const swapOk =
                canAddSubjectToClassDay(tInfoAfter.lessonsList, oc1.subjectCode, 2, block.grade, {
                  maxSubjectsOverride: hopMaxSub,
                  existingPeriodPositions: tInfoAfter.existingPositions,
                  candidatePeriodPositions: tPos,
                }) &&
                canAddSubjectToClassDay(oInfoAfter.lessonsList, dc1.subjectCode, 2, block.grade, {
                  maxSubjectsOverride: hopMaxSub,
                  existingPeriodPositions: oInfoAfter.existingPositions,
                  candidatePeriodPositions: oPos,
                }) &&
                isSlotFreeForTeacher(oc1.teacherCode, targetDay, [d1, d2], oc1.subjectCode, block.grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                }) &&
                isSlotFreeForTeacher(dc1.teacherCode, otherDay, [o1, o2], dc1.subjectCode, block.grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                });

              if (!swapOk) {
                bookSlots(block.grade, targetDay, [d1], dc1);
                bookSlots(block.grade, targetDay, [d2], dc2);
                bookSlots(block.grade, otherDay, [o1], oc1);
                bookSlots(block.grade, otherDay, [o2], oc2);
                continue;
              }

              bookSlots(block.grade, targetDay, [d1], oc1);
              bookSlots(block.grade, targetDay, [d2], oc2);
              bookSlots(block.grade, otherDay, [o1], dc1);
              bookSlots(block.grade, otherDay, [o2], dc2);

              const tInfoBlock = getGradeDayRegularInfo(block.grade, targetDay, block.subjectCode);
              const adjPos = tInfoBlock.regularSlots.findIndex((rs) => rs.slotId === adjEmpty.slotId);
              if (
                canAddSubjectToClassDay(tInfoBlock.lessonsList, block.subjectCode, 1, block.grade, {
                  maxSubjectsOverride: hopMaxSub,
                  existingPeriodPositions: tInfoBlock.existingPositions,
                  candidatePeriodPositions: [adjPos],
                }) &&
                isSlotFreeForTeacher(block.teacherCode, targetDay, [adjEmpty], block.subjectCode, block.grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                })
              ) {
                bookSlots(block.grade, targetDay, [adjEmpty], {
                  subjectId: block.id,
                  subjectCode: block.subjectCode,
                  subjectName: block.subjectName,
                  teacherCode: block.teacherCode,
                  ...(block.secondaryTeacherCode
                    ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                    : {}),
                });
                placed = true;
                break;
              } else {
                unbookSlots(block.grade, targetDay, [d1, d2]);
                unbookSlots(block.grade, otherDay, [o1, o2]);
                bookSlots(block.grade, targetDay, [d1], dc1);
                bookSlots(block.grade, targetDay, [d2], dc2);
                bookSlots(block.grade, otherDay, [o1], oc1);
                bookSlots(block.grade, otherDay, [o2], oc2);
              }
            }
          }
        }
      }
    }

    // Step 3.5B-2: For unplaced [2]-block (e.g. RBT/PSV/SEJ), relocate a single [1]-block next to an empty slot on dayB onto an empty slot on dayA to open a contiguous [2]-slot!
    if (!placed && block.length === 2 && block.subjectCode !== 'PJ' && block.subjectCode !== 'PM/PAI') {
      const hopMaxSub = baseMaxSubjects + 1;
      for (const dayB of DAYS_OF_WEEK) {
        if (placed) break;
        const bSlots = getGradeDaySlots(block.grade, dayB, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        for (let i = 0; i < bSlots.length - 1 && !placed; i++) {
          const s1 = bSlots[i];
          const s2 = bSlots[i + 1];
          if (s1.endMinutes <= 585 && s2.startMinutes >= 615) continue;
          if (block.isMorningOnly && s2.startMinutes >= 615) continue;
          const c1 = grid[block.grade][dayB][s1.slotId];
          const c2 = grid[block.grade][dayB][s2.slotId];
          // Need exactly 1 empty + 1 movable standalone [1]-block!
          if ((c1 === null) === (c2 === null)) continue;
          const occSlot = c1 !== null ? s1 : s2;
          const occIdx = c1 !== null ? i : i + 1;
          const occCell = (c1 !== null ? c1 : c2)!;
          if (occCell.isLocked || occCell.subjectCode === 'PJ' || occCell.subjectCode === 'PM/PAI') continue;
          const adjSame =
            (occIdx > 0 && grid[block.grade][dayB][bSlots[occIdx - 1].slotId]?.subjectCode === occCell.subjectCode) ||
            (occIdx + 1 < bSlots.length && grid[block.grade][dayB][bSlots[occIdx + 1].slotId]?.subjectCode === occCell.subjectCode);
          if (adjSame) continue;
          if (isKP2027Year1 && block.grade === 1 && (s1.slotId === 'W4' || s2.slotId === 'W4')) continue;

          for (const dayA of DAYS_OF_WEEK) {
            if (dayA === dayB || placed) continue;
            const aSlots = getGradeDaySlots(block.grade, dayA, academicYear).filter(
              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
            );
            for (const destA of aSlots) {
              if (grid[block.grade][dayA][destA.slotId] !== null) continue;
              if (isKP2027Year1 && block.grade === 1 && destA.slotId === 'W4') continue;
              if (!isDayAllowedForSubject(block.grade, dayA, occCell.subjectCode)) continue;
              const aInfo = getGradeDayRegularInfo(block.grade, dayA, occCell.subjectCode);
              const aPos = aInfo.regularSlots.findIndex((rs) => rs.slotId === destA.slotId);
              if (
                !canAddSubjectToClassDay(aInfo.lessonsList, occCell.subjectCode, 1, block.grade, {
                  maxSubjectsOverride: hopMaxSub,
                  existingPeriodPositions: aInfo.existingPositions,
                  candidatePeriodPositions: [aPos],
                }) ||
                !isSlotFreeForTeacher(occCell.teacherCode, dayA, [destA], occCell.subjectCode, block.grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                })
              ) {
                continue;
              }

              unbookSlots(block.grade, dayB, [occSlot]);
              bookSlots(block.grade, dayA, [destA], occCell);

              const bInfo = getGradeDayRegularInfo(block.grade, dayB, block.subjectCode);
              const bPos = [s1, s2].map((sg) => bInfo.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
              if (
                canAddSubjectToClassDay(bInfo.lessonsList, block.subjectCode, 2, block.grade, {
                  maxSubjectsOverride: hopMaxSub,
                  existingPeriodPositions: bInfo.existingPositions,
                  candidatePeriodPositions: bPos,
                }) &&
                isSlotFreeForTeacher(block.teacherCode, dayB, [s1, s2], block.subjectCode, block.grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                })
              ) {
                bookSlots(block.grade, dayB, [s1, s2], {
                  subjectId: block.id,
                  subjectCode: block.subjectCode,
                  subjectName: block.subjectName,
                  teacherCode: block.teacherCode,
                  ...(block.secondaryTeacherCode
                    ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                    : {}),
                });
                placed = true;
                break;
              } else {
                unbookSlots(block.grade, dayA, [destA]);
                bookSlots(block.grade, dayB, [occSlot], occCell);
              }
            }
          }
        }
      }
    }

    if (!placed) {
      unplacedBlocks.push(`T.${block.grade} ${block.subjectCode} (${block.length} waktu)`);
      unplacedBlockItems.push(block);
    }
  }

  // --------------------------------------------------------------------------
  // STEP 5: GUARANTEED ZERO-GAP COMPACTION (STRICTLY enforcing daily caps <= 8.0, compact subjects & PJ rules!)
  // --------------------------------------------------------------------------
  const canMove = (
    cell: TimetableCell,
    fromDay: DayOfWeek,
    fromSlot: SlotTimeInfo,
    toDay: DayOfWeek,
    toSlot: SlotTimeInfo,
    grade: number,
    relaxY1W4Subject: boolean = false
  ): boolean => {
    // PJ is strictly Period 1 or Period 2 only; PK must stay on a PJ day; PJ cannot leave a day that has PK
    if (cell.subjectCode === 'PJ') {
      if (toSlot.slotId !== 'W1' && toSlot.slotId !== 'W2') return false;
      if (fromDay !== toDay) {
        if (getScheduledPKDaysForGrade(grade).includes(fromDay)) return false;
        const remainingPjDays = getScheduledPJDaysForGrade(grade).filter((d) => d !== fromDay);
        if (remainingPjDays.includes(toDay)) return false;
        if (grade >= 2 && isPJConsecutiveDayViolated(grade, remainingPjDays, toDay)) return false;
      }
    }
    if (fromDay !== toDay && !isDayAllowedForSubject(grade, toDay, cell.subjectCode)) {
      return false;
    }

    // Never break ANY consecutive [2]/[3] block during gap compaction (same-day or cross-day!)
    const regSlots = getGradeDaySlots(grade, fromDay, academicYear).filter(
      (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
    );
    const fromIdx = regSlots.findIndex((s) => s.slotId === fromSlot.slotId);
    const hasAdjNeighbor =
      (fromIdx > 0 && grid[grade][fromDay][regSlots[fromIdx - 1].slotId]?.subjectCode === cell.subjectCode) ||
      (fromIdx >= 0 && fromIdx + 1 < regSlots.length && grid[grade][fromDay][regSlots[fromIdx + 1].slotId]?.subjectCode === cell.subjectCode);
    if (hasAdjNeighbor) return false;

    // Never stack duplicate teachers/subjects into Year 1 W4 (pre-PKAR) during gap compaction (KP2027 only)
    if (isKP2027Year1 && grade === 1 && toSlot.slotId === 'W4' && fromSlot.slotId !== 'W4') {
      const existingY1W4 = DAYS_OF_WEEK.filter((d) => d !== toDay)
        .map((d) => {
          const c = grid[1]?.[d]?.['W4'];
          return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
        })
        .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
      if (relaxY1W4Subject) {
        const normT = (cell.teacherCode || '').trim();
        const sameT = existingY1W4.filter((x) => x.teacherId.trim() === normT).length;
        const distinctT = new Set([...existingY1W4.map((x) => x.teacherId.trim()), normT].filter(Boolean)).size;
        if (sameT >= 2 || (existingY1W4.length === 4 && distinctT < 4)) {
          return false;
        }
      } else if (!canAssignYear1Period4(1, 4, cell.subjectCode, cell.teacherCode, existingY1W4, false)) {
        return false;
      }
    }

    // Compact subject cap when moving across days + NEVER create illegal 3 consecutive periods or cross-recess splits
    {
      const excludeIds = fromDay === toDay ? new Set([fromSlot.slotId, toSlot.slotId]) : new Set([toSlot.slotId]);
      const toInfo = getGradeDayRegularInfo(grade, toDay, cell.subjectCode, excludeIds);
      const toPos = toInfo.regularSlots.findIndex((rs) => rs.slotId === toSlot.slotId);
      const toPreRecessCount = toInfo.regularSlots.filter((rs) => rs.endMinutes <= 585).length;
      if (isDisallowedThreeConsecutive(cell.subjectCode, toInfo.existingPositions, [toPos])) {
        return false;
      }
      if (
        toInfo.existingPositions.length > 0 &&
        doesPositionGroupCrossRecess([...toInfo.existingPositions, toPos], grade, toPreRecessCount)
      ) {
        return false;
      }
      if (fromDay !== toDay) {
        const maxSubCap = getMaxSubjectsPerDay(grade) + 1;
        if (
          !canAddSubjectToClassDay(toInfo.lessonsList, cell.subjectCode, 1, grade, {
            maxSubjectsOverride: maxSubCap,
            existingPeriodPositions: toInfo.existingPositions,
            candidatePeriodPositions: [toPos],
          })
        ) {
          return false;
        }
      }
    }

    const tList = getAllCellTeacherCodes(cell, normalizedPemCode);
    if (tList.length === 0) return true;
    const hitsYear1W4Move = isKP2027Year1 && grade === 1 && toSlot.slotId === 'W4' && cell.subjectCode !== 'PKAR';

    for (const t of tList) {
      const intervals = (teacherIntervals.get(t) || []).filter(
        (i) =>
          !(
            i.day === fromDay &&
            i.startMinutes === fromSlot.startMinutes &&
            i.endMinutes === fromSlot.endMinutes &&
            i.classId === `T${grade}`
          )
      );
      if (isTeacherBusyInTimeRange(intervals, toDay, toSlot.startMinutes, toSlot.endMinutes, cell.subjectCode)) {
        return false;
      }
      if (hitsYear1W4Move && isTeacherBusyInTimeRange(intervals, toDay, 570, 585, 'PKAR')) {
        return false;
      }
      if (
        wouldTeacherExceedFourConsecutivePeriods(
          intervals.filter((i) => i.day === toDay),
          [toSlot],
          cell.subjectCode
        )
      ) {
        return false;
      }

      // Simulate exact teacher daily load after move (including PKAR +0.5 changes on Year 1 W4!)
      const addedPkarTo = grade === 1 && toSlot.slotId === 'W4' ? 0.5 : 0;
      const lostPkarFrom = grade === 1 && fromSlot.slotId === 'W4' ? 0.5 : 0;

      if (fromDay !== toDay) {
        const newToLoad = getEffectiveTeacherDayLoad(t, toDay) + 1 + addedPkarTo;
        if (newToLoad > MAX_TEACHER_DAILY_PERIODS + 1e-6) {
          return false;
        }
        if (newToLoad > 7.0 + 1e-6) {
          const weeklyT = teacherTotalWorkload.get(t) || 0;
          const maxOver7 = weeklyT <= 36 ? 1 : Math.min(5, Math.ceil(weeklyT - 35));
          const newFromLoad = Math.max(0, getEffectiveTeacherDayLoad(t, fromDay) - 1 - lostPkarFrom);
          const otherDaysOver7 = DAYS_OF_WEEK.filter((d) => {
            if (d === toDay) return false;
            if (d === fromDay) return newFromLoad > 7.0 + 1e-6;
            return getEffectiveTeacherDayLoad(t, d) > 7.0 + 1e-6;
          }).length;
          if (otherDaysOver7 >= maxOver7) {
            return false;
          }
        }
      } else {
        // Same-day move: check if entering Year 1 W4 adds +0.5 PKAR!
        if (addedPkarTo > 0 && lostPkarFrom === 0) {
          const newLoad = getEffectiveTeacherDayLoad(t, toDay) + addedPkarTo;
          if (newLoad > MAX_TEACHER_DAILY_PERIODS + 1e-6) {
            return false;
          }
          if (newLoad > 7.0 + 1e-6) {
            const weeklyT = teacherTotalWorkload.get(t) || 0;
            const maxOver7 = weeklyT <= 36 ? 1 : Math.min(5, Math.ceil(weeklyT - 35));
            const otherDaysOver7 = DAYS_OF_WEEK.filter(
              (d) => d !== toDay && getEffectiveTeacherDayLoad(t, d) > 7.0 + 1e-6
            ).length;
            if (otherDaysOver7 >= maxOver7) {
              return false;
            }
          }
        }
      }
    }
    return true;
  };

  const executeMove = (
    grade: number,
    fromDay: DayOfWeek,
    fromSlot: SlotTimeInfo,
    toDay: DayOfWeek,
    toSlot: SlotTimeInfo
  ) => {
    const cell = grid[grade][fromDay][fromSlot.slotId];
    if (!cell || grid[grade][toDay][toSlot.slotId] !== null) return;
    const tList = getAllCellTeacherCodes(cell, normalizedPemCode);
    tList.forEach((t) => {
      removeTeacherInterval(t, {
        day: fromDay,
        startMinutes: fromSlot.startMinutes,
        endMinutes: fromSlot.endMinutes,
        classId: `T${grade}`,
        subjectCode: cell.subjectCode,
      });
      addTeacherInterval(t, {
        day: toDay,
        startMinutes: toSlot.startMinutes,
        endMinutes: toSlot.endMinutes,
        classId: `T${grade}`,
        subjectCode: cell.subjectCode,
      });
      if (fromDay !== toDay) {
        decTeacherDay(t, fromDay, 1);
        incTeacherDay(t, toDay, 1);
      }
    });
    grid[grade][toDay][toSlot.slotId] = cell;
    grid[grade][fromDay][fromSlot.slotId] = null;
  };

  const findGaps = () => {
    const gaps: Array<{ grade: number; day: DayOfWeek; slot: SlotTimeInfo; session: 'morning' | 'afternoon' }> = [];
    for (let g = 1; g <= 6; g++) {
      for (const day of DAYS_OF_WEEK) {
        const slots = getGradeDaySlots(g, day, academicYear);
        const mSlots = slots.filter((s) => !s.isRecess && s.endMinutes <= 585 && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA');
        const aSlots = slots.filter((s) => !s.isRecess && s.startMinutes >= 615 && s.slotId !== 'PKAR' && s.slotId !== 'TASMIK');
        const anyAfternoon = aSlots.some((s) => grid[g][day][s.slotId] !== null);

        for (let i = 0; i < mSlots.length; i++) {
          if (!grid[g][day][mSlots[i].slotId]) {
            const hasLaterMorning = mSlots.slice(i + 1).some((s) => grid[g][day][s.slotId] !== null);
            if (hasLaterMorning || anyAfternoon) {
              gaps.push({ grade: g, day, slot: mSlots[i], session: 'morning' });
            }
          }
        }
        for (let i = 0; i < aSlots.length; i++) {
          if (!grid[g][day][aSlots[i].slotId]) {
            if (aSlots.slice(i + 1).some((s) => grid[g][day][s.slotId] !== null)) {
              gaps.push({ grade: g, day, slot: aSlots[i], session: 'afternoon' });
            }
          }
        }
      }
    }
    return gaps;
  };

  const runStep5Compaction = () => {
  for (let pass = 0; pass < 80; pass++) {
    const gaps = findGaps();
    if (gaps.length === 0) break;

    let anyMoved = false;
    for (const gap of gaps) {
      const { grade, day, slot, session } = gap;
      const slots = getGradeDaySlots(grade, day, academicYear);
      const mSlots = slots.filter((s) => !s.isRecess && s.endMinutes <= 585 && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA');
      const aSlots = slots.filter((s) => !s.isRecess && s.startMinutes >= 615 && s.slotId !== 'PKAR' && s.slotId !== 'TASMIK');

      // Strategy 1: Shift later lesson from same day into gap
      const pool = session === 'morning' ? [...mSlots, ...aSlots] : [...aSlots];
      const sIdx = pool.findIndex((s) => s.slotId === slot.slotId);
      for (let j = sIdx + 1; j < pool.length; j++) {
        const src = pool[j];
        const cell = grid[grade][day][src.slotId];
        if (cell && !cell.isLocked && canMove(cell, day, src, day, slot, grade)) {
          executeMove(grade, day, src, day, slot);
          anyMoved = true;
          break;
        }
      }
      if (anyMoved) break;

      // Strategy 1B: Slide ANY contiguous [2+] period block (length 2 or 3) immediately following the gap 1 slot left into the gap!
      if (sIdx >= 0 && sIdx + 2 < pool.length) {
        const sNext1 = pool[sIdx + 1];
        const c1 = grid[grade][day][sNext1.slotId];
        const isNotCrossRecess = !(slot.endMinutes <= 585 && sNext1.startMinutes >= 615);
        if (c1 && !c1.isLocked && c1.subjectCode !== 'PJ' && isNotCrossRecess) {
          // Collect maximal contiguous run of same-subject block inside the SAME session (do not cross recess inside block!)
          const runSlots: SlotTimeInfo[] = [sNext1];
          const s1IsMorn = sNext1.endMinutes <= 585;
          for (let r = sIdx + 2; r < pool.length; r++) {
            const sr = pool[r];
            if ((sr.endMinutes <= 585) !== s1IsMorn) break;
            const cr = grid[grade][day][sr.slotId];
            if (!cr || cr.isLocked || cr.subjectCode !== c1.subjectCode) break;
            runSlots.push(sr);
          }

          if (runSlots.length >= 2) {
            // Never slide left if doing so would touch the same subject immediately left of `slot` and form 3 consecutive!
            const leftOfSlotSameSub =
              sIdx > 0 &&
              (pool[sIdx - 1].endMinutes <= 585) === (slot.endMinutes <= 585) &&
              grid[grade][day][pool[sIdx - 1].slotId]?.subjectCode === c1.subjectCode;
            if (leftOfSlotSameSub) continue;

            const p4Ok =
              !(isKP2027Year1 && grade === 1 && slot.slotId === 'W4') ||
              canAssignYear1Period4(
                1,
                4,
                c1.subjectCode,
                c1.teacherCode,
                DAYS_OF_WEEK.filter((d) => d !== day)
                  .map((d) => {
                    const cellW4 = grid[1]?.[d]?.['W4'];
                    return cellW4 ? { day: d, subjectCode: cellW4.subjectCode, teacherId: cellW4.teacherCode } : null;
                  })
                  .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
                false
              );

            // Check teacher availability at the newly occupied front slot (`slot`) when tail slot (`runSlots[last]`) is vacated
            const tailRunSlot = runSlots[runSlots.length - 1];
            const tailRunCell = grid[grade][day][tailRunSlot.slotId]!;
            unbookSlots(grade, day, [tailRunSlot]);
            const freeAtGap = isSlotFreeForTeacher(c1.teacherCode, day, [slot], c1.subjectCode, grade, {
              dailyCapOverride: 8,
              enforceBreaks: false,
              allowSingleDayOver7: true,
            });
            bookSlots(grade, day, [tailRunSlot], tailRunCell);

            if (p4Ok && freeAtGap) {
              let destSlot = slot;
              for (const srcSlot of runSlots) {
                executeMove(grade, day, srcSlot, day, destSlot);
                destSlot = srcSlot;
              }
              anyMoved = true;
              break;
            }
          }
        }
      }
      if (anyMoved) break;

      // Strategy 1C: Same-day 2-step swap across a middle gap (e.g. [BC(1), EMPTY, SN(1)] -> [SN(1), BC(1), EMPTY])
      if (sIdx > 0 && sIdx + 1 < pool.length) {
        for (let lIdx = 0; lIdx < sIdx; lIdx++) {
          if (anyMoved) break;
          const sLeft = pool[lIdx];
          const cLeft = grid[grade][day][sLeft.slotId];
          if (!cLeft || cLeft.isLocked || cLeft.subjectCode === 'PJ' || cLeft.subjectCode === 'PM/PAI') continue;
          if (!canMove(cLeft, day, sLeft, day, slot, grade)) continue;

          for (let rIdx = sIdx + 1; rIdx < pool.length; rIdx++) {
            const sRight = pool[rIdx];
            const cRight = grid[grade][day][sRight.slotId];
            if (!cRight || cRight.isLocked || cRight.subjectCode === 'PJ' || cRight.subjectCode === 'PM/PAI') continue;
            if (!canMove(cRight, day, sRight, day, sLeft, grade)) continue;

            executeMove(grade, day, sLeft, day, slot);
            if (canMove(cRight, day, sRight, day, sLeft, grade)) {
              executeMove(grade, day, sRight, day, sLeft);
              anyMoved = true;
              break;
            } else {
              executeMove(grade, day, slot, day, sLeft);
            }
          }
        }
      }
      if (anyMoved) break;

      // Strategy 1D: Reorder all intact subject runs within the same session (morning/afternoon) packed from start -> eliminates any intra-session gap!
      const sessSlots = session === 'morning' ? mSlots : aSlots;
      let startUnlockedIdx = 0;
      for (let i = 0; i < sessSlots.length; i++) {
        const c = grid[grade][day][sessSlots[i].slotId];
        if (c && (c.isLocked || c.subjectCode === 'PJ')) {
          startUnlockedIdx = i + 1;
        }
      }
      const unlockedSess = sessSlots.slice(startUnlockedIdx);
      const gapInUnlockedIdx = unlockedSess.findIndex((s) => s.slotId === slot.slotId);
      const hasOccAfterGapInUnlocked =
        gapInUnlockedIdx >= 0 && unlockedSess.slice(gapInUnlockedIdx + 1).some((s) => grid[grade][day][s.slotId] !== null);
      if (gapInUnlockedIdx >= 0 && hasOccAfterGapInUnlocked && unlockedSess.length >= 3) {
        const runs: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
        let uIdx = 0;
        while (uIdx < unlockedSess.length) {
          const cs = unlockedSess[uIdx];
          const cc = grid[grade][day][cs.slotId];
          if (!cc) {
            uIdx++;
            continue;
          }
          const rSlots: SlotTimeInfo[] = [cs];
          const rCells: TimetableCell[] = [cc];
          while (uIdx + 1 < unlockedSess.length) {
            const nextS = unlockedSess[uIdx + 1];
            const nextC = grid[grade][day][nextS.slotId];
            if (!nextC || nextC.subjectCode !== cc.subjectCode || nextC.isLocked) break;
            rSlots.push(nextS);
            rCells.push(nextC);
            uIdx++;
          }
          if (rSlots.length === 3) {
            runs.push({ slots: rSlots.slice(0, 2), cells: rCells.slice(0, 2), subjectCode: cc.subjectCode, teacherCode: cc.teacherCode });
            runs.push({ slots: rSlots.slice(2, 3), cells: rCells.slice(2, 3), subjectCode: cc.subjectCode, teacherCode: cc.teacherCode });
          } else {
            runs.push({ slots: rSlots, cells: rCells, subjectCode: cc.subjectCode, teacherCode: cc.teacherCode });
          }
          uIdx++;
        }

        const totalOccLen = runs.reduce((acc, r) => acc + r.slots.length, 0);
        if (runs.length >= 2 && runs.length <= 5 && totalOccLen < unlockedSess.length) {
          const allOccSlots = runs.flatMap((r) => r.slots);
          const allOccCells = runs.flatMap((r) => r.cells);
          unbookSlots(grade, day, allOccSlots);

          const otherDaysY1W4 =
            isKP2027Year1 && grade === 1
              ? (DAYS_OF_WEEK.filter((d) => d !== day)
                  .map((d) => {
                    const cw4 = grid[1]?.[d]?.['W4'];
                    return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
                  })
                  .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>)
              : [];

          const distinctRunSubs = Array.from(new Set(runs.map((r) => r.subjectCode)));
          const leftBoundarySub = startUnlockedIdx > 0 ? grid[grade][day][sessSlots[startUnlockedIdx - 1].slotId]?.subjectCode : undefined;
          const tryPermute = (usedMask: number, offset: number, prevSub?: string): boolean => {
            if (usedMask === (1 << runs.length) - 1) {
              return !distinctRunSubs.some((sc) =>
                isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
              );
            }
            for (let ri = 0; ri < runs.length; ri++) {
              if (usedMask & (1 << ri)) continue;
              const run = runs[ri];
              if ((offset === 0 ? leftBoundarySub : prevSub) === run.subjectCode) continue;
              const destSlots = unlockedSess.slice(offset, offset + run.slots.length);
              if (destSlots.length !== run.slots.length) continue;

              const w4Ok =
                !(isKP2027Year1 && grade === 1 && destSlots.some((s) => s.slotId === 'W4')) ||
                canAssignYear1Period4(1, 4, run.subjectCode, run.teacherCode, otherDaysY1W4, false);

              if (
                w4Ok &&
                isSlotFreeForTeacher(run.teacherCode, day, destSlots, run.subjectCode, grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                })
              ) {
                destSlots.forEach((ds, idx) => bookSlots(grade, day, [ds], run.cells[idx]));
                if (tryPermute(usedMask | (1 << ri), offset + run.slots.length, run.subjectCode)) {
                  return true;
                }
                unbookSlots(grade, day, destSlots);
              }
            }
            return false;
          };

          if (tryPermute(0, 0)) {
            anyMoved = true;
            break;
          } else {
            allOccSlots.forEach((s, idx) => bookSlots(grade, day, [s], allOccCells[idx]));
            // Strategy 1D-Unblock: if a teacher of one of `runs` has a standalone [1]-block conflict in `otherG` on `day` blocking a target slot in `unlockedSess.slice(0, totalOccLen)`, swap that [1]-block in `otherG` and retry `tryPermute`!
            const packedTargetSlots = unlockedSess.slice(0, totalOccLen);
            const runTeachers = Array.from(new Set(runs.flatMap((r) => parseTeacherCodes(r.teacherCode))));
            for (const rt of runTeachers) {
              if (anyMoved) break;
              const blockers: Array<{ otherG: number; cSlot: SlotTimeInfo; cCell: TimetableCell }> = [];
              for (let og = 1; og <= 6 && blockers.length < 3; og++) {
                if (og === grade) continue;
                const ogSlots = getGradeDaySlots(og, day, academicYear).filter(
                  (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                );
                for (let oi = 0; oi < ogSlots.length; oi++) {
                  const ogs = ogSlots[oi];
                  const ogc = grid[og][day][ogs.slotId];
                  if (!ogc || ogc.isLocked || ogc.subjectCode === 'PJ' || ogc.subjectCode === 'PM/PAI') continue;
                  if (isKP2027Year1 && og === 1 && ogs.slotId === 'W4') continue;
                  if (!getAllCellTeacherCodes(ogc, normalizedPemCode).includes(rt)) continue;
                  const adjSame =
                    (oi > 0 && grid[og][day][ogSlots[oi - 1].slotId]?.subjectCode === ogc.subjectCode) ||
                    (oi + 1 < ogSlots.length && grid[og][day][ogSlots[oi + 1].slotId]?.subjectCode === ogc.subjectCode);
                  if (adjSame) continue;
                  if (packedTargetSlots.some((ps) => Math.max(ps.startMinutes, ogs.startMinutes) < Math.min(ps.endMinutes, ogs.endMinutes))) {
                    blockers.push({ otherG: og, cSlot: ogs, cCell: ogc });
                  }
                }
              }
              for (const blk of blockers) {
                if (anyMoved) break;
                const ogSlots = getGradeDaySlots(blk.otherG, day, academicYear).filter(
                  (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                );
                for (let pi = 0; pi < ogSlots.length; pi++) {
                  const pSlot = ogSlots[pi];
                  if (pSlot.slotId === blk.cSlot.slotId) continue;
                  const pCell = grid[blk.otherG][day][pSlot.slotId];
                  if (!pCell || pCell.isLocked || pCell.subjectCode === 'PJ' || pCell.subjectCode === 'PM/PAI' || pCell.subjectCode === blk.cCell.subjectCode) continue;
                  if (isKP2027Year1 && blk.otherG === 1 && pSlot.slotId === 'W4') continue;
                  const pAdj =
                    (pi > 0 && grid[blk.otherG][day][ogSlots[pi - 1].slotId]?.subjectCode === pCell.subjectCode) ||
                    (pi + 1 < ogSlots.length && grid[blk.otherG][day][ogSlots[pi + 1].slotId]?.subjectCode === pCell.subjectCode);
                  if (pAdj) continue;

                  unbookSlots(blk.otherG, day, [blk.cSlot, pSlot]);
                  const ok1 = isSlotFreeForTeacher(blk.cCell.teacherCode, day, [pSlot], blk.cCell.subjectCode, blk.otherG, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });
                  const ok2 =
                    ok1 &&
                    isSlotFreeForTeacher(pCell.teacherCode, day, [blk.cSlot], pCell.subjectCode, blk.otherG, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    });
                  if (!ok1 || !ok2) {
                    bookSlots(blk.otherG, day, [blk.cSlot], blk.cCell);
                    bookSlots(blk.otherG, day, [pSlot], pCell);
                    continue;
                  }
                  bookSlots(blk.otherG, day, [pSlot], blk.cCell);
                  bookSlots(blk.otherG, day, [blk.cSlot], pCell);

                  unbookSlots(grade, day, allOccSlots);
                  if (tryPermute(0, 0)) {
                    anyMoved = true;
                    break;
                  }
                  allOccSlots.forEach((s, idx) => bookSlots(grade, day, [s], allOccCells[idx]));
                  unbookSlots(blk.otherG, day, [blk.cSlot, pSlot]);
                  bookSlots(blk.otherG, day, [blk.cSlot], blk.cCell);
                  bookSlots(blk.otherG, day, [pSlot], pCell);
                }
              }
            }
          }
        }
      }
      if (anyMoved) break;

      // Strategy 1E: Same-day Cross-Recess Session Balance Swap (morning runs permutation + afternoon full permutation & same-subject coalescing!)
      if (session === 'morning') {
        const mEndEmptyCount = (() => {
          let cnt = 0;
          for (let i = mSlots.length - 1; i >= 0; i--) {
            if (grid[grade][day][mSlots[i].slotId] !== null) break;
            cnt++;
          }
          return cnt;
        })();
        if (mEndEmptyCount >= 1) {
          // Find contiguous morning unlocked run immediately preceding the trailing empty slots
          const mLastOccIdx = mSlots.length - 1 - mEndEmptyCount;
          if (mLastOccIdx >= 0) {
            const mTailCell = grid[grade][day][mSlots[mLastOccIdx].slotId];
            if (mTailCell && !mTailCell.isLocked && mTailCell.subjectCode !== 'PJ') {
              let mRunStart = mLastOccIdx;
              while (mRunStart - 1 >= 0) {
                const pc = grid[grade][day][mSlots[mRunStart - 1].slotId];
                if (!pc || pc.isLocked || pc.subjectCode !== mTailCell.subjectCode) break;
                mRunStart--;
              }
              const mRunSlots = mSlots.slice(mRunStart, mLastOccIdx + 1);
              const mRunCells = mRunSlots.map((s) => grid[grade][day][s.slotId]!);
              const neededInMorning = mRunSlots.length + mEndEmptyCount;
              const targetMornSlots = mSlots.slice(mRunStart, mSlots.length);

              // Collect ALL intact afternoon runs (preserving each block cleanly)
              const allAfterRuns: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
              let aIdx = 0;
              while (aIdx < aSlots.length) {
                const ac = grid[grade][day][aSlots[aIdx].slotId];
                if (!ac) {
                  aIdx++;
                  continue;
                }
                const rS: SlotTimeInfo[] = [aSlots[aIdx]];
                const rC: TimetableCell[] = [ac];
                while (aIdx + 1 < aSlots.length) {
                  const nc = grid[grade][day][aSlots[aIdx + 1].slotId];
                  if (!nc || nc.subjectCode !== ac.subjectCode || nc.isLocked) break;
                  rS.push(aSlots[aIdx + 1]);
                  rC.push(nc);
                  aIdx++;
                }
                allAfterRuns.push({ slots: rS, cells: rC, subjectCode: ac.subjectCode, teacherCode: ac.teacherCode });
                aIdx++;
              }

              const aLockedAny = allAfterRuns.some((r) => r.cells.some((c) => c.isLocked));
              const totalAfterSlotsOccupied = allAfterRuns.reduce((acc, r) => acc + r.cells.length, 0);
              if (!aLockedAny && allAfterRuns.length <= 5) {
                const aAllOccSlots = allAfterRuns.flatMap((r) => r.slots);
                const aAllOccCells = allAfterRuns.flatMap((r) => r.cells);

                for (let rIdx = 0; rIdx < allAfterRuns.length && !anyMoved; rIdx++) {
                  const ar = allAfterRuns[rIdx];
                  if (ar.slots.length !== neededInMorning) continue;
                  // Check Y1 W4 rule if moving ar into W4
                  if (isKP2027Year1 && grade === 1 && targetMornSlots.some((s) => s.slotId === 'W4') && !mRunSlots.some((s) => s.slotId === 'W4')) {
                    const y1w4Other = DAYS_OF_WEEK.filter((d) => d !== day)
                      .map((d) => {
                        const c = grid[1]?.[d]?.['W4'];
                        return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                      })
                      .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
                    if (!canAssignYear1Period4(1, 4, ar.subjectCode, ar.cells[0].teacherCode, y1w4Other, false)) continue;
                  }

                  const tryCommit1E = (): boolean => {
                    targetMornSlots.forEach((s, idx) => bookSlots(grade, day, [s], ar.cells[idx]));

                    // Build new afternoon runs: coalesce mRunCells into a matching same-subject run if total <= 3 (or 2 for non-major), else add as separate run!
                    const baseAfterRuns = allAfterRuns.filter((_, idx) => idx !== rIdx);
                    const newAfterRuns = baseAfterRuns.map((r) => ({ ...r, cells: [...r.cells] }));
                    const mergeTarget = newAfterRuns.find(
                      (r) =>
                        r.subjectCode === mTailCell.subjectCode &&
                        r.cells.length + mRunCells.length <= Math.min(2, getMaxDailyPeriodsForSubject(mTailCell.subjectCode))
                    );
                    if (mergeTarget) {
                      mergeTarget.cells.push(...mRunCells);
                    } else {
                      newAfterRuns.push({
                        slots: [],
                        cells: [...mRunCells],
                        subjectCode: mTailCell.subjectCode,
                        teacherCode: mTailCell.teacherCode,
                      });
                    }

                    if (newAfterRuns.length <= 5 && totalAfterSlotsOccupied - ar.cells.length + mRunCells.length <= aSlots.length) {
                      const checkSubs1E = Array.from(new Set([ar.subjectCode, ...newAfterRuns.map((r) => r.subjectCode)]));
                      const tryAfterPermMorn = (usedMask: number, offset: number, prevSub?: string): boolean => {
                        if (usedMask === (1 << newAfterRuns.length) - 1) {
                          return !checkSubs1E.some((sc) =>
                            isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
                          );
                        }
                        for (let ri = 0; ri < newAfterRuns.length; ri++) {
                          if (usedMask & (1 << ri)) continue;
                          const run = newAfterRuns[ri];
                          if (prevSub && prevSub === run.subjectCode) continue;
                          if (offset === 0 && ar.subjectCode === run.subjectCode) continue;
                          const destSlots = aSlots.slice(offset, offset + run.cells.length);
                          if (destSlots.length !== run.cells.length) continue;
                          if (
                            isSlotFreeForTeacher(run.teacherCode, day, destSlots, run.subjectCode, grade, {
                              dailyCapOverride: 8,
                              enforceBreaks: false,
                              allowSingleDayOver7: true,
                            })
                          ) {
                            destSlots.forEach((ds, idx) => bookSlots(grade, day, [ds], run.cells[idx]));
                            if (tryAfterPermMorn(usedMask | (1 << ri), offset + run.cells.length, run.subjectCode)) return true;
                            unbookSlots(grade, day, destSlots);
                          }
                        }
                        return false;
                      };

                      const arCreates3C = isDisallowedThreeConsecutive(
                        ar.subjectCode,
                        getGradeDayRegularInfo(grade, day, ar.subjectCode).existingPositions,
                        []
                      );
                      if (!arCreates3C && tryAfterPermMorn(0, 0)) {
                        return true;
                      }
                    }

                    unbookSlots(grade, day, targetMornSlots);
                    return false;
                  };

                  unbookSlots(grade, day, [...mRunSlots, ...aAllOccSlots]);
                  const arFitsMorn = isSlotFreeForTeacher(ar.cells[0].teacherCode, day, targetMornSlots, ar.subjectCode, grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });

                  if (arFitsMorn && tryCommit1E()) {
                    anyMoved = true;
                    break;
                  }

                  // Strategy 1E-Unblock: if arFitsMorn failed due to clock overlap with an unlocked same-length run in another grade on `day`, swap it inside `otherG` on `day`!
                  if (!arFitsMorn) {
                    const arTeachers = getAllCellTeacherCodes(ar.cells[0], normalizedPemCode);
                    for (let og = 1; og <= 6 && !anyMoved; og++) {
                      if (og === grade) continue;
                      const ogReg = getGradeDaySlots(og, day, academicYear).filter(
                        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                      );
                      const ogRuns: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
                      let oi = 0;
                      while (oi < ogReg.length) {
                        const oc = grid[og][day][ogReg[oi].slotId];
                        if (!oc) { oi++; continue; }
                        const rS: SlotTimeInfo[] = [ogReg[oi]];
                        const rC: TimetableCell[] = [oc];
                        while (oi + 1 < ogReg.length) {
                          const nc = grid[og][day][ogReg[oi + 1].slotId];
                          if (!nc || nc.subjectCode !== oc.subjectCode || nc.isLocked) break;
                          if (ogReg[oi].endMinutes <= 585 && ogReg[oi + 1].startMinutes >= 615) break;
                          rS.push(ogReg[oi + 1]);
                          rC.push(nc);
                          oi++;
                        }
                        if (!rC.some((c) => c.isLocked) && oc.subjectCode !== 'PJ' && oc.subjectCode !== 'PM/PAI') {
                          ogRuns.push({ slots: rS, cells: rC, subjectCode: oc.subjectCode, teacherCode: oc.teacherCode });
                        }
                        oi++;
                      }

                      const blockingRuns = ogRuns.filter(
                        (r) =>
                          r.slots.length === neededInMorning &&
                          !(isKP2027Year1 && og === 1 && r.slots.some((s) => s.slotId === 'W4')) &&
                          getAllCellTeacherCodes(r.cells[0], normalizedPemCode).some((t) => arTeachers.includes(t)) &&
                          r.slots.some((rs) => targetMornSlots.some((ts) => Math.max(rs.startMinutes, ts.startMinutes) < Math.min(rs.endMinutes, ts.endMinutes)))
                      );
                      if (blockingRuns.length !== 1) continue;
                      const blk = blockingRuns[0];

                      for (const pRun of ogRuns) {
                        if (anyMoved) break;
                        if (pRun === blk || pRun.slots.length !== blk.slots.length || pRun.subjectCode === blk.subjectCode) continue;
                        if (isKP2027Year1 && og === 1 && pRun.slots.some((s) => s.slotId === 'W4')) continue;

                        unbookSlots(og, day, [...blk.slots, ...pRun.slots]);
                        const blkOk = isSlotFreeForTeacher(blk.teacherCode, day, pRun.slots, blk.subjectCode, og, {
                          dailyCapOverride: 8,
                          enforceBreaks: false,
                          allowSingleDayOver7: true,
                        });
                        const pOk =
                          blkOk &&
                          isSlotFreeForTeacher(pRun.teacherCode, day, blk.slots, pRun.subjectCode, og, {
                            dailyCapOverride: 8,
                            enforceBreaks: false,
                            allowSingleDayOver7: true,
                          });
                        if (!blkOk || !pOk) {
                          blk.slots.forEach((s, idx) => bookSlots(og, day, [s], blk.cells[idx]));
                          pRun.slots.forEach((s, idx) => bookSlots(og, day, [s], pRun.cells[idx]));
                          continue;
                        }
                        pRun.slots.forEach((s, idx) => bookSlots(og, day, [s], blk.cells[idx]));
                        blk.slots.forEach((s, idx) => bookSlots(og, day, [s], pRun.cells[idx]));

                        const arFitsAfterUnblock = isSlotFreeForTeacher(ar.cells[0].teacherCode, day, targetMornSlots, ar.subjectCode, grade, {
                          dailyCapOverride: 8,
                          enforceBreaks: false,
                          allowSingleDayOver7: true,
                        });
                        if (arFitsAfterUnblock && tryCommit1E()) {
                          anyMoved = true;
                          break;
                        }

                        unbookSlots(og, day, [...blk.slots, ...pRun.slots]);
                        blk.slots.forEach((s, idx) => bookSlots(og, day, [s], blk.cells[idx]));
                        pRun.slots.forEach((s, idx) => bookSlots(og, day, [s], pRun.cells[idx]));
                      }
                    }
                  }

                  if (anyMoved) break;
                  mRunSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));
                  aAllOccSlots.forEach((s, idx) => bookSlots(grade, day, [s], aAllOccCells[idx]));
                }
              }

          // Strategy 1F: Shift morning-tail [2]-run (or swap with an afternoon [2]-run) right onto `gap` (opening `mRunStart` before `gap`),
          // then immediately pull ANY otherDay tail [1]-lesson into the newly opened `mRunStart` slot!
          if (!anyMoved && mEndEmptyCount === 1) {
            const shiftedMornSlots = mSlots.slice(mRunStart + 1, mSlots.length);
            const openedSlot = mSlots[mRunStart];
            if (shiftedMornSlots.length === mRunSlots.length) {
              const candRuns: Array<{ runSlots: SlotTimeInfo[]; runCells: TimetableCell[]; isMornRun: boolean }> = [
                { runSlots: mRunSlots, runCells: mRunCells, isMornRun: true },
                ...allAfterRuns
                  .filter((r) => !r.cells.some((c) => c.isLocked) && r.cells.length === mRunSlots.length)
                  .map((r) => ({ runSlots: r.slots, runCells: r.cells, isMornRun: false })),
              ];

              const y1w4Other1F =
                isKP2027Year1 && grade === 1
                  ? (DAYS_OF_WEEK.filter((d) => d !== day)
                      .map((d) => {
                        const c = grid[1]?.[d]?.['W4'];
                        return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                      })
                      .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>)
                  : [];

              for (const cand of candRuns) {
                if (anyMoved) break;
                const candSub = cand.runCells[0].subjectCode;
                const candTeacher = cand.runCells[0].teacherCode;
                if (
                  isKP2027Year1 &&
                  grade === 1 &&
                  shiftedMornSlots.some((s) => s.slotId === 'W4') &&
                  !canAssignYear1Period4(1, 4, candSub, candTeacher, y1w4Other1F, false)
                ) {
                  continue;
                }

                // Do not place cand adjacent across Recess to same subject (avoid W3-W4-W5 3-consecutive)
                const afterFirstCell = grid[grade][day][aSlots[0]?.slotId];
                if (afterFirstCell && afterFirstCell.subjectCode === candSub && shiftedMornSlots[shiftedMornSlots.length - 1].slotId === mSlots[mSlots.length - 1].slotId) {
                  continue;
                }

                if (cand.isMornRun) {
                  unbookSlots(grade, day, mRunSlots);
                  if (
                    isSlotFreeForTeacher(candTeacher, day, shiftedMornSlots, candSub, grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    })
                  ) {
                    shiftedMornSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));
                    const creates3C1FM = isDisallowedThreeConsecutive(
                      candSub,
                      getGradeDayRegularInfo(grade, day, candSub).existingPositions,
                      []
                    );
                    if (!creates3C1FM) {
                      for (const otherDay of DAYS_OF_WEEK) {
                        if (otherDay === day || anyMoved) continue;
                        const oSlots = getGradeDaySlots(grade, otherDay, academicYear).filter(
                          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                        );
                        for (let k = oSlots.length - 1; k >= 0; k--) {
                          const src = oSlots[k];
                          const sCell = grid[grade][otherDay][src.slotId];
                          if (sCell && !sCell.isLocked) {
                            const isTail = oSlots.slice(k + 1).every((s) => grid[grade][otherDay][s.slotId] === null);
                            if (isTail && canMove(sCell, otherDay, src, day, openedSlot, grade)) {
                              executeMove(grade, otherDay, src, day, openedSlot);
                              anyMoved = true;
                              break;
                            }
                          }
                        }
                      }
                    }
                    if (!anyMoved) {
                      unbookSlots(grade, day, shiftedMornSlots);
                      mRunSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));
                    }
                  } else {
                    mRunSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));
                  }
                } else {
                  unbookSlots(grade, day, [...mRunSlots, ...cand.runSlots]);
                  const okMorn = isSlotFreeForTeacher(candTeacher, day, shiftedMornSlots, candSub, grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });
                  const okAfter =
                    okMorn &&
                    isSlotFreeForTeacher(mTailCell.teacherCode, day, cand.runSlots, mTailCell.subjectCode, grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    });
                  if (okMorn && okAfter) {
                    shiftedMornSlots.forEach((s, idx) => bookSlots(grade, day, [s], cand.runCells[idx]));
                    cand.runSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));

                    const creates3C1FA = [candSub, mTailCell.subjectCode].some((sc) =>
                      isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
                    );
                    if (!creates3C1FA) {
                      for (const otherDay of DAYS_OF_WEEK) {
                        if (otherDay === day || anyMoved) continue;
                        const oSlots = getGradeDaySlots(grade, otherDay, academicYear).filter(
                          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                        );
                        for (let k = oSlots.length - 1; k >= 0; k--) {
                          const src = oSlots[k];
                          const sCell = grid[grade][otherDay][src.slotId];
                          if (sCell && !sCell.isLocked) {
                            const isTail = oSlots.slice(k + 1).every((s) => grid[grade][otherDay][s.slotId] === null);
                            if (isTail && canMove(sCell, otherDay, src, day, openedSlot, grade)) {
                              executeMove(grade, otherDay, src, day, openedSlot);
                              anyMoved = true;
                              break;
                            }
                          }
                        }
                      }
                    }

                    if (!anyMoved) {
                      unbookSlots(grade, day, [...shiftedMornSlots, ...cand.runSlots]);
                      mRunSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));
                      cand.runSlots.forEach((s, idx) => bookSlots(grade, day, [s], cand.runCells[idx]));
                    }
                  } else {
                    mRunSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));
                    cand.runSlots.forEach((s, idx) => bookSlots(grade, day, [s], cand.runCells[idx]));
                  }
                }
              }
            }
          }
        }
      }
    }
  } else if (session === 'afternoon') {
        // Swap an intact unlocked afternoon run with an intact unlocked morning run of the SAME length, then pack afternoon from start!
        const aUnlockedRuns: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
        let ai = 0;
        while (ai < aSlots.length) {
          const ac = grid[grade][day][aSlots[ai].slotId];
          if (!ac) { ai++; continue; }
          const rS: SlotTimeInfo[] = [aSlots[ai]];
          const rC: TimetableCell[] = [ac];
          while (ai + 1 < aSlots.length) {
            const nc = grid[grade][day][aSlots[ai + 1].slotId];
            if (!nc || nc.subjectCode !== ac.subjectCode || nc.isLocked) break;
            rS.push(aSlots[ai + 1]);
            rC.push(nc);
            ai++;
          }
          if (!rC.some((c) => c.isLocked) && rC[0].subjectCode !== 'PJ') {
            aUnlockedRuns.push({ slots: rS, cells: rC, subjectCode: ac.subjectCode, teacherCode: ac.teacherCode });
          }
          ai++;
        }

        const mRuns: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
        let mi = 0;
        while (mi < mSlots.length) {
          const mc = grid[grade][day][mSlots[mi].slotId];
          if (!mc) { mi++; continue; }
          const rS: SlotTimeInfo[] = [mSlots[mi]];
          const rC: TimetableCell[] = [mc];
          while (mi + 1 < mSlots.length) {
            const nc = grid[grade][day][mSlots[mi + 1].slotId];
            if (!nc || nc.subjectCode !== mc.subjectCode || nc.isLocked) break;
            rS.push(mSlots[mi + 1]);
            rC.push(nc);
            mi++;
          }
          if (!rC.some((c) => c.isLocked) && rC[0].subjectCode !== 'PJ') {
            mRuns.push({ slots: rS, cells: rC, subjectCode: mc.subjectCode, teacherCode: mc.teacherCode });
          }
          mi++;
        }

        if (aUnlockedRuns.length >= 2 && aUnlockedRuns.length <= 4 && !aSlots.some((s) => grid[grade][day][s.slotId]?.isLocked)) {
          const aTotalSlots = aUnlockedRuns.flatMap((r) => r.slots);
          const aTotalCells = aUnlockedRuns.flatMap((r) => r.cells);
          const otherDaysY1W4 =
            isKP2027Year1 && grade === 1
              ? (DAYS_OF_WEEK.filter((d) => d !== day)
                  .map((d) => {
                    const cw4 = grid[1]?.[d]?.['W4'];
                    return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
                  })
                  .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>)
              : [];

          for (let aIdx = 0; aIdx < aUnlockedRuns.length && !anyMoved; aIdx++) {
            const ar = aUnlockedRuns[aIdx];
            for (let mIdx = 0; mIdx < mRuns.length && !anyMoved; mIdx++) {
              const mr = mRuns[mIdx];
              if (mr.slots.length !== ar.slots.length) continue;

              // Guard Y1 W4 if either run involves W4
              if (
                isKP2027Year1 &&
                grade === 1 &&
                mr.slots.some((s) => s.slotId === 'W4') &&
                !canAssignYear1Period4(1, 4, ar.subjectCode, ar.teacherCode, otherDaysY1W4, false)
              ) {
                continue;
              }

              // Unbook all morning mr + all afternoon runs
              unbookSlots(grade, day, [...mr.slots, ...aTotalSlots]);

              // Put ar into mr.slots
              const arFitsMorn = isSlotFreeForTeacher(ar.teacherCode, day, mr.slots, ar.subjectCode, grade, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              });
              if (!arFitsMorn) {
                mr.slots.forEach((s, idx) => bookSlots(grade, day, [s], mr.cells[idx]));
                aTotalSlots.forEach((s, idx) => bookSlots(grade, day, [s], aTotalCells[idx]));
                continue;
              }
              mr.slots.forEach((s, idx) => bookSlots(grade, day, [s], ar.cells[idx]));

              const newAfterRuns = aUnlockedRuns.map((r, idx) => (idx === aIdx ? { ...mr, slots: mr.slots } : r));
              const checkSubsAfterPerm = Array.from(new Set([ar.subjectCode, ...newAfterRuns.map((r) => r.subjectCode)]));
              const leftBoundaryAfter = mSlots.length > 0 ? grid[grade][day][mSlots[mSlots.length - 1].slotId]?.subjectCode : undefined;
              // Pack newAfterRuns contiguously from index 0 of aSlots via permutation (strictly forbidding 3-consecutive!)
              const tryAfterPerm = (usedMask: number, offset: number, prevSub?: string): boolean => {
                if (usedMask === (1 << newAfterRuns.length) - 1) {
                  return !checkSubsAfterPerm.some((sc) =>
                    isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
                  );
                }
                for (let ri = 0; ri < newAfterRuns.length; ri++) {
                  if (usedMask & (1 << ri)) continue;
                  const run = newAfterRuns[ri];
                  if ((offset === 0 ? leftBoundaryAfter : prevSub) === run.subjectCode) continue;
                  const destSlots = aSlots.slice(offset, offset + run.cells.length);
                  if (destSlots.length !== run.cells.length) continue;
                  if (
                    isSlotFreeForTeacher(run.teacherCode, day, destSlots, run.subjectCode, grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    })
                  ) {
                    destSlots.forEach((ds, idx) => bookSlots(grade, day, [ds], run.cells[idx]));
                    if (tryAfterPerm(usedMask | (1 << ri), offset + run.cells.length, run.subjectCode)) return true;
                    unbookSlots(grade, day, destSlots);
                  }
                }
                return false;
              };

              const arCreates3CMorn = isDisallowedThreeConsecutive(
                ar.subjectCode,
                getGradeDayRegularInfo(grade, day, ar.subjectCode).existingPositions,
                []
              );
              if (!arCreates3CMorn && tryAfterPerm(0, 0)) {
                anyMoved = true;
                break;
              } else {
                unbookSlots(grade, day, mr.slots);
                mr.slots.forEach((s, idx) => bookSlots(grade, day, [s], mr.cells[idx]));
                aTotalSlots.forEach((s, idx) => bookSlots(grade, day, [s], aTotalCells[idx]));
              }
            }
          }
        }
      }
      if (anyMoved) break;

      // Strategy 2: Pull tail lesson from other days
      for (const otherDay of DAYS_OF_WEEK) {
        if (otherDay === day) continue;
        const otherSlots = getGradeDaySlots(grade, otherDay, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        for (let k = otherSlots.length - 1; k >= 0; k--) {
          const src = otherSlots[k];
          const cell = grid[grade][otherDay][src.slotId];
          if (cell && !cell.isLocked) {
            const isTail = otherSlots.slice(k + 1).every((s) => grid[grade][otherDay][s.slotId] === null);
            if (isTail && canMove(cell, otherDay, src, day, slot, grade)) {
              executeMove(grade, otherDay, src, day, slot);
              anyMoved = true;
              break;
            }
          }
        }
        if (anyMoved) break;
      }
      if (anyMoved) break;

      // Strategy 2C: If Year 1 W4 is the gap and another day's tail [1]-block matches a W4 subject on some `dayW4`,
      // rotate unlocked morning runs on `dayW4` so W4 changes subject cleanly, then move the tail into `gap`!
      if (isKP2027Year1 && grade === 1 && slot.slotId === 'W4') {
        for (const dayW4 of DAYS_OF_WEEK) {
          if (dayW4 === day || anyMoved) continue;
          const w4Cell = grid[1]?.[dayW4]?.['W4'];
          if (!w4Cell || w4Cell.isLocked || w4Cell.subjectCode === 'PJ') continue;
          const dW4Morn = getGradeDaySlots(1, dayW4, academicYear).filter(
            (s) => !s.isRecess && s.endMinutes <= 585 && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA'
          );
          if (dW4Morn.some((s) => !grid[1][dayW4][s.slotId])) continue;
          // Collect contiguous unlocked runs in dayW4 morning (after any locked/PJ run)
          const dW4Runs: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
          let startIdx = 0;
          for (let i = 0; i < dW4Morn.length; i++) {
            const mc = grid[1][dayW4][dW4Morn[i].slotId];
            if (mc && (mc.isLocked || mc.subjectCode === 'PJ')) startIdx = i + 1;
          }
          const rotSlots = dW4Morn.slice(startIdx);
          let ri = 0;
          while (ri < rotSlots.length) {
            const mc = grid[1][dayW4][rotSlots[ri].slotId]!;
            const rs: SlotTimeInfo[] = [rotSlots[ri]];
            const rc: TimetableCell[] = [mc];
            while (ri + 1 < rotSlots.length) {
              const nc = grid[1][dayW4][rotSlots[ri + 1].slotId];
              if (!nc || nc.subjectCode !== mc.subjectCode) break;
              rs.push(rotSlots[ri + 1]);
              rc.push(nc);
              ri++;
            }
            dW4Runs.push({ slots: rs, cells: rc, subjectCode: mc.subjectCode, teacherCode: mc.teacherCode });
            ri++;
          }
          if (dW4Runs.length >= 2 && rotSlots.some((s) => s.slotId === 'W4')) {
            const origSlots = dW4Runs.flatMap((r) => r.slots);
            const origCells = dW4Runs.flatMap((r) => r.cells);
            for (const candRun of dW4Runs) {
              if (anyMoved) break;
              if (candRun.subjectCode === w4Cell.subjectCode) continue;
              const y1w4Other = DAYS_OF_WEEK.filter((d) => d !== dayW4 && d !== day)
                .map((d) => {
                  const c = grid[1]?.[d]?.['W4'];
                  return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                })
                .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
              if (!canAssignYear1Period4(1, 4, candRun.subjectCode, candRun.teacherCode, y1w4Other, false)) continue;

              // Place candRun at tail of rotSlots (so candRun lands on W4!) and other runs before it
              const otherRuns = dW4Runs.filter((r) => r !== candRun);
              const arranged = [...otherRuns, candRun];
              const destFlatSlots: SlotTimeInfo[] = [];
              let offset = 0;
              arranged.forEach((r) => {
                destFlatSlots.push(...rotSlots.slice(offset, offset + r.cells.length));
                offset += r.cells.length;
              });

              unbookSlots(1, dayW4, origSlots);
              let allFree = true;
              offset = 0;
              for (const r of arranged) {
                const ds = rotSlots.slice(offset, offset + r.cells.length);
                if (
                  !isSlotFreeForTeacher(r.teacherCode, dayW4, ds, r.subjectCode, 1, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  })
                ) {
                  allFree = false;
                  break;
                }
                offset += r.cells.length;
              }
              if (!allFree) {
                origSlots.forEach((s, idx) => bookSlots(1, dayW4, [s], origCells[idx]));
                continue;
              }
              offset = 0;
              arranged.forEach((r) => {
                const ds = rotSlots.slice(offset, offset + r.cells.length);
                ds.forEach((s, idx) => bookSlots(1, dayW4, [s], r.cells[idx]));
                offset += r.cells.length;
              });

              // Verify we didn't create 3-consecutive anywhere in dayW4 (including across Recess into W5)
              const creates3C = arranged.some((r) =>
                isDisallowedThreeConsecutive(r.subjectCode, getGradeDayRegularInfo(1, dayW4, r.subjectCode).existingPositions, [])
              );
              if (!creates3C) {
                for (const otherDay of DAYS_OF_WEEK) {
                  if (otherDay === day || anyMoved) continue;
                  const oSlots = getGradeDaySlots(1, otherDay, academicYear).filter(
                    (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                  );
                  for (let k = oSlots.length - 1; k >= 0; k--) {
                    const src = oSlots[k];
                    const cell = grid[1][otherDay][src.slotId];
                    if (cell && !cell.isLocked) {
                      const isTail = oSlots.slice(k + 1).every((s) => grid[1][otherDay][s.slotId] === null);
                      if (isTail && canMove(cell, otherDay, src, day, slot, 1)) {
                        executeMove(1, otherDay, src, day, slot);
                        anyMoved = true;
                        break;
                      }
                    }
                  }
                }
              }
              if (!anyMoved) {
                unbookSlots(1, dayW4, origSlots);
                origSlots.forEach((s, idx) => bookSlots(1, dayW4, [s], origCells[idx]));
              }
            }
          }

          // Also try swapping the W4-ending unlocked morning run on `dayW4` with an equal-length unlocked afternoon run on `dayW4`
          if (!anyMoved && dW4Runs.length >= 1) {
            const w4Run = dW4Runs[dW4Runs.length - 1];
            const dW4After = getGradeDaySlots(1, dayW4, academicYear).filter(
              (s) => !s.isRecess && s.startMinutes >= 615 && s.slotId !== 'PKAR' && s.slotId !== 'TASMIK'
            );
            const afterRuns: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
            let ai = 0;
            while (ai < dW4After.length) {
              const ac = grid[1][dayW4][dW4After[ai].slotId];
              if (!ac) { ai++; continue; }
              const rS: SlotTimeInfo[] = [dW4After[ai]];
              const rC: TimetableCell[] = [ac];
              while (ai + 1 < dW4After.length) {
                const nc = grid[1][dayW4][dW4After[ai + 1].slotId];
                if (!nc || nc.subjectCode !== ac.subjectCode || nc.isLocked) break;
                rS.push(dW4After[ai + 1]);
                rC.push(nc);
                ai++;
              }
              if (!rC.some((c) => c.isLocked) && ac.subjectCode !== 'PJ') {
                afterRuns.push({ slots: rS, cells: rC, subjectCode: ac.subjectCode, teacherCode: ac.teacherCode });
              }
              ai++;
            }

            const y1w4Other = DAYS_OF_WEEK.filter((d) => d !== dayW4 && d !== day)
              .map((d) => {
                const c = grid[1]?.[d]?.['W4'];
                return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
              })
              .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;

            for (const aRun of afterRuns) {
              if (anyMoved) break;
              if (aRun.slots.length !== w4Run.slots.length || aRun.subjectCode === w4Run.subjectCode) continue;
              if (!canAssignYear1Period4(1, 4, aRun.subjectCode, aRun.teacherCode, y1w4Other, false)) continue;

              unbookSlots(1, dayW4, [...w4Run.slots, ...aRun.slots]);
              const okW4 = isSlotFreeForTeacher(aRun.teacherCode, dayW4, w4Run.slots, aRun.subjectCode, 1, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              });
              const okA =
                okW4 &&
                isSlotFreeForTeacher(w4Run.teacherCode, dayW4, aRun.slots, w4Run.subjectCode, 1, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                });
              if (okW4 && okA) {
                w4Run.slots.forEach((s, idx) => bookSlots(1, dayW4, [s], aRun.cells[idx]));
                aRun.slots.forEach((s, idx) => bookSlots(1, dayW4, [s], w4Run.cells[idx]));

                const creates3CAfter = [aRun.subjectCode, w4Run.subjectCode].some((sc) =>
                  isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(1, dayW4, sc).existingPositions, [])
                );
                if (!creates3CAfter) {
                  for (const otherDay of DAYS_OF_WEEK) {
                    if (otherDay === day || anyMoved) continue;
                    const oSlots = getGradeDaySlots(1, otherDay, academicYear).filter(
                      (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                    );
                    for (let k = oSlots.length - 1; k >= 0; k--) {
                      const src = oSlots[k];
                      const cell = grid[1][otherDay][src.slotId];
                      if (cell && !cell.isLocked) {
                        const isTail = oSlots.slice(k + 1).every((s) => grid[1][otherDay][s.slotId] === null);
                        if (isTail && canMove(cell, otherDay, src, day, slot, 1)) {
                          executeMove(1, otherDay, src, day, slot);
                          anyMoved = true;
                          break;
                        }
                      }
                    }
                  }
                }
                if (!anyMoved) {
                  unbookSlots(1, dayW4, [...w4Run.slots, ...aRun.slots]);
                  w4Run.slots.forEach((s, idx) => bookSlots(1, dayW4, [s], w4Run.cells[idx]));
                  aRun.slots.forEach((s, idx) => bookSlots(1, dayW4, [s], aRun.cells[idx]));
                }
              } else {
                w4Run.slots.forEach((s, idx) => bookSlots(1, dayW4, [s], w4Run.cells[idx]));
                aRun.slots.forEach((s, idx) => bookSlots(1, dayW4, [s], aRun.cells[idx]));
              }
            }
          }
        }
      }
      if (anyMoved) break;

      // Strategy 2B: Pull a standalone [1] from an earlier slot on otherDay if its afternoon tail [2]/[3] can slide left cleanly!
      for (const otherDay of DAYS_OF_WEEK) {
        if (otherDay === day) continue;
        const oAll = getGradeDaySlots(grade, otherDay, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        const oAftern = oAll.filter((s) => s.startMinutes >= 615);
        for (let k = 0; k < oAftern.length; k++) {
          const src = oAftern[k];
          const cell = grid[grade][otherDay][src.slotId];
          if (!cell || cell.isLocked) continue;
          const tailAfter = oAftern.slice(k + 1);
          const occupiedTail = tailAfter.filter((s) => grid[grade][otherDay][s.slotId] !== null);
          if (occupiedTail.length === 0) continue;
          const contiguousAfter: SlotTimeInfo[] = [];
          for (let r = k + 1; r < oAftern.length; r++) {
            const cNext = grid[grade][otherDay][oAftern[r].slotId];
            if (!cNext) break;
            contiguousAfter.push(oAftern[r]);
          }
          if (contiguousAfter.length !== occupiedTail.length || contiguousAfter.some((s) => grid[grade][otherDay][s.slotId]?.isLocked || grid[grade][otherDay][s.slotId]?.subjectCode === 'PJ')) {
            continue;
          }
          if (!canMove(cell, otherDay, src, day, slot, grade)) continue;

          // Check if contiguousAfter can shift 1 slot left safely
          const afterCells = contiguousAfter.map((s) => grid[grade][otherDay][s.slotId]!);
          const destAfter = [src, ...contiguousAfter.slice(0, -1)];
          unbookSlots(grade, otherDay, [src, ...contiguousAfter]);
          const shiftOk = afterCells.every((ac, idx) =>
            isSlotFreeForTeacher(ac.teacherCode, otherDay, [destAfter[idx]], ac.subjectCode, grade, {
              dailyCapOverride: 8,
              enforceBreaks: false,
              allowSingleDayOver7: true,
            })
          );
          let shiftCreates3C = false;
          if (shiftOk) {
            destAfter.forEach((ds, idx) => bookSlots(grade, otherDay, [ds], afterCells[idx]));
            shiftCreates3C = Array.from(new Set(afterCells.map((ac) => ac.subjectCode))).some((sc) =>
              isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, otherDay, sc).existingPositions, [])
            );
            unbookSlots(grade, otherDay, destAfter);
          }
          bookSlots(grade, otherDay, [src], cell);
          contiguousAfter.forEach((s, idx) => bookSlots(grade, otherDay, [s], afterCells[idx]));
          if (shiftOk && !shiftCreates3C) {
            executeMove(grade, otherDay, src, day, slot);
            for (let idx = 0; idx < contiguousAfter.length; idx++) {
              executeMove(grade, otherDay, contiguousAfter[idx], otherDay, destAfter[idx]);
            }
            anyMoved = true;
            break;
          }
        }
        if (anyMoved) break;
      }
      if (anyMoved) break;

      // Strategy 3: 2-way swap with tail of another day
      for (const otherDay of DAYS_OF_WEEK) {
        const allDaySlots = getGradeDaySlots(grade, otherDay, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        for (const candSlot of allDaySlots) {
          const candCell = grid[grade][otherDay][candSlot.slotId];
          if (!candCell || candCell.isLocked) continue;
          if (canMove(candCell, otherDay, candSlot, day, slot, grade)) {
            for (const thirdDay of DAYS_OF_WEEK) {
              const thirdSlots = getGradeDaySlots(grade, thirdDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              for (let t = thirdSlots.length - 1; t >= 0; t--) {
                const tailSlot = thirdSlots[t];
                const tailCell = grid[grade][thirdDay][tailSlot.slotId];
                if (!tailCell || tailCell.isLocked) continue;
                const isTail = thirdSlots.slice(t + 1).every((s) => grid[grade][thirdDay][s.slotId] === null);
                if (!isTail) continue;

                // Execute first step provisionally and check second step accurately!
                executeMove(grade, otherDay, candSlot, day, slot);
                if (canMove(tailCell, thirdDay, tailSlot, otherDay, candSlot, grade)) {
                  executeMove(grade, thirdDay, tailSlot, otherDay, candSlot);
                  anyMoved = true;
                  break;
                } else {
                  // Revert provisional move
                  executeMove(grade, day, slot, otherDay, candSlot);
                }
              }
              if (anyMoved) break;
            }
          }
          if (anyMoved) break;
        }
        if (anyMoved) break;
      }
      if (anyMoved) break;

      // Strategy 3C: Swap a [2]-block on `day` with a [2]-block on `otherDay` to unblock a tail [1] into `gap`!
      const dayAllReg = getGradeDaySlots(grade, day, academicYear).filter(
        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
      );
      for (let dIdx = 0; dIdx < dayAllReg.length - 1; dIdx++) {
        if (anyMoved) break;
        const d1 = dayAllReg[dIdx];
        const d2 = dayAllReg[dIdx + 1];
        if (d1.endMinutes <= 585 && d2.startMinutes >= 615) continue;
        const dc1 = grid[grade][day][d1.slotId];
        const dc2 = grid[grade][day][d2.slotId];
        if (!dc1 || !dc2 || dc1.isLocked || dc2.isLocked || dc1.subjectCode !== dc2.subjectCode || dc1.subjectCode === 'PM/PAI') continue;
        if (dIdx > 0 && grid[grade][day][dayAllReg[dIdx - 1].slotId]?.subjectCode === dc1.subjectCode) continue;
        if (dIdx + 2 < dayAllReg.length && grid[grade][day][dayAllReg[dIdx + 2].slotId]?.subjectCode === dc1.subjectCode) continue;
        if (isKP2027Year1 && grade === 1 && (d1.slotId === 'W4' || d2.slotId === 'W4')) continue;

        for (const otherDay of DAYS_OF_WEEK) {
          if (otherDay === day || anyMoved) continue;
          const oReg = getGradeDaySlots(grade, otherDay, academicYear).filter(
            (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
          );
          for (let oIdx = 0; oIdx < oReg.length - 1; oIdx++) {
            if (anyMoved) break;
            const o1 = oReg[oIdx];
            const o2 = oReg[oIdx + 1];
            if (o1.endMinutes <= 585 && o2.startMinutes >= 615) continue;
            const oc1 = grid[grade][otherDay][o1.slotId];
            const oc2 = grid[grade][otherDay][o2.slotId];
            if (!oc1 || !oc2 || oc1.isLocked || oc2.isLocked || oc1.subjectCode !== oc2.subjectCode || oc1.subjectCode === 'PM/PAI') continue;
            if (oc1.subjectCode === dc1.subjectCode) continue;
            if (oIdx > 0 && grid[grade][otherDay][oReg[oIdx - 1].slotId]?.subjectCode === oc1.subjectCode) continue;
            if (oIdx + 2 < oReg.length && grid[grade][otherDay][oReg[oIdx + 2].slotId]?.subjectCode === oc1.subjectCode) continue;
            if (isKP2027Year1 && grade === 1 && (o1.slotId === 'W4' || o2.slotId === 'W4')) continue;

            unbookSlots(grade, day, [d1, d2]);
            unbookSlots(grade, otherDay, [o1, o2]);

            const maxSubD = Math.max(getMaxSubjectsPerDay(grade), getGradeDayRegularInfo(grade, day, oc1.subjectCode).distinctCount);
            const maxSubO = Math.max(getMaxSubjectsPerDay(grade), getGradeDayRegularInfo(grade, otherDay, dc1.subjectCode).distinctCount);
            const infoD = getGradeDayRegularInfo(grade, day, oc1.subjectCode);
            const infoO = getGradeDayRegularInfo(grade, otherDay, dc1.subjectCode);
            const posD = [d1, d2].map((sg) => infoD.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
            const posO = [o1, o2].map((sg) => infoO.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));

            const okSwap =
              canAddSubjectToClassDay(infoD.lessonsList, oc1.subjectCode, 2, grade, {
                maxSubjectsOverride: maxSubD,
                existingPeriodPositions: infoD.existingPositions,
                candidatePeriodPositions: posD,
              }) &&
              canAddSubjectToClassDay(infoO.lessonsList, dc1.subjectCode, 2, grade, {
                maxSubjectsOverride: maxSubO,
                existingPeriodPositions: infoO.existingPositions,
                candidatePeriodPositions: posO,
              }) &&
              isSlotFreeForTeacher(oc1.teacherCode, day, [d1, d2], oc1.subjectCode, grade, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              }) &&
              isSlotFreeForTeacher(dc1.teacherCode, otherDay, [o1, o2], dc1.subjectCode, grade, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              });

            if (!okSwap) {
              bookSlots(grade, day, [d1], dc1);
              bookSlots(grade, day, [d2], dc2);
              bookSlots(grade, otherDay, [o1], oc1);
              bookSlots(grade, otherDay, [o2], oc2);
              continue;
            }

            bookSlots(grade, day, [d1], oc1);
            bookSlots(grade, day, [d2], oc2);
            bookSlots(grade, otherDay, [o1], dc1);
            bookSlots(grade, otherDay, [o2], dc2);

            for (const thirdDay of DAYS_OF_WEEK) {
              if (anyMoved) break;
              const tSlots = getGradeDaySlots(grade, thirdDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              for (let t = tSlots.length - 1; t >= 0; t--) {
                const tSlot = tSlots[t];
                const tCell = grid[grade][thirdDay][tSlot.slotId];
                if (tCell && !tCell.isLocked) {
                  const isTail = tSlots.slice(t + 1).every((s) => grid[grade][thirdDay][s.slotId] === null);
                  if (isTail && canMove(tCell, thirdDay, tSlot, day, slot, grade)) {
                    executeMove(grade, thirdDay, tSlot, day, slot);
                    anyMoved = true;
                    break;
                  }
                }
              }
            }

            if (!anyMoved) {
              unbookSlots(grade, day, [d1, d2]);
              unbookSlots(grade, otherDay, [o1, o2]);
              bookSlots(grade, day, [d1], dc1);
              bookSlots(grade, day, [d2], dc2);
              bookSlots(grade, otherDay, [o1], oc1);
              bookSlots(grade, otherDay, [o2], oc2);
            }
          }
        }
      }
      if (anyMoved) break;
      // Strategy 3D: Cross-day [2]-block swap followed immediately by re-packing `session` on `day` from index 0 (eliminates stubborn afternoon/morning holes like [MZ(1), ., ., BM(2)]!)
      {
        const targetSessSlots = session === 'morning' ? mSlots : aSlots;
        const gapIdx3D = targetSessSlots.findIndex((s) => s.slotId === slot.slotId);
        const hasOccAfterGap3D =
          gapIdx3D >= 0 && targetSessSlots.slice(gapIdx3D + 1).some((s) => grid[grade][day][s.slotId] !== null);
        const dayRunsSess: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
        let si = 0;
        while (hasOccAfterGap3D && si < targetSessSlots.length) {
          const sc = grid[grade][day][targetSessSlots[si].slotId];
          if (!sc) { si++; continue; }
          const rS: SlotTimeInfo[] = [targetSessSlots[si]];
          const rC: TimetableCell[] = [sc];
          while (si + 1 < targetSessSlots.length) {
            const nc = grid[grade][day][targetSessSlots[si + 1].slotId];
            if (!nc || nc.subjectCode !== sc.subjectCode || nc.isLocked) break;
            rS.push(targetSessSlots[si + 1]);
            rC.push(nc);
            si++;
          }
          dayRunsSess.push({ slots: rS, cells: rC, subjectCode: sc.subjectCode, teacherCode: sc.teacherCode });
          si++;
        }

        if (
          hasOccAfterGap3D &&
          dayRunsSess.length >= 2 &&
          dayRunsSess.length <= 4 &&
          !targetSessSlots.some((s) => grid[grade][day][s.slotId]?.isLocked || grid[grade][day][s.slotId]?.subjectCode === 'PJ')
        ) {
          const sessOccSlots = dayRunsSess.flatMap((r) => r.slots);
          const sessOccCells = dayRunsSess.flatMap((r) => r.cells);
          for (let rIdx = 0; rIdx < dayRunsSess.length && !anyMoved; rIdx++) {
            const dr = dayRunsSess[rIdx];
            if (dr.slots.length !== 2 || dr.subjectCode === 'PM/PAI') continue;
            if (isKP2027Year1 && grade === 1 && dr.slots.some((s) => s.slotId === 'W4')) continue;

            for (const otherDay of DAYS_OF_WEEK) {
              if (otherDay === day || anyMoved) continue;
              const oReg = getGradeDaySlots(grade, otherDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              for (let oIdx = 0; oIdx < oReg.length - 1 && !anyMoved; oIdx++) {
                const o1 = oReg[oIdx];
                const o2 = oReg[oIdx + 1];
                if (o1.endMinutes <= 585 && o2.startMinutes >= 615) continue;
                const oc1 = grid[grade][otherDay][o1.slotId];
                const oc2 = grid[grade][otherDay][o2.slotId];
                if (!oc1 || !oc2 || oc1.isLocked || oc2.isLocked || oc1.subjectCode !== oc2.subjectCode || oc1.subjectCode === 'PM/PAI' || oc1.subjectCode === dr.subjectCode) continue;
                if (oIdx > 0 && grid[grade][otherDay][oReg[oIdx - 1].slotId]?.subjectCode === oc1.subjectCode) continue;
                if (oIdx + 2 < oReg.length && grid[grade][otherDay][oReg[oIdx + 2].slotId]?.subjectCode === oc1.subjectCode) continue;
                if (isKP2027Year1 && grade === 1 && (o1.slotId === 'W4' || o2.slotId === 'W4')) continue;

                unbookSlots(grade, day, sessOccSlots);
                unbookSlots(grade, otherDay, [o1, o2]);

                const maxSubD = Math.max(getMaxSubjectsPerDay(grade), getGradeDayRegularInfo(grade, day, oc1.subjectCode).distinctCount);
                const maxSubO = Math.max(getMaxSubjectsPerDay(grade), getGradeDayRegularInfo(grade, otherDay, dr.subjectCode).distinctCount);
                const infoD = getGradeDayRegularInfo(grade, day, oc1.subjectCode);
                const infoO = getGradeDayRegularInfo(grade, otherDay, dr.subjectCode);
                const posO = [o1, o2].map((sg) => infoO.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));

                const okIntoO =
                  canAddSubjectToClassDay(infoO.lessonsList, dr.subjectCode, 2, grade, {
                    maxSubjectsOverride: maxSubO,
                    existingPeriodPositions: infoO.existingPositions,
                    candidatePeriodPositions: posO,
                  }) &&
                  isSlotFreeForTeacher(dr.teacherCode, otherDay, [o1, o2], dr.subjectCode, grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });

                // Notice dr's subject is temporarily removed only inside session; infoD includes the other session on `day`!
                const okSubD = canAddSubjectToClassDay(infoD.lessonsList, oc1.subjectCode, 2, grade, {
                  maxSubjectsOverride: maxSubD,
                  existingPeriodPositions: infoD.existingPositions,
                });

                if (okIntoO && okSubD) {
                  bookSlots(grade, otherDay, [o1], dr.cells[0]);
                  bookSlots(grade, otherDay, [o2], dr.cells[1]);

                  const packedRuns = dayRunsSess.map((r, idx) =>
                    idx === rIdx ? { cells: [oc1, oc2], subjectCode: oc1.subjectCode, teacherCode: oc1.teacherCode } : r
                  );
                  const checkSubs3D = Array.from(new Set(packedRuns.map((r) => r.subjectCode)));
                  const tryPack3D = (usedMask: number, offset: number, prevSub?: string): boolean => {
                    if (usedMask === (1 << packedRuns.length) - 1) {
                      return !checkSubs3D.some((sc) =>
                        isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
                      );
                    }
                    for (let pi = 0; pi < packedRuns.length; pi++) {
                      if (usedMask & (1 << pi)) continue;
                      const run = packedRuns[pi];
                      if (prevSub && prevSub === run.subjectCode) continue;
                      const destSlots = targetSessSlots.slice(offset, offset + run.cells.length);
                      if (destSlots.length !== run.cells.length) continue;
                      const w4Guard =
                        !(isKP2027Year1 && grade === 1 && destSlots.some((s) => s.slotId === 'W4')) ||
                        canAssignYear1Period4(
                          1,
                          4,
                          run.subjectCode,
                          run.teacherCode,
                          DAYS_OF_WEEK.filter((d) => d !== day)
                            .map((d) => {
                              const cw4 = grid[1]?.[d]?.['W4'];
                              return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
                            })
                            .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
                          false
                        );
                      if (
                        w4Guard &&
                        isSlotFreeForTeacher(run.teacherCode, day, destSlots, run.subjectCode, grade, {
                          dailyCapOverride: 8,
                          enforceBreaks: false,
                          allowSingleDayOver7: true,
                        })
                      ) {
                        destSlots.forEach((ds, idx) => bookSlots(grade, day, [ds], run.cells[idx]));
                        if (tryPack3D(usedMask | (1 << pi), offset + run.cells.length, run.subjectCode)) return true;
                        unbookSlots(grade, day, destSlots);
                      }
                    }
                    return false;
                  };

                  if (tryPack3D(0, 0)) {
                    anyMoved = true;
                    break;
                  }
                  unbookSlots(grade, otherDay, [o1, o2]);
                }

                sessOccSlots.forEach((s, idx) => bookSlots(grade, day, [s], sessOccCells[idx]));
                bookSlots(grade, otherDay, [o1], oc1);
                bookSlots(grade, otherDay, [o2], oc2);
              }
            }
          }
        }
      }
      if (anyMoved) break;

      // Strategy 4: Unblock teacher conflict at (grade, day, slot) by swapping a blocking [1]-block in another grade on the same day,
      // then pulling a tail [1]-block from another day OR same-day later tail (into `gap`)!
      for (const otherDay of DAYS_OF_WEEK) {
        if (anyMoved) break;
        const oAll = getGradeDaySlots(grade, otherDay, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        const slotIdxOnDay = otherDay === day ? oAll.findIndex((s) => s.slotId === slot.slotId) : -1;
        for (let k = oAll.length - 1; k >= 0; k--) {
          if (anyMoved) break;
          if (otherDay === day && k <= slotIdxOnDay) continue;
          const src = oAll[k];
          const srcCell = grid[grade][otherDay][src.slotId];
          if (!srcCell || srcCell.isLocked || srcCell.subjectCode === 'PJ' || srcCell.subjectCode === 'PM/PAI') continue;

          // Only consider moving `src` if slots after `src` on `otherDay` are either all empty OR all in afternoon and shiftable 1 left!
          const afterInDay = oAll.slice(k + 1);
          const occupiedAfter = afterInDay.filter((s) => grid[grade][otherDay][s.slotId] !== null);
          const isTail = occupiedAfter.length === 0;
          const sameAfterSess = src.startMinutes >= 615 && occupiedAfter.length > 0;
          let contiguousAfter: SlotTimeInfo[] = [];
          if (sameAfterSess) {
            for (let r = k + 1; r < oAll.length; r++) {
              if (!grid[grade][otherDay][oAll[r].slotId]) break;
              contiguousAfter.push(oAll[r]);
            }
            if (
              contiguousAfter.length !== occupiedAfter.length ||
              contiguousAfter.some((s) => grid[grade][otherDay][s.slotId]?.isLocked || grid[grade][otherDay][s.slotId]?.subjectCode === 'PJ')
            ) {
              continue;
            }
          } else if (!isTail) {
            continue;
          }

          // Don't split a [2]/[3] block on `otherDay`
          const srcHasAdj =
            (k > 0 && grid[grade][otherDay][oAll[k - 1].slotId]?.subjectCode === srcCell.subjectCode) ||
            (k + 1 < oAll.length && grid[grade][otherDay][oAll[k + 1].slotId]?.subjectCode === srcCell.subjectCode);
          if (srcHasAdj) continue;

          // Check class-side rules on (grade, day, slot) and Y1 W4 rule + daily cap/over7 limit for `srcCell`
          if (isKP2027Year1 && grade === 1 && slot.slotId === 'W4') {
            const y1w4 = DAYS_OF_WEEK.filter((d) => d !== day)
              .map((d) => {
                const c = grid[1]?.[d]?.['W4'];
                return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
              })
              .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
            if (!canAssignYear1Period4(1, 4, srcCell.subjectCode, srcCell.teacherCode, y1w4, false)) continue;
          }

          const toInfo4 = getGradeDayRegularInfo(grade, day, srcCell.subjectCode, new Set([slot.slotId]));
          const toPos4 = toInfo4.regularSlots.findIndex((rs) => rs.slotId === slot.slotId);
          const maxSub4 = getMaxSubjectsPerDay(grade) + (grade <= 3 ? 1 : 0);
          if (
            !canAddSubjectToClassDay(toInfo4.lessonsList, srcCell.subjectCode, 1, grade, {
              maxSubjectsOverride: maxSub4,
              existingPeriodPositions: toInfo4.existingPositions,
              candidatePeriodPositions: [toPos4],
            })
          ) {
            continue;
          }

          const srcTeachers = getAllCellTeacherCodes(srcCell, normalizedPemCode);
          if (srcTeachers.length !== 1) continue;
          const srcT = srcTeachers[0];

          // Find exact clock conflict for `srcT` in another grade on `day` overlapping `slot`
          const conflicts: Array<{ otherG: number; conflictSlot: SlotTimeInfo; conflictCell: TimetableCell }> = [];
          for (let og = 1; og <= 6; og++) {
            if (og === grade) continue;
            const ogSlots = getGradeDaySlots(og, day, academicYear).filter(
              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
            );
            for (const ogs of ogSlots) {
              const ogc = grid[og][day][ogs.slotId];
              if (!ogc || !ogc.teacherCode) continue;
              const oTs = getAllCellTeacherCodes(ogc, normalizedPemCode);
              if (!oTs.includes(srcT)) continue;
              if (Math.max(ogs.startMinutes, slot.startMinutes) < Math.min(ogs.endMinutes, slot.endMinutes)) {
                conflicts.push({ otherG: og, conflictSlot: ogs, conflictCell: ogc });
              }
            }
          }
          if (conflicts.length !== 1) continue;
          const { otherG, conflictSlot, conflictCell } = conflicts[0];
          if (conflictCell.isLocked || conflictCell.subjectCode === 'PJ' || conflictCell.subjectCode === 'PM/PAI') continue;
          if (isKP2027Year1 && otherG === 1 && conflictSlot.slotId === 'W4') continue;

          // Ensure conflictCell is a standalone [1]-block in otherG on `day`
          const ogRegSlots = getGradeDaySlots(otherG, day, academicYear).filter(
            (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
          );
          const cIdx = ogRegSlots.findIndex((s) => s.slotId === conflictSlot.slotId);
          const cHasAdj =
            (cIdx > 0 && grid[otherG][day][ogRegSlots[cIdx - 1].slotId]?.subjectCode === conflictCell.subjectCode) ||
            (cIdx >= 0 && cIdx + 1 < ogRegSlots.length && grid[otherG][day][ogRegSlots[cIdx + 1].slotId]?.subjectCode === conflictCell.subjectCode);
          if (cHasAdj) continue;

          // Try swapping conflictCell with another standalone [1]-block `partnerSlot` on `(otherG, day)`!
          for (let pIdx = 0; pIdx < ogRegSlots.length; pIdx++) {
            if (pIdx === cIdx) continue;
            const partnerSlot = ogRegSlots[pIdx];
            const partnerCell = grid[otherG][day][partnerSlot.slotId];
            if (!partnerCell || partnerCell.isLocked || partnerCell.subjectCode === 'PJ' || partnerCell.subjectCode === 'PM/PAI') continue;
            if (isKP2027Year1 && otherG === 1 && partnerSlot.slotId === 'W4') continue;
            if (partnerCell.subjectCode === conflictCell.subjectCode) continue;
            const pHasAdj =
              (pIdx > 0 && grid[otherG][day][ogRegSlots[pIdx - 1].slotId]?.subjectCode === partnerCell.subjectCode) ||
              (pIdx + 1 < ogRegSlots.length && grid[otherG][day][ogRegSlots[pIdx + 1].slotId]?.subjectCode === partnerCell.subjectCode);
            if (pHasAdj) continue;

            // Execute provisional swap in `otherG` on `day` (same day = 0 load change for both teachers; just check clock free)
            unbookSlots(otherG, day, [conflictSlot, partnerSlot]);
            const cOk = isSlotFreeForTeacher(conflictCell.teacherCode, day, [partnerSlot], conflictCell.subjectCode, otherG, {
              dailyCapOverride: 8,
              enforceBreaks: false,
              allowSingleDayOver7: true,
            });
            const pOk =
              cOk &&
              isSlotFreeForTeacher(partnerCell.teacherCode, day, [conflictSlot], partnerCell.subjectCode, otherG, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              });

            if (!cOk || !pOk) {
              bookSlots(otherG, day, [conflictSlot], conflictCell);
              bookSlots(otherG, day, [partnerSlot], partnerCell);
              continue;
            }
            bookSlots(otherG, day, [partnerSlot], conflictCell);
            bookSlots(otherG, day, [conflictSlot], partnerCell);

            // Now test moving `srcCell` from `(grade, otherDay, src)` to `(grade, day, slot)` (+ shifting `contiguousAfter` if needed)
            let canCompleteMove = canMove(srcCell, otherDay, src, day, slot, grade);
            if (canCompleteMove && sameAfterSess && contiguousAfter.length > 0) {
              const afterCells = contiguousAfter.map((s) => grid[grade][otherDay][s.slotId]!);
              const destAfter = [src, ...contiguousAfter.slice(0, -1)];
              unbookSlots(grade, otherDay, [src, ...contiguousAfter]);
              canCompleteMove = afterCells.every((ac, idx) =>
                isSlotFreeForTeacher(ac.teacherCode, otherDay, [destAfter[idx]], ac.subjectCode, grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                })
              );
              if (canCompleteMove) {
                destAfter.forEach((ds, idx) => bookSlots(grade, otherDay, [ds], afterCells[idx]));
                const shiftCreates3C = Array.from(new Set(afterCells.map((ac) => ac.subjectCode))).some((sc) =>
                  isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, otherDay, sc).existingPositions, [])
                );
                unbookSlots(grade, otherDay, destAfter);
                canCompleteMove = !shiftCreates3C;
              }
              bookSlots(grade, otherDay, [src], srcCell);
              contiguousAfter.forEach((s, idx) => bookSlots(grade, otherDay, [s], afterCells[idx]));
              if (canCompleteMove) {
                executeMove(grade, otherDay, src, day, slot);
                for (let idx = 0; idx < contiguousAfter.length; idx++) {
                  executeMove(grade, otherDay, contiguousAfter[idx], otherDay, destAfter[idx]);
                }
                anyMoved = true;
                break;
              }
            } else if (canCompleteMove && isTail) {
              executeMove(grade, otherDay, src, day, slot);
              anyMoved = true;
              break;
            }

            // Revert `otherG` swap if couldn't complete move
            unbookSlots(otherG, day, [conflictSlot, partnerSlot]);
            bookSlots(otherG, day, [conflictSlot], conflictCell);
            bookSlots(otherG, day, [partnerSlot], partnerCell);
          }
        }
      }
      if (anyMoved) break;

      // Strategy 5: Last-resort clean gap elimination (preserves 0 fragmentation & all daily caps!):
      // 5A: Detach the 3rd period of ANY [3]-period major language block on `otherDay` (at tail OR sliding subsequent same-session slots left by 1) into `gap`
      for (const otherDay of DAYS_OF_WEEK) {
        if (otherDay === day || anyMoved) continue;
        const oAll = getGradeDaySlots(grade, otherDay, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        for (let rStart = 0; rStart + 2 < oAll.length && !anyMoved; rStart++) {
          const s0 = oAll[rStart];
          const s1 = oAll[rStart + 1];
          const s2 = oAll[rStart + 2];
          const c0 = grid[grade][otherDay][s0.slotId];
          const c1 = grid[grade][otherDay][s1.slotId];
          const c2 = grid[grade][otherDay][s2.slotId];
          if (
            !c0 ||
            !c1 ||
            !c2 ||
            c2.isLocked ||
            !(c2.subjectCode.trim().toUpperCase() === 'BM' || c2.subjectCode.trim().toUpperCase() === 'BI') ||
            c0.subjectCode !== c2.subjectCode ||
            c1.subjectCode !== c2.subjectCode
          ) {
            continue;
          }
          // Check if slots after rStart+2 are all empty OR contiguous unlocked same-session blocks shiftable 1 slot left!
          const s2IsMorn = s2.endMinutes <= 585;
          const afterOcc: SlotTimeInfo[] = [];
          let validShiftChain = true;
          let seenEmptyAfter = false;
          for (let k = rStart + 3; k < oAll.length; k++) {
            const sk = oAll[k];
            const ck = grid[grade][otherDay][sk.slotId];
            if (!ck) {
              seenEmptyAfter = true;
              continue;
            }
            if (seenEmptyAfter || (sk.endMinutes <= 585) !== s2IsMorn || ck.isLocked || ck.subjectCode === 'PJ') {
              validShiftChain = false;
              break;
            }
            if (isKP2027Year1 && grade === 1 && (sk.slotId === 'W4' || oAll[k - 1].slotId === 'W4')) {
              validShiftChain = false;
              break;
            }
            afterOcc.push(sk);
          }
          if (!validShiftChain) continue;

          const y1w4Ok =
            !(isKP2027Year1 && grade === 1 && slot.slotId === 'W4') ||
            canAssignYear1Period4(
              1,
              4,
              c2.subjectCode,
              c2.teacherCode,
              DAYS_OF_WEEK.filter((d) => d !== day)
                .map((d) => {
                  const cw4 = grid[1]?.[d]?.['W4'];
                  return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
                })
                .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
              false
            );
          const maxSub5 = getMaxSubjectsPerDay(grade) + (grade <= 3 ? 1 : 0);
          const toInfo5 = getGradeDayRegularInfo(grade, day, c2.subjectCode, new Set([slot.slotId]));
          const toPos5 = toInfo5.regularSlots.findIndex((rs) => rs.slotId === slot.slotId);
          const subjOk = canAddSubjectToClassDay(toInfo5.lessonsList, c2.subjectCode, 1, grade, {
            maxSubjectsOverride: maxSub5,
            existingPeriodPositions: toInfo5.existingPositions,
            candidatePeriodPositions: [toPos5],
          });
          if (!y1w4Ok || !subjOk) continue;

          // Verify shifting `afterOcc` left by 1 slot on `otherDay` works
          const destShiftSlots = afterOcc.map((_, idx) => oAll[rStart + 2 + idx]);
          const afterCells = afterOcc.map((s) => grid[grade][otherDay][s.slotId]!);
          unbookSlots(grade, otherDay, [s2, ...afterOcc]);

          let shiftOk = true;
          for (let idx = 0; idx < afterOcc.length; idx++) {
            const ac = afterCells[idx];
            const ds = destShiftSlots[idx];
            if (
              !isSlotFreeForTeacher(ac.teacherCode, otherDay, [ds], ac.subjectCode, grade, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              })
            ) {
              shiftOk = false;
              break;
            }
            bookSlots(grade, otherDay, [ds], ac);
          }

          if (shiftOk) {
            const shift5ACreates3C = Array.from(new Set(afterCells.map((ac) => ac.subjectCode))).some((sc) =>
              isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, otherDay, sc).existingPositions, [])
            );
            if (shift5ACreates3C) shiftOk = false;
          }

          if (shiftOk) {
            const tFree = isSlotFreeForTeacher(
              c2.teacherCode,
              day,
              [slot],
              c2.subjectCode,
              grade,
              {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              }
            );

            if (tFree) {
              bookSlots(grade, day, [slot], c2);
              anyMoved = true;
              break;
            }
          }

          // Revert `otherDay` shift
          unbookSlots(grade, otherDay, destShiftSlots);
          bookSlots(grade, otherDay, [s2], c2);
          afterOcc.forEach((s, idx) => bookSlots(grade, otherDay, [s], afterCells[idx]));
        }
      }
      if (anyMoved) break;

      // 5B: Push a morning standalone [1]-block adjacent to `gap` onto an empty trailing slot of another day, then promote an afternoon [2]-block into [prev, gap]!
      if (session === 'morning' && sIdx >= 1) {
        const prevSlot = mSlots[sIdx - 1];
        const prevCell = grid[grade][day][prevSlot.slotId];
        if (prevCell && !prevCell.isLocked && prevCell.subjectCode !== 'PJ' && prevCell.subjectCode !== 'PM/PAI') {
          const mPrevAdj = sIdx - 2 >= 0 && grid[grade][day][mSlots[sIdx - 2].slotId]?.subjectCode === prevCell.subjectCode;
          if (!mPrevAdj && sIdx === mSlots.length - 1) {
            for (const otherDay of DAYS_OF_WEEK) {
              if (otherDay === day || anyMoved) continue;
              const oSlots = getGradeDaySlots(grade, otherDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              let lastOccIdxO = -1;
              for (let oi = oSlots.length - 1; oi >= 0; oi--) {
                if (grid[grade][otherDay][oSlots[oi].slotId] !== null) {
                  lastOccIdxO = oi;
                  break;
                }
              }
              if (lastOccIdxO < 0 || lastOccIdxO + 1 >= oSlots.length) continue;
              const oLastEmpty = oSlots[lastOccIdxO + 1];
              if (!canMove(prevCell, day, prevSlot, otherDay, oLastEmpty, grade)) continue;

              // Temporarily move prevCell -> oLastEmpty, leaving [prevSlot, slot] = 2 contiguous empty morning slots!
              executeMove(grade, day, prevSlot, otherDay, oLastEmpty);

              // Find an afternoon [2]-block on `day` to promote into [prevSlot, slot] + compact afternoon left
              const aUnlocked: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[] }> = [];
              let ai = 0;
              while (ai < aSlots.length) {
                const ac = grid[grade][day][aSlots[ai].slotId];
                if (!ac) { ai++; continue; }
                const rs: SlotTimeInfo[] = [aSlots[ai]];
                const rc: TimetableCell[] = [ac];
                while (ai + 1 < aSlots.length) {
                  const nc = grid[grade][day][aSlots[ai + 1].slotId];
                  if (!nc || nc.subjectCode !== ac.subjectCode || nc.isLocked) break;
                  rs.push(aSlots[ai + 1]);
                  rc.push(nc);
                  ai++;
                }
                aUnlocked.push({ slots: rs, cells: rc });
                ai++;
              }

              for (let rIdx = 0; rIdx < aUnlocked.length && !anyMoved; rIdx++) {
                const ar = aUnlocked[rIdx];
                if (ar.slots.length !== 2 || ar.cells.some((c) => c.isLocked)) continue;
                if (
                  isKP2027Year1 &&
                  grade === 1 &&
                  slot.slotId === 'W4' &&
                  !canAssignYear1Period4(
                    1,
                    4,
                    ar.cells[0].subjectCode,
                    ar.cells[0].teacherCode,
                    DAYS_OF_WEEK.filter((d) => d !== day)
                      .map((d) => {
                        const c = grid[1]?.[d]?.['W4'];
                        return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                      })
                      .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
                    false
                  )
                ) {
                  continue;
                }
                const remRuns = aUnlocked.filter((_, idx) => idx !== rIdx);
                const remSlots = remRuns.flatMap((r) => r.slots);
                const remCells = remRuns.flatMap((r) => r.cells);
                unbookSlots(grade, day, [...ar.slots, ...remSlots]);

                const arFitsMorn = isSlotFreeForTeacher(ar.cells[0].teacherCode, day, [prevSlot, slot], ar.cells[0].subjectCode, grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                });
                if (arFitsMorn) {
                  [prevSlot, slot].forEach((ds, idx) => bookSlots(grade, day, [ds], ar.cells[idx]));
                  let off = 0;
                  let remOk = !isDisallowedThreeConsecutive(
                    ar.cells[0].subjectCode,
                    getGradeDayRegularInfo(grade, day, ar.cells[0].subjectCode).existingPositions,
                    []
                  );
                  const packedSlots: SlotTimeInfo[] = [];
                  for (const rr of remRuns) {
                    if (!remOk) break;
                    const dss = aSlots.slice(off, off + rr.cells.length);
                    if (
                      dss.length !== rr.cells.length ||
                      !isSlotFreeForTeacher(rr.cells[0].teacherCode, day, dss, rr.cells[0].subjectCode, grade, {
                        dailyCapOverride: 8,
                        enforceBreaks: false,
                        allowSingleDayOver7: true,
                      })
                    ) {
                      remOk = false;
                      break;
                    }
                    dss.forEach((ds, idx) => {
                      bookSlots(grade, day, [ds], rr.cells[idx]);
                      packedSlots.push(ds);
                    });
                    off += rr.cells.length;
                  }
                  if (
                    remOk &&
                    !Array.from(new Set(remRuns.map((r) => r.cells[0].subjectCode))).some((sc) =>
                      isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
                    )
                  ) {
                    anyMoved = true;
                    break;
                  }
                  unbookSlots(grade, day, [prevSlot, slot, ...packedSlots]);
                }
                ar.slots.forEach((s, idx) => bookSlots(grade, day, [s], ar.cells[idx]));
                remSlots.forEach((s, idx) => bookSlots(grade, day, [s], remCells[idx]));
              }

              if (!anyMoved) {
                executeMove(grade, otherDay, oLastEmpty, day, prevSlot);
              }
            }
          }

          // 5C: Swap an afternoon [2]-block on `day` with an `otherDay` [2]-block `ob`, promote `ob` into [prevSlot, slot] (e.g. brings AM/PM or free teacher onto Y1 SELASA W4 or T2/T3 ISNIN W4-5!), and pack prevCell cleanly into afternoon!
          if (!anyMoved && !mPrevAdj && sIdx === mSlots.length - 1) {
            const aRuns5C: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
            let ai = 0;
            while (ai < aSlots.length) {
              const ac = grid[grade][day][aSlots[ai].slotId];
              if (!ac) { ai++; continue; }
              const rs: SlotTimeInfo[] = [aSlots[ai]];
              const rc: TimetableCell[] = [ac];
              while (ai + 1 < aSlots.length) {
                const nc = grid[grade][day][aSlots[ai + 1].slotId];
                if (!nc || nc.subjectCode !== ac.subjectCode || nc.isLocked) break;
                rs.push(aSlots[ai + 1]);
                rc.push(nc);
                ai++;
              }
              aRuns5C.push({ slots: rs, cells: rc, subjectCode: ac.subjectCode, teacherCode: ac.teacherCode });
              ai++;
            }

            if (!aRuns5C.some((r) => r.cells.some((c) => c.isLocked)) && aRuns5C.length <= 4) {
              const allASlots = aRuns5C.flatMap((r) => r.slots);
              const allACells = aRuns5C.flatMap((r) => r.cells);
              const y1w4Other =
                isKP2027Year1 && grade === 1
                  ? (DAYS_OF_WEEK.filter((d) => d !== day)
                      .map((d) => {
                        const c = grid[1]?.[d]?.['W4'];
                        return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                      })
                      .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>)
                  : [];

              for (let rIdx = 0; rIdx < aRuns5C.length && !anyMoved; rIdx++) {
                const ar = aRuns5C[rIdx];
                if (ar.slots.length !== 2 || ar.subjectCode === 'PM/PAI') continue;

                for (const otherDay of DAYS_OF_WEEK) {
                  if (otherDay === day || anyMoved) continue;
                  const oReg = getGradeDaySlots(grade, otherDay, academicYear).filter(
                    (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                  );
                  for (let oIdx = 0; oIdx < oReg.length - 1 && !anyMoved; oIdx++) {
                    const o1 = oReg[oIdx];
                    const o2 = oReg[oIdx + 1];
                    if (o1.endMinutes <= 585 && o2.startMinutes >= 615) continue;
                    const oc1 = grid[grade][otherDay][o1.slotId];
                    const oc2 = grid[grade][otherDay][o2.slotId];
                    if (!oc1 || !oc2 || oc1.isLocked || oc2.isLocked || oc1.subjectCode !== oc2.subjectCode || oc1.subjectCode === 'PM/PAI' || oc1.subjectCode === ar.subjectCode) continue;
                    if (oIdx > 0 && grid[grade][otherDay][oReg[oIdx - 1].slotId]?.subjectCode === oc1.subjectCode) continue;
                    if (oIdx + 2 < oReg.length && grid[grade][otherDay][oReg[oIdx + 2].slotId]?.subjectCode === oc1.subjectCode) continue;
                    if (isKP2027Year1 && grade === 1 && (o1.slotId === 'W4' || o2.slotId === 'W4')) continue;
                    if (
                      isKP2027Year1 &&
                      grade === 1 &&
                      slot.slotId === 'W4' &&
                      !canAssignYear1Period4(1, 4, oc1.subjectCode, oc1.teacherCode, y1w4Other, false)
                    ) {
                      continue;
                    }

                    unbookSlots(grade, day, [prevSlot, ...allASlots]);
                    unbookSlots(grade, otherDay, [o1, o2]);

                    const maxSubO = Math.max(getMaxSubjectsPerDay(grade), getGradeDayRegularInfo(grade, otherDay, ar.subjectCode).distinctCount);
                    const infoO = getGradeDayRegularInfo(grade, otherDay, ar.subjectCode);
                    const posO = [o1, o2].map((sg) => infoO.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
                    const okIntoO =
                      canAddSubjectToClassDay(infoO.lessonsList, ar.subjectCode, 2, grade, {
                        maxSubjectsOverride: maxSubO,
                        existingPeriodPositions: infoO.existingPositions,
                        candidatePeriodPositions: posO,
                      }) &&
                      isSlotFreeForTeacher(ar.teacherCode, otherDay, [o1, o2], ar.subjectCode, grade, {
                        dailyCapOverride: 8,
                        enforceBreaks: false,
                        allowSingleDayOver7: true,
                      });

                    const maxSubD = Math.max(getMaxSubjectsPerDay(grade), getGradeDayRegularInfo(grade, day, oc1.subjectCode).distinctCount);
                    const infoD = getGradeDayRegularInfo(grade, day, oc1.subjectCode);
                    const posD = [prevSlot, slot].map((sg) => infoD.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
                    const okIntoMorn =
                      okIntoO &&
                      canAddSubjectToClassDay(infoD.lessonsList, oc1.subjectCode, 2, grade, {
                        maxSubjectsOverride: maxSubD,
                        existingPeriodPositions: infoD.existingPositions,
                        candidatePeriodPositions: posD,
                      }) &&
                      isSlotFreeForTeacher(oc1.teacherCode, day, [prevSlot, slot], oc1.subjectCode, grade, {
                        dailyCapOverride: 8,
                        enforceBreaks: false,
                        allowSingleDayOver7: true,
                      });

                    if (okIntoO && okIntoMorn) {
                      bookSlots(grade, otherDay, [o1], ar.cells[0]);
                      bookSlots(grade, otherDay, [o2], ar.cells[1]);
                      bookSlots(grade, day, [prevSlot], oc1);
                      bookSlots(grade, day, [slot], oc2);

                      const remRuns = aRuns5C
                        .filter((_, idx) => idx !== rIdx)
                        .map((r) => ({ ...r, cells: [...r.cells] }));
                      const mergeTgt = remRuns.find(
                        (r) =>
                          r.subjectCode === prevCell.subjectCode &&
                          r.cells.length + 1 <= Math.min(2, getMaxDailyPeriodsForSubject(prevCell.subjectCode))
                      );
                      if (mergeTgt) {
                        mergeTgt.cells.push(prevCell);
                      } else {
                        remRuns.push({ slots: [], cells: [prevCell], subjectCode: prevCell.subjectCode, teacherCode: prevCell.teacherCode });
                      }

                      const checkSubs5C = Array.from(new Set([oc1.subjectCode, ...remRuns.map((r) => r.subjectCode)]));
                      const tryPack5C = (usedMask: number, offset: number, prevSub?: string): boolean => {
                        if (usedMask === (1 << remRuns.length) - 1) {
                          return !checkSubs5C.some((sc) =>
                            isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
                          );
                        }
                        for (let ri = 0; ri < remRuns.length; ri++) {
                          if (usedMask & (1 << ri)) continue;
                          const run = remRuns[ri];
                          if (prevSub && prevSub === run.subjectCode) continue;
                          if (offset === 0 && oc1.subjectCode === run.subjectCode) continue;
                          const ds = aSlots.slice(offset, offset + run.cells.length);
                          if (ds.length !== run.cells.length) continue;
                          if (
                            isSlotFreeForTeacher(run.teacherCode, day, ds, run.subjectCode, grade, {
                              dailyCapOverride: 8,
                              enforceBreaks: false,
                              allowSingleDayOver7: true,
                            })
                          ) {
                            ds.forEach((dslot, idx) => bookSlots(grade, day, [dslot], run.cells[idx]));
                            if (tryPack5C(usedMask | (1 << ri), offset + run.cells.length, run.subjectCode)) return true;
                            unbookSlots(grade, day, ds);
                          }
                        }
                        return false;
                      };

                      const morn5C3C = isDisallowedThreeConsecutive(
                        oc1.subjectCode,
                        getGradeDayRegularInfo(grade, day, oc1.subjectCode).existingPositions,
                        []
                      );
                      if (!morn5C3C && remRuns.length <= 4 && tryPack5C(0, 0)) {
                        anyMoved = true;
                        break;
                      }
                      unbookSlots(grade, otherDay, [o1, o2]);
                      unbookSlots(grade, day, [prevSlot, slot]);
                    }

                    bookSlots(grade, day, [prevSlot], prevCell);
                    allASlots.forEach((s, idx) => bookSlots(grade, day, [s], allACells[idx]));
                    bookSlots(grade, otherDay, [o1], oc1);
                    bookSlots(grade, otherDay, [o2], oc2);
                  }
                }
              }
            }
          }
        }
      }
      // 5D: Pre-PJ W1 empty slot repair — swaps a standalone [1]-block from another day into W1 and places a standalone unlocked [1]-block from `day` into its vacated slot!
      if (!anyMoved && session === 'morning' && sIdx === 0) {
        const dayAll = getGradeDaySlots(grade, day, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        const daySingles: Array<{ slot: SlotTimeInfo; cell: TimetableCell }> = [];
        for (let di = 1; di < dayAll.length; di++) {
          const ds = dayAll[di];
          const dc = grid[grade][day][ds.slotId];
          if (!dc || dc.isLocked || dc.subjectCode === 'PJ' || dc.subjectCode === 'PM/PAI') continue;
          if (isKP2027Year1 && grade === 1 && ds.slotId === 'W4') continue;
          const adj =
            (di > 0 && grid[grade][day][dayAll[di - 1].slotId]?.subjectCode === dc.subjectCode) ||
            (di + 1 < dayAll.length && grid[grade][day][dayAll[di + 1].slotId]?.subjectCode === dc.subjectCode);
          if (!adj) {
            daySingles.push({ slot: ds, cell: dc });
          }
        }

        const maxSub5D = getMaxSubjectsPerDay(grade) + (grade <= 3 ? 1 : 0);
        for (const otherDay of DAYS_OF_WEEK) {
          if (otherDay === day || anyMoved) continue;
          const oAll = getGradeDaySlots(grade, otherDay, academicYear).filter(
            (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
          );
          for (let oi = 0; oi < oAll.length && !anyMoved; oi++) {
            const oSlot = oAll[oi];
            const oCell = grid[grade][otherDay][oSlot.slotId];
            if (!oCell || oCell.isLocked || oCell.subjectCode === 'PJ' || oCell.subjectCode === 'PM/PAI') continue;
            if (isKP2027Year1 && grade === 1 && oSlot.slotId === 'W4') continue;
            const oAdj =
              (oi > 0 && grid[grade][otherDay][oAll[oi - 1].slotId]?.subjectCode === oCell.subjectCode) ||
              (oi + 1 < oAll.length && grid[grade][otherDay][oAll[oi + 1].slotId]?.subjectCode === oCell.subjectCode);
            if (oAdj) continue;

            for (const mItem of daySingles) {
              if (mItem.cell.subjectCode === oCell.subjectCode) continue;
              if (
                !isDayAllowedForSubject(grade, otherDay, mItem.cell.subjectCode) ||
                !isDayAllowedForSubject(grade, day, oCell.subjectCode)
              ) {
                continue;
              }
              unbookSlots(grade, day, [mItem.slot]);
              unbookSlots(grade, otherDay, [oSlot]);

              const infoDay = getGradeDayRegularInfo(grade, day, oCell.subjectCode);
              const posDay = infoDay.regularSlots.findIndex((rs) => rs.slotId === slot.slotId);
              const okSubDay = canAddSubjectToClassDay(infoDay.lessonsList, oCell.subjectCode, 1, grade, {
                maxSubjectsOverride: Math.max(maxSub5D, infoDay.distinctCount),
                existingPeriodPositions: infoDay.existingPositions,
                candidatePeriodPositions: [posDay],
              });

              const infoOther = getGradeDayRegularInfo(grade, otherDay, mItem.cell.subjectCode);
              const posOther = infoOther.regularSlots.findIndex((rs) => rs.slotId === oSlot.slotId);
              const okSubOther = canAddSubjectToClassDay(infoOther.lessonsList, mItem.cell.subjectCode, 1, grade, {
                maxSubjectsOverride: Math.max(maxSub5D, infoOther.distinctCount),
                existingPeriodPositions: infoOther.existingPositions,
                candidatePeriodPositions: [posOther],
              });

              const okT1 =
                okSubDay &&
                okSubOther &&
                isSlotFreeForTeacher(oCell.teacherCode, day, [slot], oCell.subjectCode, grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                });
              const okT2 =
                okT1 &&
                isSlotFreeForTeacher(mItem.cell.teacherCode, otherDay, [oSlot], mItem.cell.subjectCode, grade, {
                  dailyCapOverride: 8,
                  enforceBreaks: false,
                  allowSingleDayOver7: true,
                });

              if (okT1 && okT2) {
                bookSlots(grade, day, [slot], oCell);
                bookSlots(grade, otherDay, [oSlot], mItem.cell);
                anyMoved = true;
                break;
              }

              bookSlots(grade, day, [mItem.slot], mItem.cell);
              bookSlots(grade, otherDay, [oSlot], oCell);
            }
          }
        }
      }
      if (anyMoved) break;

      // 5E: Morning run shift-right into trailing morning gap (W4/W5), freeing `mRunStart` to pull a [1]-block from `otherDay` or afternoon!
      if (!anyMoved && session === 'morning' && sIdx === mSlots.length - 1 && sIdx >= 1) {
        const prevCell = grid[grade][day][mSlots[sIdx - 1].slotId];
        if (prevCell && !prevCell.isLocked && prevCell.subjectCode !== 'PJ' && prevCell.subjectCode !== 'PM/PAI') {
          let mStart = sIdx - 1;
          while (mStart - 1 >= 0) {
            const pc = grid[grade][day][mSlots[mStart - 1].slotId];
            if (!pc || pc.isLocked || pc.subjectCode !== prevCell.subjectCode) break;
            mStart--;
          }
          const mRunSlots = mSlots.slice(mStart, sIdx);
          const mRunDest = mSlots.slice(mStart + 1, sIdx + 1);
          const mRunCells = mRunSlots.map((s) => grid[grade][day][s.slotId]!);
          const vacatedFrontSlot = mSlots[mStart];
          const y1w4ShiftOk =
            !(isKP2027Year1 && grade === 1 && slot.slotId === 'W4') ||
            canAssignYear1Period4(
              1,
              4,
              prevCell.subjectCode,
              prevCell.teacherCode,
              DAYS_OF_WEEK.filter((d) => d !== day)
                .map((d) => {
                  const c = grid[1]?.[d]?.['W4'];
                  return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                })
                .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>,
              false
            );

          if (y1w4ShiftOk && mRunSlots.length >= 1 && mRunSlots.length <= 2) {
            unbookSlots(grade, day, mRunSlots);
            const destFitsShift = isSlotFreeForTeacher(prevCell.teacherCode, day, mRunDest, prevCell.subjectCode, grade, {
              dailyCapOverride: 8,
              enforceBreaks: false,
              allowSingleDayOver7: true,
            });
            if (destFitsShift) {
              mRunDest.forEach((ds, idx) => bookSlots(grade, day, [ds], mRunCells[idx]));

              // Try (a) pulling any tail [1]-block from otherDay into `vacatedFrontSlot`
              for (const otherDay of DAYS_OF_WEEK) {
                if (otherDay === day || anyMoved) continue;
                const oAll = getGradeDaySlots(grade, otherDay, academicYear).filter(
                  (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                );
                let lastIdxO = oAll.length - 1;
                while (lastIdxO >= 0 && grid[grade][otherDay][oAll[lastIdxO].slotId] === null) lastIdxO--;
                if (lastIdxO >= 0) {
                  const oTailSlot = oAll[lastIdxO];
                  const oTailCell = grid[grade][otherDay][oTailSlot.slotId]!;
                  if (!oTailCell.isLocked && canMove(oTailCell, otherDay, oTailSlot, day, vacatedFrontSlot, grade)) {
                    executeMove(grade, otherDay, oTailSlot, day, vacatedFrontSlot);
                    anyMoved = true;
                    break;
                  }
                }
              }

              // Try (b) pulling any standalone [1]-block from same-day afternoon (shifting later afternoon blocks left)
              if (!anyMoved) {
                for (let ai = 0; ai < aSlots.length && !anyMoved; ai++) {
                  const aS = aSlots[ai];
                  const aC = grid[grade][day][aS.slotId];
                  if (!aC || aC.isLocked || aC.subjectCode === 'PJ' || aC.subjectCode === 'PM/PAI') continue;
                  const aAdj =
                    (ai > 0 && grid[grade][day][aSlots[ai - 1].slotId]?.subjectCode === aC.subjectCode) ||
                    (ai + 1 < aSlots.length && grid[grade][day][aSlots[ai + 1].slotId]?.subjectCode === aC.subjectCode);
                  if (aAdj) continue;
                  const restAfterSlots: SlotTimeInfo[] = [];
                  for (let ri = ai + 1; ri < aSlots.length; ri++) {
                    const rc = grid[grade][day][aSlots[ri].slotId];
                    if (rc) restAfterSlots.push(aSlots[ri]);
                    else break;
                  }
                  const hasNonContig = aSlots.slice(ai + 1 + restAfterSlots.length).some((s) => grid[grade][day][s.slotId] !== null);
                  if (hasNonContig || restAfterSlots.some((s) => grid[grade][day][s.slotId]?.isLocked)) continue;

                  if (!canMove(aC, day, aS, day, vacatedFrontSlot, grade)) continue;
                  const restCells = restAfterSlots.map((s) => grid[grade][day][s.slotId]!);
                  const destRest = restAfterSlots.map((_, idx) => aSlots[ai + idx]);
                  unbookSlots(grade, day, restAfterSlots);
                  const restOk = restCells.every((rc, idx) =>
                    isSlotFreeForTeacher(rc.teacherCode, day, [destRest[idx]], rc.subjectCode, grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    })
                  );
                  if (restOk) {
                    executeMove(grade, day, aS, day, vacatedFrontSlot);
                    destRest.forEach((ds, idx) => bookSlots(grade, day, [ds], restCells[idx]));
                    anyMoved = true;
                    break;
                  }
                  restAfterSlots.forEach((s, idx) => bookSlots(grade, day, [s], restCells[idx]));
                }
              }

              // Try (c) detaching 1 period of a same-day afternoon [3]-period major language block (preserving intact [2]) into `vacatedFrontSlot`, shifting later afternoon slots 1 left
              if (!anyMoved && vacatedFrontSlot.slotId !== 'W4') {
                for (let ai = 0; ai + 2 < aSlots.length && !anyMoved; ai++) {
                  const s0 = aSlots[ai];
                  const s1 = aSlots[ai + 1];
                  const s2 = aSlots[ai + 2];
                  const c0 = grid[grade][day][s0.slotId];
                  const c1 = grid[grade][day][s1.slotId];
                  const c2 = grid[grade][day][s2.slotId];
                  if (
                    !c0 ||
                    !c1 ||
                    !c2 ||
                    c0.isLocked ||
                    c1.isLocked ||
                    c2.isLocked ||
                    !(c0.subjectCode.trim().toUpperCase() === 'BM' || c0.subjectCode.trim().toUpperCase() === 'BI') ||
                    c1.subjectCode !== c0.subjectCode ||
                    c2.subjectCode !== c0.subjectCode
                  ) {
                    continue;
                  }

                  for (const detachIdx of [ai + 2, ai]) {
                    if (anyMoved) break;
                    const dSlot = aSlots[detachIdx];
                    const dCell = grid[grade][day][dSlot.slotId]!;
                    const restAfterSlots: SlotTimeInfo[] = [];
                    for (let ri = detachIdx + 1; ri < aSlots.length; ri++) {
                      const rc = grid[grade][day][aSlots[ri].slotId];
                      if (rc) restAfterSlots.push(aSlots[ri]);
                      else break;
                    }
                    const hasNonContig = aSlots
                      .slice(detachIdx + 1 + restAfterSlots.length)
                      .some((s) => grid[grade][day][s.slotId] !== null);
                    if (
                      hasNonContig ||
                      restAfterSlots.some((s) => {
                        const rc = grid[grade][day][s.slotId];
                        return rc?.isLocked || rc?.subjectCode === 'PJ';
                      })
                    ) {
                      continue;
                    }

                    const restCells = restAfterSlots.map((s) => grid[grade][day][s.slotId]!);
                    const destRest = restAfterSlots.map((_, idx) => aSlots[detachIdx + idx]);
                    unbookSlots(grade, day, [dSlot, ...restAfterSlots]);

                    const tryComplete5EC = (): boolean => {
                      const dFitsFront = isSlotFreeForTeacher(
                        dCell.teacherCode,
                        day,
                        [vacatedFrontSlot],
                        dCell.subjectCode,
                        grade,
                        { dailyCapOverride: 8, enforceBreaks: false, allowSingleDayOver7: true }
                      );
                      if (!dFitsFront) return false;
                      bookSlots(grade, day, [vacatedFrontSlot], dCell);
                      const bookedShift: SlotTimeInfo[] = [];
                      let shiftOk = true;
                      for (let rIdx = 0; rIdx < restCells.length; rIdx++) {
                        const rc = restCells[rIdx];
                        const ds = destRest[rIdx];
                        if (
                          !isSlotFreeForTeacher(rc.teacherCode, day, [ds], rc.subjectCode, grade, {
                            dailyCapOverride: 8,
                            enforceBreaks: false,
                            allowSingleDayOver7: true,
                          })
                        ) {
                          shiftOk = false;
                          break;
                        }
                        bookSlots(grade, day, [ds], rc);
                        bookedShift.push(ds);
                      }
                      if (shiftOk) {
                        const checkSubs5EC = Array.from(new Set([dCell.subjectCode, ...restCells.map((rc) => rc.subjectCode)]));
                        const has3C5EC = checkSubs5EC.some((sc) =>
                          isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
                        );
                        if (!has3C5EC) return true;
                      }
                      unbookSlots(grade, day, [vacatedFrontSlot, ...bookedShift]);
                      return false;
                    };

                    let placedAll = tryComplete5EC();
                    if (!placedAll && dCell.teacherCode) {
                      // Check if `dCell` had a single cross-grade standalone unlocked [1]-block conflict on `day` at `vacatedFrontSlot`
                      const dTeachers = getAllCellTeacherCodes(dCell, normalizedPemCode);
                      const confList: Array<{ otherG: number; cSlot: SlotTimeInfo; cCell: TimetableCell }> = [];
                      for (let og = 1; og <= 6; og++) {
                        if (og === grade) continue;
                        const ogAll = getGradeDaySlots(og, day, academicYear).filter(
                          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                        );
                        for (let oi = 0; oi < ogAll.length; oi++) {
                          const os = ogAll[oi];
                          if (!(os.startMinutes < vacatedFrontSlot.endMinutes && os.endMinutes > vacatedFrontSlot.startMinutes)) continue;
                          const oc = grid[og][day][os.slotId];
                          if (!oc) continue;
                          const oTs = getAllCellTeacherCodes(oc, normalizedPemCode);
                          if (oTs.some((t) => dTeachers.includes(t))) {
                            confList.push({ otherG: og, cSlot: os, cCell: oc });
                          }
                        }
                      }

                      if (confList.length === 1) {
                        const { otherG, cSlot, cCell } = confList[0];
                        const ogAllDay = getGradeDaySlots(otherG, day, academicYear).filter(
                          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                        );
                        const ci = ogAllDay.findIndex((s) => s.slotId === cSlot.slotId);
                        const cAdj =
                          (ci > 0 && grid[otherG][day][ogAllDay[ci - 1].slotId]?.subjectCode === cCell.subjectCode) ||
                          (ci + 1 < ogAllDay.length && grid[otherG][day][ogAllDay[ci + 1].slotId]?.subjectCode === cCell.subjectCode);
                        if (
                          !cCell.isLocked &&
                          !cAdj &&
                          cCell.subjectCode !== 'PJ' &&
                          cCell.subjectCode !== 'PM/PAI' &&
                          !(isKP2027Year1 && otherG === 1 && cSlot.slotId === 'W4')
                        ) {
                          for (const oDay of DAYS_OF_WEEK) {
                            if (oDay === day || placedAll) continue;
                            const oAllO = getGradeDaySlots(otherG, oDay, academicYear).filter(
                              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                            );
                            for (let oi = 0; oi < oAllO.length && !placedAll; oi++) {
                              const os = oAllO[oi];
                              if (isKP2027Year1 && otherG === 1 && os.slotId === 'W4') continue;
                              const oc = grid[otherG][oDay][os.slotId];
                              if (!oc || oc.isLocked || oc.subjectCode === 'PJ' || oc.subjectCode === 'PM/PAI' || oc.subjectCode === cCell.subjectCode) continue;
                              if (
                                !isDayAllowedForSubject(otherG, day, oc.subjectCode) ||
                                !isDayAllowedForSubject(otherG, oDay, cCell.subjectCode)
                              ) {
                                continue;
                              }
                              const oAdj =
                                (oi > 0 && grid[otherG][oDay][oAllO[oi - 1].slotId]?.subjectCode === oc.subjectCode) ||
                                (oi + 1 < oAllO.length && grid[otherG][oDay][oAllO[oi + 1].slotId]?.subjectCode === oc.subjectCode);
                              if (oAdj) continue;

                              const infoDayO = getGradeDayRegularInfo(otherG, day, oc.subjectCode, new Set([cSlot.slotId]));
                              const posDayO = infoDayO.regularSlots.findIndex((rs) => rs.slotId === cSlot.slotId);
                              const okSubDayO = canAddSubjectToClassDay(infoDayO.lessonsList, oc.subjectCode, 1, otherG, {
                                maxSubjectsOverride: Math.max(getMaxSubjectsPerDay(otherG), infoDayO.distinctCount),
                                existingPeriodPositions: infoDayO.existingPositions,
                                candidatePeriodPositions: [posDayO],
                              });
                              const infoOtherO = getGradeDayRegularInfo(otherG, oDay, cCell.subjectCode, new Set([os.slotId]));
                              const posOtherO = infoOtherO.regularSlots.findIndex((rs) => rs.slotId === os.slotId);
                              const okSubOtherO = canAddSubjectToClassDay(infoOtherO.lessonsList, cCell.subjectCode, 1, otherG, {
                                maxSubjectsOverride: Math.max(getMaxSubjectsPerDay(otherG), infoOtherO.distinctCount),
                                existingPeriodPositions: infoOtherO.existingPositions,
                                candidatePeriodPositions: [posOtherO],
                              });
                              if (!okSubDayO || !okSubOtherO) continue;

                              unbookSlots(otherG, day, [cSlot]);
                              unbookSlots(otherG, oDay, [os]);
                              const okSwapOg =
                                isSlotFreeForTeacher(oc.teacherCode, day, [cSlot], oc.subjectCode, otherG, {
                                  dailyCapOverride: 8,
                                  enforceBreaks: false,
                                  allowSingleDayOver7: true,
                                }) &&
                                isSlotFreeForTeacher(cCell.teacherCode, oDay, [os], cCell.subjectCode, otherG, {
                                  dailyCapOverride: 8,
                                  enforceBreaks: false,
                                  allowSingleDayOver7: true,
                                });
                              if (okSwapOg) {
                                bookSlots(otherG, day, [cSlot], oc);
                                bookSlots(otherG, oDay, [os], cCell);
                                if (tryComplete5EC()) {
                                  placedAll = true;
                                  break;
                                }
                                unbookSlots(otherG, day, [cSlot]);
                                unbookSlots(otherG, oDay, [os]);
                              }
                              bookSlots(otherG, day, [cSlot], cCell);
                              bookSlots(otherG, oDay, [os], oc);
                            }
                          }
                        }
                      }
                    }

                    if (placedAll) {
                      anyMoved = true;
                    } else {
                      bookSlots(grade, day, [dSlot], dCell);
                      restAfterSlots.forEach((s, idx) => bookSlots(grade, day, [s], restCells[idx]));
                    }
                  }
                }
              }

              if (!anyMoved) {
                unbookSlots(grade, day, mRunDest);
                mRunSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));
              }
            } else {
              mRunSlots.forEach((s, idx) => bookSlots(grade, day, [s], mRunCells[idx]));
            }
          }
        }
      }
      if (anyMoved) break;

      // 5F: Cross-day [2]-block swap when morning ends with [mRun(1), gap] -> brings an `otherDay` [2]-block cleanly into [mRun, gap], coalescing mRun into afternoon!
      if (!anyMoved && session === 'morning' && sIdx === mSlots.length - 1 && sIdx >= 1) {
        const mPrevSlot = mSlots[sIdx - 1];
        const mPrevCell = grid[grade][day][mPrevSlot.slotId];
        const mPrevAdj =
          sIdx - 2 >= 0 && grid[grade][day][mSlots[sIdx - 2].slotId]?.subjectCode === mPrevCell?.subjectCode;
        if (mPrevCell && !mPrevCell.isLocked && !mPrevAdj && mPrevCell.subjectCode !== 'PJ' && mPrevCell.subjectCode !== 'PM/PAI') {
          const aRuns5F: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
          let ai = 0;
          while (ai < aSlots.length) {
            const ac = grid[grade][day][aSlots[ai].slotId];
            if (!ac) { ai++; continue; }
            const rs: SlotTimeInfo[] = [aSlots[ai]];
            const rc: TimetableCell[] = [ac];
            while (ai + 1 < aSlots.length) {
              const nc = grid[grade][day][aSlots[ai + 1].slotId];
              if (!nc || nc.subjectCode !== ac.subjectCode || nc.isLocked) break;
              rs.push(aSlots[ai + 1]);
              rc.push(nc);
              ai++;
            }
            aRuns5F.push({ slots: rs, cells: rc, subjectCode: ac.subjectCode, teacherCode: ac.teacherCode });
            ai++;
          }

          if (!aRuns5F.some((r) => r.cells.some((c) => c.isLocked)) && aRuns5F.length <= 4) {
            const allASlots = aRuns5F.flatMap((r) => r.slots);
            const allACells = aRuns5F.flatMap((r) => r.cells);
            const y1w4OtherD =
              isKP2027Year1 && grade === 1
                ? (DAYS_OF_WEEK.filter((d) => d !== day)
                    .map((d) => {
                      const c = grid[1]?.[d]?.['W4'];
                      return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                    })
                    .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>)
                : [];

            for (let rIdx = 0; rIdx < aRuns5F.length && !anyMoved; rIdx++) {
              const ar = aRuns5F[rIdx];
              if (ar.slots.length !== 2 || ar.subjectCode === 'PM/PAI') continue;

              for (const otherDay of DAYS_OF_WEEK) {
                if (otherDay === day || anyMoved) continue;
                const oReg = getGradeDaySlots(grade, otherDay, academicYear).filter(
                  (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                );
                for (let oIdx = 0; oIdx < oReg.length - 1 && !anyMoved; oIdx++) {
                  const o1 = oReg[oIdx];
                  const o2 = oReg[oIdx + 1];
                  if (o1.endMinutes <= 585 && o2.startMinutes >= 615) continue;
                  const oc1 = grid[grade][otherDay][o1.slotId];
                  const oc2 = grid[grade][otherDay][o2.slotId];
                  if (!oc1 || !oc2 || oc1.isLocked || oc2.isLocked || oc1.subjectCode !== oc2.subjectCode || oc1.subjectCode === 'PM/PAI' || oc1.subjectCode === ar.subjectCode) continue;
                  if (oIdx > 0 && grid[grade][otherDay][oReg[oIdx - 1].slotId]?.subjectCode === oc1.subjectCode) continue;
                  if (oIdx + 2 < oReg.length && grid[grade][otherDay][oReg[oIdx + 2].slotId]?.subjectCode === oc1.subjectCode) continue;

                  // Allow swapping EVEN if [o1, o2] includes otherDay W4 (ar replaces otherDay W4 if valid, freeing ob for day W4!)
                  const oHasW4 = isKP2027Year1 && grade === 1 && (o1.slotId === 'W4' || o2.slotId === 'W4');
                  if (oHasW4) {
                    const y1w4ExclO = DAYS_OF_WEEK.filter((d) => d !== otherDay && d !== day)
                      .map((d) => {
                        const c = grid[1]?.[d]?.['W4'];
                        return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
                      })
                      .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
                    if (!canAssignYear1Period4(1, 4, ar.subjectCode, ar.teacherCode, y1w4ExclO, false)) continue;
                  }
                  if (isKP2027Year1 && grade === 1 && slot.slotId === 'W4') {
                    const w4ForD = y1w4OtherD.map((item) =>
                      item.day === otherDay && oHasW4 ? { day: otherDay, subjectCode: ar.subjectCode, teacherId: ar.teacherCode } : item
                    );
                    if (!canAssignYear1Period4(1, 4, oc1.subjectCode, oc1.teacherCode, w4ForD, false)) continue;
                  }

                  unbookSlots(grade, day, [mPrevSlot, ...allASlots]);
                  unbookSlots(grade, otherDay, [o1, o2]);

                  const maxSubO = Math.max(getMaxSubjectsPerDay(grade), getGradeDayRegularInfo(grade, otherDay, ar.subjectCode).distinctCount);
                  const infoO = getGradeDayRegularInfo(grade, otherDay, ar.subjectCode);
                  const posO = [o1, o2].map((sg) => infoO.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
                  const okIntoO =
                    canAddSubjectToClassDay(infoO.lessonsList, ar.subjectCode, 2, grade, {
                      maxSubjectsOverride: maxSubO,
                      existingPeriodPositions: infoO.existingPositions,
                      candidatePeriodPositions: posO,
                    }) &&
                    isSlotFreeForTeacher(ar.teacherCode, otherDay, [o1, o2], ar.subjectCode, grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    });

                  const maxSubD = Math.max(getMaxSubjectsPerDay(grade), getGradeDayRegularInfo(grade, day, oc1.subjectCode).distinctCount);
                  const infoD = getGradeDayRegularInfo(grade, day, oc1.subjectCode);
                  const posD = [mPrevSlot, slot].map((sg) => infoD.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
                  const okIntoMorn =
                    okIntoO &&
                    canAddSubjectToClassDay(infoD.lessonsList, oc1.subjectCode, 2, grade, {
                      maxSubjectsOverride: maxSubD,
                      existingPeriodPositions: infoD.existingPositions,
                      candidatePeriodPositions: posD,
                    }) &&
                    isSlotFreeForTeacher(oc1.teacherCode, day, [mPrevSlot, slot], oc1.subjectCode, grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    });

                  if (okIntoO && okIntoMorn) {
                    bookSlots(grade, otherDay, [o1], ar.cells[0]);
                    bookSlots(grade, otherDay, [o2], ar.cells[1]);
                    bookSlots(grade, day, [mPrevSlot], oc1);
                    bookSlots(grade, day, [slot], oc2);

                    const remRuns = aRuns5F
                      .filter((_, idx) => idx !== rIdx)
                      .map((r) => ({ ...r, cells: [...r.cells] }));
                    const mergeTgt = remRuns.find(
                      (r) =>
                        r.subjectCode === mPrevCell.subjectCode &&
                        r.cells.length + 1 <= Math.min(2, getMaxDailyPeriodsForSubject(mPrevCell.subjectCode))
                    );
                    if (mergeTgt) {
                      mergeTgt.cells.push(mPrevCell);
                    } else {
                      remRuns.push({ slots: [], cells: [mPrevCell], subjectCode: mPrevCell.subjectCode, teacherCode: mPrevCell.teacherCode });
                    }

                    const checkSubs5F = Array.from(new Set([oc1.subjectCode, ...remRuns.map((r) => r.subjectCode)]));
                    const tryPack5F = (usedMask: number, offset: number, prevSub?: string): boolean => {
                      if (usedMask === (1 << remRuns.length) - 1) {
                        return !checkSubs5F.some((sc) =>
                          isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, day, sc).existingPositions, [])
                        );
                      }
                      for (let ri = 0; ri < remRuns.length; ri++) {
                        if (usedMask & (1 << ri)) continue;
                        const run = remRuns[ri];
                        if (prevSub && prevSub === run.subjectCode) continue;
                        if (offset === 0 && oc1.subjectCode === run.subjectCode) continue;
                        const ds = aSlots.slice(offset, offset + run.cells.length);
                        if (ds.length !== run.cells.length) continue;
                        if (
                          isSlotFreeForTeacher(run.teacherCode, day, ds, run.subjectCode, grade, {
                            dailyCapOverride: 8,
                            enforceBreaks: false,
                            allowSingleDayOver7: true,
                          })
                        ) {
                          ds.forEach((dslot, idx) => bookSlots(grade, day, [dslot], run.cells[idx]));
                          if (tryPack5F(usedMask | (1 << ri), offset + run.cells.length, run.subjectCode)) return true;
                          unbookSlots(grade, day, ds);
                        }
                      }
                      return false;
                    };

                    const morn5F3C = isDisallowedThreeConsecutive(
                      oc1.subjectCode,
                      getGradeDayRegularInfo(grade, day, oc1.subjectCode).existingPositions,
                      []
                    );
                    if (!morn5F3C && remRuns.length <= 4 && tryPack5F(0, 0)) {
                      anyMoved = true;
                      break;
                    }
                    unbookSlots(grade, otherDay, [o1, o2]);
                    unbookSlots(grade, day, [mPrevSlot, slot]);
                  }

                  bookSlots(grade, day, [mPrevSlot], mPrevCell);
                  allASlots.forEach((s, idx) => bookSlots(grade, day, [s], allACells[idx]));
                  bookSlots(grade, otherDay, [o1], oc1);
                  bookSlots(grade, otherDay, [o2], oc2);
                }
              }
            }
          }
        }
      }
      if (anyMoved) break;

      // 5G: Year 1 W4 PKAR diversity deadlock breaker — provisionally swaps `otherDay W4` (intact [2] or [1], allowing PM/PAI) on `otherDay` to unlock a subject/teacher for `(grade=1, day, W4)`, then packs `day` or cross-day swaps cleanly with zero gaps!
      if (!anyMoved && isKP2027Year1 && grade === 1 && session === 'morning' && slot.slotId === 'W4') {
        for (const otherDay of DAYS_OF_WEEK) {
          if (otherDay === day || anyMoved) continue;
          const oReg = getGradeDaySlots(grade, otherDay, academicYear).filter(
            (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
          );
          const oW4Idx = oReg.findIndex((s) => s.slotId === 'W4');
          if (oW4Idx < 0) continue;
          const oW4Slot = oReg[oW4Idx];
          const oW4Cell = grid[grade][otherDay][oW4Slot.slotId];
          if (!oW4Cell || oW4Cell.isLocked || oW4Cell.subjectCode === 'PJ') continue;

          const oW3Slot = oW4Idx > 0 ? oReg[oW4Idx - 1] : null;
          const oW3Cell = oW3Slot ? grid[grade][otherDay][oW3Slot.slotId] : null;
          const oW2Cell = oW4Idx > 1 ? grid[grade][otherDay][oReg[oW4Idx - 2].slotId] : null;
          const isW4Double =
            !!oW3Slot &&
            !!oW3Cell &&
            !oW3Cell.isLocked &&
            oW3Cell.subjectCode === oW4Cell.subjectCode &&
            (!oW2Cell || oW2Cell.subjectCode !== oW4Cell.subjectCode || isMajorLanguageSubject(oW4Cell.subjectCode));
          const isW4Single = !oW3Cell || oW3Cell.subjectCode !== oW4Cell.subjectCode;

          const oSwapCandidates: Array<{ w4Slots: SlotTimeInfo[]; w4Cells: TimetableCell[]; altSlots: SlotTimeInfo[]; altCells: TimetableCell[] }> = [];
          if (isW4Double && oW3Slot && oW3Cell) {
            for (let ai = 0; ai < oReg.length - 1; ai++) {
              const a1 = oReg[ai];
              const a2 = oReg[ai + 1];
              if (a1.endMinutes <= 585 && a2.startMinutes >= 615) continue;
              if (a1.slotId === 'W4' || a2.slotId === 'W4' || a2.slotId === oW3Slot.slotId) continue;
              const ac1 = grid[grade][otherDay][a1.slotId];
              const ac2 = grid[grade][otherDay][a2.slotId];
              if (!ac1 || !ac2 || ac1.isLocked || ac2.isLocked || ac1.subjectCode !== ac2.subjectCode) continue;
              if (ac1.subjectCode === oW4Cell.subjectCode || ac1.subjectCode === 'PJ') continue;
              if (ai > 0 && grid[grade][otherDay][oReg[ai - 1].slotId]?.subjectCode === ac1.subjectCode) continue;
              if (ai + 2 < oReg.length && grid[grade][otherDay][oReg[ai + 2].slotId]?.subjectCode === ac1.subjectCode) continue;
              oSwapCandidates.push({
                w4Slots: [oW3Slot, oW4Slot],
                w4Cells: [oW3Cell, oW4Cell],
                altSlots: [a1, a2],
                altCells: [ac1, ac2],
              });
            }
          }
          if (isW4Single && oW4Cell.subjectCode !== 'PM/PAI') {
            for (let ai = 0; ai < oReg.length; ai++) {
              const a1 = oReg[ai];
              if (a1.slotId === 'W4') continue;
              const ac1 = grid[grade][otherDay][a1.slotId];
              if (!ac1 || ac1.isLocked || ac1.subjectCode === oW4Cell.subjectCode || ac1.subjectCode === 'PJ' || ac1.subjectCode === 'PM/PAI') continue;
              const aAdj =
                (ai > 0 && grid[grade][otherDay][oReg[ai - 1].slotId]?.subjectCode === ac1.subjectCode) ||
                (ai + 1 < oReg.length && grid[grade][otherDay][oReg[ai + 1].slotId]?.subjectCode === ac1.subjectCode);
              if (aAdj) continue;
              oSwapCandidates.push({
                w4Slots: [oW4Slot],
                w4Cells: [oW4Cell],
                altSlots: [a1],
                altCells: [ac1],
              });
            }
          }

          const y1w4ExclBoth = DAYS_OF_WEEK.filter((d) => d !== day && d !== otherDay)
            .map((d) => {
              const cw4 = grid[1]?.[d]?.['W4'];
              return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
            })
            .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;

          for (const cand of oSwapCandidates) {
            if (anyMoved) break;
            if (!canAssignYear1Period4(1, 4, cand.altCells[0].subjectCode, cand.altCells[0].teacherCode, y1w4ExclBoth, false)) {
              continue;
            }
            unbookSlots(grade, otherDay, cand.w4Slots);
            unbookSlots(grade, otherDay, cand.altSlots);

            const okW4Swap =
              isSlotFreeForTeacher(cand.altCells[0].teacherCode, otherDay, cand.w4Slots, cand.altCells[0].subjectCode, grade, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              }) &&
              isSlotFreeForTeacher(cand.w4Cells[0].teacherCode, otherDay, cand.altSlots, cand.w4Cells[0].subjectCode, grade, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              });

            if (!okW4Swap) {
              cand.w4Slots.forEach((s, idx) => bookSlots(grade, otherDay, [s], cand.w4Cells[idx]));
              cand.altSlots.forEach((s, idx) => bookSlots(grade, otherDay, [s], cand.altCells[idx]));
              continue;
            }

            cand.w4Slots.forEach((s, idx) => bookSlots(grade, otherDay, [s], cand.altCells[idx]));
            cand.altSlots.forEach((s, idx) => bookSlots(grade, otherDay, [s], cand.w4Cells[idx]));

            const y1w4UpdatedForDay = DAYS_OF_WEEK.filter((d) => d !== day)
              .map((d) => {
                const cw4 = grid[1]?.[d]?.['W4'];
                return cw4 ? { day: d, subjectCode: cw4.subjectCode, teacherId: cw4.teacherCode } : null;
              })
              .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;

            // Mechanism A: Intra-day re-pack of `day` (non-PJ unlocked slots cleanly packed into mSlots[flex] + aSlots[0..])
            const fixedM = new Set(
              mSlots
                .filter((s) => {
                  const c = grid[1][day][s.slotId];
                  return c !== null && (c.isLocked || c.subjectCode === 'PJ');
                })
                .map((s) => s.slotId)
            );
            const flexMSlots = mSlots.filter((s) => !fixedM.has(s.slotId));
            const flexASlots = aSlots.filter((s) => {
              const c = grid[1][day][s.slotId];
              return c === null || (!c.isLocked && c.subjectCode !== 'PJ');
            });

            if (!anyMoved && flexMSlots.length >= 1 && flexMSlots[flexMSlots.length - 1].slotId === 'W4') {
              const dayAll = [...mSlots, ...aSlots];
              const origFlexSlots: SlotTimeInfo[] = [];
              const origFlexCells: TimetableCell[] = [];
              const rawRuns: Array<{ cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
              let di = 0;
              while (di < dayAll.length) {
                const sc = grid[1][day][dayAll[di].slotId];
                if (!sc || sc.isLocked || sc.subjectCode === 'PJ') {
                  di++;
                  continue;
                }
                const runC: TimetableCell[] = [sc];
                const runS: SlotTimeInfo[] = [dayAll[di]];
                while (di + 1 < dayAll.length) {
                  const nSlot = dayAll[di + 1];
                  if (dayAll[di].endMinutes <= 585 && nSlot.startMinutes >= 615) break;
                  const nc = grid[1][day][nSlot.slotId];
                  if (!nc || nc.isLocked || nc.subjectCode !== sc.subjectCode) break;
                  runC.push(nc);
                  runS.push(nSlot);
                  di++;
                }
                origFlexSlots.push(...runS);
                origFlexCells.push(...runC);
                const scUpper5G = sc.subjectCode.trim().toUpperCase();
                if (runC.length === 3 && !['BC', 'SN', 'EST', 'ESD', 'AM'].includes(scUpper5G)) {
                  rawRuns.push({ cells: runC.slice(0, 2), subjectCode: sc.subjectCode, teacherCode: sc.teacherCode });
                  rawRuns.push({ cells: runC.slice(2, 3), subjectCode: sc.subjectCode, teacherCode: sc.teacherCode });
                } else {
                  rawRuns.push({ cells: runC, subjectCode: sc.subjectCode, teacherCode: sc.teacherCode });
                }
                di++;
              }

              const totalToPack = origFlexCells.length;
              const targetAfterLen = totalToPack - flexMSlots.length;
              if (
                rawRuns.length <= 6 &&
                targetAfterLen >= 0 &&
                targetAfterLen <= flexASlots.length &&
                !flexASlots.some((s) => {
                  const c = grid[1][day][s.slotId];
                  return c !== null && (c.isLocked || c.subjectCode === 'PJ');
                })
              ) {
                const destFlexSlots = [...flexMSlots, ...flexASlots.slice(0, targetAfterLen)];
                unbookSlots(1, day, origFlexSlots);

                const checkSubs5G = Array.from(new Set(rawRuns.map((r) => r.subjectCode)));
                const tryRepackDay = (usedMask: number, offset: number, prevSub?: string): boolean => {
                  if (usedMask === (1 << rawRuns.length) - 1) {
                    return !checkSubs5G.some((sc) =>
                      isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(1, day, sc).existingPositions, [])
                    );
                  }
                  for (let ri = 0; ri < rawRuns.length; ri++) {
                    if (usedMask & (1 << ri)) continue;
                    const run = rawRuns[ri];
                    if (prevSub && prevSub === run.subjectCode) continue;
                    const ds = destFlexSlots.slice(offset, offset + run.cells.length);
                    if (ds.length !== run.cells.length) continue;
                    // Never split a [2]-block or [3]-block across recess!
                    const crossesRecess = ds.length >= 2 && ds.some((s) => s.endMinutes <= 585) && ds.some((s) => s.startMinutes >= 615);
                    if (crossesRecess) continue;
                    if (
                      ds.some((s) => s.slotId === 'W4') &&
                      !canAssignYear1Period4(1, 4, run.subjectCode, run.teacherCode, y1w4UpdatedForDay, false)
                    ) {
                      continue;
                    }
                    if (
                      isSlotFreeForTeacher(run.teacherCode, day, ds, run.subjectCode, 1, {
                        dailyCapOverride: 8,
                        enforceBreaks: false,
                        allowSingleDayOver7: true,
                      })
                    ) {
                      ds.forEach((dslot, idx) => bookSlots(1, day, [dslot], run.cells[idx]));
                      if (tryRepackDay(usedMask | (1 << ri), offset + run.cells.length, run.subjectCode)) return true;
                      unbookSlots(1, day, ds);
                    }
                  }
                  return false;
                };

                if (tryRepackDay(0, 0)) {
                  anyMoved = true;
                } else {
                  origFlexSlots.forEach((s, idx) => bookSlots(1, day, [s], origFlexCells[idx]));
                }
              }
            }

            // Mechanism B: 5F cross-day [2]-block swap when morning ends with [mPrevSlot(1), W4] -> brings ob from thirdDay (preferring otherDay!) into [mPrevSlot, W4]
            if (!anyMoved && sIdx >= 1) {
              const mPrevSlot = mSlots[sIdx - 1];
              const mPrevCell = grid[1][day][mPrevSlot.slotId];
              const mPrevAdj =
                sIdx - 2 >= 0 && grid[1][day][mSlots[sIdx - 2].slotId]?.subjectCode === mPrevCell?.subjectCode;
              if (mPrevCell && !mPrevCell.isLocked && !mPrevAdj && mPrevCell.subjectCode !== 'PJ' && mPrevCell.subjectCode !== 'PM/PAI') {
                const aRuns5G: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
                let ai = 0;
                while (ai < aSlots.length) {
                  const ac = grid[1][day][aSlots[ai].slotId];
                  if (!ac) { ai++; continue; }
                  const rs: SlotTimeInfo[] = [aSlots[ai]];
                  const rc: TimetableCell[] = [ac];
                  while (ai + 1 < aSlots.length) {
                    const nc = grid[1][day][aSlots[ai + 1].slotId];
                    if (!nc || nc.subjectCode !== ac.subjectCode || nc.isLocked) break;
                    rs.push(aSlots[ai + 1]);
                    rc.push(nc);
                    ai++;
                  }
                  aRuns5G.push({ slots: rs, cells: rc, subjectCode: ac.subjectCode, teacherCode: ac.teacherCode });
                  ai++;
                }

                if (!aRuns5G.some((r) => r.cells.some((c) => c.isLocked)) && aRuns5G.length <= 4) {
                  const allASlots = aRuns5G.flatMap((r) => r.slots);
                  const allACells = aRuns5G.flatMap((r) => r.cells);
                  const thirdDaysOrdered = [otherDay, ...DAYS_OF_WEEK.filter((d) => d !== day && d !== otherDay)];

                  for (let rIdx = 0; rIdx < aRuns5G.length && !anyMoved; rIdx++) {
                    const ar = aRuns5G[rIdx];
                    if (ar.slots.length !== 2 || ar.subjectCode === 'PM/PAI') continue;

                    for (const tDay of thirdDaysOrdered) {
                      if (anyMoved) break;
                      const tReg = getGradeDaySlots(1, tDay, academicYear).filter(
                        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                      );
                      for (let tIdx = 0; tIdx < tReg.length - 1 && !anyMoved; tIdx++) {
                        const o1 = tReg[tIdx];
                        const o2 = tReg[tIdx + 1];
                        if (o1.endMinutes <= 585 && o2.startMinutes >= 615) continue;
                        if (o1.slotId === 'W4' || o2.slotId === 'W4') continue;
                        const oc1 = grid[1][tDay][o1.slotId];
                        const oc2 = grid[1][tDay][o2.slotId];
                        if (!oc1 || !oc2 || oc1.isLocked || oc2.isLocked || oc1.subjectCode !== oc2.subjectCode || oc1.subjectCode === 'PM/PAI' || oc1.subjectCode === ar.subjectCode) continue;
                        if (tIdx > 0 && grid[1][tDay][tReg[tIdx - 1].slotId]?.subjectCode === oc1.subjectCode) continue;
                        if (tIdx + 2 < tReg.length && grid[1][tDay][tReg[tIdx + 2].slotId]?.subjectCode === oc1.subjectCode) continue;
                        if (!canAssignYear1Period4(1, 4, oc1.subjectCode, oc1.teacherCode, y1w4UpdatedForDay, false)) continue;

                        unbookSlots(1, day, [mPrevSlot, ...allASlots]);
                        unbookSlots(1, tDay, [o1, o2]);

                        const maxSubO = Math.max(getMaxSubjectsPerDay(1), getGradeDayRegularInfo(1, tDay, ar.subjectCode).distinctCount);
                        const infoO = getGradeDayRegularInfo(1, tDay, ar.subjectCode);
                        const posO = [o1, o2].map((sg) => infoO.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
                        const okIntoO =
                          canAddSubjectToClassDay(infoO.lessonsList, ar.subjectCode, 2, 1, {
                            maxSubjectsOverride: maxSubO,
                            existingPeriodPositions: infoO.existingPositions,
                            candidatePeriodPositions: posO,
                          }) &&
                          isSlotFreeForTeacher(ar.teacherCode, tDay, [o1, o2], ar.subjectCode, 1, {
                            dailyCapOverride: 8,
                            enforceBreaks: false,
                            allowSingleDayOver7: true,
                          });

                        const maxSubD = Math.max(getMaxSubjectsPerDay(1), getGradeDayRegularInfo(1, day, oc1.subjectCode).distinctCount);
                        const infoD = getGradeDayRegularInfo(1, day, oc1.subjectCode);
                        const posD = [mPrevSlot, slot].map((sg) => infoD.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
                        const okIntoMorn =
                          okIntoO &&
                          canAddSubjectToClassDay(infoD.lessonsList, oc1.subjectCode, 2, 1, {
                            maxSubjectsOverride: maxSubD,
                            existingPeriodPositions: infoD.existingPositions,
                            candidatePeriodPositions: posD,
                          }) &&
                          isSlotFreeForTeacher(oc1.teacherCode, day, [mPrevSlot, slot], oc1.subjectCode, 1, {
                            dailyCapOverride: 8,
                            enforceBreaks: false,
                            allowSingleDayOver7: true,
                          });

                        if (okIntoO && okIntoMorn) {
                          bookSlots(1, tDay, [o1], ar.cells[0]);
                          bookSlots(1, tDay, [o2], ar.cells[1]);
                          bookSlots(1, day, [mPrevSlot], oc1);
                          bookSlots(1, day, [slot], oc2);

                          const remRuns = aRuns5G
                            .filter((_, idx) => idx !== rIdx)
                            .map((r) => ({ ...r, cells: [...r.cells] }));
                          const mergeTgt = remRuns.find(
                            (r) =>
                              r.subjectCode === mPrevCell.subjectCode &&
                              r.cells.length + 1 <= Math.min(2, getMaxDailyPeriodsForSubject(mPrevCell.subjectCode))
                          );
                          if (mergeTgt) {
                            mergeTgt.cells.push(mPrevCell);
                          } else {
                            remRuns.push({ slots: [], cells: [mPrevCell], subjectCode: mPrevCell.subjectCode, teacherCode: mPrevCell.teacherCode });
                          }

                          const checkSubs5GB = Array.from(new Set([oc1.subjectCode, ...remRuns.map((r) => r.subjectCode)]));
                          const tryPack5G = (usedMask: number, offset: number, prevSub?: string): boolean => {
                            if (usedMask === (1 << remRuns.length) - 1) {
                              return !checkSubs5GB.some((sc) =>
                                isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(1, day, sc).existingPositions, [])
                              );
                            }
                            for (let ri = 0; ri < remRuns.length; ri++) {
                              if (usedMask & (1 << ri)) continue;
                              const run = remRuns[ri];
                              if (prevSub && prevSub === run.subjectCode) continue;
                              if (offset === 0 && oc1.subjectCode === run.subjectCode) continue;
                              const ds = aSlots.slice(offset, offset + run.cells.length);
                              if (ds.length !== run.cells.length) continue;
                              if (
                                isSlotFreeForTeacher(run.teacherCode, day, ds, run.subjectCode, 1, {
                                  dailyCapOverride: 8,
                                  enforceBreaks: false,
                                  allowSingleDayOver7: true,
                                })
                              ) {
                                ds.forEach((dslot, idx) => bookSlots(1, day, [dslot], run.cells[idx]));
                                if (tryPack5G(usedMask | (1 << ri), offset + run.cells.length, run.subjectCode)) return true;
                                unbookSlots(1, day, ds);
                              }
                            }
                            return false;
                          };

                          const morn5G3C = isDisallowedThreeConsecutive(
                            oc1.subjectCode,
                            getGradeDayRegularInfo(1, day, oc1.subjectCode).existingPositions,
                            []
                          );
                          if (!morn5G3C && remRuns.length <= 4 && tryPack5G(0, 0)) {
                            anyMoved = true;
                            break;
                          }
                          unbookSlots(1, tDay, [o1, o2]);
                          unbookSlots(1, day, [mPrevSlot, slot]);
                        }

                        bookSlots(1, day, [mPrevSlot], mPrevCell);
                        allASlots.forEach((s, idx) => bookSlots(1, day, [s], allACells[idx]));
                        bookSlots(1, tDay, [o1], oc1);
                        bookSlots(1, tDay, [o2], oc2);
                      }
                    }
                  }
                }
              }
            }

            if (!anyMoved) {
              unbookSlots(grade, otherDay, cand.w4Slots);
              unbookSlots(grade, otherDay, cand.altSlots);
              cand.w4Slots.forEach((s, idx) => bookSlots(grade, otherDay, [s], cand.w4Cells[idx]));
              cand.altSlots.forEach((s, idx) => bookSlots(grade, otherDay, [s], cand.altCells[idx]));
            }
          }
        }
      }
      if (anyMoved) break;
    }
    if (!anyMoved) break;
  }
  };
  syncTeacherTrackingFromGrid();
  runStep5Compaction();

  // --------------------------------------------------------------------------
  // STEP 6: DAILY WORKLOAD REBALANCE SWAP (Smooths heavy-day vs light-day spikes)
  // Swaps two occupied regular slots across days within the same grade (zero gaps, zero clashes)
  // --------------------------------------------------------------------------
  const runStep6Rebalance = () => {
  for (let rebalanceIter = 0; rebalanceIter < 40; rebalanceIter++) {
    let swapped = false;
    const unbalanced = Array.from(allTeacherCodesSet)
      .map((t) => {
        const loads = DAYS_OF_WEEK.map((d) => ({ day: d, load: getEffectiveTeacherDayLoad(t, d) }));
        const maxVal = Math.max(...loads.map((x) => x.load));
        const minVal = Math.min(...loads.map((x) => x.load));
        const weekly = loads.reduce((a, b) => a + b.load, 0);
        const minTarget = getTeacherMinDailyTarget(weekly);
        const belowTarget = minTarget > 0 && minVal < minTarget ? 1 : 0;
        return { t, loads, maxVal, minVal, range: maxVal - minVal, belowTarget };
      })
      .filter((x) => x.range >= 2.5 || x.maxVal > 7.0 || x.belowTarget > 0)
      .sort((a, b) => (b.belowTarget - a.belowTarget) || (b.range - a.range));

    if (unbalanced.length === 0) break;

    for (const item of unbalanced) {
      if (swapped) break;
      const targetT = item.t;
      const highDays = item.loads
        .filter((x) => x.load >= item.minVal + 1.5 || x.load > 7.0)
        .sort((a, b) => b.load - a.load)
        .map((x) => x.day);
      const lowDays = item.loads
        .filter((x) => x.load <= item.maxVal - 1.5)
        .sort((a, b) => a.load - b.load)
        .map((x) => x.day);

      for (const highDay of highDays) {
        if (swapped) break;
        const highDayLoad = item.loads.find((x) => x.day === highDay)?.load ?? 0;
        for (const lowDay of lowDays) {
          if (swapped || lowDay === highDay) break;
          const lowDayLoad = item.loads.find((x) => x.day === lowDay)?.load ?? 0;
          if (highDayLoad - lowDayLoad < 1.5) continue;

          for (let grade = 1; grade <= 6 && !swapped; grade++) {
            const highSlots = getGradeDaySlots(grade, highDay, academicYear).filter(
              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
            );
            const lowSlots = getGradeDaySlots(grade, lowDay, academicYear).filter(
              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
            );

            // Helper scoring involved teachers identically to auditScheduleWorkload
            const scoreInvolvedTeachers = (teacherCodes: string[]): number =>
              teacherCodes.reduce((acc, tc) => {
                const arr = DAYS_OF_WEEK.map((d) => getEffectiveTeacherDayLoad(tc, d));
                const mx = Math.max(...arr);
                const mn = Math.min(...arr);
                const sum = arr.reduce((a, b) => a + b, 0);
                const mean = sum / 5;
                const variance = arr.reduce((a, x) => a + (x - mean) * (x - mean), 0);
                const mt = getTeacherMinDailyTarget(sum);
                const lowPen = mt > 0 ? arr.reduce((p, x) => p + (x < mt ? (mt - x) * 300_000 : 0), 0) : 0;
                const rangeSpike = sum >= 25 && mx - mn > 2.5 ? (mx - mn - 2.5) * 8_000 : 0;
                const rangePen = sum >= 25 && mx - mn > 3.0 + 1e-6 ? 250_000 + (mx - mn - 3.0) * 30_000 : 0;
                const fridayPen = sum >= 25 && arr[4] < Math.floor(sum / 5) - 1 ? 5_000 : 0;
                const over7Pen = arr.filter((x) => x > 7.0 + 1e-6).length * 6_000;
                return acc + variance * 25 + (mx - mn) * (mx - mn) * 60 + lowPen + rangeSpike + rangePen + fridayPen + over7Pen;
              }, 0);

            // Helper: check day subject-multiset eligibility (ignoring exact slot positions if permutation can fix adjacency)
            const checkDaySubjectMultiset = (
              dDay: DayOfWeek,
              addSub: string,
              addLen: number,
              excludeIds: Set<string>,
              allowT1FiveFlag: boolean,
              candidatePos?: number[]
            ): boolean => {
              const infoAfter = getGradeDayRegularInfo(grade, dDay, addSub, excludeIds);
              const baseCap = getMaxSubjectsPerDay(grade) + (allowT1FiveFlag ? 1 : 0);
              const currentMaxSub =
                grade <= 3
                  ? Math.min(5, Math.max(baseCap, infoAfter.distinctCount))
                  : Math.max(baseCap, infoAfter.distinctCount);
              return canAddSubjectToClassDay(infoAfter.lessonsList, addSub, addLen, grade, {
                maxSubjectsOverride: currentMaxSub,
                existingPeriodPositions: infoAfter.existingPositions,
                ...(candidatePos ? { candidatePeriodPositions: candidatePos } : {}),
              });
            };

            // Helper: verify full day regularity (no disallowed 3-consecutive, no cross-recess multi-period, no 1+1+1 split)
            const isGradeDayClean = (dDay: DayOfWeek, subsToCheck: string[]): boolean => {
              const daySlotsAll = getGradeDaySlots(grade, dDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              const preRecessCnt = daySlotsAll.filter((s) => s.endMinutes <= 585).length;
              for (const sc of subsToCheck) {
                const info = getGradeDayRegularInfo(grade, dDay, sc);
                const pos = [...info.existingPositions].sort((a, b) => a - b);
                if (pos.length >= 2 && doesPositionGroupCrossRecess(pos, grade, preRecessCnt)) return false;
                if (isDisallowedThreeConsecutive(sc, pos, [])) return false;
                const scUp = sc.trim().toUpperCase();
                if (pos.length === 3 && (scUp === 'BC' || scUp === 'SN' || scUp === 'EST' || scUp === 'ESD')) {
                  if (pos[1] - pos[0] !== 1 || pos[2] - pos[1] !== 1) return false;
                }
                if (pos.length === 2 && pos[1] - pos[0] !== 1) return false;
                if (pos.length === 3 && pos[1] - pos[0] !== 1 && pos[2] - pos[1] !== 1) return false;
              }
              return true;
            };

            // Helper: permute unpinned runs within a single session (or across recess on short days like JUMAAT) so replacedSlots receives newCells
            const tryPermuteDaySessionCore = (
              dDay: DayOfWeek,
              replacedSlots: SlotTimeInfo[],
              newCells: TimetableCell[],
              allowCrossRecess: boolean
            ): { restore: () => void } | null => {
              const allSlots = getGradeDaySlots(grade, dDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              const isMorn = replacedSlots[0].endMinutes <= 585;
              const sessSlots = allowCrossRecess
                ? allSlots
                : allSlots.filter((s) => (isMorn ? s.endMinutes <= 585 : s.startMinutes >= 615));
              const replacedIds = new Set(replacedSlots.map((s) => s.slotId));

              const snapCells: (TimetableCell | null)[] = sessSlots.map((s) => grid[grade]?.[dDay]?.[s.slotId] ?? null);

              const isSlotPinned = (s: SlotTimeInfo, c: TimetableCell | null, isRepl: boolean): boolean => {
                if (isRepl) return false;
                if (!c) return true;
                if (c.isLocked || c.subjectCode === 'PJ') return true;
                if (isKP2027Year1 && grade === 1 && s.slotId === 'W4') return true;
                return false;
              };

              const runs: Array<{ cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
              const pinnedMask: boolean[] = sessSlots.map((s, idx) => {
                const isRepl = replacedIds.has(s.slotId);
                return isSlotPinned(s, snapCells[idx], isRepl);
              });

              const sameSess = (a: SlotTimeInfo, b: SlotTimeInfo) => (a.endMinutes <= 585) === (b.endMinutes <= 585);

              let si = 0;
              while (si < sessSlots.length) {
                if (pinnedMask[si]) {
                  si++;
                  continue;
                }
                const sl = sessSlots[si];
                if (replacedIds.has(sl.slotId)) {
                  let len = 1;
                  while (
                    si + len < sessSlots.length &&
                    replacedIds.has(sessSlots[si + len].slotId) &&
                    sameSess(sl, sessSlots[si + len])
                  ) {
                    len++;
                  }
                  if (len !== newCells.length) return null;
                  runs.push({
                    cells: [...newCells],
                    subjectCode: newCells[0].subjectCode,
                    teacherCode: newCells[0].teacherCode,
                  });
                  si += len;
                  continue;
                }
                const sc = snapCells[si]!;
                const rc: TimetableCell[] = [sc];
                let len = 1;
                while (
                  si + len < sessSlots.length &&
                  !pinnedMask[si + len] &&
                  !replacedIds.has(sessSlots[si + len].slotId) &&
                  sameSess(sl, sessSlots[si + len]) &&
                  snapCells[si + len]?.subjectCode === sc.subjectCode
                ) {
                  rc.push(snapCells[si + len]!);
                  len++;
                }
                runs.push({ cells: rc, subjectCode: sc.subjectCode, teacherCode: sc.teacherCode });
                si += len;
              }

              const maxRuns = allowCrossRecess ? 6 : 5;
              if (runs.length < 2 || runs.length > maxRuns) return null;

              const unpinnedSlots: SlotTimeInfo[] = [];
              sessSlots.forEach((s, idx) => {
                if (!pinnedMask[idx]) {
                  unpinnedSlots.push(s);
                  if (grid[grade]?.[dDay]?.[s.slotId]) {
                    unbookSlots(grade, dDay, [s]);
                  }
                }
              });

              const subsToVerify = Array.from(new Set(runs.map((r) => r.subjectCode)));

              const dfsPlace = (slotIdx: number, usedMask: number, prevSub?: string): boolean => {
                while (slotIdx < sessSlots.length && pinnedMask[slotIdx]) {
                  prevSub = snapCells[slotIdx]?.subjectCode;
                  slotIdx++;
                }
                if (usedMask === (1 << runs.length) - 1) {
                  return isGradeDayClean(dDay, subsToVerify);
                }
                if (slotIdx >= sessSlots.length) return false;

                // Contiguous unpinned span within same session (never straddle recess)
                let spanEnd = slotIdx;
                while (
                  spanEnd < sessSlots.length &&
                  !pinnedMask[spanEnd] &&
                  sameSess(sessSlots[slotIdx], sessSlots[spanEnd])
                ) {
                  spanEnd++;
                }
                const spanLen = spanEnd - slotIdx;

                for (let ri = 0; ri < runs.length; ri++) {
                  if (usedMask & (1 << ri)) continue;
                  const run = runs[ri];
                  if (run.cells.length > spanLen) continue;
                  if (prevSub && prevSub === run.subjectCode) continue;
                  const targetSlots = sessSlots.slice(slotIdx, slotIdx + run.cells.length);
                  if (isKP2027Year1 && grade === 1 && targetSlots.some((ts) => ts.slotId === 'W4')) continue;
                  if (
                    slotIdx + run.cells.length === spanEnd &&
                    spanEnd < sessSlots.length &&
                    snapCells[spanEnd]?.subjectCode === run.subjectCode
                  ) {
                    continue;
                  }
                  if (
                    isSlotFreeForTeacher(run.teacherCode, dDay, targetSlots, run.subjectCode, grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    })
                  ) {
                    targetSlots.forEach((ts, idx) => bookSlots(grade, dDay, [ts], run.cells[idx]));
                    if (dfsPlace(slotIdx + run.cells.length, usedMask | (1 << ri), run.subjectCode)) {
                      return true;
                    }
                    unbookSlots(grade, dDay, targetSlots);
                  }
                }
                return false;
              };

              if (dfsPlace(0, 0)) {
                return {
                  restore: () => {
                    unbookSlots(grade, dDay, unpinnedSlots);
                    sessSlots.forEach((s, idx) => {
                      if (!pinnedMask[idx] && snapCells[idx]) {
                        bookSlots(grade, dDay, [s], snapCells[idx]!);
                      }
                    });
                  },
                };
              }

              sessSlots.forEach((s, idx) => {
                if (!pinnedMask[idx] && snapCells[idx]) {
                  bookSlots(grade, dDay, [s], snapCells[idx]!);
                }
              });
              return null;
            };

            const tryPermuteDaySession = (
              dDay: DayOfWeek,
              replacedSlots: SlotTimeInfo[],
              newCells: TimetableCell[]
            ): { restore: () => void } | null => {
              // Strictly isolate Sebelum Rehat & Selepas Rehat across ALL days including Jumaat
              return tryPermuteDaySessionCore(dDay, replacedSlots, newCells, false);
            };

            // Pass A: Swap standalone [1]-blocks across highDay <-> lowDay (with symmetric session-permutation fallback)
            for (const sHigh of highSlots) {
              if (swapped) break;
              const cellHigh = grid[grade]?.[highDay]?.[sHigh.slotId];
              if (!cellHigh || cellHigh.isLocked || cellHigh.subjectCode === 'PJ') continue;
              if (!isDayAllowedForSubject(grade, lowDay, cellHigh.subjectCode)) continue;
              const highTeachers = getAllCellTeacherCodes(cellHigh, normalizedPemCode);
              if (!highTeachers.includes(targetT)) continue;

              for (const sLow of lowSlots) {
                const cellLow = grid[grade]?.[lowDay]?.[sLow.slotId];
                if (!cellLow || cellLow.isLocked || cellLow.subjectCode === 'PJ') continue;
                if (!isDayAllowedForSubject(grade, highDay, cellLow.subjectCode)) continue;
                const lowTeachers = getAllCellTeacherCodes(cellLow, normalizedPemCode);
                if (lowTeachers.some((lt) => highTeachers.includes(lt))) continue;

                // Keep Year 1 W4 PKAR diversity clean
                if (isKP2027Year1 && grade === 1 && (sLow.slotId === 'W4' || sHigh.slotId === 'W4')) {
                  continue;
                }

                // Never break a [2]-block into 1+1, but allow detaching an outer endpoint of a same-session [3]-block (preserving intact [2])
                const isOuterEndOfTriple = (slotsArr: SlotTimeInfo[], dDay: DayOfWeek, idx: number, subCode: string): boolean => {
                  const sPrev = idx > 0 ? grid[grade][dDay][slotsArr[idx - 1].slotId]?.subjectCode === subCode : false;
                  const sNext = idx + 1 < slotsArr.length ? grid[grade][dDay][slotsArr[idx + 1].slotId]?.subjectCode === subCode : false;
                  if (!sPrev && !sNext) return true;
                  const up = subCode.trim().toUpperCase();
                  // BC, SN, EST, ESD, AM require intact 3-period blocks — NEVER detach an endpoint!
                  if (up === 'BC' || up === 'SN' || up === 'EST' || up === 'ESD' || up === 'AM') return false;
                  const sameSess = (a: SlotTimeInfo, b: SlotTimeInfo) => (a.endMinutes <= 585) === (b.endMinutes <= 585);
                  if (
                    sPrev &&
                    !sNext &&
                    idx >= 2 &&
                    sameSess(slotsArr[idx - 2], slotsArr[idx]) &&
                    grid[grade][dDay][slotsArr[idx - 2].slotId]?.subjectCode === subCode &&
                    !grid[grade][dDay][slotsArr[idx - 1].slotId]?.isLocked &&
                    !grid[grade][dDay][slotsArr[idx - 2].slotId]?.isLocked
                  ) {
                    return true;
                  }
                  if (
                    sNext &&
                    !sPrev &&
                    idx + 2 < slotsArr.length &&
                    sameSess(slotsArr[idx], slotsArr[idx + 2]) &&
                    grid[grade][dDay][slotsArr[idx + 2].slotId]?.subjectCode === subCode &&
                    !grid[grade][dDay][slotsArr[idx + 1].slotId]?.isLocked &&
                    !grid[grade][dDay][slotsArr[idx + 2].slotId]?.isLocked
                  ) {
                    return true;
                  }
                  return false;
                };

                const highIdx = highSlots.findIndex((s) => s.slotId === sHigh.slotId);
                if (!isOuterEndOfTriple(highSlots, highDay, highIdx, cellHigh.subjectCode)) continue;

                const lowIdx = lowSlots.findIndex((s) => s.slotId === sLow.slotId);
                if (!isOuterEndOfTriple(lowSlots, lowDay, lowIdx, cellLow.subjectCode)) continue;
                if (cellLow.subjectCode === cellHigh.subjectCode) continue;

                // Protect [2]-blocks of PM/PAI: only swap a standalone [1] PM/PAI onto a day with 0 existing PM/PAI!
                if (cellHigh.subjectCode === 'PM/PAI') {
                  const hAdjacentPm =
                    (highIdx > 0 && grid[grade][highDay][highSlots[highIdx - 1].slotId]?.subjectCode === 'PM/PAI') ||
                    (highIdx + 1 < highSlots.length && grid[grade][highDay][highSlots[highIdx + 1].slotId]?.subjectCode === 'PM/PAI');
                  if (hAdjacentPm || lowSlots.some((s) => grid[grade]?.[lowDay]?.[s.slotId]?.subjectCode === 'PM/PAI')) {
                    continue;
                  }
                }
                if (cellLow.subjectCode === 'PM/PAI') {
                  const lAdjacentPm =
                    (lowIdx > 0 && grid[grade][lowDay][lowSlots[lowIdx - 1].slotId]?.subjectCode === 'PM/PAI') ||
                    (lowIdx + 1 < lowSlots.length && grid[grade][lowDay][lowSlots[lowIdx + 1].slotId]?.subjectCode === 'PM/PAI');
                  if (lAdjacentPm || highSlots.some((s) => grid[grade]?.[highDay]?.[s.slotId]?.subjectCode === 'PM/PAI')) {
                    continue;
                  }
                }

                const allowT1Five = grade <= 3 && (item.belowTarget > 0 || item.range > 3.0 + 1e-6);
                const highInfoAfter = getGradeDayRegularInfo(grade, highDay, cellLow.subjectCode, new Set([sHigh.slotId]));
                const highPos = highInfoAfter.regularSlots.findIndex((rs) => rs.slotId === sHigh.slotId);
                const lowInfoAfter = getGradeDayRegularInfo(grade, lowDay, cellHigh.subjectCode, new Set([sLow.slotId]));
                const lowPos = lowInfoAfter.regularSlots.findIndex((rs) => rs.slotId === sLow.slotId);

                // Multiset feasibility check (allow session permutation to fix adjacency when 2 periods already exist on dest day)
                const highMultiOk = checkDaySubjectMultiset(
                  highDay,
                  cellLow.subjectCode,
                  1,
                  new Set([sHigh.slotId]),
                  allowT1Five,
                  highInfoAfter.existingPositions.length === 1 ? [highPos] : undefined
                );
                const lowMultiOk = checkDaySubjectMultiset(
                  lowDay,
                  cellHigh.subjectCode,
                  1,
                  new Set([sLow.slotId]),
                  allowT1Five,
                  lowInfoAfter.existingPositions.length === 1 ? [lowPos] : undefined
                );
                if (!highMultiOk || !lowMultiOk) continue;

                const involved = Array.from(new Set([...highTeachers, ...lowTeachers]));
                const beforeScore = scoreInvolvedTeachers(involved);

                const directHighAdjOk = checkDaySubjectMultiset(
                  highDay,
                  cellLow.subjectCode,
                  1,
                  new Set([sHigh.slotId]),
                  allowT1Five,
                  [highPos]
                );
                const directLowAdjOk = checkDaySubjectMultiset(
                  lowDay,
                  cellHigh.subjectCode,
                  1,
                  new Set([sLow.slotId]),
                  allowT1Five,
                  [lowPos]
                );

                // Evaluate potential score gain (teachers' daily loads only depend on day, not slot index within day)
                unbookSlots(grade, highDay, [sHigh]);
                unbookSlots(grade, lowDay, [sLow]);
                bookSlots(grade, lowDay, [sLow], cellHigh);
                bookSlots(grade, highDay, [sHigh], cellLow);
                const afterScore = scoreInvolvedTeachers(involved);
                unbookSlots(grade, lowDay, [sLow]);
                unbookSlots(grade, highDay, [sHigh]);

                if (afterScore + 0.1 >= beforeScore) {
                  bookSlots(grade, highDay, [sHigh], cellHigh);
                  bookSlots(grade, lowDay, [sLow], cellLow);
                  continue;
                }

                // Restore temporarily before trying direct / session-permuted placements cleanly
                bookSlots(grade, highDay, [sHigh], cellHigh);
                bookSlots(grade, lowDay, [sLow], cellLow);

                unbookSlots(grade, highDay, [sHigh]);
                unbookSlots(grade, lowDay, [sLow]);

                const highFitsDirect =
                  directLowAdjOk &&
                  isSlotFreeForTeacher(cellHigh.teacherCode, lowDay, [sLow], cellHigh.subjectCode, grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });
                const lowFitsDirect =
                  directHighAdjOk &&
                  isSlotFreeForTeacher(cellLow.teacherCode, highDay, [sHigh], cellLow.subjectCode, grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });

                if (highFitsDirect && lowFitsDirect) {
                  bookSlots(grade, lowDay, [sLow], cellHigh);
                  bookSlots(grade, highDay, [sHigh], cellLow);
                  swapped = true;
                  break;
                }

                // Try symmetric session permutation on whichever day(s) failed direct placement
                bookSlots(grade, highDay, [sHigh], cellHigh);
                bookSlots(grade, lowDay, [sLow], cellLow);

                let lowPerm: { restore: () => void } | null = null;
                let highPerm: { restore: () => void } | null = null;
                let lowBookedDirect = false;

                if (highFitsDirect) {
                  unbookSlots(grade, lowDay, [sLow]);
                  bookSlots(grade, lowDay, [sLow], cellHigh);
                  lowBookedDirect = true;
                } else {
                  lowPerm = tryPermuteDaySession(lowDay, [sLow], [cellHigh]);
                }

                if (lowBookedDirect || lowPerm) {
                  if (lowFitsDirect) {
                    unbookSlots(grade, highDay, [sHigh]);
                    bookSlots(grade, highDay, [sHigh], cellLow);
                    swapped = true;
                    break;
                  } else {
                    highPerm = tryPermuteDaySession(highDay, [sHigh], [cellLow]);
                    if (highPerm) {
                      swapped = true;
                      break;
                    }
                  }
                }

                if (lowPerm) lowPerm.restore();
                if (lowBookedDirect) {
                  unbookSlots(grade, lowDay, [sLow]);
                  bookSlots(grade, lowDay, [sLow], cellLow);
                }
              }
            }

            // Pass B: Swap intact same-session [2]-blocks across highDay <-> lowDay (with symmetric session-perm & cross-grade slide fallback)
            for (let hi = 0; hi < highSlots.length - 1 && !swapped; hi++) {
              const hs1 = highSlots[hi];
              const hs2 = highSlots[hi + 1];
              if (hs1.endMinutes <= 585 && hs2.startMinutes >= 615) continue;
              if (isKP2027Year1 && grade === 1 && (hs1.slotId === 'W4' || hs2.slotId === 'W4')) continue;
              const hc1 = grid[grade]?.[highDay]?.[hs1.slotId];
              const hc2 = grid[grade]?.[highDay]?.[hs2.slotId];
              if (!hc1 || !hc2 || hc1.isLocked || hc2.isLocked || hc1.subjectCode !== hc2.subjectCode || hc1.subjectCode === 'PJ') {
                continue;
              }
              if (hi > 0 && grid[grade][highDay][highSlots[hi - 1].slotId]?.subjectCode === hc1.subjectCode) continue;
              if (hi + 2 < highSlots.length && grid[grade][highDay][highSlots[hi + 2].slotId]?.subjectCode === hc1.subjectCode) continue;
              const highTeachers = getAllCellTeacherCodes(hc1, normalizedPemCode);
              if (!highTeachers.includes(targetT)) continue;

              for (let li = 0; li < lowSlots.length - 1 && !swapped; li++) {
                const ls1 = lowSlots[li];
                const ls2 = lowSlots[li + 1];
                if (ls1.endMinutes <= 585 && ls2.startMinutes >= 615) continue;
                if (isKP2027Year1 && grade === 1 && (ls1.slotId === 'W4' || ls2.slotId === 'W4')) continue;
                const lc1 = grid[grade]?.[lowDay]?.[ls1.slotId];
                const lc2 = grid[grade]?.[lowDay]?.[ls2.slotId];
                if (!lc1 || !lc2 || lc1.isLocked || lc2.isLocked || lc1.subjectCode !== lc2.subjectCode || lc1.subjectCode === 'PJ') {
                  continue;
                }
                if (lc1.subjectCode === hc1.subjectCode) continue;
                if (li > 0 && grid[grade][lowDay][lowSlots[li - 1].slotId]?.subjectCode === lc1.subjectCode) continue;
                if (li + 2 < lowSlots.length && grid[grade][lowDay][lowSlots[li + 2].slotId]?.subjectCode === lc1.subjectCode) continue;
                const lowTeachers = getAllCellTeacherCodes(lc1, normalizedPemCode);
                if (lowTeachers.some((lt) => highTeachers.includes(lt))) continue;

                // If swapping a PM/PAI [2]-block, ensure destination day has 0 existing PM/PAI so [2,2,1]/[2,2]/[2,1] integrity holds strictly
                if (
                  hc1.subjectCode === 'PM/PAI' &&
                  lowSlots.some((s) => grid[grade]?.[lowDay]?.[s.slotId]?.subjectCode === 'PM/PAI')
                ) {
                  continue;
                }
                if (
                  lc1.subjectCode === 'PM/PAI' &&
                  highSlots.some((s) => grid[grade]?.[highDay]?.[s.slotId]?.subjectCode === 'PM/PAI')
                ) {
                  continue;
                }

                const allowT1FiveB = grade <= 3 && (item.belowTarget > 0 || item.range > 3.0 + 1e-6);
                const highInfoAfter = getGradeDayRegularInfo(grade, highDay, lc1.subjectCode, new Set([hs1.slotId, hs2.slotId]));
                const highPos = [hs1, hs2].map((sg) => highInfoAfter.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));
                const lowInfoAfter = getGradeDayRegularInfo(grade, lowDay, hc1.subjectCode, new Set([ls1.slotId, ls2.slotId]));
                const lowPos = [ls1, ls2].map((sg) => lowInfoAfter.regularSlots.findIndex((rs) => rs.slotId === sg.slotId));

                if (
                  !checkDaySubjectMultiset(highDay, lc1.subjectCode, 2, new Set([hs1.slotId, hs2.slotId]), allowT1FiveB) ||
                  !checkDaySubjectMultiset(lowDay, hc1.subjectCode, 2, new Set([ls1.slotId, ls2.slotId]), allowT1FiveB)
                ) {
                  continue;
                }

                const involved = Array.from(new Set([...highTeachers, ...lowTeachers]));
                const beforeScore = scoreInvolvedTeachers(involved);

                unbookSlots(grade, highDay, [hs1, hs2]);
                unbookSlots(grade, lowDay, [ls1, ls2]);
                bookSlots(grade, lowDay, [ls1], hc1);
                bookSlots(grade, lowDay, [ls2], hc2);
                bookSlots(grade, highDay, [hs1], lc1);
                bookSlots(grade, highDay, [hs2], lc2);
                const afterScore = scoreInvolvedTeachers(involved);
                unbookSlots(grade, lowDay, [ls1, ls2]);
                unbookSlots(grade, highDay, [hs1, hs2]);

                if (afterScore + 0.1 >= beforeScore) {
                  bookSlots(grade, highDay, [hs1], hc1);
                  bookSlots(grade, highDay, [hs2], hc2);
                  bookSlots(grade, lowDay, [ls1], lc1);
                  bookSlots(grade, lowDay, [ls2], lc2);
                  continue;
                }

                const directHighAdjB = checkDaySubjectMultiset(highDay, lc1.subjectCode, 2, new Set([hs1.slotId, hs2.slotId]), allowT1FiveB, highPos);
                const directLowAdjB = checkDaySubjectMultiset(lowDay, hc1.subjectCode, 2, new Set([ls1.slotId, ls2.slotId]), allowT1FiveB, lowPos);

                const highFitsOnLow =
                  directLowAdjB &&
                  isSlotFreeForTeacher(hc1.teacherCode, lowDay, [ls1, ls2], hc1.subjectCode, grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });
                const lowFitsOnHigh =
                  directHighAdjB &&
                  isSlotFreeForTeacher(lc1.teacherCode, highDay, [hs1, hs2], lc1.subjectCode, grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });

                if (highFitsOnLow && lowFitsOnHigh) {
                  bookSlots(grade, lowDay, [ls1], hc1);
                  bookSlots(grade, lowDay, [ls2], hc2);
                  bookSlots(grade, highDay, [hs1], lc1);
                  bookSlots(grade, highDay, [hs2], lc2);
                  swapped = true;
                  break;
                }

                // Helper: if 1 of the two directions fails ONLY due to a single other grade's session time-overlap on that day,
                // try sliding that other grade's session runs on that day cleanly to clear the time window
                let slideWorked = false;
                if (highFitsOnLow !== lowFitsOnHigh && directHighAdjB && directLowAdjB) {
                  const fixDay = highFitsOnLow ? highDay : lowDay;
                  const fixSlots = highFitsOnLow ? [hs1, hs2] : [ls1, ls2];
                  const fixTeacherCode = highFitsOnLow ? lc1.teacherCode : hc1.teacherCode;
                  const fixSubjectCode = highFitsOnLow ? lc1.subjectCode : hc1.subjectCode;
                  const fixTeachers = parseTeacherCodes(fixTeacherCode);
                  const minStart = Math.min(...fixSlots.map((s) => s.startMinutes));
                  const maxEnd = Math.max(...fixSlots.map((s) => s.endMinutes));

                  const blockingGrades = new Set<number>();
                  for (let og = 1; og <= 6; og++) {
                    if (og === grade) continue;
                    const ogSlots = getGradeDaySlots(og, fixDay, academicYear);
                    for (const s of ogSlots) {
                      if (s.isRecess) continue;
                      if (!(s.startMinutes < maxEnd && s.endMinutes > minStart)) continue;
                      const oc = grid[og][fixDay][s.slotId];
                      if (!oc) continue;
                      const oTs = getAllCellTeacherCodes(oc, normalizedPemCode);
                      if (oTs.some((t) => fixTeachers.includes(t))) {
                        blockingGrades.add(og);
                      }
                    }
                  }

                  if (blockingGrades.size === 1) {
                    const og = Array.from(blockingGrades)[0];
                    const ogAll = getGradeDaySlots(og, fixDay, academicYear).filter(
                      (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
                    );
                    const isFixMorn = maxEnd <= 585;
                    const ogSess = ogAll.filter((s) => (isFixMorn ? s.endMinutes <= 585 : s.startMinutes >= 615));
                    const ogRuns: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string; teacherCode: string }> = [];
                    let oi = 0;
                    while (oi < ogSess.length) {
                      const oc = grid[og][fixDay][ogSess[oi].slotId];
                      if (!oc) { oi++; continue; }
                      const rs: SlotTimeInfo[] = [ogSess[oi]];
                      const rc: TimetableCell[] = [oc];
                      while (oi + 1 < ogSess.length) {
                        const nc = grid[og][fixDay][ogSess[oi + 1].slotId];
                        if (!nc || nc.subjectCode !== oc.subjectCode) break;
                        rs.push(ogSess[oi + 1]);
                        rc.push(nc);
                        oi++;
                      }
                      ogRuns.push({ slots: rs, cells: rc, subjectCode: oc.subjectCode, teacherCode: oc.teacherCode });
                      oi++;
                    }

                    const hasLockedOrPj = ogRuns.some((r) =>
                      r.cells.some((c) => c.isLocked || c.subjectCode === 'PJ' || c.subjectCode === 'PM/PAI') ||
                      (isKP2027Year1 && og === 1 && r.slots.some((s) => s.slotId === 'W4'))
                    );
                    if (!hasLockedOrPj && ogRuns.length >= 2 && ogRuns.length <= 4) {
                      const origOgSlots = ogRuns.flatMap((r) => r.slots);
                      const origOgCells = ogRuns.flatMap((r) => r.cells);
                      const destRange = ogSess.slice(0, origOgSlots.length);
                      if (origOgSlots.length === destRange.length) {
                        unbookSlots(og, fixDay, origOgSlots);
                        const checkOgSubs = Array.from(new Set(ogRuns.map((r) => r.subjectCode)));
                        const trySlideOg = (usedMask: number, offset: number, prevSub?: string): boolean => {
                          if (usedMask === (1 << ogRuns.length) - 1) {
                            const has3C = checkOgSubs.some((sc) =>
                              isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(og, fixDay, sc).existingPositions, [])
                            );
                            if (has3C) return false;
                            return isSlotFreeForTeacher(fixTeacherCode, fixDay, fixSlots, fixSubjectCode, grade, {
                              dailyCapOverride: 8,
                              enforceBreaks: false,
                              allowSingleDayOver7: true,
                            });
                          }
                          for (let ri = 0; ri < ogRuns.length; ri++) {
                            if (usedMask & (1 << ri)) continue;
                            const run = ogRuns[ri];
                            if (prevSub && prevSub === run.subjectCode) continue;
                            const ds = destRange.slice(offset, offset + run.cells.length);
                            if (
                              isSlotFreeForTeacher(run.teacherCode, fixDay, ds, run.subjectCode, og, {
                                dailyCapOverride: 8,
                                enforceBreaks: false,
                                allowSingleDayOver7: true,
                              })
                            ) {
                              ds.forEach((dslot, idx) => bookSlots(og, fixDay, [dslot], run.cells[idx]));
                              if (trySlideOg(usedMask | (1 << ri), offset + run.cells.length, run.subjectCode)) return true;
                              unbookSlots(og, fixDay, ds);
                            }
                          }
                          return false;
                        };

                        if (trySlideOg(0, 0)) {
                          bookSlots(grade, lowDay, [ls1], hc1);
                          bookSlots(grade, lowDay, [ls2], hc2);
                          bookSlots(grade, highDay, [hs1], lc1);
                          bookSlots(grade, highDay, [hs2], lc2);
                          slideWorked = true;
                          swapped = true;
                          break;
                        } else {
                          origOgSlots.forEach((s, idx) => bookSlots(og, fixDay, [s], origOgCells[idx]));
                        }
                      }
                    }
                  }
                }

                if (!slideWorked) {
                  // Restore before trying symmetric session permutation on highDay / lowDay
                  bookSlots(grade, highDay, [hs1], hc1);
                  bookSlots(grade, highDay, [hs2], hc2);
                  bookSlots(grade, lowDay, [ls1], lc1);
                  bookSlots(grade, lowDay, [ls2], lc2);

                  let lowPermB: { restore: () => void } | null = null;
                  let highPermB: { restore: () => void } | null = null;
                  let lowDirectB = false;

                  if (highFitsOnLow) {
                    unbookSlots(grade, lowDay, [ls1, ls2]);
                    bookSlots(grade, lowDay, [ls1], hc1);
                    bookSlots(grade, lowDay, [ls2], hc2);
                    lowDirectB = true;
                  } else {
                    lowPermB = tryPermuteDaySession(lowDay, [ls1, ls2], [hc1, hc2]);
                  }

                  if (lowDirectB || lowPermB) {
                    if (lowFitsOnHigh) {
                      unbookSlots(grade, highDay, [hs1, hs2]);
                      bookSlots(grade, highDay, [hs1], lc1);
                      bookSlots(grade, highDay, [hs2], lc2);
                      swapped = true;
                      break;
                    } else {
                      highPermB = tryPermuteDaySession(highDay, [hs1, hs2], [lc1, lc2]);
                      if (highPermB) {
                        swapped = true;
                        break;
                      }
                    }
                  }

                  if (lowPermB) lowPermB.restore();
                  if (lowDirectB) {
                    unbookSlots(grade, lowDay, [ls1, ls2]);
                    bookSlots(grade, lowDay, [ls1], lc1);
                    bookSlots(grade, lowDay, [ls2], lc2);
                  }
                }
              }
            }

            // Pass C: Move a standalone [1]-block of targetT on highDay into a trailing empty slot on lowDay
            if (!swapped) {
              const lowMorn = lowSlots.filter((s) => s.endMinutes <= 585);
              const lowAftern = lowSlots.filter((s) => s.startMinutes >= 615);
              const anyLowAftern = lowAftern.some((s) => grid[grade]?.[lowDay]?.[s.slotId] !== null);
              let trailingEmptyLow: SlotTimeInfo | null = null;
              const firstEmptyAftern = lowAftern.find((s) => grid[grade]?.[lowDay]?.[s.slotId] === null);
              if (firstEmptyAftern) {
                const idx = lowAftern.indexOf(firstEmptyAftern);
                if (!lowAftern.slice(idx + 1).some((s) => grid[grade]?.[lowDay]?.[s.slotId] !== null)) {
                  trailingEmptyLow = firstEmptyAftern;
                }
              } else if (!anyLowAftern) {
                const firstEmptyMorn = lowMorn.find((s) => grid[grade]?.[lowDay]?.[s.slotId] === null);
                if (firstEmptyMorn) {
                  const idx = lowMorn.indexOf(firstEmptyMorn);
                  if (!lowMorn.slice(idx + 1).some((s) => grid[grade]?.[lowDay]?.[s.slotId] !== null)) {
                    trailingEmptyLow = firstEmptyMorn;
                  }
                }
              }

              if (trailingEmptyLow && !(isKP2027Year1 && grade === 1 && trailingEmptyLow.slotId === 'W4')) {
                const allowT1FiveC = grade <= 3 && (item.belowTarget > 0 || item.range > 3.0 + 1e-6);
                const baseCapC = getMaxSubjectsPerDay(grade) + (allowT1FiveC ? 1 : 0);

                for (let hi = highSlots.length - 1; hi >= 0 && !swapped; hi--) {
                  const sHigh = highSlots[hi];
                  const cellHigh = grid[grade]?.[highDay]?.[sHigh.slotId];
                  if (!cellHigh || cellHigh.isLocked || cellHigh.subjectCode === 'PJ' || cellHigh.subjectCode === 'PM/PAI') continue;
                  if (!isDayAllowedForSubject(grade, lowDay, cellHigh.subjectCode)) continue;
                  if (isKP2027Year1 && grade === 1 && sHigh.slotId === 'W4') continue;
                  const highTeachers = getAllCellTeacherCodes(cellHigh, normalizedPemCode);
                  if (!highTeachers.includes(targetT)) continue;

                  // Only detach standalone [1] or outer end of a same-session 3-block
                  const sPrev = hi > 0 ? grid[grade][highDay][highSlots[hi - 1].slotId]?.subjectCode === cellHigh.subjectCode : false;
                  const sNext = hi + 1 < highSlots.length ? grid[grade][highDay][highSlots[hi + 1].slotId]?.subjectCode === cellHigh.subjectCode : false;
                  if (sPrev || sNext) continue;

                  // Ensure removing sHigh keeps highDay gap-free (either trailing in its session or left-shiftable)
                  const isHighMorn = sHigh.endMinutes <= 585;
                  const highSess = isHighMorn
                    ? highSlots.filter((s) => s.endMinutes <= 585)
                    : highSlots.filter((s) => s.startMinutes >= 615);
                  const hSessIdx = highSess.findIndex((s) => s.slotId === sHigh.slotId);
                  const afterInSess = highSess.slice(hSessIdx + 1).filter((s) => grid[grade]?.[highDay]?.[s.slotId] !== null);
                  if (isHighMorn && highSlots.some((s) => s.startMinutes >= 615 && grid[grade][highDay][s.slotId] !== null)) {
                    continue;
                  }
                  if (
                    afterInSess.some((s) => {
                      const c = grid[grade][highDay][s.slotId];
                      return !c || c.isLocked || c.subjectCode === 'PJ' || (isKP2027Year1 && grade === 1 && s.slotId === 'W4');
                    })
                  ) {
                    continue;
                  }

                  const lowInfoAfter = getGradeDayRegularInfo(grade, lowDay, cellHigh.subjectCode);
                  const lowPos = lowInfoAfter.regularSlots.findIndex((rs) => rs.slotId === trailingEmptyLow!.slotId);
                  const lowCurrentMaxSub =
                    grade <= 3 ? Math.min(5, Math.max(baseCapC, lowInfoAfter.distinctCount)) : Math.max(baseCapC, lowInfoAfter.distinctCount);

                  if (
                    !canAddSubjectToClassDay(lowInfoAfter.lessonsList, cellHigh.subjectCode, 1, grade, {
                      maxSubjectsOverride: lowCurrentMaxSub,
                      existingPeriodPositions: lowInfoAfter.existingPositions,
                      candidatePeriodPositions: [lowPos],
                    })
                  ) {
                    continue;
                  }

                  const beforeScore = scoreInvolvedTeachers(highTeachers);
                  const shiftCells = afterInSess.map((s) => grid[grade][highDay][s.slotId]!);
                  const shiftDests = highSess.slice(hSessIdx, hSessIdx + afterInSess.length);

                  unbookSlots(grade, highDay, [sHigh, ...afterInSess]);

                  const fitsLow = isSlotFreeForTeacher(
                    cellHigh.teacherCode,
                    lowDay,
                    [trailingEmptyLow],
                    cellHigh.subjectCode,
                    grade,
                    { dailyCapOverride: 8, enforceBreaks: false, allowSingleDayOver7: true }
                  );
                  const shiftFits =
                    fitsLow &&
                    shiftCells.every((sc, idx) =>
                      isSlotFreeForTeacher(sc.teacherCode, highDay, [shiftDests[idx]], sc.subjectCode, grade, {
                        dailyCapOverride: 8,
                        enforceBreaks: false,
                        allowSingleDayOver7: true,
                      })
                    );

                  let validMove = false;
                  if (shiftFits) {
                    bookSlots(grade, lowDay, [trailingEmptyLow], cellHigh);
                    shiftDests.forEach((ds, idx) => bookSlots(grade, highDay, [ds], shiftCells[idx]));
                    const shift3C = Array.from(new Set(shiftCells.map((sc) => sc.subjectCode))).some((sc) =>
                      isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(grade, highDay, sc).existingPositions, [])
                    );
                    const afterScore = scoreInvolvedTeachers(highTeachers);
                    if (!shift3C && afterScore + 0.1 < beforeScore) {
                      validMove = true;
                      swapped = true;
                    } else {
                      unbookSlots(grade, lowDay, [trailingEmptyLow]);
                      unbookSlots(grade, highDay, shiftDests);
                    }
                  }

                  if (!validMove) {
                    bookSlots(grade, highDay, [sHigh], cellHigh);
                    afterInSess.forEach((s, idx) => bookSlots(grade, highDay, [s], shiftCells[idx]));
                  }
                }
              }
            }
          }
        }
      }
    }
    if (!swapped) break;
  }
  };
  syncTeacherTrackingFromGrid();
  runStep6Rebalance();

  // --------------------------------------------------------------------------
  // STEP 5.5: MANDATORY POST-COMPACTION & INTRA-CLASS SWAP REPAIR PASS (ZERO BLANK GUARANTEE)
  // Retries direct placement -> 1-hop intra-class swap (P -> E, unplaced -> P), then re-compacts gaps!
  // --------------------------------------------------------------------------
  syncTeacherTrackingFromGrid();
  if (unplacedBlockItems.length > 0) {
    // Protect BC/SN/EST/ESD/AM [3] and core [2] (SN, PM/PAI, PSV, RBT, SEJ, AM) from fragmenting into [1] singles
    const expandedItems: Array<{ block: BlockToSchedule; origLabel: string }> = [];
    for (const b of unplacedBlockItems) {
      const origLabel = `T.${b.grade} ${b.subjectCode} (${b.length} waktu)`;
      const up = b.subjectCode.trim().toUpperCase();
      const isProtectedBlock =
        (b.length === 3 && ['BC', 'SN', 'EST', 'ESD', 'AM'].includes(up)) ||
        (b.length === 2 && ['SN', 'PM/PAI', 'PSV', 'RBT', 'SEJ', 'AM'].includes(up));
      if (b.length === 1 || isProtectedBlock) {
        expandedItems.push({ block: b, origLabel });
      } else {
        for (let k = 0; k < b.length; k++) {
          expandedItems.push({ block: { ...b, id: `${b.id}_r${k}`, length: 1 }, origLabel });
        }
      }
    }

    let recoveredAny = false;
    const stillUnplacedLabels: string[] = [];

    const checkY1W4ForCandidate = (grade: number, slotId: string, day: DayOfWeek, sub: string, tCode: string): boolean => {
      if (!(isKP2027Year1 && grade === 1 && slotId === 'W4')) return true;
      const existingY1W4 = DAYS_OF_WEEK.filter((d) => d !== day)
        .map((d) => {
          const c = grid[1]?.[d]?.['W4'];
          return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
        })
        .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
      return canAssignYear1Period4(1, 4, sub, tCode, existingY1W4, false);
    };

    for (const { block } of expandedItems) {
      let uPlaced = false;
      const baseMaxU = getMaxSubjectsPerDay(block.grade);

      // Pass A: Direct placement into contiguous same-half-day empty slot(s) (strict +1 -> +2 -> relaxed 12)
      for (const maxSubU of [baseMaxU + 1, baseMaxU + 2, 12]) {
        if (uPlaced) break;
        const uDays = sortCandidateDaysForBlock([...DAYS_OF_WEEK], block, maxSubU);
        for (const tDay of uDays) {
          if (uPlaced) break;
          if (block.subjectCode === 'PJ' && !canPlacePJOnDay(block.grade, tDay, false)) continue;
          if (!isDayAllowedForSubject(block.grade, tDay, block.subjectCode)) continue;
          const tSlots = getGradeDaySlots(block.grade, tDay, academicYear).filter(
            (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
          );
          const preRecessCnt = tSlots.filter((s) => s.endMinutes <= 585).length;
          const tInfo = getGradeDayRegularInfo(block.grade, tDay, block.subjectCode);
          for (let sIdx = 0; sIdx + block.length <= tSlots.length; sIdx++) {
            const candidateSlots = tSlots.slice(sIdx, sIdx + block.length);
            if (candidateSlots.some((s) => grid[block.grade][tDay][s.slotId] !== null)) continue;
            if (block.subjectCode === 'PJ' && candidateSlots.some((s) => s.slotId !== 'W1' && s.slotId !== 'W2')) continue;
            const posList = candidateSlots.map((cs) => tInfo.regularSlots.findIndex((rs) => rs.slotId === cs.slotId));
            if (posList.length >= 2 && doesPositionGroupCrossRecess(posList, block.grade, preRecessCnt)) continue;
            if (candidateSlots.some((cs) => !checkY1W4ForCandidate(block.grade, cs.slotId, tDay, block.subjectCode, block.teacherCode))) continue;
            if (
              canAddSubjectToClassDay(tInfo.lessonsList, block.subjectCode, block.length, block.grade, {
                maxSubjectsOverride: maxSubU,
                existingPeriodPositions: tInfo.existingPositions,
                candidatePeriodPositions: posList,
              }) &&
              isSlotFreeForTeacher(block.teacherCode, tDay, candidateSlots, block.subjectCode, block.grade, {
                dailyCapOverride: 8,
                enforceBreaks: false,
                allowSingleDayOver7: true,
              })
            ) {
              bookSlots(block.grade, tDay, candidateSlots, {
                subjectId: block.id,
                subjectCode: block.subjectCode,
                subjectName: block.subjectName,
                teacherCode: block.teacherCode,
                ...(block.secondaryTeacherCode
                  ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                  : {}),
              });
              uPlaced = true;
              recoveredAny = true;
              break;
            }
          }
        }
      }

      // Pass B: Mandatory Intra-Class 1-Hop Swap Repair (P -> eSlot, unplaced -> P)
      if (!uPlaced && block.length === 1) {
        const emptyTargets: Array<{ tDay: DayOfWeek; eSlot: SlotTimeInfo }> = [];
        for (const tDay of DAYS_OF_WEEK) {
          const tSlots = getGradeDaySlots(block.grade, tDay, academicYear).filter(
            (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
          );
          for (const eSlot of tSlots) {
            if (grid[block.grade][tDay][eSlot.slotId] === null) {
              emptyTargets.push({ tDay, eSlot });
            }
          }
        }

        for (const maxSubU of [baseMaxU + 1, baseMaxU + 2, 12]) {
          if (uPlaced) break;
          for (const { tDay, eSlot } of emptyTargets) {
            if (uPlaced) break;
            for (const pDay of DAYS_OF_WEEK) {
              if (uPlaced) break;
              const pSlots = getGradeDaySlots(block.grade, pDay, academicYear).filter(
                (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
              );
              for (let pi = 0; pi < pSlots.length && !uPlaced; pi++) {
                const pSlot = pSlots[pi];
                const pCell = grid[block.grade][pDay][pSlot.slotId];
                if (!pCell || pCell.isLocked || pCell.subjectCode === 'PJ' || pCell.subjectCode === 'PM/PAI') continue;
                if (pCell.subjectCode.toUpperCase() === block.subjectCode.toUpperCase()) continue;
                if (!isDayAllowedForSubject(block.grade, tDay, pCell.subjectCode)) continue;
                if (!isDayAllowedForSubject(block.grade, pDay, block.subjectCode)) continue;
                if (block.subjectCode === 'PJ') {
                  if (pSlot.slotId !== 'W1' && pSlot.slotId !== 'W2') continue;
                  if (!canPlacePJOnDay(block.grade, pDay, false)) continue;
                }
                // Protect intact doubles during non-emergency pass
                const pAdj =
                  (pi > 0 && grid[block.grade][pDay][pSlots[pi - 1].slotId]?.subjectCode === pCell.subjectCode) ||
                  (pi + 1 < pSlots.length && grid[block.grade][pDay][pSlots[pi + 1].slotId]?.subjectCode === pCell.subjectCode);
                if (pAdj && pDay !== tDay && maxSubU < 12) continue;

                unbookSlots(block.grade, pDay, [pSlot]);

                const eInfo = getGradeDayRegularInfo(block.grade, tDay, pCell.subjectCode, new Set([eSlot.slotId]));
                const ePos = eInfo.regularSlots.findIndex((rs) => rs.slotId === eSlot.slotId);
                const canMoveExistingToE =
                  checkY1W4ForCandidate(block.grade, eSlot.slotId, tDay, pCell.subjectCode, pCell.teacherCode) &&
                  canAddSubjectToClassDay(eInfo.lessonsList, pCell.subjectCode, 1, block.grade, {
                    maxSubjectsOverride: maxSubU,
                    existingPeriodPositions: eInfo.existingPositions,
                    candidatePeriodPositions: [ePos],
                  }) &&
                  isSlotFreeForTeacher(pCell.teacherCode, tDay, [eSlot], pCell.subjectCode, block.grade, {
                    dailyCapOverride: 8,
                    enforceBreaks: false,
                    allowSingleDayOver7: true,
                  });

                if (canMoveExistingToE) {
                  bookSlots(block.grade, tDay, [eSlot], pCell);

                  const pInfo = getGradeDayRegularInfo(block.grade, pDay, block.subjectCode, new Set([pSlot.slotId]));
                  const pPos = pInfo.regularSlots.findIndex((rs) => rs.slotId === pSlot.slotId);
                  if (
                    checkY1W4ForCandidate(block.grade, pSlot.slotId, pDay, block.subjectCode, block.teacherCode) &&
                    canAddSubjectToClassDay(pInfo.lessonsList, block.subjectCode, 1, block.grade, {
                      maxSubjectsOverride: maxSubU,
                      existingPeriodPositions: pInfo.existingPositions,
                      candidatePeriodPositions: [pPos],
                    }) &&
                    isSlotFreeForTeacher(block.teacherCode, pDay, [pSlot], block.subjectCode, block.grade, {
                      dailyCapOverride: 8,
                      enforceBreaks: false,
                      allowSingleDayOver7: true,
                    })
                  ) {
                    bookSlots(block.grade, pDay, [pSlot], {
                      subjectId: block.id,
                      subjectCode: block.subjectCode,
                      subjectName: block.subjectName,
                      teacherCode: block.teacherCode,
                      ...(block.secondaryTeacherCode
                        ? { secondaryTeacherCode: block.secondaryTeacherCode, isCoTeaching: true }
                        : {}),
                    });
                    uPlaced = true;
                    recoveredAny = true;
                    break;
                  }

                  unbookSlots(block.grade, tDay, [eSlot]);
                }

                bookSlots(block.grade, pDay, [pSlot], pCell);
              }
            }
          }
        }
      }

      if (!uPlaced) {
        stillUnplacedLabels.push(`T.${block.grade} ${block.subjectCode} (${block.length} waktu)`);
      }
    }

    unplacedBlocks.length = 0;
    unplacedBlocks.push(...stillUnplacedLabels);

    if (recoveredAny) {
      runStep5Compaction();
    }
  }

  // Final Zero-Gap Safety Net for Tahun 1 W4: if all strict compaction passes left an isolated W4 middle gap,
  // fill it via: (1) tail [1], (2) interior afternoon [1] + left-shift, or (3) 2-step P->gap + tail/interior->P,
  // while preserving >= 4 distinct Y1 W4 teachers & zero 3-consecutive!
  syncTeacherTrackingFromGrid();
  const y1W4RemainingGaps = findGaps().filter((g) => g.grade === 1 && g.slot.slotId === 'W4');
  if (y1W4RemainingGaps.length > 0) {
    let fixedY1Gap = false;
    const pullInteriorSingleFromDay = (srcDay: DayOfWeek, dstDay: DayOfWeek, dstSlot: SlotTimeInfo, relaxY1: boolean): boolean => {
      const oSlots = getGradeDaySlots(1, srcDay, academicYear).filter(
        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
      );
      const oAftern = oSlots.filter((s) => s.startMinutes >= 615);
      const dstIdx = srcDay === dstDay ? oAftern.findIndex((s) => s.slotId === dstSlot.slotId) : -1;
      for (let k = oAftern.length - 1; k > dstIdx; k--) {
        const src = oAftern[k];
        const cell = grid[1][srcDay][src.slotId];
        if (!cell || cell.isLocked) continue;
        const tailAfter = oAftern.slice(k + 1);
        const occupiedTail = tailAfter.filter((s) => grid[1][srcDay][s.slotId] !== null);
        if (occupiedTail.length === 0) {
          if (canMove(cell, srcDay, src, dstDay, dstSlot, 1, relaxY1)) {
            executeMove(1, srcDay, src, dstDay, dstSlot);
            return true;
          }
          continue;
        }
        const contiguousAfter: SlotTimeInfo[] = [];
        for (let r = k + 1; r < oAftern.length; r++) {
          if (!grid[1][srcDay][oAftern[r].slotId]) break;
          contiguousAfter.push(oAftern[r]);
        }
        if (
          contiguousAfter.length !== occupiedTail.length ||
          contiguousAfter.some((s) => grid[1][srcDay][s.slotId]?.isLocked || grid[1][srcDay][s.slotId]?.subjectCode === 'PJ')
        ) {
          continue;
        }
        if (!canMove(cell, srcDay, src, dstDay, dstSlot, 1, relaxY1)) continue;
        const afterCells = contiguousAfter.map((s) => grid[1][srcDay][s.slotId]!);
        const destAfter = [src, ...contiguousAfter.slice(0, -1)];
        unbookSlots(1, srcDay, [src, ...contiguousAfter]);
        const shiftOk = afterCells.every((ac, idx) =>
          isSlotFreeForTeacher(ac.teacherCode, srcDay, [destAfter[idx]], ac.subjectCode, 1, {
            dailyCapOverride: 8,
            enforceBreaks: false,
            allowSingleDayOver7: true,
          })
        );
        let shift3C = false;
        if (shiftOk) {
          destAfter.forEach((ds, idx) => bookSlots(1, srcDay, [ds], afterCells[idx]));
          shift3C = Array.from(new Set(afterCells.map((ac) => ac.subjectCode))).some((sc) =>
            isDisallowedThreeConsecutive(sc, getGradeDayRegularInfo(1, srcDay, sc).existingPositions, [])
          );
          unbookSlots(1, srcDay, destAfter);
        }
        bookSlots(1, srcDay, [src], cell);
        contiguousAfter.forEach((s, idx) => bookSlots(1, srcDay, [s], afterCells[idx]));
        if (shiftOk && !shift3C) {
          executeMove(1, srcDay, src, dstDay, dstSlot);
          for (let idx = 0; idx < contiguousAfter.length; idx++) {
            executeMove(1, srcDay, contiguousAfter[idx], srcDay, destAfter[idx]);
          }
          return true;
        }
      }
      return false;
    };

    for (const gap of y1W4RemainingGaps) {
      let movedGap = false;
      // 1) Direct tail or afternoon interior [1] pull (with relaxY1W4Subject=true)
      for (const otherDay of DAYS_OF_WEEK) {
        if (pullInteriorSingleFromDay(otherDay, gap.day, gap.slot, true)) {
          movedGap = true;
          fixedY1Gap = true;
          break;
        }
      }
      // 2) 2-step chain: move an interior/other [1] P -> gap, then refill P via tail or afternoon interior [1] + left-shift!
      if (!movedGap) {
        for (const midDay of DAYS_OF_WEEK) {
          if (movedGap) break;
          const midSlots = getGradeDaySlots(1, midDay, academicYear).filter(
            (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
          );
          for (const midSlot of midSlots) {
            if (midDay === gap.day && midSlot.slotId === gap.slot.slotId) continue;
            if (isKP2027Year1 && midSlot.slotId === 'W4') continue;
            const midCell = grid[1][midDay][midSlot.slotId];
            if (!midCell || midCell.isLocked) continue;
            if (!canMove(midCell, midDay, midSlot, gap.day, gap.slot, 1, true)) continue;

            executeMove(1, midDay, midSlot, gap.day, gap.slot);
            let refilled = false;
            for (const thirdDay of DAYS_OF_WEEK) {
              if (pullInteriorSingleFromDay(thirdDay, midDay, midSlot, true)) {
                refilled = true;
                break;
              }
            }
            if (refilled) {
              movedGap = true;
              fixedY1Gap = true;
              break;
            }
            executeMove(1, gap.day, gap.slot, midDay, midSlot);
          }
        }
      }
    }
    if (fixedY1Gap) {
      runStep5Compaction();
    }
  }

  // Re-run daily workload rebalance after Step 5.5 repair & Y1 W4 fix so emergency placements are evenly balanced
  syncTeacherTrackingFromGrid();
  runStep6Rebalance();
  syncTeacherTrackingFromGrid();
  runStep5Compaction();

  // Finalize Year 1 auto-PKAR pairing
  autoPairPKARInGrid(grid, academicYear);

  // Strict post-generation hard-constraint repair pass (0 cross-recess, 0 >=5 consecutive, 0 clashes)
  repairGridViolationsInPlace(grid, academicYear, normalizedPemCode);
  autoPairPKARInGrid(grid, academicYear);

  const clashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
  const audit = auditScheduleWorkload(grid, Array.from(allTeacherCodesSet), academicYear, normalizedPemCode);

  return { grid, clashes, unplaced: unplacedBlocks, audit };
}

/**
 * Standalone hard-constraint auto-repair engine:
 * Eliminates (1) Cross-Recess split blocks, (2) >=5 consecutive teacher periods in a half-day,
 * and (3) Teacher clock clashes via constrained intra-grade / cross-day / opposite-session / 2-hop swaps.
 */
function repairGridViolationsInPlace(
  grid: ScheduleGrid,
  academicYear: string = '2027',
  guruPemulihanCode?: string
): number {
  const isKP2027Year1 = !academicYear || parseInt(academicYear, 10) >= 2027;
  const normalizedPemCode = guruPemulihanCode?.trim().toUpperCase() || undefined;
  let totalFixed = 0;

  const getRegSlots = (grade: number, day: DayOfWeek): SlotTimeInfo[] =>
    getGradeDaySlots(grade, day, academicYear).filter(
      (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
    );

  const collectTeacherIntervalsForDay = (
    day: DayOfWeek
  ): Map<string, Array<{ startMinutes: number; endMinutes: number; subjectCode: string; grade: number; slotId: string }>> => {
    const map = new Map<
      string,
      Array<{ startMinutes: number; endMinutes: number; subjectCode: string; grade: number; slotId: string }>
    >();
    for (let g = 1; g <= 6; g++) {
      const daySlots = getGradeDaySlots(g, day, academicYear).filter((s) => !s.isRecess);
      for (const s of daySlots) {
        const cell = grid[g]?.[day]?.[s.slotId];
        if (!cell || !cell.subjectCode || cell.subjectCode === 'PN') continue;
        const teachers = getAllCellTeacherCodes(cell, normalizedPemCode);
        for (const t of teachers) {
          const list = map.get(t) || [];
          list.push({
            startMinutes: s.startMinutes,
            endMinutes: s.endMinutes,
            subjectCode: cell.subjectCode,
            grade: g,
            slotId: s.slotId,
          });
          map.set(t, list);
        }
      }
    }
    return map;
  };

  const getTeacherDayRegularLoad = (teacherCode: string, day: DayOfWeek): number => {
    let total = 0;
    const target = teacherCode.trim().toUpperCase();
    for (let g = 1; g <= 6; g++) {
      const daySlots = getGradeDaySlots(g, day, academicYear).filter((s) => !s.isRecess);
      for (const s of daySlots) {
        const c = grid[g]?.[day]?.[s.slotId];
        if (!c || c.subjectCode === 'PN') continue;
        if (getAllCellTeacherCodes(c, normalizedPemCode).includes(target)) {
          total += c.periodLength ?? (s.slotId === 'PKAR' || s.slotId === 'MEMBACA' ? 0.5 : 1);
        }
      }
    }
    return total;
  };

  const canBookRunAt = (
    grade: number,
    day: DayOfWeek,
    destSlots: SlotTimeInfo[],
    cells: TimetableCell[],
    options?: { allowSingleSlotMismatch?: boolean; relaxDailySubjectSpread?: boolean }
  ): boolean => {
    if (destSlots.length !== cells.length || cells.length === 0) return false;
    if (destSlots.some((ds) => grid[grade]?.[day]?.[ds.slotId] !== null)) return false;

    const subCode = cells[0].subjectCode;
    const subUpper = subCode.trim().toUpperCase();

    if (subUpper === 'PJ') {
      if (destSlots.some((ds) => ds.slotId !== 'W1' && ds.slotId !== 'W2')) return false;
      const existingPjDays = DAYS_OF_WEEK.filter((d) =>
        Object.values(grid[grade]?.[d] || {}).some((c) => c && c.subjectCode.toUpperCase() === 'PJ')
      );
      if (existingPjDays.includes(day)) return false;
      if (grade >= 2 && isPJConsecutiveDayViolated(grade, existingPjDays, day)) return false;
    }

    if (subUpper === 'PK') {
      const gradeHasPj = DAYS_OF_WEEK.some((d) =>
        Object.values(grid[grade]?.[d] || {}).some((c) => c && c.subjectCode.toUpperCase() === 'PJ')
      );
      if (gradeHasPj) {
        const dayHasPj = Object.values(grid[grade]?.[day] || {}).some(
          (c) => c && c.subjectCode.toUpperCase() === 'PJ'
        );
        if (!dayHasPj) return false;
      }
    }

    if (isKP2027Year1 && grade === 1 && destSlots.some((s) => s.slotId === 'W4')) {
      const otherY1W4 = DAYS_OF_WEEK.filter((d) => d !== day)
        .map((d) => {
          const c = grid[1]?.[d]?.['W4'];
          return c ? { day: d, subjectCode: c.subjectCode, teacherId: c.teacherCode } : null;
        })
        .filter(Boolean) as Array<{ day: string; subjectCode: string; teacherId: string }>;
      if (!canAssignYear1Period4(1, 4, subCode, cells[0].teacherCode, otherY1W4, false)) {
        return false;
      }
    }

    const regSlots = getRegSlots(grade, day);
    const preRecessCnt = regSlots.filter((s) => s.endMinutes <= 585).length;
    const existingPositions: number[] = [];
    const lessonsList: Array<{ subjectCode: string }> = [];
    regSlots.forEach((rs, idx) => {
      const c = grid[grade]?.[day]?.[rs.slotId];
      if (!c) return;
      lessonsList.push({ subjectCode: c.subjectCode });
      if (c.subjectCode.trim().toUpperCase() === subUpper) {
        existingPositions.push(idx);
      }
    });
    const candPositions = destSlots.map((ds) => regSlots.findIndex((rs) => rs.slotId === ds.slotId));
    if (candPositions.some((p) => p < 0)) return false;

    const mergedPositions = [...existingPositions, ...candPositions].sort((a, b) => a - b);
    if (mergedPositions.length > getMaxDailyPeriodsForSubject(subCode)) return false;
    if (mergedPositions.length >= 2 && doesPositionGroupCrossRecess(mergedPositions, grade, preRecessCnt)) {
      return false;
    }
    if (isDisallowedThreeConsecutive(subCode, existingPositions, candPositions)) return false;
    if (!options?.allowSingleSlotMismatch) {
      if (mergedPositions.length === 2 && mergedPositions[1] - mergedPositions[0] !== 1) return false;
      if (mergedPositions.length === 3) {
        if (subUpper === 'BC' || subUpper === 'SN' || subUpper === 'EST' || subUpper === 'ESD') {
          if (mergedPositions[1] - mergedPositions[0] !== 1 || mergedPositions[2] - mergedPositions[1] !== 1) return false;
        } else if (mergedPositions[1] - mergedPositions[0] !== 1 && mergedPositions[2] - mergedPositions[1] !== 1) {
          return false;
        }
      }
    }
    void lessonsList;

    const dayIntervals = collectTeacherIntervalsForDay(day);
    const runTeachers = Array.from(new Set(cells.flatMap((c) => getAllCellTeacherCodes(c, normalizedPemCode))));
    for (const t of runTeachers) {
      const tIntervals = dayIntervals.get(t) || [];
      const currentLoad = getTeacherDayRegularLoad(t, day);
      const slotsForTeacher = destSlots.filter((_, idx) =>
        getAllCellTeacherCodes(cells[idx], normalizedPemCode).includes(t)
      );
      const addedPkar =
        isKP2027Year1 && grade === 1 && slotsForTeacher.some((s) => s.slotId === 'W4') ? 0.5 : 0;
      if (currentLoad + slotsForTeacher.length + addedPkar > MAX_TEACHER_DAILY_PERIODS + 1e-6) return false;

      for (const ds of slotsForTeacher) {
        for (const iv of tIntervals) {
          if (Math.max(iv.startMinutes, ds.startMinutes) < Math.min(iv.endMinutes, ds.endMinutes)) {
            if (
              !(
                (iv.subjectCode === 'TASMIK' || iv.subjectCode === 'TAS') &&
                (subUpper === 'TASMIK' || subUpper === 'TAS')
              )
            ) {
              return false;
            }
          }
          // When moving a teacher into Year 1 W4, their linked PKAR slot (570-585) must also be clash-free!
          if (
            isKP2027Year1 &&
            grade === 1 &&
            ds.slotId === 'W4' &&
            Math.max(iv.startMinutes, 570) < Math.min(iv.endMinutes, 585)
          ) {
            return false;
          }
        }
      }

      if (
        wouldTeacherExceedFourConsecutivePeriods(
          tIntervals.map((iv) => ({
            day,
            startMinutes: iv.startMinutes,
            endMinutes: iv.endMinutes,
            subjectCode: iv.subjectCode,
          })),
          slotsForTeacher.map((ds) => ({ startMinutes: ds.startMinutes, endMinutes: ds.endMinutes })),
          subCode
        )
      ) {
        return false;
      }
    }

    return true;
  };

  // Helper to clear or restore PKAR in Year 1 when mutating W4 during Pass 1/2/3 tests
  const clearRunCells = (grade: number, day: DayOfWeek, slots: SlotTimeInfo[]): TimetableCell | null => {
    let savedPkar: TimetableCell | null = null;
    if (isKP2027Year1 && grade === 1 && slots.some((s) => s.slotId === 'W4')) {
      savedPkar = grid[1]?.[day]?.['PKAR'] || null;
      if (grid[1]?.[day]) grid[1][day]['PKAR'] = null;
    }
    slots.forEach((s) => {
      grid[grade][day][s.slotId] = null;
    });
    return savedPkar;
  };

  const restoreRunCells = (
    grade: number,
    day: DayOfWeek,
    slots: SlotTimeInfo[],
    cells: TimetableCell[],
    savedPkar: TimetableCell | null
  ) => {
    slots.forEach((s, idx) => {
      grid[grade][day][s.slotId] = cells[idx];
    });
    if (isKP2027Year1 && grade === 1 && slots.some((s) => s.slotId === 'W4')) {
      grid[1][day]['PKAR'] = savedPkar;
    }
  };

  const getSessionRuns = (grade: number, day: DayOfWeek, isMorning: boolean) => {
    const sess = getRegSlots(grade, day).filter((s) => (isMorning ? s.endMinutes <= 585 : s.startMinutes >= 615));
    const runs: Array<{ slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string }> = [];
    let i = 0;
    while (i < sess.length) {
      const c = grid[grade]?.[day]?.[sess[i].slotId];
      if (!c) {
        i++;
        continue;
      }
      const rS: SlotTimeInfo[] = [sess[i]];
      const rC: TimetableCell[] = [c];
      while (i + 1 < sess.length) {
        const nc = grid[grade]?.[day]?.[sess[i + 1].slotId];
        if (!nc || nc.subjectCode !== c.subjectCode || nc.isLocked !== c.isLocked) break;
        rS.push(sess[i + 1]);
        rC.push(nc);
        i++;
      }
      runs.push({ slots: rS, cells: rC, subjectCode: c.subjectCode });
      i++;
    }
    return runs;
  };

  // PASS 1: Fix any Cross-Recess Split Multi-Period Subject on any (grade, day)
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let grade = 1; grade <= 6; grade++) {
      for (const day of DAYS_OF_WEEK) {
        const mRuns = getSessionRuns(grade, day, true);
        const aRuns = getSessionRuns(grade, day, false);
        const crossSubs = Array.from(
          new Set(
            mRuns
              .map((r) => r.subjectCode)
              .filter((sc) => aRuns.some((ar) => ar.subjectCode === sc))
          )
        );
        for (const subCode of crossSubs) {
          const mTarget = mRuns.find((r) => r.subjectCode === subCode);
          const aTarget = aRuns.find((r) => r.subjectCode === subCode);
          if (!mTarget || !aTarget) continue;
          if (mTarget.cells.some((c) => c.isLocked) || aTarget.cells.some((c) => c.isLocked)) continue;
          if (subCode === 'PJ' || subCode === 'PN') continue;

          // Try moving mTarget to afternoon (swapping with an equal-length afternoon run) OR aTarget to morning
          const tryCandidates: Array<{
            srcRun: typeof mTarget;
            dstRuns: Array<typeof aTarget>;
          }> = [
            { srcRun: aTarget, dstRuns: mRuns.filter((r) => r.subjectCode !== subCode && r.slots.length === aTarget.slots.length && !r.cells.some((c) => c.isLocked) && r.subjectCode !== 'PJ') },
            { srcRun: mTarget, dstRuns: aRuns.filter((r) => r.subjectCode !== subCode && r.slots.length === mTarget.slots.length && !r.cells.some((c) => c.isLocked) && r.subjectCode !== 'PJ') },
          ];
          let fixedThis = false;
          for (const { srcRun, dstRuns } of tryCandidates) {
            if (fixedThis) break;
            for (const dstRun of dstRuns) {
              const pkar1 = clearRunCells(grade, day, srcRun.slots);
              const pkar2 = clearRunCells(grade, day, dstRun.slots);

              const ok1 = canBookRunAt(grade, day, dstRun.slots, srcRun.cells);
              if (ok1) {
                dstRun.slots.forEach((s, idx) => { grid[grade][day][s.slotId] = srcRun.cells[idx]; });
                const ok2 = canBookRunAt(grade, day, srcRun.slots, dstRun.cells);
                if (ok2) {
                  srcRun.slots.forEach((s, idx) => { grid[grade][day][s.slotId] = dstRun.cells[idx]; });
                  if (grade === 1) autoPairPKARInGrid(grid, academicYear);
                  totalFixed++;
                  changed = true;
                  fixedThis = true;
                  break;
                }
                dstRun.slots.forEach((s) => { grid[grade][day][s.slotId] = null; });
              }
              restoreRunCells(grade, day, srcRun.slots, srcRun.cells, pkar1);
              restoreRunCells(grade, day, dstRun.slots, dstRun.cells, pkar2);
            }
          }
        }
      }
    }
    if (!changed) break;
  }

  // PASS 2: Fix any Teacher >= 5 Consecutive Teaching Periods in a half-day (Sebelum Rehat / Selepas Rehat)
  for (let iter = 0; iter < 500; iter++) {
    let repairedOne = false;

    for (const day of DAYS_OF_WEEK) {
      if (repairedOne) break;
      const dayIntervals = collectTeacherIntervalsForDay(day);

      for (const [teacher, ivs] of dayIntervals.entries()) {
        if (repairedOne) break;
        const mornIvs = ivs.filter((iv) => iv.endMinutes <= 585).map((iv) => ({ ...iv, day }));
        const afterIvs = ivs.filter((iv) => iv.startMinutes >= 615).map((iv) => ({ ...iv, day }));

        for (const [isMorning, halfIvs] of [
          [true, mornIvs] as const,
          [false, afterIvs] as const,
        ]) {
          if (repairedOne) break;
          if (getMaxConsecutiveTeachingStreakInHalfDay(halfIvs) < 5) continue;

          // Collect all unlocked runs taught by `teacher` in this (day, isMorning) half-day across grades 1..6
          const offenderRuns: Array<{
            grade: number;
            slots: SlotTimeInfo[];
            cells: TimetableCell[];
          }> = [];
          for (let g = 1; g <= 6; g++) {
            for (const run of getSessionRuns(g, day, isMorning)) {
              if (
                run.cells.some((c) => c.isLocked) ||
                run.subjectCode === 'PJ' ||
                run.subjectCode === 'PM/PAI' ||
                run.subjectCode === 'PN'
              ) {
                continue;
              }
              if (getAllCellTeacherCodes(run.cells[0], normalizedPemCode).includes(teacher)) {
                offenderRuns.push({ grade: g, slots: run.slots, cells: run.cells });
              }
            }
          }

          // Strategy 2A: Swap an offender run with an equal-length unlocked run in the OPPOSITE half-day of the SAME day & grade
          for (const offRun of offenderRuns) {
            if (repairedOne) break;
            const oppRuns = getSessionRuns(offRun.grade, day, !isMorning).filter(
              (r) =>
                r.slots.length === offRun.slots.length &&
                !r.cells.some((c) => c.isLocked) &&
                r.subjectCode !== 'PJ' &&
                r.subjectCode !== 'PM/PAI' &&
                r.subjectCode !== offRun.cells[0].subjectCode &&
                !getAllCellTeacherCodes(r.cells[0], normalizedPemCode).includes(teacher)
            );

            for (const oppRun of oppRuns) {
              const pkarOff = clearRunCells(offRun.grade, day, offRun.slots);
              const pkarOpp = clearRunCells(offRun.grade, day, oppRun.slots);

              const ok1 = canBookRunAt(offRun.grade, day, oppRun.slots, offRun.cells);
              if (ok1) {
                oppRun.slots.forEach((s, idx) => { grid[offRun.grade][day][s.slotId] = offRun.cells[idx]; });
                const ok2 = canBookRunAt(offRun.grade, day, offRun.slots, oppRun.cells);
                if (ok2) {
                  offRun.slots.forEach((s, idx) => { grid[offRun.grade][day][s.slotId] = oppRun.cells[idx]; });
                  if (offRun.grade === 1) autoPairPKARInGrid(grid, academicYear);
                  totalFixed++;
                  repairedOne = true;
                  break;
                }
                oppRun.slots.forEach((s) => { grid[offRun.grade][day][s.slotId] = null; });
              }
              restoreRunCells(offRun.grade, day, offRun.slots, offRun.cells, pkarOff);
              restoreRunCells(offRun.grade, day, oppRun.slots, oppRun.cells, pkarOpp);
            }
          }

          // Strategy 2B: Swap an offender run with an equal-length unlocked run on ANOTHER day in the SAME grade
          for (const offRun of offenderRuns) {
            if (repairedOne) break;
            for (const otherDay of DAYS_OF_WEEK) {
              if (otherDay === day || repairedOne) continue;
              const candRuns = [
                ...getSessionRuns(offRun.grade, otherDay, true),
                ...getSessionRuns(offRun.grade, otherDay, false),
              ].filter(
                (r) =>
                  r.slots.length === offRun.slots.length &&
                  !r.cells.some((c) => c.isLocked) &&
                  r.subjectCode !== 'PJ' &&
                  r.subjectCode !== 'PM/PAI' &&
                  r.subjectCode !== offRun.cells[0].subjectCode &&
                  !getAllCellTeacherCodes(r.cells[0], normalizedPemCode).includes(teacher)
              );

              for (const cand of candRuns) {
                const pkarOff = clearRunCells(offRun.grade, day, offRun.slots);
                const pkarCand = clearRunCells(offRun.grade, otherDay, cand.slots);

                const ok1 = canBookRunAt(offRun.grade, otherDay, cand.slots, offRun.cells);
                const ok2 = ok1 && canBookRunAt(offRun.grade, day, offRun.slots, cand.cells);
                if (ok1 && ok2) {
                  cand.slots.forEach((s, idx) => { grid[offRun.grade][otherDay][s.slotId] = offRun.cells[idx]; });
                  offRun.slots.forEach((s, idx) => { grid[offRun.grade][day][s.slotId] = cand.cells[idx]; });
                  if (offRun.grade === 1) autoPairPKARInGrid(grid, academicYear);
                  totalFixed++;
                  repairedOne = true;
                  break;
                }
                restoreRunCells(offRun.grade, day, offRun.slots, offRun.cells, pkarOff);
                restoreRunCells(offRun.grade, otherDay, cand.slots, cand.cells, pkarCand);
              }
            }
          }
        }
      }
    }

    if (!repairedOne) break;
  }

  // PASS 3: Iterative Zero-Clash Solver — resolves EVERY teacher clock clash using empty moves,
  // 1-hop swaps (including PJ W1/W2 and PM/PAI intact-block swaps), same-day session slides,
  // 2-hop swaps, and (as emergency fallback) splittable endpoint relocation.
  const canSwapSubjectsAcrossDays = (
    grade: number,
    d1: DayOfWeek,
    run1: { slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string },
    d2: DayOfWeek,
    run2: { slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string }
  ): boolean => {
    const s1Up = run1.subjectCode.trim().toUpperCase();
    const s2Up = run2.subjectCode.trim().toUpperCase();
    if (s1Up === s2Up || s1Up === 'PN' || s2Up === 'PN') return false;
    if (d1 !== d2) {
      // Protect PM/PAI intact block count per day: only move PM/PAI to a day with 0 existing PM/PAI
      if (s1Up === 'PM/PAI') {
        const d2HasPm = getRegSlots(grade, d2).some((s) => grid[grade]?.[d2]?.[s.slotId]?.subjectCode === 'PM/PAI');
        if (d2HasPm) return false;
      }
      if (s2Up === 'PM/PAI') {
        const d1HasPm = getRegSlots(grade, d1).some((s) => grid[grade]?.[d1]?.[s.slotId]?.subjectCode === 'PM/PAI');
        if (d1HasPm) return false;
      }
      // Protect PK staying on a PJ day when PJ moves
      if (s1Up === 'PJ') {
        if (run2.slots.some((s) => s.slotId !== 'W1' && s.slotId !== 'W2')) return false;
        const d1HasPk = getRegSlots(grade, d1).some((s) => grid[grade]?.[d1]?.[s.slotId]?.subjectCode === 'PK');
        if (d1HasPk) return false;
      }
      if (s2Up === 'PJ') {
        if (run1.slots.some((s) => s.slotId !== 'W1' && s.slotId !== 'W2')) return false;
        const d2HasPk = getRegSlots(grade, d2).some((s) => grid[grade]?.[d2]?.[s.slotId]?.subjectCode === 'PK');
        if (d2HasPk) return false;
      }
    }
    return true;
  };

  for (let clashIter = 0; clashIter < 500; clashIter++) {
    const clashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
    if (clashes.length === 0) break;

    let fixedAnyThisRound = false;

    for (const clash of clashes) {
      if (fixedAnyThisRound) break;
      const day = clash.day as DayOfWeek;
      const endpoints: Array<{ grade: number; slotId: string }> = [];
      if (clash.gradeB && clash.slotB) endpoints.push({ grade: clash.gradeB, slotId: clash.slotB });
      if (clash.gradeA && clash.slotA) endpoints.push({ grade: clash.gradeA, slotId: clash.slotA });

      for (const ep of endpoints) {
        if (fixedAnyThisRound) break;
        const targetGrade = ep.grade;
        const effectiveSlotId = targetGrade === 1 && ep.slotId === 'PKAR' ? 'W4' : ep.slotId;
        if (effectiveSlotId === 'PKAR' || effectiveSlotId === 'MEMBACA' || effectiveSlotId === 'TASMIK') {
          continue;
        }

        const mRuns = getSessionRuns(targetGrade, day, true);
        const aRuns = getSessionRuns(targetGrade, day, false);
        const srcRun = [...mRuns, ...aRuns].find((r) => r.slots.some((s) => s.slotId === effectiveSlotId));
        if (!srcRun || srcRun.cells.some((c) => c.isLocked) || srcRun.subjectCode === 'PN') {
          continue;
        }

        const srcIsMorning = srcRun.slots[0].endMinutes <= 585;

        // Strategy 3A: Move `srcRun` to contiguous empty slot(s) in `targetGrade` (same day or other days)
        for (const d2 of [day, ...DAYS_OF_WEEK.filter((d) => d !== day)]) {
          if (fixedAnyThisRound) break;
          const reg2 = getRegSlots(targetGrade, d2);
          for (const halfSlots of [
            reg2.filter((s) => s.endMinutes <= 585),
            reg2.filter((s) => s.startMinutes >= 615),
          ]) {
            if (fixedAnyThisRound) break;
            for (let si = 0; si + srcRun.slots.length <= halfSlots.length; si++) {
              const candSlots = halfSlots.slice(si, si + srcRun.slots.length);
              if (candSlots.some((s) => grid[targetGrade]?.[d2]?.[s.slotId] !== null)) continue;
              // Prefer trailing/adjacent-to-occupied empty slots so we don't leave mid-day blanks
              const hasOccupiedAfter = halfSlots
                .slice(si + srcRun.slots.length)
                .some((s) => grid[targetGrade]?.[d2]?.[s.slotId] !== null);
              if (hasOccupiedAfter) continue;

              const savedPkar = clearRunCells(targetGrade, day, srcRun.slots);
              if (canBookRunAt(targetGrade, d2, candSlots, srcRun.cells)) {
                candSlots.forEach((s, idx) => { grid[targetGrade][d2][s.slotId] = srcRun.cells[idx]; });
                if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
                const afterClashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
                if (afterClashes.length < clashes.length) {
                  totalFixed++;
                  fixedAnyThisRound = true;
                  break;
                }
                candSlots.forEach((s) => { grid[targetGrade][d2][s.slotId] = null; });
              }
              restoreRunCells(targetGrade, day, srcRun.slots, srcRun.cells, savedPkar);
              if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
            }
          }
        }
        if (fixedAnyThisRound) break;

        // Strategy 3B: Equal-length 1-hop swap within `targetGrade` (same day first, then cross-day)
        const allDestCandidates: Array<{ d2: DayOfWeek; dstRun: { slots: SlotTimeInfo[]; cells: TimetableCell[]; subjectCode: string } }> = [];
        for (const d2 of [day, ...DAYS_OF_WEEK.filter((d) => d !== day)]) {
          const runs2 = [...getSessionRuns(targetGrade, d2, true), ...getSessionRuns(targetGrade, d2, false)].filter(
            (r) =>
              r !== srcRun &&
              r.slots.length === srcRun.slots.length &&
              !r.cells.some((c) => c.isLocked) &&
              canSwapSubjectsAcrossDays(targetGrade, day, srcRun, d2, r)
          );
          runs2.forEach((dstRun) => allDestCandidates.push({ d2, dstRun }));
        }

        for (const { d2, dstRun } of allDestCandidates) {
          const pkar1 = clearRunCells(targetGrade, day, srcRun.slots);
          const pkar2 = clearRunCells(targetGrade, d2, dstRun.slots);
          const ok1 = canBookRunAt(targetGrade, d2, dstRun.slots, srcRun.cells);
          if (ok1) {
            dstRun.slots.forEach((s, idx) => { grid[targetGrade][d2][s.slotId] = srcRun.cells[idx]; });
            const ok2 = canBookRunAt(targetGrade, day, srcRun.slots, dstRun.cells);
            if (ok2) {
              srcRun.slots.forEach((s, idx) => { grid[targetGrade][day][s.slotId] = dstRun.cells[idx]; });
              if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
              const afterClashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
              if (afterClashes.length < clashes.length) {
                totalFixed++;
                fixedAnyThisRound = true;
                break;
              }
              srcRun.slots.forEach((s) => { grid[targetGrade][day][s.slotId] = null; });
            }
            dstRun.slots.forEach((s) => { grid[targetGrade][d2][s.slotId] = null; });
          }
          restoreRunCells(targetGrade, day, srcRun.slots, srcRun.cells, pkar1);
          restoreRunCells(targetGrade, d2, dstRun.slots, dstRun.cells, pkar2);
          if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
        }
        if (fixedAnyThisRound) break;

        // Strategy 3C: Same-day session slide / reorder in `targetGrade` on `day`
        const sameSess = getRegSlots(targetGrade, day).filter((s) =>
          srcIsMorning ? s.endMinutes <= 585 : s.startMinutes >= 615
        );
        const sessRuns = (srcIsMorning ? mRuns : aRuns).filter(
          (r) =>
            !r.cells.some((c) => c.isLocked) &&
            r.subjectCode !== 'PJ' &&
            r.subjectCode !== 'PN' &&
            !(isKP2027Year1 && targetGrade === 1 && r.slots.some((s) => s.slotId === 'W4'))
        );
        if (sessRuns.length >= 2 && sessRuns.length <= 5) {
          const allSessRunSlots = sessRuns.flatMap((r) => r.slots);
          const allSessRunCells = sessRuns.flatMap((r) => r.cells);
          const unlockedSlotIds = new Set(allSessRunSlots.map((s) => s.slotId));
          const writableSessSlots = sameSess.filter((s) => unlockedSlotIds.has(s.slotId) || grid[targetGrade]?.[day]?.[s.slotId] === null);
          const totalLen = allSessRunCells.length;
          // Only permute contiguous unlocked window cleanly
          const contiguousTarget = writableSessSlots.slice(0, totalLen);
          if (contiguousTarget.length === totalLen) {
            allSessRunSlots.forEach((s) => { grid[targetGrade][day][s.slotId] = null; });
            const trySessPerm = (usedMask: number, offset: number, prevSub?: string): boolean => {
              if (usedMask === (1 << sessRuns.length) - 1) {
                const afterClashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
                return afterClashes.length < clashes.length;
              }
              for (let ri = 0; ri < sessRuns.length; ri++) {
                if (usedMask & (1 << ri)) continue;
                const run = sessRuns[ri];
                if (prevSub && prevSub === run.subjectCode) continue;
                const ds = contiguousTarget.slice(offset, offset + run.cells.length);
                if (canBookRunAt(targetGrade, day, ds, run.cells)) {
                  ds.forEach((dslot, idx) => { grid[targetGrade][day][dslot.slotId] = run.cells[idx]; });
                  if (trySessPerm(usedMask | (1 << ri), offset + run.cells.length, run.subjectCode)) {
                    return true;
                  }
                  ds.forEach((dslot) => { grid[targetGrade][day][dslot.slotId] = null; });
                }
              }
              return false;
            };
            if (trySessPerm(0, 0)) {
              if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
              totalFixed++;
              fixedAnyThisRound = true;
              break;
            }
            allSessRunSlots.forEach((s, idx) => { grid[targetGrade][day][s.slotId] = allSessRunCells[idx]; });
          }
        }
        if (fixedAnyThisRound) break;

        // Strategy 3D: 2-Hop intra-grade rotation (srcRun -> dstRun -> thirdRun -> srcRun)
        for (const { d2, dstRun } of allDestCandidates.slice(0, 18)) {
          if (fixedAnyThisRound) break;
          for (const d3 of DAYS_OF_WEEK) {
            if (fixedAnyThisRound) break;
            const thirdRuns = [...getSessionRuns(targetGrade, d3, true), ...getSessionRuns(targetGrade, d3, false)].filter(
              (r) =>
                r !== srcRun &&
                r !== dstRun &&
                r.slots.length === srcRun.slots.length &&
                !r.cells.some((c) => c.isLocked) &&
                canSwapSubjectsAcrossDays(targetGrade, d2, dstRun, d3, r) &&
                canSwapSubjectsAcrossDays(targetGrade, d3, r, day, srcRun)
            );
            for (const thirdRun of thirdRuns) {
              const p1 = clearRunCells(targetGrade, day, srcRun.slots);
              const p2 = clearRunCells(targetGrade, d2, dstRun.slots);
              const p3 = clearRunCells(targetGrade, d3, thirdRun.slots);
              const ok1 = canBookRunAt(targetGrade, d2, dstRun.slots, srcRun.cells);
              if (ok1) {
                dstRun.slots.forEach((s, idx) => { grid[targetGrade][d2][s.slotId] = srcRun.cells[idx]; });
                const ok2 = canBookRunAt(targetGrade, d3, thirdRun.slots, dstRun.cells);
                if (ok2) {
                  thirdRun.slots.forEach((s, idx) => { grid[targetGrade][d3][s.slotId] = dstRun.cells[idx]; });
                  const ok3 = canBookRunAt(targetGrade, day, srcRun.slots, thirdRun.cells);
                  if (ok3) {
                    srcRun.slots.forEach((s, idx) => { grid[targetGrade][day][s.slotId] = thirdRun.cells[idx]; });
                    if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
                    const afterClashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
                    if (afterClashes.length < clashes.length) {
                      totalFixed++;
                      fixedAnyThisRound = true;
                      break;
                    }
                    srcRun.slots.forEach((s) => { grid[targetGrade][day][s.slotId] = null; });
                  }
                  thirdRun.slots.forEach((s) => { grid[targetGrade][d3][s.slotId] = null; });
                }
                dstRun.slots.forEach((s) => { grid[targetGrade][d2][s.slotId] = null; });
              }
              restoreRunCells(targetGrade, day, srcRun.slots, srcRun.cells, p1);
              restoreRunCells(targetGrade, d2, dstRun.slots, dstRun.cells, p2);
              restoreRunCells(targetGrade, d3, thirdRun.slots, thirdRun.cells, p3);
              if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
            }
          }
        }
        if (fixedAnyThisRound) break;

        // Strategy 3E: Emergency splittable endpoint relocation (if `srcRun` has >= 2 slots and is NOT a protected core block)
        const srcSubUp = srcRun.subjectCode.trim().toUpperCase();
        const isProtectedMulti =
          (srcRun.slots.length === 3 && ['BC', 'SN', 'EST', 'ESD', 'AM'].includes(srcSubUp)) ||
          (srcRun.slots.length === 2 && ['SN', 'PM/PAI', 'PSV', 'RBT', 'SEJ', 'AM'].includes(srcSubUp));
        const collidingSlotIdx = srcRun.slots.findIndex((s) => s.slotId === effectiveSlotId);
        if (
          !isProtectedMulti &&
          srcRun.slots.length >= 2 &&
          (collidingSlotIdx === 0 || collidingSlotIdx === srcRun.slots.length - 1)
        ) {
          const singleSlot = srcRun.slots[collidingSlotIdx];
          const singleCell = srcRun.cells[collidingSlotIdx];
          for (const d2 of [day, ...DAYS_OF_WEEK.filter((d) => d !== day)]) {
            if (fixedAnyThisRound) break;
            const singleCands = [...getSessionRuns(targetGrade, d2, true), ...getSessionRuns(targetGrade, d2, false)].filter(
              (r) =>
                r.slots.length === 1 &&
                !r.cells[0].isLocked &&
                r.subjectCode !== 'PJ' &&
                r.subjectCode !== 'PM/PAI' &&
                r.subjectCode !== srcRun.subjectCode
            );
            for (const dstSingle of singleCands) {
              const p1 = clearRunCells(targetGrade, day, [singleSlot]);
              const p2 = clearRunCells(targetGrade, d2, dstSingle.slots);
              if (canBookRunAt(targetGrade, d2, dstSingle.slots, [singleCell])) {
                grid[targetGrade][d2][dstSingle.slots[0].slotId] = singleCell;
                if (canBookRunAt(targetGrade, day, [singleSlot], dstSingle.cells)) {
                  grid[targetGrade][day][singleSlot.slotId] = dstSingle.cells[0];
                  if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
                  const afterClashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
                  if (afterClashes.length < clashes.length) {
                    totalFixed++;
                    fixedAnyThisRound = true;
                    break;
                  }
                  grid[targetGrade][day][singleSlot.slotId] = null;
                }
                grid[targetGrade][d2][dstSingle.slots[0].slotId] = null;
              }
              restoreRunCells(targetGrade, day, [singleSlot], [singleCell], p1);
              restoreRunCells(targetGrade, d2, dstSingle.slots, dstSingle.cells, p2);
              if (targetGrade === 1) autoPairPKARInGrid(grid, academicYear);
            }
          }
        }
      }
    }

    if (!fixedAnyThisRound) break;
  }

  return totalFixed;
}

export interface TimetableValidationReport {
  isValid: boolean;
  clashCount: number;
  clashes: TimetableClash[];
  consecutive5PlusCount: number;
  consecutive5PlusViolations: string[];
  maxConsecutivePreRecess: number;
  maxConsecutivePostRecess: number;
  crossRecessCount: number;
  emptyRegularSlots: Array<{ grade: number; day: DayOfWeek; slotId: string; label: string }>;
  emptyRegularSlotKeys: Set<string>;
  summaryText: string;
}

export function validateTimetable(
  grid: ScheduleGrid,
  academicYear: string = '2027',
  guruPemulihanCode?: string
): TimetableValidationReport {
  const normalizedPemCode = guruPemulihanCode?.trim().toUpperCase() || undefined;
  const clashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
  const teacherCodes = new Set<string>();
  const emptyRegularSlots: Array<{ grade: number; day: DayOfWeek; slotId: string; label: string }> = [];
  const emptyRegularSlotKeys = new Set<string>();

  let maxConsecutivePreRecess = 0;
  let maxConsecutivePostRecess = 0;
  const consecutive5PlusViolations: string[] = [];

  for (let g = 1; g <= 6; g++) {
    for (const d of DAYS_OF_WEEK) {
      const daySlots = getGradeDaySlots(g, d, academicYear);
      for (const s of daySlots) {
        if (s.isRecess) continue;
        const c = grid[g]?.[d]?.[s.slotId];
        if (c && c.teacherCode) {
          getAllCellTeacherCodes(c, normalizedPemCode).forEach((t) => teacherCodes.add(t));
        } else if (
          !c &&
          s.slotId !== 'PKAR' &&
          s.slotId !== 'MEMBACA' &&
          s.slotId !== 'TASMIK'
        ) {
          emptyRegularSlots.push({
            grade: g,
            day: d,
            slotId: s.slotId,
            label: `Tahun ${g} · ${d} · ${s.slotId} (${s.startTime}-${s.endTime})`,
          });
          emptyRegularSlotKeys.add(`${g}_${d}_${s.slotId}`);
        }
      }
    }
  }

  // Evaluate exact half-day max consecutive periods per teacher (Sebelum Rehat <= 585, Selepas Rehat >= 615)
  for (const day of DAYS_OF_WEEK) {
    const teacherMap = new Map<
      string,
      Array<{ day: DayOfWeek; startMinutes: number; endMinutes: number; subjectCode: string }>
    >();
    for (let g = 1; g <= 6; g++) {
      const daySlots = getGradeDaySlots(g, day, academicYear).filter((s) => !s.isRecess);
      for (const s of daySlots) {
        const c = grid[g]?.[day]?.[s.slotId];
        if (!c || !c.subjectCode || c.subjectCode.toUpperCase() === 'PN') continue;
        getAllCellTeacherCodes(c, normalizedPemCode).forEach((t) => {
          const list = teacherMap.get(t) || [];
          list.push({
            day,
            startMinutes: s.startMinutes,
            endMinutes: s.endMinutes,
            subjectCode: c.subjectCode,
          });
          teacherMap.set(t, list);
        });
      }
    }
    for (const [teacher, ivs] of teacherMap.entries()) {
      const preStreak = getMaxConsecutiveTeachingStreakInHalfDay(
        ivs.filter((iv) => iv.endMinutes <= 585)
      );
      const postStreak = getMaxConsecutiveTeachingStreakInHalfDay(
        ivs.filter((iv) => iv.startMinutes >= 615)
      );
      if (preStreak > maxConsecutivePreRecess) maxConsecutivePreRecess = preStreak;
      if (postStreak > maxConsecutivePostRecess) maxConsecutivePostRecess = postStreak;
      if (preStreak >= 5) {
        consecutive5PlusViolations.push(
          `Guru ${teacher} (${day} Sebelum Rehat): ${preStreak} waktu berturut-turut`
        );
      }
      if (postStreak >= 5) {
        consecutive5PlusViolations.push(
          `Guru ${teacher} (${day} Selepas Rehat): ${postStreak} waktu berturut-turut`
        );
      }
    }
  }

  const audit = auditScheduleWorkload(
    grid,
    Array.from(teacherCodes),
    academicYear,
    normalizedPemCode
  );

  const clashCount = clashes.length;
  const consecutive5PlusCount = Math.max(
    audit.consecutive5PlusViolations,
    consecutive5PlusViolations.length
  );
  const crossRecessCount = audit.crossRecessViolations;
  const isValid = clashCount === 0 && consecutive5PlusCount === 0 && crossRecessCount === 0;

  const summaryText = isValid
    ? '✅ 0 Pertindihan Guru | ✅ Maksimum 4 Waktu Berturut-turut (Sebelum/Selepas Rehat)'
    : `⚠️ ${clashCount} Pertindihan Guru | ${consecutive5PlusCount} Sesi ≥5 Waktu Berturut | ${crossRecessCount} Rentas Rehat`;

  return {
    isValid,
    clashCount,
    clashes,
    consecutive5PlusCount,
    consecutive5PlusViolations,
    maxConsecutivePreRecess,
    maxConsecutivePostRecess,
    crossRecessCount,
    emptyRegularSlots,
    emptyRegularSlotKeys,
    summaryText,
  };
}

export function repairScheduleViolations(
  inputGrid: ScheduleGrid,
  academicYear: string = '2027',
  guruPemulihanCode?: string
): {
  grid: ScheduleGrid;
  fixedCount: number;
  remainingViolations: string[];
  validation: TimetableValidationReport;
} {
  const clonedGrid: ScheduleGrid = JSON.parse(JSON.stringify(inputGrid));
  const normalizedPemCode = guruPemulihanCode?.trim().toUpperCase() || undefined;
  const fixedCount = repairGridViolationsInPlace(clonedGrid, academicYear, normalizedPemCode);
  autoPairPKARInGrid(clonedGrid, academicYear);

  const teacherCodes = new Set<string>();
  for (let g = 1; g <= 6; g++) {
    for (const d of DAYS_OF_WEEK) {
      const daySlots = getGradeDaySlots(g, d, academicYear);
      for (const s of daySlots) {
        const c = clonedGrid[g]?.[d]?.[s.slotId];
        if (c && c.teacherCode) {
          getAllCellTeacherCodes(c, normalizedPemCode).forEach((t) => teacherCodes.add(t));
        }
      }
    }
  }

  const audit = auditScheduleWorkload(clonedGrid, Array.from(teacherCodes), academicYear, normalizedPemCode);
  const validation = validateTimetable(clonedGrid, academicYear, normalizedPemCode);
  const clashes = validation.clashes;
  const remainingViolations = [
    ...clashes.map(
      (cl) => `Pertembungan Guru ${cl.teacherCode} (${cl.day} T${cl.gradeA} ${cl.slotA} & T${cl.gradeB} ${cl.slotB})`
    ),
    ...audit.violations,
  ];
  return { grid: clonedGrid, fixedCount, remainingViolations, validation };
}

/**
 * Computes candidate score (HIGHER = BETTER)
 */
function scoreCandidateAttempt(
  res: { grid: ScheduleGrid; clashes: TimetableClash[]; unplaced: string[]; audit: ScheduleAuditReport },
  prevSig: string
): number {
  const { clashes, unplaced, audit } = res;
  let score = 0;

  // Non-negotiable #1 hard gate: ZERO teacher clock clashes
  if (clashes.length === 0) score += 50_000_000;
  else score -= clashes.length * 25_000_000;

  if (audit.crossRecessViolations === 0) score += 5_000_000;
  else score -= audit.crossRecessViolations * 3_000_000;

  if (audit.consecutive5PlusViolations === 0) score += 5_000_000;
  else score -= audit.consecutive5PlusViolations * 3_000_000;

  if (unplaced.length === 0) score += 8_000_000;
  else score -= unplaced.length * 3_000_000;

  if (audit.teachersOver8 === 0) score += 5_000_000;
  else score -= audit.teachersOver8 * 500_000;

  if (audit.teachersExceedingOver7Limit === 0) score += 3_000_000;
  else score -= audit.teachersExceedingOver7Limit * 300_000;

  if (audit.pjConsecutiveViolations === 0 && audit.pjSlotViolations === 0) score += 2_000_000;
  else score -= (audit.pjConsecutiveViolations + audit.pjSlotViolations) * 200_000;

  if (audit.pkNotSameDayAsPjViolations === 0) score += 2_500_000;
  else score -= audit.pkNotSameDayAsPjViolations * 500_000;

  if (audit.pmPaiBlockViolations === 0) score += 2_500_000;
  else score -= audit.pmPaiBlockViolations * 400_000;
  score -= audit.pmPaiCrossRecessCount * 5_000;

  if (audit.tahap2SubjectCapViolations === 0) score += 2_000_000;
  else score -= audit.tahap2SubjectCapViolations * 400_000;

  if (audit.subjectDailyPeriodCapViolations === 0) score += 2_000_000;
  else score -= audit.subjectDailyPeriodCapViolations * 400_000;

  if (audit.fragmentedSubjectViolations === 0) score += 2_000_000;
  else score -= audit.fragmentedSubjectViolations * 400_000;

  // Compact Tahap 1 daily distinct subjects (hard ceiling <= 5/day, target <= 4/day)
  if (audit.tahap1Over5Days === 0) score += 2_000_000;
  else score -= audit.tahap1Over5Days * 500_000;
  score -= audit.tahap1SubjectExcessDays * 12_000;
  score -= audit.totalDistinctSubjectDays * 1_200;

  if (audit.middleGaps === 0) score += 5_000_000;
  else score -= audit.middleGaps * 3_000_000;

  // Prefer fewer days > 7.0 across school while focusing on overall daily balance
  score -= audit.totalDaysOver7 * 8_000;

  // Minimize daily spread variance & low-load days (keeps distribution as even as possible)
  score -= audit.spreadPenalty;

  // Prefer PJ on Period 1 (W1) vs Period 2 (W2)
  score -= audit.pjW2Count * 80;

  // Enforce Year 1 W4 (pre-PKAR) rotation fairness (>= 4 distinct teachers across Mon-Fri)
  const y1W4Teachers = DAYS_OF_WEEK.map((d) => res.grid[1]?.[d]?.['W4']?.teacherCode?.trim() || '').filter(Boolean);
  if (y1W4Teachers.length === 5) {
    const distinctY1W4 = new Set(y1W4Teachers).size;
    if (distinctY1W4 >= 4) score += 20_000;
    else score -= (4 - distinctY1W4) * 15_000;
  }

  // Encourage >30% variation from previous schedule signature when one exists
  if (prevSig) {
    const currSig = computeScheduleSignature(res.grid);
    const prevSet = new Set(prevSig.split('|').filter(Boolean));
    const currArr = currSig.split('|').filter(Boolean);
    if (prevSet.size > 0 && currArr.length > 0) {
      let overlap = 0;
      for (const e of currArr) {
        if (prevSet.has(e)) overlap++;
      }
      const ratio = overlap / Math.max(prevSet.size, currArr.length);
      if (ratio <= 0.7) {
        score += 3_000;
      }
    }
  }

  return score;
}

/**
 * Multi-attempt stochastic solver (MAX_ATTEMPTS = 80)
 * Evaluates up to 80 seeds and picks the schedule that strictly prioritizes ZERO clashes FIRST,
 * then zero unplaced, zero cross-recess, zero >=5 consecutive, zero gaps, and optimal daily balance.
 */
export const MAX_ATTEMPTS = 80;
let autoVariationCounter = 0;

export function generateAutoSchedule(
  matrixData: SubjectAllocationRow[],
  classTeachers: Record<number, string> = {},
  academicYear: string = '2027',
  variationSeed?: number,
  guruPemulihanCode?: string
): {
  grid: ScheduleGrid;
  clashes: TimetableClash[];
  unplaced: string[];
  validation: TimetableValidationReport;
} {
  const effectiveVariationSeed = variationSeed !== undefined ? variationSeed : autoVariationCounter++;
  const cleanMatrix: SubjectAllocationRow[] = JSON.parse(JSON.stringify(matrixData));
  const prevSig = getPreviousScheduleSignature();
  const normalizedPemCode = guruPemulihanCode?.trim().toUpperCase() || undefined;

  let bestCandidate: {
    grid: ScheduleGrid;
    clashes: TimetableClash[];
    unplaced: string[];
    audit: ScheduleAuditReport;
    score: number;
  } | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seed = effectiveVariationSeed * 9973 + attempt * 613;
    const candidate = runSingleScheduleAttempt(cleanMatrix, classTeachers, academicYear, seed, normalizedPemCode);
    const score = scoreCandidateAttempt(candidate, prevSig);

    // Absolute Rule #1: ZERO teacher clock clashes (clashes.length === 0) outranks EVERYTHING!
    const candidateCleanCount =
      candidate.unplaced.length === 0 &&
      candidate.clashes.length === 0 &&
      candidate.audit.crossRecessViolations === 0 &&
      candidate.audit.consecutive5PlusViolations === 0 &&
      candidate.audit.middleGaps === 0
        ? 1
        : 0;
    const bestCleanCount =
      bestCandidate &&
      bestCandidate.unplaced.length === 0 &&
      bestCandidate.clashes.length === 0 &&
      bestCandidate.audit.crossRecessViolations === 0 &&
      bestCandidate.audit.consecutive5PlusViolations === 0 &&
      bestCandidate.audit.middleGaps === 0
        ? 1
        : 0;

    let isBetter = !bestCandidate;
    if (bestCandidate) {
      if (candidate.clashes.length !== bestCandidate.clashes.length) {
        // Fewer clashes ALWAYS wins — never trade a clash-free schedule for a clashing one!
        isBetter = candidate.clashes.length < bestCandidate.clashes.length;
      } else if (candidateCleanCount !== bestCleanCount) {
        isBetter = candidateCleanCount > bestCleanCount;
      } else if (candidate.unplaced.length !== bestCandidate.unplaced.length) {
        isBetter = candidate.unplaced.length < bestCandidate.unplaced.length;
      } else {
        isBetter = score > bestCandidate.score;
      }
    }
    if (isBetter) {
      bestCandidate = { ...candidate, score };
    }

    // Early exit ONLY if we've explored >= 12 varied attempts AND found an ultra-clean compact & balanced solution
    const distinctY1W4 = new Set(
      DAYS_OF_WEEK.map((d) => candidate.grid[1]?.[d]?.['W4']?.teacherCode?.trim() || '').filter(Boolean)
    ).size;
    if (
      attempt >= 12 &&
      candidate.unplaced.length === 0 &&
      candidate.clashes.length === 0 &&
      candidate.audit.isValidWorkload &&
      candidate.audit.crossRecessViolations === 0 &&
      candidate.audit.consecutive5PlusViolations === 0 &&
      candidate.audit.pkNotSameDayAsPjViolations === 0 &&
      candidate.audit.pmPaiBlockViolations === 0 &&
      candidate.audit.pmPaiCrossRecessCount === 0 &&
      candidate.audit.tahap2SubjectCapViolations === 0 &&
      candidate.audit.subjectDailyPeriodCapViolations === 0 &&
      candidate.audit.fragmentedSubjectViolations === 0 &&
      candidate.audit.tahap1Over5Days === 0 &&
      candidate.audit.tahap1SubjectExcessDays <= 4 &&
      candidate.audit.middleGaps === 0 &&
      candidate.audit.totalDaysOver7 === 0 &&
      candidate.audit.spreadPenalty < 1500 &&
      distinctY1W4 >= 4
    ) {
      if (!prevSig || score >= 87_000_000) {
        break;
      }
    }
  }

  const chosen = bestCandidate!;
  const sanitizedGrid: ScheduleGrid = JSON.parse(JSON.stringify(chosen.grid));

  // Final guaranteed safety pass if any clash, cross-recess, or >=5 consecutive survived
  if (
    chosen.clashes.length > 0 ||
    chosen.audit.consecutive5PlusViolations > 0 ||
    chosen.audit.crossRecessViolations > 0
  ) {
    repairGridViolationsInPlace(sanitizedGrid, academicYear, normalizedPemCode);
    autoPairPKARInGrid(sanitizedGrid, academicYear);
  }

  const validation = validateTimetable(sanitizedGrid, academicYear, normalizedPemCode);

  return {
    grid: sanitizedGrid,
    clashes: validation.clashes,
    unplaced: chosen.unplaced,
    validation,
  };
}
