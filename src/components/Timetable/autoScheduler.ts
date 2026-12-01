// iSEPADU AI — Compact Auto-Scheduling Engine (< 800 Lines)
import { SubjectAllocationRow } from './SchoolTimetableMatrix';
import { DayOfWeek, DAYS_OF_WEEK, ScheduleGrid, SlotTimeInfo, TimetableCell, TimetableClash, checkIntervalOverlap, getGradeDaySlots, } from './types';
import { isPJConsecutiveDayViolated, getMaxSubjectsPerDay, getMaxDailyPeriodsForSubject, normalizeDistinctSubjectGroup, decomposeSubjectCompactly, getMaxConsecutiveTeachingStreakInHalfDay, computeScheduleSignature, isSignificantlyDifferentFromPrevious, getPreviousScheduleSignature, setPreviousScheduleSignature, resetScheduleSignature, } from '../../utils/timetableEngine';
import { getAllCellTeacherCodes } from '../../utils/lampiranData';
export { computeScheduleSignature, isSignificantlyDifferentFromPrevious, getPreviousScheduleSignature, setPreviousScheduleSignature, resetScheduleSignature, };
export interface TimeInterval { day: string; startMinutes: number; endMinutes: number; classId: string; slotId?: string; subjectCode: string; }
export interface TeacherWorkloadSummary { teacherCode: string; daily: Record<DayOfWeek, number>; weeklyTotal: number; maxDaily: number; minDaily: number; daysOver7: number; daysOver8: number; }
export interface ScheduleAuditReport { teachers: Record<string, TeacherWorkloadSummary>; teachersOver8: number; teachersExceedingOver7Limit: number; totalDaysOver7: number; pjConsecutiveViolations: number; pjSlotViolations: number; pjW2Count: number; pkNotSameDayAsPjViolations: number; pmPaiBlockViolations: number; pmPaiCrossRecessCount: number; crossRecessViolations: number; consecutive5PlusViolations: number; tahap1SubjectExcessDays: number; tahap1Over5Days: number; tahap2SubjectCapViolations: number; subjectDailyPeriodCapViolations: number; fragmentedSubjectViolations: number; totalDistinctSubjectDays: number; middleGaps: number; spreadPenalty: number; intactBlockBonus: number; isValidWorkload: boolean; violations: string[]; }
export interface TimetableValidationReport { isValid: boolean; clashCount: number; clashes: TimetableClash[]; consecutive5PlusCount: number; consecutive5PlusViolations: string[]; maxConsecutivePreRecess: number; maxConsecutivePostRecess: number; crossRecessCount: number; emptyRegularSlots: Array<{ grade: number; day: DayOfWeek; slotId: string; label: string }>;
  emptyRegularSlotKeys: Set<string>;
  summaryText: string;
}
interface SchedBlock { id: string; grade: number; subjectId: string; subjectCode: string; subjectName: string; teacherCode: string; teacherName: string; secondaryTeacherCode?: string; hasPemulihan?: boolean; pemulihanSubjectCode?: 'KLIBM' | 'KLIMT'; pemulihanTeacherCode?: string; length: number; }
const EXCLUDED_STREAK_SUBJECTS = new Set(['PN', 'MEMBACA', 'PKAR', 'TASMIK', 'TAS']);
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
      if ((iv.subjectCode === 'TASMIK' || iv.subjectCode === 'TAS') && (candUp === 'TASMIK' || candUp === 'TAS')) {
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
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].startMinutes - slots[i - 1].endMinutes > 5) return true;
  }
  return false;
}
export function autoPairPKARInGrid(grid: ScheduleGrid, academicYear: string = '2027'): void {
  const isKP2027Year1 = !academicYear || parseInt(academicYear, 10) >= 2027;
  if (!isKP2027Year1) {
    [1, 2, 3, 4, 5, 6].forEach((g) => DAYS_OF_WEEK.forEach((d) => { if (grid[g]?.[d]?.['PKAR']) delete grid[g][d]['PKAR']; }));
    return;
  }
  DAYS_OF_WEEK.forEach((day) => {
    const preCell = grid[1]?.[day]?.['W4'];
    if (getGradeDaySlots(1, day, academicYear).some((s) => s.slotId === 'PKAR')) {
      if (!grid[1]) grid[1] = {} as any;
      if (!grid[1][day]) grid[1][day] = {};
      grid[1][day]['PKAR'] = {
        subjectId: 'pkar',
        subjectCode: 'PKAR',
        subjectName: 'Program Pembentukan Karakter (15 Min)',
        teacherCode: preCell?.teacherCode?.trim() || '',
        teacherName: preCell?.teacherName || '',
        periodLength: 0.5,
        isLocked: true,
        isAutoPKAR: true,
      };
    }
  });
  [2, 3, 4, 5, 6].forEach((g) => DAYS_OF_WEEK.forEach((d) => { if (grid[g]?.[d]?.['PKAR']) delete grid[g][d]['PKAR']; }));
}
export function createEmptyScheduleGrid(academicYear: string = '2027'): ScheduleGrid {
  const grid: ScheduleGrid = {};
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    grid[grade] = { ISNIN: {}, SELASA: {}, RABU: {}, KHAMIS: {}, JUMAAT: {} };
    DAYS_OF_WEEK.forEach((day) => {
      getGradeDaySlots(grade, day, academicYear).forEach((s) => {
        if (s.slotId === 'MEMBACA' && grade === 1) {
          grid[grade][day][s.slotId] = {
            subjectId: 'membaca', subjectCode: 'MEMBACA', subjectName: 'Program Membaca',
            teacherCode: '', teacherName: 'Klik untuk pilih guru', periodLength: 0.5, isLocked: false, isManualSlot: true,
          };
        } else if (s.slotId === 'TASMIK') {
          grid[grade][day][s.slotId] = {
            subjectId: `manual_tasmik_${grade}_${day}`, subjectCode: 'TASMIK', subjectName: 'Slot Khas Tasmik (Selepas Sekolah)',
            teacherCode: '', teacherName: 'Klik untuk pilih Ustaz/Ustazah', periodLength: 1, isLocked: false, isManualSlot: true,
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
    const list: Array<{ teachers: string[]; subjectCode: string; grade: number; slotId: string; startMin: number; endMin: number; timeStr: string }> = [];
    [1, 2, 3, 4, 5, 6].forEach((grade) => {
      getGradeDaySlots(grade, day, academicYear).forEach((s) => {
        if (s.isRecess) return;
        const cell = grid[grade]?.[day]?.[s.slotId];
        if (!cell) return;
        const teachers = getAllCellTeacherCodes(cell, guruPemulihanCode);
        if (teachers.length > 0) {
          list.push({
            teachers, subjectCode: (cell.subjectCode || '').toUpperCase(),
            grade, slotId: s.slotId, startMin: s.startMinutes, endMin: s.endMinutes, timeStr: `${s.startTime}-${s.endTime}`,
          });
        }
      });
    });
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.grade === b.grade || a.subjectCode === 'PN' || b.subjectCode === 'PN') continue;
        if (a.slotId === 'MEMBACA' || b.slotId === 'MEMBACA') continue;
        if ((a.subjectCode === 'TASMIK' || a.subjectCode === 'TAS' || a.slotId === 'TASMIK') &&
            (b.subjectCode === 'TASMIK' || b.subjectCode === 'TAS' || b.slotId === 'TASMIK')) continue;
        const shared = a.teachers.find((t) => b.teachers.includes(t));
        if (shared && checkIntervalOverlap(a.startMin, a.endMin, b.startMin, b.endMin)) {
          clashes.push({
            teacherCode: shared, day, gradeA: a.grade, slotA: a.slotId, timeA: a.timeStr,
            gradeB: b.grade, slotB: b.slotId, timeB: b.timeStr,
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
  const teacherSet = new Set<string>(extraTeachers.filter(Boolean));
  if (guruPemulihanCode?.trim()) teacherSet.add(guruPemulihanCode.trim().toUpperCase());
  [1, 2, 3, 4, 5, 6].forEach((g) =>
    DAYS_OF_WEEK.forEach((d) => {
      Object.values(grid[g]?.[d] || {}).forEach((cell) => {
        getAllCellTeacherCodes(cell, guruPemulihanCode).forEach((t) => teacherSet.add(t));
      });
    })
  );
  const dailyMap: Record<string, Record<DayOfWeek, number>> = {};
  teacherSet.forEach((t) => { dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 }; });
  const teacherDayIvs = new Map<string, Array<{ startMinutes: number; endMinutes: number; subjectCode: string }>>();
  let pjConsecutiveViolations = 0, pjSlotViolations = 0, pjW2Count = 0, pkNotSameDayAsPjViolations = 0;
  let crossRecessViolations = 0, consecutive5PlusViolations = 0, tahap1SubjectExcessDays = 0;
  let tahap1Over5Days = 0, tahap2SubjectCapViolations = 0, subjectDailyPeriodCapViolations = 0;
  let totalDistinctSubjectDays = 0, middleGaps = 0, intactBlockBonus = 0;
  const violations: string[] = [];
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const pjDays: string[] = [], pkDays: string[] = [];
    DAYS_OF_WEEK.forEach((day) => {
      const regSlots = getGradeDaySlots(grade, day, academicYear).filter(
        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
      );
      const daySubPos = new Map<string, SlotTimeInfo[]>();
      let seenEmpty = false;
      regSlots.forEach((s) => {
        const cell = grid[grade]?.[day]?.[s.slotId];
        if (!cell) { seenEmpty = true; return; }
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
        const len = cell.periodLength ?? 1;
        getAllCellTeacherCodes(cell, guruPemulihanCode).forEach((t) => {
          if (!dailyMap[t]) dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
          dailyMap[t][day] += len;
          if (!EXCLUDED_STREAK_SUBJECTS.has(sc)) {
            const key = `${t}__${day}`;
            const list = teacherDayIvs.get(key) || [];
            list.push({ startMinutes: s.startMinutes, endMinutes: s.endMinutes, subjectCode: sc });
            teacherDayIvs.set(key, list);
          }
        });
      });
      const pkarCell = grid[grade]?.[day]?.['PKAR'];
      if (pkarCell?.teacherCode) {
        getAllCellTeacherCodes(pkarCell, guruPemulihanCode).forEach((t) => {
          if (!dailyMap[t]) dailyMap[t] = { ISNIN: 0, SELASA: 1, RABU: 0, KHAMIS: 0, JUMAAT: 0 };
          dailyMap[t][day] += 0.5;
        });
      }
      daySubPos.forEach((subSlots, sc) => {
        if (subSlots.length >= 2) {
          if (doesSlotsCrossRecess(subSlots)) crossRecessViolations++;
          else intactBlockBonus += subSlots.length === 3 ? 300 : 120;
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
    if (pjDays.some((d, idx) => isPJConsecutiveDayViolated(grade, pjDays.slice(0, idx), d))) pjConsecutiveViolations++;
    pkDays.forEach((d) => { if (!pjDays.includes(d)) pkNotSameDayAsPjViolations++; });
  });
  teacherDayIvs.forEach((ivs, key) => {
    const pre = getMaxConsecutiveTeachingStreakInHalfDay(ivs.filter((i) => i.endMinutes <= 585));
    const post = getMaxConsecutiveTeachingStreakInHalfDay(ivs.filter((i) => i.startMinutes >= 615));
    const [t, d] = key.split('__');
    if (pre >= 5) { consecutive5PlusViolations++; violations.push(`Guru ${t} (${d} Sebelum Rehat): ${pre} waktu berturut-turut`); }
    if (post >= 5) { consecutive5PlusViolations++; violations.push(`Guru ${t} (${d} Selepas Rehat): ${post} waktu berturut-turut`); }
  });
  const teachers: Record<string, TeacherWorkloadSummary> = {};
  let teachersOver8 = 0, teachersExceedingOver7Limit = 0, totalDaysOver7 = 0, spreadPenalty = 0;
  Object.entries(dailyMap).forEach(([t, dMap]) => {
    const vals = DAYS_OF_WEEK.map((d) => dMap[d]);
    const weeklyTotal = vals.reduce((a, b) => a + b, 0);
    const maxDaily = Math.max(...vals), minDaily = Math.min(...vals);
    const daysOver7 = vals.filter((v) => v > 7.0).length;
    const daysOver8 = vals.filter((v) => v > 8.0).length;
    if (daysOver8 > 0) teachersOver8 += daysOver8;
    if (daysOver7 > 2) teachersExceedingOver7Limit += daysOver7 - 2;
    totalDaysOver7 += daysOver7;
    spreadPenalty += Math.round((maxDaily - minDaily) * 100);
    teachers[t] = { teacherCode: t, daily: dMap, weeklyTotal, maxDaily, minDaily, daysOver7, daysOver8 };
  });
  return {
    teachers, teachersOver8, teachersExceedingOver7Limit, totalDaysOver7,
    pjConsecutiveViolations, pjSlotViolations, pjW2Count, pkNotSameDayAsPjViolations,
    pmPaiBlockViolations: 0, pmPaiCrossRecessCount: 0, crossRecessViolations, consecutive5PlusViolations,
    tahap1SubjectExcessDays, tahap1Over5Days, tahap2SubjectCapViolations, subjectDailyPeriodCapViolations,
    fragmentedSubjectViolations: 0, totalDistinctSubjectDays, middleGaps, spreadPenalty, intactBlockBonus,
    isValidWorkload: teachersOver8 === 0 && consecutive5PlusViolations === 0, violations,
  };
}
function createPrng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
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
  return {
    subjectId: b.subjectId, subjectCode: b.subjectCode, subjectName: b.subjectName,
    teacherCode: b.teacherCode, teacherName: b.teacherName,
    secondaryTeacherCode: b.secondaryTeacherCode,
    isPemulihan: b.hasPemulihan,
    pemulihanTeacherCode: b.pemulihanTeacherCode, periodLength: 1,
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
  const isKP2027Year1 = !academicYear || parseInt(academicYear, 10) >= 2027;
  const grid = createEmptyScheduleGrid(academicYear);
  const teacherIntervals: Record<string, Record<DayOfWeek, TimeInterval[]>> = {};
  const ensureTeacherDay = (t: string, d: DayOfWeek): TimeInterval[] => {
    if (!teacherIntervals[t]) teacherIntervals[t] = { ISNIN: [], SELASA: [], RABU: [], KHAMIS: [], JUMAAT: [] };
    return teacherIntervals[t][d];
  };
  const regSlotsCache: Record<string, SlotTimeInfo[]> = {};
  const getRegSlots = (grade: number, day: DayOfWeek): SlotTimeInfo[] => {
    const k = `${grade}_${day}`;
    if (!regSlotsCache[k]) {
      regSlotsCache[k] = getGradeDaySlots(grade, day, academicYear).filter(
        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
      );
    }
    return regSlotsCache[k];
  };
  const bookSlots = (grade: number, day: DayOfWeek, slots: SlotTimeInfo[], cell: TimetableCell) => {
    const teachers = getAllCellTeacherCodes(cell, normalizedPemCode);
    const sc = (cell.subjectCode || '').toUpperCase();
    for (const s of slots) {
      grid[grade][day][s.slotId] = { ...cell };
      if (sc !== 'PN') {
        for (const t of teachers) {
          ensureTeacherDay(t, day).push({ day, startMinutes: s.startMinutes, endMinutes: s.endMinutes, classId: `T${grade}`, slotId: s.slotId, subjectCode: sc });
          if (isKP2027Year1 && grade === 1 && s.slotId === 'W4') {
            ensureTeacherDay(t, day).push({ day, startMinutes: 570, endMinutes: 585, classId: 'T1', slotId: 'PKAR', subjectCode: 'PKAR' });
          }
        }
      }
    }
  };
  const unbookSlots = (grade: number, day: DayOfWeek, slots: SlotTimeInfo[]) => {
    for (const s of slots) {
      const existing = grid[grade]?.[day]?.[s.slotId];
      if (!existing) continue;
      for (const t of getAllCellTeacherCodes(existing, normalizedPemCode)) {
        teacherIntervals[t][day] = ensureTeacherDay(t, day).filter(
          (iv) =>
            !(iv.classId === `T${grade}` && iv.slotId === s.slotId) &&
            !(isKP2027Year1 && grade === 1 && s.slotId === 'W4' && iv.classId === 'T1' && iv.slotId === 'PKAR')
        );
      }
      grid[grade][day][s.slotId] = null;
    }
  };
  const canPlaceAt = (grade: number, day: DayOfWeek, slots: SlotTimeInfo[], cell: TimetableCell, allow5ConsecutiveFallback = false): boolean => {
    if (slots.length === 0 || slots.some((s) => grid[grade]?.[day]?.[s.slotId] !== null)) return false;
    if (slots.length > 1 && doesSlotsCrossRecess(slots)) return false;
    const sc = (cell.subjectCode || '').toUpperCase();
    if (sc === 'PN') return true;
    for (const t of getAllCellTeacherCodes(cell, normalizedPemCode)) {
      const ivs = ensureTeacherDay(t, day);
      for (const s of slots) {
        if (isTeacherBusyInTimeRange(ivs, day, s.startMinutes, s.endMinutes, sc)) return false;
        if (isKP2027Year1 && grade === 1 && s.slotId === 'W4' && isTeacherBusyInTimeRange(ivs, day, 570, 585, 'PKAR')) return false;
      }
      if (!allow5ConsecutiveFallback && !EXCLUDED_STREAK_SUBJECTS.has(sc)) {
        const simIvs = [...ivs.filter((iv) => !EXCLUDED_STREAK_SUBJECTS.has(iv.subjectCode)), ...slots.map((s) => ({ startMinutes: s.startMinutes, endMinutes: s.endMinutes, subjectCode: sc })),];
        if (getMaxConsecutiveTeachingStreakInHalfDay(simIvs.filter((iv) => iv.endMinutes <= 585)) > 4) return false;
        if (getMaxConsecutiveTeachingStreakInHalfDay(simIvs.filter((iv) => iv.startMinutes >= 615)) > 4) return false;
      }
    }
    return true;
  };
  // 1. Lock SELASA W1 PN across T1-T6
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const pnRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'PN');
    const tCode = pnRow?.teachers?.[grade]?.trim() || classTeachers[grade]?.trim() || '';
    const w1 = getRegSlots(grade, 'SELASA').find((s) => s.slotId === 'W1');
    if (w1 && (pnRow?.periods?.[grade] || 1) > 0) {
      bookSlots(grade, 'SELASA', [w1], {
        subjectId: pnRow?.id || 'pn', subjectCode: 'PN', subjectName: pnRow?.subjectName || 'Perhimpunan',
        teacherCode: tCode, teacherName: tCode, periodLength: 1, isLocked: true,
      });
    }
  });
  const pjBlocks: SchedBlock[] = [], pkBlocks: SchedBlock[] = [], pmpaiBlocks: SchedBlock[] = [];
  const blocks3p: SchedBlock[] = [], blocks2p: SchedBlock[] = [], blocks1p: SchedBlock[] = [];
  const klibmRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'KLIBM');
  const klimtRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'KLIMT');
  const pmpaiRows = matrixData.filter((r) => ['PM', 'PAI', 'PM/PAI'].includes((r.subjectCode || '').toUpperCase()));
  const handledRowIds = new Set<string>();
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    const activePmPai = pmpaiRows.filter((r) => (r.periods?.[grade] || 0) > 0);
    if (activePmPai.length === 0) return;
    activePmPai.forEach((r) => handledRowIds.add(r.id));
    const primaryRow = activePmPai[0], secondaryRow = activePmPai[1];
    const totalP = Math.max(...activePmPai.map((r) => r.periods?.[grade] || 0));
    const t1 = (primaryRow.teachers?.[grade] || '').trim();
    const t2 = (secondaryRow?.teachers?.[grade] || primaryRow.secondaryTeachers?.[grade] || '').trim();
    decomposeSubjectCompactly('PM/PAI', totalP, grade).forEach((len, idx) => {
      pmpaiBlocks.push({
        id: `pmpai_${grade}_${idx}`, grade, subjectId: primaryRow.id, subjectCode: 'PM/PAI',
        subjectName: 'Pendidikan Moral / Pendidikan Islam', teacherCode: t1, teacherName: t1,
        secondaryTeacherCode: t2 && t2 !== t1 ? t2 : undefined, length: len,
      });
    });
  });
  matrixData.forEach((row) => {
    if (handledRowIds.has(row.id)) return;
    const sc = (row.subjectCode || '').trim().toUpperCase();
    if (!sc || ['PN', 'KLIBM', 'KLIMT', 'MEMBACA', 'TASMIK'].includes(sc) || sc.startsWith('PKAR')) return;
    [1, 2, 3, 4, 5, 6].forEach((grade) => {
      const totalP = row.periods?.[grade] || 0;
      if (totalP <= 0) return;
      const tCode = (row.teachers?.[grade] || '').trim();
      const secCode = (row.secondaryTeachers?.[grade] || '').trim();
      let remPem = 0, pemSub: 'KLIBM' | 'KLIMT' | undefined, pemTeacher: string | undefined;
      if (sc === 'BM' && (klibmRow?.periods?.[grade] || 0) > 0) {
        remPem = klibmRow!.periods[grade]; pemSub = 'KLIBM'; pemTeacher = (klibmRow!.teachers?.[grade] || normalizedPemCode || '').trim() || undefined;
      } else if (sc === 'MT' && (klimtRow?.periods?.[grade] || 0) > 0) {
        remPem = klimtRow!.periods[grade]; pemSub = 'KLIMT'; pemTeacher = (klimtRow!.teachers?.[grade] || normalizedPemCode || '').trim() || undefined;
      }
      decomposeSubjectCompactly(sc, totalP, grade).forEach((len, idx) => {
        const attachPem = remPem >= len && remPem > 0;
        if (attachPem) remPem -= len;
        const block: SchedBlock = {
          id: `${sc}_${grade}_${idx}`, grade, subjectId: row.id, subjectCode: sc, subjectName: row.subjectName,
          teacherCode: tCode, teacherName: tCode, secondaryTeacherCode: secCode || undefined,
          hasPemulihan: attachPem || undefined, pemulihanSubjectCode: attachPem ? pemSub : undefined, pemulihanTeacherCode: attachPem ? pemTeacher : undefined,
          length: len,
        };
        if (sc === 'PJ') pjBlocks.push(block);
        else if (sc === 'PK') pkBlocks.push(block);
        else if (len === 3) blocks3p.push(block);
        else if (len === 2) blocks2p.push(block);
        else blocks1p.push(block);
      });
    });
  });
  const countSubjectPeriodsOnDay = (grade: number, day: DayOfWeek, subjectCode: string): number => {
    const sc = subjectCode.toUpperCase();
    return getRegSlots(grade, day).filter((s) => (grid[grade]?.[day]?.[s.slotId]?.subjectCode || '').toUpperCase() === sc).length;
  };
  const tryPlaceBlockIntact = (block: SchedBlock, preferredDays?: DayOfWeek[], allowSameDayDuplicate = false, allow5ConsecutiveFallback = false): boolean => {
    const cell = buildCellFromBlock(block);
    const daysOrder = preferredDays || shuffleWithPrng([...DAYS_OF_WEEK], rand);
    let bestCand: { day: DayOfWeek; slots: SlotTimeInfo[]; score: number } | null = null;
    for (const day of daysOrder) {
      const existingSameSub = countSubjectPeriodsOnDay(block.grade, day, block.subjectCode);
      if (!allowSameDayDuplicate && existingSameSub > 0) continue;
      if (existingSameSub + block.length > getMaxDailyPeriodsForSubject(block.subjectCode)) continue;
      const regSlots = getRegSlots(block.grade, day);
      const halfSessions = [regSlots.filter((s) => s.endMinutes <= 585), regSlots.filter((s) => s.startMinutes >= 615)];
      for (let hIdx = 0; hIdx < halfSessions.length; hIdx++) {
        const half = halfSessions[hIdx];
        for (let i = 0; i + block.length <= half.length; i++) {
          const candSlots = half.slice(i, i + block.length);
          if (!canPlaceAt(block.grade, day, candSlots, cell, allow5ConsecutiveFallback)) continue;
          const prevOccupied = i === 0 || grid[block.grade]?.[day]?.[half[i - 1].slotId] !== null;
          let score = prevOccupied ? 3000 - i * 80 : 400 - i * 150;
          if (hIdx === 0) score += 250;
          if (candSlots.some((s) => s.slotId === 'W10' || (block.grade === 1 && s.slotId === 'W9'))) score -= 400;
          for (const t of getAllCellTeacherCodes(cell, normalizedPemCode)) score -= ensureTeacherDay(t, day).length * 60;
          if (!bestCand || score > bestCand.score) bestCand = { day, slots: candSlots, score };
        }
      }
    }
    if (bestCand) { bookSlots(block.grade, bestCand.day, bestCand.slots, cell); return true; }
    return false;
  };
  // 2. Round 1A: PJ (W1 priority, W2 fallback, T2-6 1-day gap) & same-day PK
  const pjDaysByGrade: Record<number, DayOfWeek[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const pj of shuffleWithPrng(pjBlocks, rand)) {
    const cell = buildCellFromBlock(pj);
    let placedDay: DayOfWeek | null = null;
    for (const targetSlotId of ['W1', 'W2']) {
      if (placedDay) break;
      for (const day of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
        if (pjDaysByGrade[pj.grade].includes(day)) continue;
        if (pj.grade >= 2 && isPJConsecutiveDayViolated(pj.grade, pjDaysByGrade[pj.grade], day)) continue;
        const slot = getRegSlots(pj.grade, day).find((s) => s.slotId === targetSlotId);
        if (slot && canPlaceAt(pj.grade, day, [slot], cell)) {
          bookSlots(pj.grade, day, [slot], cell);
          pjDaysByGrade[pj.grade].push(day);
          placedDay = day;
          break;
        }
      }
    }
    if (!placedDay) tryPlaceBlockIntact(pj);
  }
  for (const pk of shuffleWithPrng(pkBlocks, rand)) {
    const pjDays = pjDaysByGrade[pk.grade];
    if (!tryPlaceBlockIntact(pk, pjDays.length > 0 ? pjDays : [...DAYS_OF_WEEK])) tryPlaceBlockIntact(pk);
  }
  // 3. Round 1B & 1C: PM/PAI -> 3p blocks -> 2p blocks -> 1p singles
  const unplacedQueue: SchedBlock[] = [];
  for (const b of shuffleWithPrng(pmpaiBlocks, rand).sort((a, b) => b.length - a.length)) {
    if (!tryPlaceBlockIntact(b)) unplacedQueue.push(b);
  }
  for (const b of shuffleWithPrng(blocks3p, rand)) if (!tryPlaceBlockIntact(b)) unplacedQueue.push(b);
  for (const b of shuffleWithPrng(blocks2p, rand)) if (!tryPlaceBlockIntact(b)) unplacedQueue.push(b);
  for (const b of shuffleWithPrng(blocks1p, rand)) if (!tryPlaceBlockIntact(b)) unplacedQueue.push(b);
  // Transactional 1-Hop intra-grade swap helper
  const tryPlaceWithOneHopSwap = (block: SchedBlock, allowSameDayDuplicate = false): boolean => {
    const cell = buildCellFromBlock(block), grade = block.grade;
    const allEmptyWindows: Array<{ day: DayOfWeek; slots: SlotTimeInfo[] }> = [];
    for (const d of DAYS_OF_WEEK) {
      const reg = getRegSlots(grade, d);
      for (const half of [reg.filter((s) => s.endMinutes <= 585), reg.filter((s) => s.startMinutes >= 615)]) {
        for (let i = 0; i + block.length <= half.length; i++) {
          const w = half.slice(i, i + block.length);
          if (w.every((s) => grid[grade]?.[d]?.[s.slotId] === null)) allEmptyWindows.push({ day: d, slots: w });
        }
      }
    }
    for (const d1 of shuffleWithPrng([...DAYS_OF_WEEK], rand)) {
      if (!allowSameDayDuplicate && countSubjectPeriodsOnDay(grade, d1, block.subjectCode) > 0) continue;
      const reg1 = getRegSlots(grade, d1);
      for (const half1 of [reg1.filter((s) => s.endMinutes <= 585), reg1.filter((s) => s.startMinutes >= 615)]) {
        for (let i = 0; i + block.length <= half1.length; i++) {
          const targetSlots = half1.slice(i, i + block.length);
          const existingCells = targetSlots.map((s) => grid[grade]?.[d1]?.[s.slotId]);
          if (existingCells.some((c) => !c || c.isLocked || c.subjectCode === 'PN' || c.subjectCode === 'PJ')) continue;
          const firstSub = existingCells[0]!.subjectCode;
          if (!existingCells.every((c) => c!.subjectCode === firstSub)) continue;
          if (i > 0 && grid[grade]?.[d1]?.[half1[i - 1].slotId]?.subjectCode === firstSub) continue;
          if (i + block.length < half1.length && grid[grade]?.[d1]?.[half1[i + block.length].slotId]?.subjectCode === firstSub) continue;
          const displacedCell = existingCells[0]!;
          for (const emptyWin of allEmptyWindows) {
            if (emptyWin.day === d1 && emptyWin.slots.some((s) => targetSlots.includes(s))) continue;
            if (!allowSameDayDuplicate && emptyWin.day !== d1 && countSubjectPeriodsOnDay(grade, emptyWin.day, displacedCell.subjectCode) > 0) continue;
            unbookSlots(grade, d1, targetSlots);
            if (canPlaceAt(grade, emptyWin.day, emptyWin.slots, displacedCell) && canPlaceAt(grade, d1, targetSlots, cell)) {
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
  // 4. Round 2: Auto-Split Fallback (3p -> [2, 1], 2p -> [1, 1]) + Transactional 1-Hop Swaps
  const queue2pAnd1p: SchedBlock[] = [];
  for (const b of unplacedQueue) {
    if (tryPlaceBlockIntact(b, undefined, true) || tryPlaceWithOneHopSwap(b, true)) continue;
    if (b.length === 3) {
      queue2pAnd1p.push({ ...b, id: `${b.id}_split2`, length: 2 }, { ...b, id: `${b.id}_split1`, length: 1 });
    } else queue2pAnd1p.push(b);
  }
  const queueSingles: SchedBlock[] = [];
  for (const b of queue2pAnd1p) {
    if (tryPlaceBlockIntact(b, undefined, true) || tryPlaceWithOneHopSwap(b, true)) continue;
    if (b.length === 2) {
      queueSingles.push({ ...b, id: `${b.id}_s1`, length: 1 }, { ...b, id: `${b.id}_s2`, length: 1 });
    } else queueSingles.push(b);
  }
  const unplacedLabels: string[] = [];
  for (const single of queueSingles) {
    if (tryPlaceBlockIntact(single, undefined, true, false) || tryPlaceWithOneHopSwap(single, true) || tryPlaceBlockIntact(single, undefined, true, true)) continue;
    unplacedLabels.push(`T.${single.grade} ${single.subjectCode} (${single.teacherCode})`);
  }
  // 5. Left-Shift Session Compaction: Eliminate any middle gaps
  [1, 2, 3, 4, 5, 6].forEach((grade) => {
    DAYS_OF_WEEK.forEach((day) => {
      const reg = getRegSlots(grade, day);
      let moved = true;
      while (moved) {
        moved = false;
        for (let i = 0; i < reg.length - 1; i++) {
          if (grid[grade]?.[day]?.[reg[i].slotId] !== null) continue;
          const nextCell = grid[grade]?.[day]?.[reg[i + 1].slotId];
          if (!nextCell || nextCell.isLocked) continue;
          unbookSlots(grade, day, [reg[i + 1]]);
          if (canPlaceAt(grade, day, [reg[i]], nextCell)) { bookSlots(grade, day, [reg[i]], nextCell); moved = true; }
          else bookSlots(grade, day, [reg[i + 1]], nextCell);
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
            if (grid[grade]?.[donorDay]?.[donorReg[k].slotId] !== null) { lastOccIdx = k; break; }
          }
          if (lastOccIdx <= 0) continue;
          const donorSlot = donorReg[lastOccIdx], donorCell = grid[grade]?.[donorDay]?.[donorSlot.slotId];
          if (!donorCell || donorCell.isLocked) continue;
          unbookSlots(grade, donorDay, [donorSlot]);
          if (canPlaceAt(grade, day, [reg[i]], donorCell)) { bookSlots(grade, day, [reg[i]], donorCell); break; }
          else bookSlots(grade, donorDay, [donorSlot], donorCell);
        }
      }
    });
  });
  autoPairPKARInGrid(grid, academicYear);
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
  const normalizedPemCode = guruPemulihanCode?.trim().toUpperCase() || undefined;
  const clashes = detectScheduleClashes(grid, academicYear, normalizedPemCode);
  const teacherCodes = new Set<string>();
  const emptyRegularSlots: Array<{ grade: number; day: DayOfWeek; slotId: string; label: string }> = [];
  const emptyRegularSlotKeys = new Set<string>();
  let maxConsecutivePreRecess = 0, maxConsecutivePostRecess = 0;
  const consecutive5PlusViolations: string[] = [];
  for (let g = 1; g <= 6; g++) {
    for (const d of DAYS_OF_WEEK) {
      const regSlots = getGradeDaySlots(g, d, academicYear).filter(
        (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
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
        if (!c && (idx < lastOccupiedRegIdx || s.endMinutes <= 585)) {
          emptyRegularSlots.push({ grade: g, day: d, slotId: s.slotId, label: `Tahun ${g} · ${d} · ${s.slotId} (${s.startTime}-${s.endTime})` });
          emptyRegularSlotKeys.add(`${g}_${d}_${s.slotId}`);
        }
      });
    }
  }
  for (const day of DAYS_OF_WEEK) {
    const teacherMap = new Map<string, Array<{ day: DayOfWeek; startMinutes: number; endMinutes: number; subjectCode: string }>>();
    for (let g = 1; g <= 6; g++) {
      for (const s of getGradeDaySlots(g, day, academicYear).filter((sl) => !sl.isRecess)) {
        const c = grid[g]?.[day]?.[s.slotId];
        const sc = (c?.subjectCode || '').toUpperCase();
        if (!c || !sc || EXCLUDED_STREAK_SUBJECTS.has(sc)) continue;
        getAllCellTeacherCodes(c, normalizedPemCode).forEach((t) => {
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
      if (preStreak >= 5) consecutive5PlusViolations.push(`Guru ${teacher} (${day} Sebelum Rehat): ${preStreak} waktu berturut-turut`);
      if (postStreak >= 5) consecutive5PlusViolations.push(`Guru ${teacher} (${day} Selepas Rehat): ${postStreak} waktu berturut-turut`);
    }
  }
  const audit = auditScheduleWorkload(grid, Array.from(teacherCodes), academicYear, normalizedPemCode);
  const clashCount = clashes.length;
  const consecutive5PlusCount = Math.max(audit.consecutive5PlusViolations, consecutive5PlusViolations.length);
  const crossRecessCount = audit.crossRecessViolations;
  const isValid = clashCount === 0 && consecutive5PlusCount === 0 && emptyRegularSlots.length === 0;
  const summaryText = isValid
    ? `✅ 0 Pertindihan Guru | ✅ 0 Slot Kosong | ✅ Maksimum 4 Waktu Berturut-turut (Sebelum: ${maxConsecutivePreRecess}w / Selepas: ${maxConsecutivePostRecess}w)`
    : `⚠️ ${clashCount} Pertindihan Guru | ${emptyRegularSlots.length} Slot Kosong | ${consecutive5PlusCount} Sesi ≥5 Waktu Berturut`;
  return {
    isValid, clashCount, clashes, consecutive5PlusCount, consecutive5PlusViolations,
    maxConsecutivePreRecess, maxConsecutivePostRecess, crossRecessCount,
    emptyRegularSlots, emptyRegularSlotKeys, summaryText,
  };
}
export function repairScheduleViolations(
  inputGrid: ScheduleGrid,
  academicYear: string = '2027',
  guruPemulihanCode?: string
): { grid: ScheduleGrid; fixedCount: number; remainingViolations: string[]; validation: TimetableValidationReport } {
  const grid: ScheduleGrid = JSON.parse(JSON.stringify(inputGrid));
  const normalizedPemCode = guruPemulihanCode?.trim().toUpperCase() || undefined;
  let fixedCount = 0;
  for (let pass = 0; pass < 8; pass++) {
    const curVal = validateTimetable(grid, academicYear, normalizedPemCode);
    if (curVal.clashCount === 0 && curVal.consecutive5PlusCount === 0) break;
    let improved = false;
    for (let grade = 1; grade <= 6 && !improved; grade++) {
      for (const d1 of DAYS_OF_WEEK) {
        if (improved) break;
        const slots1 = getGradeDaySlots(grade, d1, academicYear).filter(
          (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
        );
        for (const s1 of slots1) {
          if (improved) break;
          const c1 = grid[grade]?.[d1]?.[s1.slotId];
          if (!c1 || c1.isLocked || c1.subjectCode === 'PN' || c1.subjectCode === 'PJ') continue;
          for (const d2 of DAYS_OF_WEEK) {
            if (improved) break;
            const slots2 = getGradeDaySlots(grade, d2, academicYear).filter(
              (s) => !s.isRecess && s.slotId !== 'PKAR' && s.slotId !== 'MEMBACA' && s.slotId !== 'TASMIK'
            );
            for (const s2 of slots2) {
              if (d1 === d2 && s1.slotId === s2.slotId) continue;
              const c2 = grid[grade]?.[d2]?.[s2.slotId];
              if (!c2 || c2.isLocked || c2.subjectCode === 'PN' || c2.subjectCode === 'PJ') continue;
              grid[grade][d1][s1.slotId] = c2;
              grid[grade][d2][s2.slotId] = c1;
              if (grade === 1) autoPairPKARInGrid(grid, academicYear);
              const nextVal = validateTimetable(grid, academicYear, normalizedPemCode);
              if (nextVal.clashCount < curVal.clashCount || (nextVal.clashCount === curVal.clashCount && nextVal.consecutive5PlusCount < curVal.consecutive5PlusCount)) {
                fixedCount++; improved = true; break;
              } else {
                grid[grade][d1][s1.slotId] = c1;
                grid[grade][d2][s2.slotId] = c2;
                if (grade === 1) autoPairPKARInGrid(grid, academicYear);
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
    grid, fixedCount,
    remainingViolations: [...validation.clashes.map((c) => c.message), ...validation.consecutive5PlusViolations],
    validation,
  };
}
export const MAX_ATTEMPTS = 60;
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
  const normalizedPemCode = guruPemulihanCode?.trim().toUpperCase() || undefined;
  let best: { grid: ScheduleGrid; clashes: TimetableClash[]; unplaced: string[]; audit: ScheduleAuditReport; score: number } | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seed = effectiveSeed * 9973 + attempt * 613 + 17;
    const cand = runSingleScheduleAttempt(cleanMatrix, classTeachers, academicYear, seed, normalizedPemCode);
    const score =
      (cand.clashes.length === 0 ? 100_000_000 : -cand.clashes.length * 50_000_000) +
      (cand.unplaced.length === 0 && cand.audit.middleGaps === 0 ? 20_000_000 : -(cand.unplaced.length + cand.audit.middleGaps) * 5_000_000) +
      (cand.audit.consecutive5PlusViolations === 0 ? 10_000_000 : -cand.audit.consecutive5PlusViolations * 2_000_000) +
      cand.audit.intactBlockBonus * 100 -
      cand.audit.crossRecessViolations * 50_000 -
      cand.audit.pjConsecutiveViolations * 80_000 -
      cand.audit.pkNotSameDayAsPjViolations * 60_000 -
      cand.audit.spreadPenalty;
    if (!best || score > best.score) best = { ...cand, score };
    if (
      attempt >= 10 &&
      cand.clashes.length === 0 &&
      cand.unplaced.length === 0 &&
      cand.audit.middleGaps === 0 &&
      cand.audit.consecutive5PlusViolations === 0 &&
      cand.audit.pjConsecutiveViolations === 0 &&
      cand.audit.pkNotSameDayAsPjViolations === 0
    ) {
      break;
    }
  }
  let finalGrid = best!.grid;
  let validation = validateTimetable(finalGrid, academicYear, normalizedPemCode);
  if (!validation.isValid) {
    const repaired = repairScheduleViolations(finalGrid, academicYear, normalizedPemCode);
    finalGrid = repaired.grid;
    validation = repaired.validation;
  }
  return { grid: finalGrid, clashes: validation.clashes, unplaced: best!.unplaced, validation };
}
