/**
 * iSEPADU AI — Unscheduled Lessons Audit & Real-Time Drag-and-Drop Collision Radar
 * Compares curriculum matrix allocation against the active ScheduleGrid,
 * surfaces missing periods in a sticky Holding Dock, and computes minute-level
 * collision & <= 8.0 daily workload radar status for every target cell.
 */

import { SubjectAllocationRow } from './SchoolTimetableMatrix';
import {
  DayOfWeek,
  DAYS_OF_WEEK,
  ScheduleGrid,
  TimetableCell,
  checkIntervalOverlap,
  getGradeDaySlots,
  getTasmikDefaultTimeForDay,
  TASMIK_DEFAULT_TIME,
  TASMIK_WED_THU_DEFAULT_TIME,
} from './types';
import { auditScheduleWorkload } from './autoScheduler';
import { getAllCellTeacherCodes } from '../../utils/lampiranData';
import {
  getMaxConsecutiveTeachingStreakInHalfDay,
  isPJConsecutiveDayViolated,
} from '../../utils/timetableEngine';

export interface UnscheduledLessonCard {
  id: string;
  grade: number;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherCode: string;
  secondaryTeacherCode?: string;
  isCoTeaching?: boolean;
  unitIndex: number;
  totalMissing: number;
}

export interface DragLessonCandidate {
  grade: number;
  subjectId?: string;
  subjectCode: string;
  subjectName?: string;
  teacherCode: string;
  secondaryTeacherCode?: string;
  isCoTeaching?: boolean;
  isPemulihan?: boolean;
  pemulihanTeacherCode?: string;
  pemulihanManualOverride?: boolean;
  fromSlot?: {
    grade: number;
    day: DayOfWeek;
    slotId: string;
  };
  dockCardId?: string;
}

export interface SlotRadarStatus {
  valid: boolean;
  differentGrade?: boolean;
  locked?: boolean;
  hasTeacherClash: boolean;
  workloadExceeded: boolean;
  ruleViolation?: 'CROSS_RECESS' | 'CONSECUTIVE_6' | 'PJ_RULE';
  clashLabel?: string;
  reason?: string;
}

interface ExpectedSubjectSpec {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  expected: number;
  teacherCode: string;
  secondaryTeacherCode?: string;
  isCoTeaching?: boolean;
}

/**
 * Audits `matrixData` against `schedule` across Tahun 1..6 and emits
 * individual 1-period `UnscheduledLessonCard` items for every missing regular period.
 */
export function computeUnscheduledLessons(
  matrixData: SubjectAllocationRow[],
  schedule: ScheduleGrid,
  academicYear: string = '2027'
): UnscheduledLessonCard[] {
  const cards: UnscheduledLessonCard[] = [];
  if (!Array.isArray(matrixData) || matrixData.length === 0) return cards;

  const pmRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'PM');
  const paiRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'PAI');
  const amRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'AM');
  const handledCodes = new Set([
    'PN',
    'PM',
    'PAI',
    'AM',
    'TASMIK',
    'TAS',
    'MEMBACA',
    'KEROHANIAN',
    'KLIBM',
    'KLIBI',
    'KLIMT',
    'KLISN',
    'KLIBC',
    'KLINIK',
    'PKAR',
  ]);

  for (let grade = 1; grade <= 6; grade++) {
    const expectedList: ExpectedSubjectSpec[] = [];

    // 1. PM / PAI (combined if both > 0, else individual)
    const pmPeriods = Number(pmRow?.periods?.[grade] || 0);
    const paiPeriods = Number(paiRow?.periods?.[grade] || 0);
    const pmTeacher = (pmRow?.teachers?.[grade] || '').trim();
    const paiTeacher = (paiRow?.teachers?.[grade] || '').trim();

    if (pmPeriods > 0 && paiPeriods > 0) {
      expectedList.push({
        subjectId: 'pm_pai',
        subjectCode: 'PM/PAI',
        subjectName: 'PENDIDIKAN MORAL / ISLAM',
        expected: Math.max(pmPeriods, paiPeriods),
        teacherCode: [pmTeacher, paiTeacher].filter(Boolean).join('/'),
      });
    } else if (pmPeriods > 0) {
      expectedList.push({
        subjectId: pmRow?.id || 'pm',
        subjectCode: 'PM',
        subjectName: pmRow?.subjectName || 'PENDIDIKAN MORAL',
        expected: pmPeriods,
        teacherCode: pmTeacher,
      });
    } else if (paiPeriods > 0) {
      expectedList.push({
        subjectId: paiRow?.id || 'pai',
        subjectCode: 'PAI',
        subjectName: paiRow?.subjectName || 'PENDIDIKAN ISLAM',
        expected: paiPeriods,
        teacherCode: paiTeacher,
      });
    }

    // 2. AM Co-Teaching
    const amPeriods = Number(amRow?.periods?.[grade] || 0);
    if (amPeriods > 0) {
      const t1 = (amRow?.teachers?.[grade] || '').trim();
      const t2 = (amRow?.secondaryTeachers?.[grade] || '').trim();
      expectedList.push({
        subjectId: amRow?.id || 'am',
        subjectCode: 'AM',
        subjectName: amRow?.subjectName || 'ALAM DAN MANUSIA',
        expected: amPeriods,
        teacherCode: [t1, t2].filter(Boolean).join('/'),
        secondaryTeacherCode: t2 || undefined,
        isCoTeaching: Boolean(t2),
      });
    }

    // 3. All remaining regular subjects (plus Klinik periods across T1-T6)
    for (const row of matrixData) {
      const code = (row.subjectCode || '').toUpperCase().trim();
      const isKli = code.startsWith('KLI');
      if (!code || code.startsWith('PKAR')) continue;
      if (!isKli && handledCodes.has(code)) {
        continue;
      }
      const count = Number(row.periods?.[grade] || 0);
      if (count <= 0) continue;

      const t1 = (row.teachers?.[grade] || '').trim();
      const t2 = (row.secondaryTeachers?.[grade] || '').trim();
      expectedList.push({
        subjectId: row.id || code.toLowerCase(),
        subjectCode: code,
        subjectName: row.subjectName || code,
        expected: count,
        teacherCode: [t1, t2].filter(Boolean).join('/'),
        secondaryTeacherCode: t2 || undefined,
        isCoTeaching: Boolean(t2),
      });
    }

    // Count actually scheduled regular slots (and T1-T6 Klinik periods) for this grade
    const scheduledCounts = new Map<string, number>();
    for (const day of DAYS_OF_WEEK) {
      const slots = getGradeDaySlots(grade, day, academicYear);
      for (const s of slots) {
        if (s.isRecess || s.slotId === 'PKAR' || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK') {
          continue;
        }
        const cell = schedule[grade]?.[day]?.[s.slotId];
        if (!cell || !cell.subjectCode) continue;

        if (grade === 1 && day !== 'JUMAAT' && s.slotId === 'W5') {
          const isAutoW5 = Boolean(
            cell.isAutoPKAR || cell.klinikSubjectCode || (cell.subjectCode || '').includes('+PKAR')
          );
          if (isAutoW5) {
            const kCode = (cell.klinikSubjectCode || cell.subjectCode.replace(/\+PKAR$/, '')).toUpperCase().trim();
            if (kCode.startsWith('KLI')) {
              scheduledCounts.set(kCode, (scheduledCounts.get(kCode) || 0) + (cell.periodLength ?? 1));
            }
          } else {
            const regCode = cell.subjectCode.toUpperCase().trim();
            if (
              regCode &&
              regCode !== 'PN' &&
              regCode !== 'MEMBACA' &&
              regCode !== 'KEROHANIAN' &&
              regCode !== 'TASMIK' &&
              !regCode.startsWith('PKAR')
            ) {
              scheduledCounts.set(regCode, (scheduledCounts.get(regCode) || 0) + 1);
            }
          }
          continue;
        }

        // Count paired Klinik 0.5+0.5 entries inside a shared slot
        if (Array.isArray(cell.klinikHalfEntries) && cell.klinikHalfEntries.length > 0 && grade >= 2) {
          cell.klinikHalfEntries.forEach((entry) => {
            const eCode = (entry.code || '').toUpperCase().trim();
            if (eCode) {
              scheduledCounts.set(eCode, (scheduledCounts.get(eCode) || 0) + (entry.len || 0.5));
            }
          });
          continue;
        }

        // Count overflow Klinik attached onto a mainstream lesson
        if (cell.isPemulihan && cell.pemulihanSubjectCode && grade >= 2) {
          const pemCode = cell.pemulihanSubjectCode.toUpperCase().trim();
          if (pemCode.startsWith('KLI')) {
            scheduledCounts.set(
              pemCode,
              (scheduledCounts.get(pemCode) || 0) + (cell.pemulihanPeriodLength ?? 0.5)
            );
          }
        }

        const code = cell.subjectCode.toUpperCase().trim();
        if (
          !code ||
          code === 'PN' ||
          code === 'MEMBACA' ||
          code === 'KEROHANIAN' ||
          code === 'TASMIK' ||
          code.startsWith('PKAR')
        ) {
          continue;
        }
        if (code.startsWith('KLI')) {
          scheduledCounts.set(code, (scheduledCounts.get(code) || 0) + (cell.periodLength ?? 1));
          continue;
        }
        scheduledCounts.set(code, (scheduledCounts.get(code) || 0) + 1);
      }
    }

    // Emit missing cards
    for (const spec of expectedList) {
      const actual = scheduledCounts.get(spec.subjectCode) || 0;
      const missingCount = Math.max(0, spec.expected - actual);
      const missing = missingCount > 1e-6 ? Math.ceil(missingCount - 1e-6) : 0;
      for (let i = 1; i <= missing; i++) {
        cards.push({
          id: `dock_g${grade}_${spec.subjectCode}_${i}`,
          grade,
          subjectId: spec.subjectId,
          subjectCode: spec.subjectCode,
          subjectName: spec.subjectName,
          teacherCode: spec.teacherCode,
          secondaryTeacherCode: spec.secondaryTeacherCode,
          isCoTeaching: spec.isCoTeaching,
          unitIndex: i,
          totalMissing: missing,
        });
      }
    }
  }

  return cards;
}

/**
 * Creates a shallow-cloned ScheduleGrid where only the specified days are cloned cleanly
 * for fast drag-hover simulation.
 */
function cloneGridForDays(grid: ScheduleGrid, days: DayOfWeek[]): ScheduleGrid {
  const daySet = new Set<DayOfWeek>(days);
  const copy: ScheduleGrid = {};
  for (let g = 1; g <= 6; g++) {
    copy[g] = {} as any;
    for (const d of DAYS_OF_WEEK) {
      if (daySet.has(d)) {
        copy[g][d] = { ...(grid[g]?.[d] || {}) };
      } else {
        copy[g][d] = grid[g]?.[d] || {};
      }
    }
  }
  return copy;
}

function findMinuteLevelClash(
  grid: ScheduleGrid,
  grade: number,
  day: DayOfWeek,
  slotId: string,
  cell: TimetableCell,
  academicYear: string,
  guruPemulihanCode?: string
): string | null {
  const sCode = (cell.subjectCode || '').toUpperCase();
  if (sCode === 'PN' || slotId === 'MEMBACA') return null;

  const teachers = getAllCellTeacherCodes(cell, guruPemulihanCode);
  if (teachers.length === 0) return null;

  const targetSlot = getGradeDaySlots(grade, day, academicYear).find((s) => s.slotId === slotId);
  if (!targetSlot || targetSlot.isRecess) return null;

  for (let otherGrade = 1; otherGrade <= 6; otherGrade++) {
    if (otherGrade === grade) continue;
    const otherSlots = getGradeDaySlots(otherGrade, day, academicYear);
    for (const os of otherSlots) {
      if (os.isRecess || os.slotId === 'MEMBACA') continue;
      const otherCell = grid[otherGrade]?.[day]?.[os.slotId];
      if (!otherCell) continue;

      const otherSub = (otherCell.subjectCode || '').toUpperCase();
      if (otherSub === 'PN') continue;
      if (
        (slotId === 'TASMIK' || sCode === 'TASMIK') &&
        (os.slotId === 'TASMIK' || otherSub === 'TASMIK')
      ) {
        continue;
      }

      if (!checkIntervalOverlap(targetSlot.startMinutes, targetSlot.endMinutes, os.startMinutes, os.endMinutes)) {
        continue;
      }

      const otherTeachers = getAllCellTeacherCodes(otherCell, guruPemulihanCode);
      const clashTeacher = teachers.find((t) => otherTeachers.includes(t));
      if (clashTeacher) {
        return `Bertembung (${clashTeacher}): Tahun ${otherGrade} ${otherCell.subjectCode} (${os.startTime}-${os.endTime})`;
      }
    }
  }

  return null;
}

/**
 * Evaluates whether dropping `candidate` into `(targetGrade, targetDay, targetSlotId)`
 * is collision-free and respects the absolute 8.0 periods/day teacher hard cap (incl. PKAR +0.5).
 */
export function evaluateSlotDropRadar(
  grid: ScheduleGrid,
  candidate: DragLessonCandidate,
  targetGrade: number,
  targetDay: DayOfWeek,
  targetSlotId: string,
  academicYear: string = '2027',
  extraTeachers: string[] = [],
  guruPemulihanCode?: string
): SlotRadarStatus {
  if (
    targetSlotId === 'REHAT' ||
    (targetGrade === 1 && targetDay !== 'JUMAAT' && targetSlotId === 'W5') ||
    (targetGrade === 1 && targetDay === 'JUMAAT' && targetSlotId === 'PKAR') ||
    (targetDay === 'SELASA' && targetSlotId === 'W1')
  ) {
    return {
      valid: false,
      locked: true,
      hasTeacherClash: false,
      workloadExceeded: false,
      reason: 'Slot dikunci (REHAT / PN / T1 Klinik+PKAR / T1 PKAR Jumaat)',
    };
  }

  if (
    (targetGrade === 1 &&
      targetDay === 'JUMAAT' &&
      targetSlotId === 'W5' &&
      candidate.subjectCode.trim().toUpperCase() !== 'BI') ||
    (candidate.fromSlot?.grade === 1 &&
      candidate.fromSlot?.day === 'JUMAAT' &&
      candidate.fromSlot?.slotId === 'W5')
  ) {
    return {
      valid: false,
      locked: true,
      hasTeacherClash: false,
      workloadExceeded: false,
      reason: 'Slot W5 (43) Jumaat Tahun 1 (09:00–09:30) dikhaskan untuk Bahasa Inggeris (BI)',
    };
  }

  // Holding dock cards belong strictly to their class level (grade === 0 allows all grades, e.g. universal TASMIK template)
  if (!candidate.fromSlot && candidate.grade !== 0 && candidate.grade !== targetGrade) {
    return {
      valid: false,
      differentGrade: true,
      hasTeacherClash: false,
      workloadExceeded: false,
      reason: `Subjek ini diperuntukkan bagi Tahun ${candidate.grade}`,
    };
  }

  const targetSlot = getGradeDaySlots(targetGrade, targetDay, academicYear).find(
    (s) => s.slotId === targetSlotId
  );
  if (!targetSlot || targetSlot.isRecess) {
    return {
      valid: false,
      locked: true,
      hasTeacherClash: false,
      workloadExceeded: false,
      reason: 'Slot tidak aktif bagi kelas ini',
    };
  }

  if (
    targetSlotId === 'MEMBACA' &&
    candidate.fromSlot?.slotId !== 'MEMBACA' &&
    candidate.subjectCode.toUpperCase() !== 'MEMBACA' &&
    candidate.subjectCode.toUpperCase() !== 'KEROHANIAN'
  ) {
    return {
      valid: false,
      locked: true,
      hasTeacherClash: false,
      workloadExceeded: false,
      reason: 'Slot 07:00–07:15 khusus untuk Program Membaca / Kelas Kerohanian',
    };
  }

  // Strictly reserve TASMIK slot (Isn–Sel 14:30–15:30, Rab–Kha 14:15–15:15) for TASMIK only
  if (
    targetSlotId === 'TASMIK' &&
    candidate.subjectCode.toUpperCase() !== 'TASMIK'
  ) {
    return {
      valid: false,
      locked: true,
      hasTeacherClash: false,
      workloadExceeded: false,
      reason: 'Slot TASMIK (Isn–Sel 14:30–15:30, Rab–Kha 14:15–15:15) dikhaskan untuk TASMIK sahaja',
    };
  }

  // Strictly restrict Tahun 2 & 3 Klinik subjects to ISNIN W11 (12:45-13:15), SELASA W11 (12:45-13:15), and JUMAAT W8 (11:15-11:45)
  const candUpper = candidate.subjectCode.trim().toUpperCase();
  const isCandKlinik = candUpper === 'KLINIK' || candUpper.startsWith('KLI');
  const isFixedT23KlinikTarget =
    (targetDay === 'ISNIN' && targetSlotId === 'W11') ||
    (targetDay === 'SELASA' && targetSlotId === 'W11') ||
    (targetDay === 'JUMAAT' && targetSlotId === 'W8');
  if ((targetGrade === 2 || targetGrade === 3) && isCandKlinik && !isFixedT23KlinikTarget) {
    return {
      valid: false,
      locked: true,
      hasTeacherClash: false,
      workloadExceeded: false,
      reason: 'Klinik Tahun 2 & 3 hanya dibenarkan pada Isnin/Selasa W11 (12:45–13:15) & Jumaat W8 (11:15–11:45)',
    };
  }

  // Same slot noop
  if (
    candidate.fromSlot &&
    candidate.fromSlot.grade === targetGrade &&
    candidate.fromSlot.day === targetDay &&
    candidate.fromSlot.slotId === targetSlotId
  ) {
    return {
      valid: true,
      hasTeacherClash: false,
      workloadExceeded: false,
    };
  }

  const affectedDays: DayOfWeek[] = candidate.fromSlot
    ? Array.from(new Set([candidate.fromSlot.day, targetDay]))
    : [targetDay];
  const simGrid = cloneGridForDays(grid, affectedDays);

  const rawTargetCell = simGrid[targetGrade]?.[targetDay]?.[targetSlotId] || null;
  const isEmptyManualPlaceholder = (c: TimetableCell | null) =>
    Boolean(c && c.isManualSlot && !c.teacherCode?.trim());
  const existingTargetCell = isEmptyManualPlaceholder(rawTargetCell) ? null : rawTargetCell;
  let movedCell: TimetableCell;

  const isTasmikTarget =
    targetSlotId === 'TASMIK' || candidate.subjectCode.trim().toUpperCase() === 'TASMIK';

  if (candidate.fromSlot) {
    const { slotId: fSlot } = candidate.fromSlot;
    if (
      existingTargetCell &&
      existingTargetCell.subjectCode?.toUpperCase() !== 'TASMIK' &&
      fSlot === 'TASMIK'
    ) {
      return {
        valid: false,
        locked: true,
        hasTeacherClash: false,
        workloadExceeded: false,
        reason: 'Slot TASMIK yang dikhaskan tidak boleh ditukar dengan subjek lain',
      };
    }
    const srcCell = simGrid[candidate.fromSlot.grade]?.[candidate.fromSlot.day]?.[candidate.fromSlot.slotId];
    const targetDefaultTasmik = getTasmikDefaultTimeForDay(targetDay);
    const shouldAdaptTasmikDefault =
      !srcCell?.customTime ||
      srcCell.customTime === TASMIK_DEFAULT_TIME ||
      srcCell.customTime === TASMIK_WED_THU_DEFAULT_TIME ||
      srcCell.customTime === '14:00-15:00';
    movedCell = srcCell
      ? {
          ...srcCell,
          ...(isTasmikTarget && shouldAdaptTasmikDefault ? { customTime: targetDefaultTasmik } : {}),
          ...(isTasmikTarget && shouldAdaptTasmikDefault && (!srcCell.periodLength || srcCell.periodLength < 2)
            ? { periodLength: 2 }
            : {}),
        }
      : {
          subjectId: candidate.subjectId || candidate.subjectCode.toLowerCase(),
          subjectCode: candidate.subjectCode,
          subjectName: candidate.subjectName || candidate.subjectCode,
          teacherCode: candidate.teacherCode,
          secondaryTeacherCode: candidate.secondaryTeacherCode,
          isCoTeaching: candidate.isCoTeaching,
          periodLength: targetSlotId === 'MEMBACA' ? 0 : isTasmikTarget ? 2 : 1,
          ...(isTasmikTarget ? { customTime: targetDefaultTasmik } : {}),
        };
    simGrid[candidate.fromSlot.grade][candidate.fromSlot.day][candidate.fromSlot.slotId] =
      existingTargetCell;
  } else {
    movedCell = {
      subjectId: candidate.subjectId || candidate.subjectCode.toLowerCase(),
      subjectCode: candidate.subjectCode,
      subjectName: candidate.subjectName || candidate.subjectCode,
      teacherCode: candidate.teacherCode,
      secondaryTeacherCode: candidate.secondaryTeacherCode,
      isCoTeaching: candidate.isCoTeaching,
      periodLength: targetSlotId === 'MEMBACA' ? 0 : isTasmikTarget ? 2 : 1,
      ...(isTasmikTarget ? { customTime: getTasmikDefaultTimeForDay(targetDay) } : {}),
      isManualSlot:
        targetSlotId === 'TASMIK' ||
        targetSlotId === 'MEMBACA' ||
        candidate.subjectCode.toUpperCase() === 'TASMIK',
    };
  }

  simGrid[targetGrade][targetDay][targetSlotId] = movedCell;

  // 1. Check minute-level clash at destination
  const targetClash = findMinuteLevelClash(
    simGrid,
    targetGrade,
    targetDay,
    targetSlotId,
    movedCell,
    academicYear,
    guruPemulihanCode
  );
  if (targetClash) {
    return {
      valid: false,
      hasTeacherClash: true,
      workloadExceeded: false,
      clashLabel: targetClash,
      reason: targetClash,
    };
  }

  // 2. If grid->grid swap displaced existingTargetCell back to fromSlot, check clash at fromSlot too
  if (candidate.fromSlot && existingTargetCell) {
    const srcClash = findMinuteLevelClash(
      simGrid,
      candidate.fromSlot.grade,
      candidate.fromSlot.day,
      candidate.fromSlot.slotId,
      existingTargetCell,
      academicYear,
      guruPemulihanCode
    );
    if (srcClash) {
      return {
        valid: false,
        hasTeacherClash: true,
        workloadExceeded: false,
        clashLabel: `Tukar ganti bertembung: ${srcClash}`,
        reason: `Tukar ganti bertembung: ${srcClash}`,
      };
    }
  }

  // 3. Check <= 8.0 daily hard cap for affected teachers (incl. Year 1 W4 +0.5 PKAR & Pemulihan)
  const affectedTeachers = new Set<string>(extraTeachers);
  getAllCellTeacherCodes(movedCell, guruPemulihanCode).forEach((c) => affectedTeachers.add(c));
  getAllCellTeacherCodes(existingTargetCell, guruPemulihanCode).forEach((c) => affectedTeachers.add(c));

  const report = auditScheduleWorkload(
    simGrid,
    Array.from(affectedTeachers),
    academicYear,
    guruPemulihanCode
  );
  for (const tCode of affectedTeachers) {
    const summary = report.teachers[tCode];
    if (!summary) continue;
    for (const d of affectedDays) {
      const load = summary.daily[d] || 0;
      if (load > 8.0 + 1e-6) {
        const msg = `Had 8w/hari dilanggar: Guru [${tCode}] = ${load}w pada ${d}`;
        return {
          valid: false,
          hasTeacherClash: false,
          workloadExceeded: true,
          clashLabel: msg,
          reason: msg,
        };
      }
    }
  }

  // 4. Check PJ W1/W2 & consecutive-day rules for movedCell & swapped cell
  const checkPjAtCoord = (gCheck: number, dCheck: DayOfWeek, sidCheck: string, cellCheck: TimetableCell | null): string | null => {
    if (!cellCheck || (cellCheck.subjectCode || '').trim().toUpperCase() !== 'PJ') return null;
    if (sidCheck !== 'W1' && sidCheck !== 'W2') {
      return `PJ hanya dibenarkan pada slot W1/W2 (${dCheck} ${sidCheck})`;
    }
    if (gCheck >= 2) {
      const otherPjDays = DAYS_OF_WEEK.filter((d) => {
        if (d === dCheck) return false;
        const srcGrid = d === targetDay || (candidate.fromSlot && d === candidate.fromSlot.day) ? simGrid : grid;
        return getGradeDaySlots(gCheck, d, academicYear).some(
          (s) => !s.isRecess && (srcGrid[gCheck]?.[d]?.[s.slotId]?.subjectCode || '').trim().toUpperCase() === 'PJ'
        );
      });
      if (isPJConsecutiveDayViolated(gCheck, otherPjDays, dCheck)) {
        return `PJ Tahun ${gCheck} tidak boleh pada hari berturutan (${dCheck})`;
      }
    }
    return null;
  };
  const pjErrDest = checkPjAtCoord(targetGrade, targetDay, targetSlotId, movedCell);
  if (pjErrDest) {
    return {
      valid: false,
      hasTeacherClash: false,
      workloadExceeded: false,
      ruleViolation: 'PJ_RULE',
      clashLabel: pjErrDest,
      reason: pjErrDest,
    };
  }
  if (candidate.fromSlot && existingTargetCell) {
    const pjErrSrc = checkPjAtCoord(candidate.fromSlot.grade, candidate.fromSlot.day, candidate.fromSlot.slotId, existingTargetCell);
    if (pjErrSrc) {
      return {
        valid: false,
        hasTeacherClash: false,
        workloadExceeded: false,
        ruleViolation: 'PJ_RULE',
        clashLabel: pjErrSrc,
        reason: pjErrSrc,
      };
    }
  }

  // 5. Check Rentas Rehat (same subject on both sides of Rehat on targetDay / fromDay)
  const hasCrossRecessForSub = (gSource: ScheduleGrid, gCheck: number, dCheck: DayOfWeek, scRaw: string): boolean => {
    const scU = (scRaw || '').trim().toUpperCase();
    if (!scU || scU === 'PN' || scU === 'MEMBACA' || scU === 'KEROHANIAN' || scU === 'TASMIK' || scU.startsWith('KLI')) return false;
    let hasPre = false;
    let hasPost = false;
    for (const s of getGradeDaySlots(gCheck, dCheck, academicYear)) {
      if (s.isRecess || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK' || s.slotId === 'PKAR' || (gCheck === 1 && dCheck !== 'JUMAAT' && s.slotId === 'W5')) continue;
      const cell = gSource[gCheck]?.[dCheck]?.[s.slotId];
      if (!cell || (cell.subjectCode || '').trim().toUpperCase() !== scU) continue;
      if (s.endMinutes <= 585) hasPre = true;
      else if (s.startMinutes >= 615) hasPost = true;
    }
    return hasPre && hasPost;
  };
  if (
    hasCrossRecessForSub(simGrid, targetGrade, targetDay, movedCell.subjectCode) &&
    !hasCrossRecessForSub(grid, targetGrade, targetDay, movedCell.subjectCode)
  ) {
    const msg = `Rentas Rehat: Subjek [${movedCell.subjectCode}] terpecah sebelum & selepas Rehat pada ${targetDay}`;
    return {
      valid: false,
      hasTeacherClash: false,
      workloadExceeded: false,
      ruleViolation: 'CROSS_RECESS',
      clashLabel: msg,
      reason: msg,
    };
  }
  if (
    candidate.fromSlot &&
    existingTargetCell &&
    hasCrossRecessForSub(simGrid, candidate.fromSlot.grade, candidate.fromSlot.day, existingTargetCell.subjectCode) &&
    !hasCrossRecessForSub(grid, candidate.fromSlot.grade, candidate.fromSlot.day, existingTargetCell.subjectCode)
  ) {
    const msg = `Rentas Rehat: Subjek [${existingTargetCell.subjectCode}] terpecah sebelum & selepas Rehat pada ${candidate.fromSlot.day}`;
    return {
      valid: false,
      hasTeacherClash: false,
      workloadExceeded: false,
      ruleViolation: 'CROSS_RECESS',
      clashLabel: msg,
      reason: msg,
    };
  }

  // 6. Check >= 6 consecutive periods in a half-day for moved/swapped teachers
  const getTeacherHalfDayMaxStreak = (gSource: ScheduleGrid, tCode: string, dCheck: DayOfWeek): number => {
    const ivs: Array<{ startMinutes: number; endMinutes: number }> = [];
    const seen = new Set<string>();
    for (let g = 1; g <= 6; g++) {
      for (const s of getGradeDaySlots(g, dCheck, academicYear)) {
        if (s.isRecess || s.slotId === 'MEMBACA' || s.slotId === 'TASMIK' || s.slotId === 'PKAR') continue;
        const c = gSource[g]?.[dCheck]?.[s.slotId];
        if (!c || (c.subjectCode || '').toUpperCase() === 'PN') continue;
        if (getAllCellTeacherCodes(c, guruPemulihanCode).includes(tCode)) {
          const k = `${s.startMinutes}_${s.endMinutes}`;
          if (!seen.has(k)) {
            seen.add(k);
            ivs.push({ startMinutes: s.startMinutes, endMinutes: s.endMinutes });
          }
        }
      }
    }
    const preMax = getMaxConsecutiveTeachingStreakInHalfDay(ivs.filter((x) => x.endMinutes <= 585));
    const postMax = getMaxConsecutiveTeachingStreakInHalfDay(ivs.filter((x) => x.startMinutes >= 615));
    return Math.max(preMax, postMax);
  };

  for (const tCode of affectedTeachers) {
    for (const d of affectedDays) {
      const afterMax = getTeacherHalfDayMaxStreak(simGrid, tCode, d);
      if (afterMax >= 6) {
        const beforeMax = getTeacherHalfDayMaxStreak(grid, tCode, d);
        if (afterMax > beforeMax) {
          const msg = `Had ≥6w berturut-turut: Guru [${tCode}] = ${afterMax}w berturut pada ${d}`;
          return {
            valid: false,
            hasTeacherClash: false,
            workloadExceeded: false,
            ruleViolation: 'CONSECUTIVE_6',
            clashLabel: msg,
            reason: msg,
          };
        }
      }
    }
  }

  return {
    valid: true,
    hasTeacherClash: false,
    workloadExceeded: false,
  };
}
