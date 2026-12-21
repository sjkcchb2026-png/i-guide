import React, { useState, useMemo, useEffect } from 'react';
import { 
  DayOfWeek, 
  DAYS_OF_WEEK, 
  ScheduleGrid, 
  SlotTimeInfo, 
  TimetableCell, 
  TimetableClash, 
  getGradeDaySlots,
  TASMIK_DEFAULT_TIME,
  TASMIK_WED_THU_DEFAULT_TIME,
  getTasmikDefaultTimeForDay,
  getTasmikTimeLabelForDay,
  getTasmikTimePresetsForDay,
  getTasmikDurationInfo,
  normalizeTasmikTimeForDisplay,
} from './types';
import { SubjectAllocationRow } from './SchoolTimetableMatrix';
import {
  autoPairPKARInGrid,
  auditScheduleWorkload,
  diagnoseScheduleHealth,
  repairAfterManualEdit,
  repairScheduleViolations,
  smartAutoRepairSchedule,
  validateTimetable,
} from './autoScheduler';
import {
  computeUnscheduledLessons,
  DragLessonCandidate,
  evaluateSlotDropRadar,
  SlotRadarStatus,
  UnscheduledLessonCard,
} from './holdingDock';
import {
  TeacherDirectoryEntry,
  getCanonicalCellDisplayTeacherCode,
  getDesignatedPemulihanTeacherCode,
  isPaiOrGpiTeacher,
  resolveCellPemulihanTeacher,
  resolvePemulihanTagFromSubject,
  resolveTeacherFullDisplay,
  resolveTeacherNameOnly,
} from '../../utils/lampiranData';
import {
  downloadStandardBellExcelTemplate,
  importTimetableFromExcelFile,
  validateScheduleConsecutiveAndFatigue,
} from '../../utils/timetableExcelAndValidator';
import {
  getDefaultClassTeachers,
  hasAnyTeacherAssigned,
  hydrateMatrixTeachers,
} from '../../constants/defaultCurriculumMatrix';
import { 
  Sparkles, 
  AlertTriangle, 
  CheckCircle2, 
  Trash2, 
  Edit3, 
  Layers,
  Calendar,
  Table as TableIcon,
  ShieldCheck,
  X,
  Inbox,
  ArrowDownToLine,
  GripVertical,
  Users,
  FileSpreadsheet,
  Upload,
  Download,
  Flame,
  Wrench
} from 'lucide-react';

interface JKeyinGridProps {
  schedule: ScheduleGrid;
  onUpdateSchedule: (newSchedule: ScheduleGrid) => void;
  onUpdateClassTeachers?: (nextTeachers: Record<number, string>) => void;
  onAutoSchedule: () => void;
  clashes: TimetableClash[];
  matrixData: SubjectAllocationRow[];
  teacherMapping: { list: TeacherDirectoryEntry[] };
  displayMode: 'NUMBER' | 'CODE';
  classTeachers: Record<number, string>;
  academicYear: string;
  schoolName?: string;
  schoolCode?: string;
  onYearChange?: (year: string) => void;
}

export const JKeyinGrid: React.FC<JKeyinGridProps> = ({
  schedule,
  onUpdateSchedule,
  onUpdateClassTeachers,
  onAutoSchedule,
  clashes,
  matrixData,
  teacherMapping,
  displayMode,
  classTeachers,
  academicYear,
  schoolName = 'SJK (C) CHUNG HUA BALINGIAN',
  schoolCode = 'YCC3404',
  onYearChange,
}) => {
  const [selectedGrade, setSelectedGrade] = useState<number | 'ALL'>('ALL');
  const [activeDayFilter, setActiveDayFilter] = useState<DayOfWeek | 'ALL'>('ALL');
  const [isScheduling, setIsScheduling] = useState(false);
  const [isImportingExcel, setIsImportingExcel] = useState(false);
  const [excelImportMessage, setExcelImportMessage] = useState<{
    type: 'SUCCESS' | 'ERROR';
    text: string;
  } | null>(null);
  const excelInputRef = React.useRef<HTMLInputElement | null>(null);

  const [editingCell, setEditingCell] = useState<{
    grade: number;
    day: DayOfWeek;
    slotId: string;
    current?: TimetableCell | null;
  } | null>(null);

  const [editSubjectCode, setEditSubjectCode] = useState<string>('');
  const [editSubjectName, setEditSubjectName] = useState<string>('');
  const [editTeacherCode, setEditTeacherCode] = useState<string>('');
  const [editMembacaTeachers, setEditMembacaTeachers] = useState<[string, string, string]>(['', '', '']);
  const [applyMembacaNameAllDays, setApplyMembacaNameAllDays] = useState<boolean>(true);
  const [editCustomTime, setEditCustomTime] = useState<string>(TASMIK_DEFAULT_TIME);

  const guruPemulihanCode = useMemo(
    () => getDesignatedPemulihanTeacherCode(teacherMapping.list),
    [teacherMapping.list]
  );

  const defaultTasmikTeacher = useMemo(() => {
    const tRow = matrixData.find((r) => (r.subjectCode || '').toUpperCase() === 'TASMIK');
    const firstAssigned = [1, 2, 3, 4, 5, 6].map((g) => tRow?.teachers?.[g]?.trim()).find(Boolean);
    return firstAssigned || teacherMapping.list[0]?.code || '';
  }, [matrixData, teacherMapping.list]);

  const [quickTasmikTeacher, setQuickTasmikTeacher] = useState<string>('');
  const effectiveQuickTasmikTeacher = quickTasmikTeacher || defaultTasmikTeacher;

  const [dragSource, setDragSource] = useState<{ grade: number; day: DayOfWeek; slotId: string } | null>(null);
  const [activeDragLesson, setActiveDragLesson] = useState<DragLessonCandidate | null>(null);
  const [dragOverCellKey, setDragOverCellKey] = useState<string | null>(null);
  const [dragOverDock, setDragOverDock] = useState<boolean>(false);
  const [dockGradeFilter, setDockGradeFilter] = useState<number | 'ALL'>('ALL');
  const [workloadAlert, setWorkloadAlert] = useState<string | null>(null);
  const [confirmForceModalSave, setConfirmForceModalSave] = useState<boolean>(false);

  const [repairFeedback, setRepairFeedback] = useState<{ type: 'SUCCESS' | 'WARN'; text: string } | null>(null);

  useEffect(() => {
    setRepairFeedback(null);
  }, [academicYear]);

  const teacherCodesList = useMemo(
    () => teacherMapping.list.map((t) => t.code).filter(Boolean),
    [teacherMapping.list]
  );

  const workloadAudit = useMemo(
    () => auditScheduleWorkload(schedule, teacherCodesList, academicYear, guruPemulihanCode),
    [schedule, teacherCodesList, academicYear, guruPemulihanCode]
  );

  const consecutiveFatigueAudit = useMemo(
    () => validateScheduleConsecutiveAndFatigue(schedule, academicYear, teacherMapping.list),
    [schedule, academicYear, teacherMapping.list]
  );

  const timetableValidation = useMemo(
    () => validateTimetable(schedule, academicYear, guruPemulihanCode),
    [schedule, academicYear, guruPemulihanCode]
  );

  const handleAutoRepairViolations = () => {
    const looksLikeLegacyRoster = teacherMapping.list.some((t) => {
      const c = (t.code || '').trim().toUpperCase();
      return c === 'MFA' || c === 'SW' || c === 'LSC' || c === 'LCI';
    });
    const effectiveMatrix =
      looksLikeLegacyRoster && !hasAnyTeacherAssigned(matrixData)
        ? hydrateMatrixTeachers(matrixData, academicYear, true)
        : matrixData;
    const effectiveClassTeachers =
      looksLikeLegacyRoster && Object.values(classTeachers || {}).filter(Boolean).length === 0
        ? getDefaultClassTeachers(true)
        : classTeachers;
    const teacherPositions = Object.fromEntries(
      teacherMapping.list
        .filter((t) => t.code && (t.position || t.role))
        .map((t) => [t.code.trim().toUpperCase(), String(t.position || t.role || '')])
    );
    const res = smartAutoRepairSchedule({
      schedule,
      matrixData: effectiveMatrix,
      classTeachers: effectiveClassTeachers,
      academicYear,
      guruPemulihanCode,
      teacherPositions,
    });
    onUpdateSchedule(res.grid);
    if (res.validation.isValid && res.remainingViolations.length === 0) {
      setRepairFeedback({
        type: 'SUCCESS',
        text: `Auto-Baiki 1-Klik selesai (${res.fixedCount} pelanggaran dibaiki): ${res.validation.summaryText}`,
      });
    } else if (res.validation.isValid) {
      setRepairFeedback({
        type: 'SUCCESS',
        text: `${res.validation.summaryText} (${res.fixedCount} pelanggaran dibaiki).`,
      });
    } else {
      setRepairFeedback({
        type: 'WARN',
        text: `${res.fixedCount} kes berjaya dibaiki secara automatik. Status semasa: ${res.validation.summaryText}`,
      });
    }
  };

  const handleExcelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsImportingExcel(true);
    setExcelImportMessage(null);
    try {
      const buffer = await file.arrayBuffer();
      const res = await importTimetableFromExcelFile({
        fileBuffer: buffer,
        academicYear,
        currentSchedule: schedule,
        currentClassTeachers: classTeachers,
        matrixData,
        teacherList: teacherMapping.list,
      });
      autoPairPKARInGrid(res.schedule, academicYear, matrixData);
      let importedSchedule = res.schedule;
      const initialClashes = validateTimetable(importedSchedule, academicYear, guruPemulihanCode).clashCount;
      if (initialClashes > 0) {
        const repaired = repairScheduleViolations(importedSchedule, academicYear, guruPemulihanCode, matrixData);
        if (repaired.validation.clashCount < initialClashes) {
          importedSchedule = repaired.grid;
        }
      }
      if (onUpdateClassTeachers) {
        onUpdateClassTeachers(res.classTeachers);
      }
      setRepairFeedback(null);
      onUpdateSchedule(importedSchedule);
      if (res.importedCellsCount > 0) {
        setExcelImportMessage({
          type: 'SUCCESS',
          text: `Berjaya mengimport ${res.importedCellsCount} petak jadual waktu daripada "${file.name}" (${res.detectedDays.join(', ')}).`,
        });
      } else {
        setExcelImportMessage({
          type: 'ERROR',
          text: res.warnings[0] || 'Tiada data jadual dikesan dalam fail Excel tersebut.',
        });
      }
    } catch (err: any) {
      setExcelImportMessage({
        type: 'ERROR',
        text: `Gagal membaca fail Excel: ${err?.message || 'Format fail tidak sah'}`,
      });
    } finally {
      setIsImportingExcel(false);
      if (excelInputRef.current) {
        excelInputRef.current.value = '';
      }
    }
  };

  const unscheduledCards = useMemo(
    () => computeUnscheduledLessons(matrixData, schedule, academicYear),
    [matrixData, schedule, academicYear]
  );

  const unscheduledByGrade = useMemo(() => {
    const map = new Map<number, UnscheduledLessonCard[]>();
    for (let g = 1; g <= 6; g++) map.set(g, []);
    unscheduledCards.forEach((card) => {
      const list = map.get(card.grade) || [];
      list.push(card);
      map.set(card.grade, list);
    });
    return map;
  }, [unscheduledCards]);

  // Precompute real-time drag collision & <=8.0 workload radar map whenever dragging starts
  const radarMap = useMemo(() => {
    const map = new Map<string, SlotRadarStatus>();
    if (!activeDragLesson) return map;
    const gradesToCheck =
      activeDragLesson.fromSlot || activeDragLesson.grade === 0
        ? [1, 2, 3, 4, 5, 6]
        : [activeDragLesson.grade];
    for (const g of gradesToCheck) {
      for (const d of DAYS_OF_WEEK) {
        const slots = getGradeDaySlots(g, d, academicYear);
        for (const s of slots) {
          if (s.isRecess) continue;
          const status = evaluateSlotDropRadar(
            schedule,
            activeDragLesson,
            g,
            d,
            s.slotId,
            academicYear,
            teacherCodesList,
            guruPemulihanCode
          );
          map.set(`${g}_${d}_${s.slotId}`, status);
        }
      }
    }
    return map;
  }, [activeDragLesson, schedule, academicYear, teacherCodesList, guruPemulihanCode]);

  const clearAllDragStates = () => {
    setDragSource(null);
    setActiveDragLesson(null);
    setDragOverCellKey(null);
    setDragOverDock(false);
  };

  const checkDailyHardCapViolation = (
    candidateGrid: ScheduleGrid,
    affectedTeachers: string[],
    affectedDays: DayOfWeek[]
  ): string | null => {
    const report = auditScheduleWorkload(
      candidateGrid,
      teacherCodesList,
      academicYear,
      guruPemulihanCode
    );
    const uniqueTeachers = Array.from(new Set(affectedTeachers.flatMap((tc) => tc.split('/').map((c) => c.trim())).filter(Boolean)));
    const daysToCheck = affectedDays.length > 0 ? affectedDays : DAYS_OF_WEEK;

    for (const tCode of uniqueTeachers) {
      const summary = report.teachers[tCode];
      if (!summary) continue;
      for (const d of daysToCheck) {
        const dayLoad = summary.daily[d] || 0;
        if (dayLoad > 8.0 + 1e-6) {
          return `Had Mutlak 8 Waktu/Hari Dilanggar! Guru [${tCode}] akan mencapai ${dayLoad} waktu pada hari ${d} (maksimum dibenarkan: 8.0 waktu/hari). Perubahan disekat.`;
        }
      }
    }
    return null;
  };

  const isKP = (g: number) => {
    const yr = parseInt(academicYear, 10) || 2027;
    if (yr < 2027) return false;
    return g <= yr - 2026;
  };

  const commitManualGridWithGuard = (
    candidateGrid: ScheduleGrid,
    editedCoords: Array<{ grade: number; day: DayOfWeek; slotId: string }>,
    affectedTeachers: string[],
    affectedDays: DayOfWeek[],
    forceOverride: boolean = false
  ): { ok: boolean; errorMsg?: string } => {
    const capErr = checkDailyHardCapViolation(candidateGrid, affectedTeachers, affectedDays);
    const beforeVal = validateTimetable(schedule, academicYear, guruPemulihanCode);
    const afterVal = validateTimetable(candidateGrid, academicYear, guruPemulihanCode);

    const noNewHardErrors =
      !capErr &&
      afterVal.clashCount <= beforeVal.clashCount &&
      afterVal.consecutive6PlusCount <= beforeVal.consecutive6PlusCount &&
      afterVal.crossRecessCount <= beforeVal.crossRecessCount &&
      afterVal.emptyRegularSlots.length <= beforeVal.emptyRegularSlots.length;

    if (noNewHardErrors || forceOverride) {
      setWorkloadAlert(null);
      setRepairFeedback(null);
      onUpdateSchedule(candidateGrid);
      return { ok: true };
    }

    // Attempt localized micro-repair keeping editedCoords fixed (never regenerates full timetable)
    const canTryMicroRepair = editedCoords.every(
      ({ day: d, slotId: sid }) => sid !== 'MEMBACA' && sid !== 'TASMIK' && !(d === 'SELASA' && sid === 'W1')
    );
    if (canTryMicroRepair && editedCoords.length > 0) {
      const rep = repairAfterManualEdit(candidateGrid, editedCoords, academicYear, guruPemulihanCode);
      const repCapErr = checkDailyHardCapViolation(rep.grid, affectedTeachers, DAYS_OF_WEEK);
      const repOk =
        !repCapErr &&
        rep.validation.clashCount <= beforeVal.clashCount &&
        rep.validation.consecutive6PlusCount <= beforeVal.consecutive6PlusCount &&
        rep.validation.crossRecessCount <= beforeVal.crossRecessCount &&
        rep.validation.emptyRegularSlots.length <= beforeVal.emptyRegularSlots.length;
      if (repOk) {
        setWorkloadAlert(null);
        setRepairFeedback({
          type: 'SUCCESS',
          text: `Pelarasan mikro automatik (${Math.max(1, rep.fixedCount)} pelarasan berjiran) mengekalkan pindaan anda tanpa pertembungan atau Rentas Rehat.`,
        });
        onUpdateSchedule(rep.grid);
        return { ok: true };
      }
    }

    const diag = diagnoseScheduleHealth(candidateGrid, matrixData, academicYear, guruPemulihanCode);
    const reasons: string[] = [];
    if (capErr) reasons.push(capErr);
    if (afterVal.clashCount > beforeVal.clashCount && diag.clashDetails.length > 0) {
      reasons.push(`Pertembungan Guru: ${diag.clashDetails.slice(0, 2).join(' | ')}`);
    }
    if (afterVal.crossRecessCount > beforeVal.crossRecessCount && diag.crossRecessDetails.length > 0) {
      reasons.push(`Rentas Rehat: ${diag.crossRecessDetails[0]}`);
    }
    if (afterVal.consecutive6PlusCount > beforeVal.consecutive6PlusCount && diag.streak6Details.length > 0) {
      reasons.push(diag.streak6Details[0]);
    }
    if (afterVal.emptyRegularSlots.length > beforeVal.emptyRegularSlots.length) {
      reasons.push(`Slot Kosong baharu dikesan (${afterVal.emptyRegularSlots.length} slot).`);
    }
    return {
      ok: false,
      errorMsg: reasons.join(' · ') || 'Perubahan mencetuskan konflik jadual yang tidak dapat diselesaikan.',
    };
  };

  const handleOpenEdit = (grade: number, day: DayOfWeek, slotId: string) => {
    if (slotId === 'REHAT') return;
    setWorkloadAlert(null);
    setConfirmForceModalSave(false);
    const current = schedule[grade]?.[day]?.[slotId];
    setEditingCell({ grade, day, slotId, current });
    if (slotId === 'MEMBACA') {
      const defaultCode = day === 'JUMAAT' ? 'KEROHANIAN' : 'MEMBACA';
      const defaultName = day === 'JUMAAT' ? 'Kelas Kerohanian' : 'Program Membaca';
      setEditSubjectCode(current?.subjectCode || defaultCode);
      setEditSubjectName(current?.subjectName || defaultName);
      const parts = (current?.teacherCode || '')
        .split('/')
        .map((c) => c.trim())
        .filter(Boolean);
      setEditMembacaTeachers([parts[0] || '', parts[1] || '', parts[2] || '']);
      setEditTeacherCode(parts[0] || '');
      setApplyMembacaNameAllDays(true);
    } else {
      setEditSubjectCode(current?.subjectCode || (slotId === 'TASMIK' ? 'TASMIK' : ''));
      setEditSubjectName(
        current?.subjectName ||
          (slotId === 'TASMIK'
            ? `Slot Khas Tasmik (${day} ${getTasmikTimeLabelForDay(day)})`
            : '')
      );
      setEditTeacherCode(getCanonicalCellDisplayTeacherCode(current));
      setEditCustomTime(normalizeTasmikTimeForDisplay(current?.customTime, day));
      setEditMembacaTeachers(['', '', '']);
    }
  };

  const deriveShortCodeFromProgramName = (name: string): string => {
    const upper = name.toUpperCase().replace(/[^A-Z0-9\s]/g, '').trim();
    if (!upper) return 'PROG';
    if (upper.includes('AGAMA')) return 'AGAMA';
    if (upper.includes('MEMBACA') || upper.includes('BACA')) return 'MEMBACA';
    const words = upper.split(/\s+/).filter((w) => w !== 'PROGRAM' && w !== 'PAGI');
    if (words.length >= 1) return words[0].slice(0, 8);
    return upper.slice(0, 8);
  };

  const handleSaveCell = (forceOverride: boolean = false) => {
    if (!editingCell) return;
    const { grade, day, slotId } = editingCell;

    const newGrid: ScheduleGrid = JSON.parse(JSON.stringify(schedule));
    if (!newGrid[grade]) newGrid[grade] = {} as any;
    if (!newGrid[grade][day]) newGrid[grade][day] = {};

    if (slotId === 'MEMBACA') {
      const defaultName = day === 'JUMAAT' ? 'Kelas Kerohanian' : 'Program Membaca';
      const cleanName = (editSubjectName || defaultName).trim();
      const cleanCode = (editSubjectCode || deriveShortCodeFromProgramName(cleanName))
        .trim()
        .toUpperCase()
        .slice(0, 12);
      const uniqueTeachers = Array.from(
        new Set(editMembacaTeachers.map((t) => t.trim()).filter(Boolean))
      ).slice(0, 3);
      const joinedTeacherCode = uniqueTeachers.join('/');

      newGrid[grade][day][slotId] = {
        subjectId: 'membaca',
        subjectCode: cleanCode,
        subjectName: cleanName,
        teacherCode: joinedTeacherCode,
        ...(uniqueTeachers[1] ? { secondaryTeacherCode: uniqueTeachers[1] } : {}),
        periodLength: 0,
        isPemulihan: false,
        isManualSlot: true,
      };

      if (applyMembacaNameAllDays) {
        DAYS_OF_WEEK.forEach((d) => {
          if (d === day) return;
          if (day !== 'JUMAAT' && d === 'JUMAAT') return;
          if (day === 'JUMAAT' && d !== 'JUMAAT') return;
          if (!newGrid[grade]) newGrid[grade] = {} as any;
          if (!newGrid[grade][d]) newGrid[grade][d] = {};
          const existingDayCell = newGrid[grade][d]['MEMBACA'];
          newGrid[grade][d]['MEMBACA'] = {
            subjectId: 'membaca',
            subjectCode: cleanCode,
            subjectName: cleanName,
            teacherCode: existingDayCell?.teacherCode || '',
            ...(existingDayCell?.secondaryTeacherCode
              ? { secondaryTeacherCode: existingDayCell.secondaryTeacherCode }
              : {}),
            periodLength: 0,
            isPemulihan: false,
            isManualSlot: true,
          };
        });
      }

      const violationMsg = checkDailyHardCapViolation(newGrid, uniqueTeachers, [day]);
      if (violationMsg) {
        setWorkloadAlert(violationMsg);
        return;
      }

      setWorkloadAlert(null);
      setRepairFeedback(null);
      onUpdateSchedule(newGrid);
      setEditingCell(null);
      return;
    }

    const isTasmik = editSubjectCode.toUpperCase() === 'TASMIK' || slotId === 'TASMIK';
    if (day === 'JUMAAT' && isTasmik) {
      setWorkloadAlert('Slot TASMIK hanya dibenarkan pada hari Isnin–Selasa (14:30–15:30) dan Rabu–Khamis (14:15–15:15).');
      return;
    }
    if (
      slotId === 'TASMIK' &&
      editSubjectCode &&
      editSubjectCode.toUpperCase() !== 'TASMIK'
    ) {
      setWorkloadAlert('Slot khas TASMIK (Isn–Sel 14:30–15:30, Rab–Kha 14:15–15:15) dikhaskan untuk TASMIK sahaja.');
      return;
    }

    const editUpper = editSubjectCode.trim().toUpperCase();
    const isEditKlinik = editUpper === 'KLINIK' || editUpper.startsWith('KLI');
    const isFixedT23KlinikTarget =
      (day === 'ISNIN' && slotId === 'W11') ||
      (day === 'SELASA' && slotId === 'W11') ||
      (day === 'JUMAAT' && slotId === 'W8');
    if ((grade === 2 || grade === 3) && isEditKlinik && !isFixedT23KlinikTarget) {
      setWorkloadAlert('Klinik Tahun 2 & 3 hanya dibenarkan pada Isnin/Selasa W11 (12:45–13:15) dan Jumaat W8 (11:15–11:45).');
      return;
    }

    const matchedRow = matrixData.find((r) => r.subjectCode === editSubjectCode);
    const isYear1W5KlinikPkar = grade === 1 && day !== 'JUMAAT' && slotId === 'W5';
    if (grade === 1 && day === 'JUMAAT' && slotId === 'W5' && editUpper && editUpper !== 'BI') {
      setWorkloadAlert('Tahun 1 Jumaat W5 (09:00–09:30) dikhaskan untuk Bahasa Inggeris (BI) sahaja.');
      return;
    }
    const editTeacherParts = editTeacherCode
      .split('/')
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    const allowEditSecondary =
      editTeacherParts.length > 1 &&
      (editUpper === 'AM' || editUpper === 'PM/PAI' || editUpper === 'PM' || editUpper === 'PAI');

    const resolvedCustomTime = isTasmik ? (editCustomTime || getTasmikDefaultTimeForDay(day)) : '';
    const resolvedPeriodLength = isTasmik
      ? Math.max(1, Math.round(getTasmikDurationInfo(resolvedCustomTime, day).periodLength))
      : 1;

    const newCell: TimetableCell | null = editSubjectCode
      ? {
          subjectId: matchedRow?.id || editSubjectCode.toLowerCase(),
          subjectCode: editSubjectCode,
          subjectName:
            matchedRow?.subjectName ||
            (isTasmik ? 'PROGRAM TASMIK' : editSubjectName || editSubjectCode),
          teacherCode: editTeacherCode,
          ...(allowEditSecondary
            ? {
                secondaryTeacherCode: editTeacherParts.slice(1).join('/'),
                isCoTeaching: editUpper === 'AM',
              }
            : {}),
          periodLength: resolvedPeriodLength,
          isPemulihan: false,
          ...(isYear1W5KlinikPkar ? { isAutoPKAR: true, isLocked: true } : {}),
          ...(isTasmik ? { customTime: resolvedCustomTime } : {}),
          isManualSlot: isTasmik,
        }
      : null;

    newGrid[grade][day][slotId] = newCell;

    if (!isYear1W5KlinikPkar) {
      autoPairPKARInGrid(newGrid, academicYear, matrixData);
    }

    const saveGuard = commitManualGridWithGuard(
      newGrid,
      [{ grade, day, slotId }],
      [editTeacherCode].filter(Boolean),
      [day],
      forceOverride
    );
    if (!saveGuard.ok) {
      setWorkloadAlert(saveGuard.errorMsg || 'Konflik jadual dikesan.');
      setConfirmForceModalSave(true);
      return;
    }
    setConfirmForceModalSave(false);
    setEditingCell(null);
  };

  const handleClearCell = () => {
    if (!editingCell) return;
    const { grade, day, slotId } = editingCell;
    const newGrid: ScheduleGrid = JSON.parse(JSON.stringify(schedule));
    if (newGrid[grade]?.[day]) {
      newGrid[grade][day][slotId] = null;
    }
    autoPairPKARInGrid(newGrid, academicYear, matrixData);

    setWorkloadAlert(null);
    setRepairFeedback(null);
    onUpdateSchedule(newGrid);
    setEditingCell(null);
  };

  const handleParkCellToDock = (grade: number, day: DayOfWeek, slotId: string) => {
    if (
      slotId === 'REHAT' ||
      slotId === 'PKAR' ||
      (grade === 1 && day !== 'JUMAAT' && slotId === 'W5') ||
      (day === 'SELASA' && slotId === 'W1')
    ) return;
    const newGrid: ScheduleGrid = JSON.parse(JSON.stringify(schedule));
    if (!newGrid[grade]?.[day]?.[slotId]) return;
    if (slotId === 'MEMBACA' || slotId === 'TASMIK') {
      newGrid[grade][day][slotId] = {
        ...newGrid[grade][day][slotId]!,
        teacherCode: '',
        teacherName: slotId === 'MEMBACA' ? 'Klik untuk pilih guru' : 'Klik untuk pilih Ustaz/Ustazah',
      };
      delete newGrid[grade][day][slotId]!.secondaryTeacherCode;
      delete newGrid[grade][day][slotId]!.secondaryTeacherId;
    } else {
      newGrid[grade][day][slotId] = null;
    }
    autoPairPKARInGrid(newGrid, academicYear, matrixData);
    setWorkloadAlert(null);
    setRepairFeedback(null);
    onUpdateSchedule(newGrid);
  };

  const handleDockDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragOverDock(false);

    const cellDataRaw = event.dataTransfer.getData('application/timetable-cell');
    let source = dragSource;
    if (!source && cellDataRaw) {
      try {
        source = JSON.parse(cellDataRaw);
      } catch {
        source = null;
      }
    }
    clearAllDragStates();
    if (!source) return;
    handleParkCellToDock(source.grade, source.day, source.slotId);
  };

  const handleCellDrop = (
    targetGrade: number,
    targetDay: DayOfWeek,
    targetSlotId: string,
    event: React.DragEvent
  ) => {
    event.preventDefault();
    setDragOverCellKey(null);

    // 1. Holding Dock Card -> Grid Cell (empty OR swap with occupied cell)
    const dockCardRaw = event.dataTransfer.getData('application/unscheduled-card');
    if (dockCardRaw) {
      let card: UnscheduledLessonCard | null = null;
      try {
        card = JSON.parse(dockCardRaw);
      } catch {
        card = null;
      }
      clearAllDragStates();
      if (!card) return;

      if (
        targetSlotId === 'REHAT' ||
        targetSlotId === 'PKAR' ||
        (targetGrade === 1 && targetDay !== 'JUMAAT' && targetSlotId === 'W5') ||
        (targetGrade === 1 && targetDay === 'JUMAAT' && targetSlotId === 'MEMBACA') ||
        (targetDay === 'SELASA' && targetSlotId === 'W1')
      ) {
        return;
      }

      if (
        targetGrade === 1 &&
        targetDay === 'JUMAAT' &&
        targetSlotId === 'W5' &&
        card.subjectCode.trim().toUpperCase() !== 'BI'
      ) {
        setWorkloadAlert('Tahun 1 Jumaat W5 (09:00–09:30) dikhaskan untuk Bahasa Inggeris (BI) sahaja.');
        return;
      }

      if (card.grade !== 0 && card.grade !== targetGrade) {
        setWorkloadAlert(`Kad subjek ini diperuntukkan bagi Tahun ${card.grade}. Sila lepaskan pada baris Tahun ${card.grade}.`);
        return;
      }

      if (
        targetSlotId === 'MEMBACA' &&
        card.subjectCode.toUpperCase() !== 'MEMBACA' &&
        card.subjectCode.toUpperCase() !== 'KEROHANIAN'
      ) {
        setWorkloadAlert('Slot 07:00–07:15 dikhaskan untuk Program Membaca / Kelas Kerohanian sahaja.');
        return;
      }

      if (
        targetSlotId === 'TASMIK' &&
        (targetDay === 'JUMAAT' || card.subjectCode.toUpperCase() !== 'TASMIK')
      ) {
        setWorkloadAlert('Slot khas TASMIK (Isn–Sel 14:30–15:30, Rab–Kha 14:15–15:15) dikhaskan untuk TASMIK sahaja.');
        return;
      }

      const cardUpper = card.subjectCode.trim().toUpperCase();
      const isCardKlinik = cardUpper === 'KLINIK' || cardUpper.startsWith('KLI');
      const isCardKlinikAnchor =
        (targetDay === 'ISNIN' && targetSlotId === 'W11') ||
        (targetDay === 'SELASA' && targetSlotId === 'W11') ||
        (targetDay === 'JUMAAT' && targetSlotId === 'W8');
      if ((targetGrade === 2 || targetGrade === 3) && isCardKlinik && !isCardKlinikAnchor) {
        setWorkloadAlert('Klinik Tahun 2 & 3 hanya dibenarkan pada Isnin/Selasa W11 (12:45–13:15) dan Jumaat W8 (11:15–11:45).');
        return;
      }

      const newGrid: ScheduleGrid = JSON.parse(JSON.stringify(schedule));
      if (!newGrid[targetGrade]) newGrid[targetGrade] = {} as any;
      if (!newGrid[targetGrade][targetDay]) newGrid[targetGrade][targetDay] = {};

      const isCardTasmik = targetSlotId === 'TASMIK' || cardUpper === 'TASMIK';
      newGrid[targetGrade][targetDay][targetSlotId] = {
        subjectId: card.subjectId,
        subjectCode: card.subjectCode,
        subjectName: card.subjectName,
        teacherCode: card.teacherCode,
        ...(card.secondaryTeacherCode ? { secondaryTeacherCode: card.secondaryTeacherCode } : {}),
        ...(card.isCoTeaching ? { isCoTeaching: true } : {}),
        periodLength: targetSlotId === 'MEMBACA' ? 0 : isCardTasmik ? 2 : 1,
        ...(isCardTasmik ? { customTime: getTasmikDefaultTimeForDay(targetDay) } : {}),
        isManualSlot:
          targetSlotId === 'TASMIK' ||
          targetSlotId === 'MEMBACA' ||
          cardUpper === 'TASMIK',
      };

      autoPairPKARInGrid(newGrid, academicYear, matrixData);

      const dockGuard = commitManualGridWithGuard(
        newGrid,
        [{ grade: targetGrade, day: targetDay, slotId: targetSlotId }],
        [card.teacherCode].filter(Boolean),
        [targetDay],
        false
      );
      if (!dockGuard.ok) {
        setWorkloadAlert(dockGuard.errorMsg || 'Penempatan kad mencetuskan konflik jadual.');
        return;
      }
      return;
    }

    // 2. Teacher code dragged from right-hand panel into cell
    const droppedTeacherCode = event.dataTransfer.getData('application/teacher-code');
    if (droppedTeacherCode && (!dragSource || !event.dataTransfer.types.includes('application/timetable-cell'))) {
      clearAllDragStates();
      const currentCell = schedule[targetGrade]?.[targetDay]?.[targetSlotId];
      if (currentCell) {
        const cleanNew = droppedTeacherCode.trim();
        let nextTeacherCode = cleanNew;
        if (targetSlotId === 'MEMBACA') {
          const existingList = (currentCell.teacherCode || '')
            .split('/')
            .map((c) => c.trim())
            .filter(Boolean);
          if (!existingList.includes(cleanNew)) {
            if (existingList.length >= 3) {
              setWorkloadAlert('Program Pagi (07:00–07:15) menyokong maksimum 3 guru sahaja.');
              return;
            }
            nextTeacherCode = [...existingList, cleanNew].join('/');
          } else {
            nextTeacherCode = existingList.join('/');
          }
        }
        const newGrid: ScheduleGrid = JSON.parse(JSON.stringify(schedule));
        const updatedCell: TimetableCell = {
          ...currentCell,
          teacherCode: nextTeacherCode,
          teacherName: nextTeacherCode,
        };
        if (targetSlotId === 'MEMBACA') {
          const membParts = nextTeacherCode.split('/').map((c) => c.trim()).filter(Boolean);
          if (membParts[1]) {
            updatedCell.secondaryTeacherCode = membParts[1];
          } else {
            delete updatedCell.secondaryTeacherCode;
          }
          delete updatedCell.secondaryTeacherId;
          updatedCell.isCoTeaching = false;
        } else {
          delete updatedCell.secondaryTeacherCode;
          delete updatedCell.secondaryTeacherId;
          delete updatedCell.teacherId;
          updatedCell.isCoTeaching = false;
        }
        newGrid[targetGrade][targetDay][targetSlotId] = updatedCell;
        if (!(targetGrade === 1 && ((targetDay !== 'JUMAAT' && targetSlotId === 'W5') || targetSlotId === 'PKAR'))) {
          autoPairPKARInGrid(newGrid, academicYear, matrixData);
        }

        const teacherDropGuard = commitManualGridWithGuard(
          newGrid,
          [{ grade: targetGrade, day: targetDay, slotId: targetSlotId }],
          [nextTeacherCode].filter(Boolean),
          [targetDay],
          false
        );
        if (!teacherDropGuard.ok) {
          setWorkloadAlert(teacherDropGuard.errorMsg || 'Pertukaran guru mencetuskan konflik jadual.');
          return;
        }
      }
      return;
    }

    // 3. Cell swap via Drag-and-Drop (Grid <-> Grid)
    const cellDataRaw = event.dataTransfer.getData('application/timetable-cell');
    let source = dragSource;
    if (!source && cellDataRaw) {
      try {
        source = JSON.parse(cellDataRaw);
      } catch {
        source = null;
      }
    }

    clearAllDragStates();
    if (!source) return;
    const { grade: srcGrade, day: srcDay, slotId: srcSlotId } = source;

    if (srcGrade === targetGrade && srcDay === targetDay && srcSlotId === targetSlotId) {
      return;
    }

    // Guard against swapping REHAT, PKAR, Tahun 1 Isn-Kha W5 (Klinik+PKAR), T1 Jum MEMBACA, or locked Tuesday W1 Perhimpunan
    if (targetSlotId === 'REHAT' || srcSlotId === 'REHAT') return;
    if (targetSlotId === 'PKAR' || srcSlotId === 'PKAR') return;
    if ((targetGrade === 1 && targetDay !== 'JUMAAT' && targetSlotId === 'W5') || (srcGrade === 1 && srcDay !== 'JUMAAT' && srcSlotId === 'W5')) return;
    if ((targetGrade === 1 && targetDay === 'JUMAAT' && targetSlotId === 'MEMBACA') || (srcGrade === 1 && srcDay === 'JUMAAT' && srcSlotId === 'MEMBACA')) return;
    if (srcDay === 'SELASA' && srcSlotId === 'W1') return;
    if (targetDay === 'SELASA' && targetSlotId === 'W1') return;

    const newGrid: ScheduleGrid = JSON.parse(JSON.stringify(schedule));
    if (!newGrid[srcGrade]) newGrid[srcGrade] = {} as any;
    if (!newGrid[srcGrade][srcDay]) newGrid[srcGrade][srcDay] = {};
    if (!newGrid[targetGrade]) newGrid[targetGrade] = {} as any;
    if (!newGrid[targetGrade][targetDay]) newGrid[targetGrade][targetDay] = {};

    const cellA = newGrid[srcGrade][srcDay][srcSlotId] || null;
    const cellB = newGrid[targetGrade][targetDay][targetSlotId] || null;

    if (
      (targetSlotId === 'MEMBACA' && srcSlotId !== 'MEMBACA') ||
      (srcSlotId === 'MEMBACA' && targetSlotId !== 'MEMBACA')
    ) {
      return;
    }

    if (
      targetGrade === 1 &&
      targetDay === 'JUMAAT' &&
      targetSlotId === 'W5' &&
      cellA &&
      cellA.subjectCode?.trim().toUpperCase() !== 'BI'
    ) {
      setWorkloadAlert('Tahun 1 Jumaat W5 (09:00–09:30) dikhaskan untuk Bahasa Inggeris (BI) sahaja.');
      return;
    }
    if (
      srcGrade === 1 &&
      srcDay === 'JUMAAT' &&
      srcSlotId === 'W5' &&
      cellB &&
      cellB.subjectCode?.trim().toUpperCase() !== 'BI'
    ) {
      setWorkloadAlert('Tahun 1 Jumaat W5 (09:00–09:30) dikhaskan untuk Bahasa Inggeris (BI) sahaja.');
      return;
    }

    const isKliCell = (c: TimetableCell | null) => {
      if (!c) return false;
      const u = (c.subjectCode || '').trim().toUpperCase();
      return u === 'KLINIK' || u.startsWith('KLI') || (Array.isArray(c.klinikHalfEntries) && c.klinikHalfEntries.length > 0);
    };
    const isT23Anchor = (d: DayOfWeek, sid: string) =>
      (d === 'ISNIN' && sid === 'W11') || (d === 'SELASA' && sid === 'W11') || (d === 'JUMAAT' && sid === 'W8');
    if ((targetGrade === 2 || targetGrade === 3) && isKliCell(cellA) && !isT23Anchor(targetDay, targetSlotId)) {
      setWorkloadAlert('Klinik Tahun 2 & 3 hanya dibenarkan pada Isnin/Selasa W11 (12:45–13:15) dan Jumaat W8 (11:15–11:45).');
      return;
    }
    if ((srcGrade === 2 || srcGrade === 3) && isKliCell(cellB) && !isT23Anchor(srcDay, srcSlotId)) {
      setWorkloadAlert('Klinik Tahun 2 & 3 hanya dibenarkan pada Isnin/Selasa W11 (12:45–13:15) dan Jumaat W8 (11:15–11:45).');
      return;
    }

    if (
      targetSlotId === 'TASMIK' &&
      (targetDay === 'JUMAAT' || (cellA && cellA.subjectCode?.toUpperCase() !== 'TASMIK'))
    ) {
      setWorkloadAlert('Slot khas TASMIK (Isn–Sel 14:30–15:30, Rab–Kha 14:15–15:15) dikhaskan untuk TASMIK sahaja.');
      return;
    }
    if (
      srcSlotId === 'TASMIK' &&
      cellB &&
      cellB.subjectCode?.toUpperCase() !== 'TASMIK'
    ) {
      setWorkloadAlert('Slot khas TASMIK (Isn–Sel 14:30–15:30, Rab–Kha 14:15–15:15) dikhaskan untuk TASMIK sahaja.');
      return;
    }

    const isEmptyManualPlaceholder = (c: TimetableCell | null) =>
      Boolean(c && c.isManualSlot && !c.teacherCode?.trim());

    const adaptTasmikTimeForDay = (c: TimetableCell | null, d: DayOfWeek): TimetableCell | null => {
      if (!c) return null;
      if (c.subjectCode?.toUpperCase() !== 'TASMIK') return c;
      if (
        !c.customTime ||
        c.customTime === TASMIK_DEFAULT_TIME ||
        c.customTime === TASMIK_WED_THU_DEFAULT_TIME ||
        c.customTime === '14:00-15:00'
      ) {
        return { ...c, customTime: getTasmikDefaultTimeForDay(d) };
      }
      return c;
    };

    newGrid[srcGrade][srcDay][srcSlotId] =
      isEmptyManualPlaceholder(cellB) && srcSlotId !== 'TASMIK' && cellA?.subjectCode !== 'TASMIK'
        ? null
        : adaptTasmikTimeForDay(cellB, srcDay);
    newGrid[targetGrade][targetDay][targetSlotId] = adaptTasmikTimeForDay(cellA, targetDay);

    autoPairPKARInGrid(newGrid, academicYear, matrixData);

    const affectedTeachers = [
      cellA?.teacherCode || '',
      cellB?.teacherCode || '',
    ].filter(Boolean);
    const swapGuard = commitManualGridWithGuard(
      newGrid,
      [
        { grade: srcGrade, day: srcDay, slotId: srcSlotId },
        { grade: targetGrade, day: targetDay, slotId: targetSlotId },
      ],
      affectedTeachers,
      Array.from(new Set([srcDay, targetDay])),
      false
    );
    if (!swapGuard.ok) {
      setWorkloadAlert(swapGuard.errorMsg || 'Pertukaran petak mencetuskan konflik jadual.');
      return;
    }
  };

  const handleTriggerAutoSchedule = () => {
    setRepairFeedback(null);
    setIsScheduling(true);
    setTimeout(() => {
      try {
        onAutoSchedule();
      } finally {
        setIsScheduling(false);
      }
    }, 150);
  };

  // Helper to format teacher code/number label
  const getTeacherLabel = (teacherCode?: string) => {
    if (!teacherCode) return '-';
    if (teacherCode.includes('/')) {
      return teacherCode
        .split('/')
        .map((c) => {
          const trimmed = c.trim();
          if (displayMode === 'CODE') return trimmed;
          const found = teacherMapping.list.find((t) => t.code === trimmed);
          return found ? String(found.num) : trimmed;
        })
        .join(' / ');
    }
    if (displayMode === 'CODE') return teacherCode;
    const found = teacherMapping.list.find((t) => t.code === teacherCode);
    return found ? String(found.num) : teacherCode;
  };

  // Filter clashes that affect currently viewed grade
  const filteredClashes = selectedGrade === 'ALL'
    ? clashes
    : clashes.filter((c) => c.gradeA === selectedGrade || c.gradeB === selectedGrade);

  // Master Table Unified Bell Period Alignment (Tahun 1 – Tahun 6):
  // Morning: 07:00-07:15 MEMBACA (Mon-Thu) / KEROHANIAN (Fri) — 0w
  // Pre-recess: W1-W5 (07:15-09:45) — Tahun 1 W5 = Klinik (15m) + PKAR (15m); T2-T6 W5 = regular
  // Recess: 09:45-10:15 REHAT
  // Post-recess: Mon/Tue W6-W11 (13:15, W11 Klinik) + TASMIK (14:30-15:30); Wed/Thu W6-W10 (12:45) + TASMIK (14:15-15:15); Fri T1 W6-W7 (11:15) / T2-T6 W6-W8 (11:45, W8 Klinik)
  const getMasterSlotHeaders = (day: DayOfWeek) => {
    if (day === 'JUMAAT') {
      return ['MEMBACA', 'W1', 'W2', 'W3', 'W4', 'W5', 'REHAT', 'W6', 'W7', 'W8'];
    }
    if (day === 'ISNIN' || day === 'SELASA') {
      return ['MEMBACA', 'W1', 'W2', 'W3', 'W4', 'W5', 'REHAT', 'W6', 'W7', 'W8', 'W9', 'W10', 'W11', 'TASMIK'];
    }
    return ['MEMBACA', 'W1', 'W2', 'W3', 'W4', 'W5', 'REHAT', 'W6', 'W7', 'W8', 'W9', 'W10', 'TASMIK'];
  };

  const dynamicMembacaTitle = useMemo(() => {
    const codes = Array.from(
      new Set(
        DAYS_OF_WEEK.filter((d) => d !== 'JUMAAT')
          .map((d) => schedule[1]?.[d]?.['MEMBACA']?.subjectCode?.trim().toUpperCase())
          .filter((c): c is string => Boolean(c))
      )
    );
    if (codes.length === 1) {
      return codes[0] === 'MEMBACA' ? 'Membaca' : codes[0];
    }
    if (codes.length > 1) return 'Prog. Pagi';
    return 'Membaca';
  }, [schedule]);

  const getMasterSlotLabel = (slotKey: string, day?: DayOfWeek) => {
    switch (slotKey) {
      case 'MEMBACA':
        return {
          title: day === 'JUMAAT' ? 'Kerohanian' : dynamicMembacaTitle,
          sub: '07:00 - 07:15 (0w)',
        };
      case 'W1':
        return { title: 'W1', sub: '07:15 - 07:45' };
      case 'W2':
        return { title: 'W2', sub: '07:45 - 08:15' };
      case 'W3':
        return { title: 'W3', sub: '08:15 - 08:45' };
      case 'W4':
        return { title: 'W4', sub: '08:45 - 09:15' };
      case 'W5':
        return {
          title: 'W5',
          sub:
            day === 'JUMAAT'
              ? '09:15 - 09:45\nT1: 09:00 BI + PKAR 09:30'
              : '09:15 - 09:45\nT1: Klinik+PKAR',
        };
      case 'REHAT':
        return { title: 'REHAT', sub: '09:45 - 10:15' };
      case 'W6':
        return { title: 'W6', sub: '10:15 - 10:45' };
      case 'W7':
        return { title: 'W7', sub: '10:45 - 11:15' };
      case 'W8':
        return {
          title: 'W8',
          sub: day === 'JUMAAT' ? '11:15 - 11:45\nT1–6 Tamat | T2–3 Klinik' : '11:15 - 11:45',
        };
      case 'W9':
        return { title: 'W9', sub: '11:45 - 12:15' };
      case 'W10':
        return { title: 'W10', sub: '12:15 - 12:45' };
      case 'W11':
        return {
          title: 'W11',
          sub:
            day === 'ISNIN' || day === 'SELASA'
              ? '12:45 - 13:15\nT2–3: Klinik'
              : '12:45 - 13:15',
        };
      case 'TASMIK':
        return { title: 'TASMIK', sub: getTasmikTimeLabelForDay(day) };
      default:
        return { title: slotKey, sub: '' };
    }
  };

  const getMasterTargetSlotId = (grade: number, slotKey: string, day: DayOfWeek): string | null => {
    if (slotKey === 'MEMBACA') {
      return day === 'JUMAAT' && grade === 1 && isKP(1) ? null : 'MEMBACA';
    }
    if (slotKey === 'REHAT') return 'REHAT';
    if (slotKey === 'W1' || slotKey === 'W2' || slotKey === 'W3' || slotKey === 'W4' || slotKey === 'W5' || slotKey === 'W6' || slotKey === 'W7' || slotKey === 'W8') {
      return slotKey;
    }
    if (slotKey === 'W9' || slotKey === 'W10') {
      if (day === 'JUMAAT') return null;
      return slotKey;
    }
    if (slotKey === 'W11') {
      if (day === 'JUMAAT' || day === 'RABU' || day === 'KHAMIS') return null;
      return 'W11';
    }
    if (slotKey === 'TASMIK') {
      return day === 'JUMAAT' ? null : 'TASMIK';
    }
    return slotKey;
  };

  const daysToDisplay = activeDayFilter === 'ALL' ? DAYS_OF_WEEK : [activeDayFilter];

  return (
    <div className="space-y-6">
      {/* Control Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500/20 text-blue-300 border border-blue-500/30">
              {selectedGrade === 'ALL' ? 'Jadual Induk T1–T6' : `Jadual Kelas Tahun ${selectedGrade}`}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              SKAS 3.1.3.1 · Pagi 07:00 · W1–W5 (07:15–09:45) · Rehat 09:45 · W6–W11 (10:15–13:15) · Tasmik Isn–Sel 14:30–15:30 · Rab–Kha 14:15–15:15
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white mt-1 flex items-center gap-2">
            {selectedGrade === 'ALL'
              ? 'Jadual Waktu Induk & Pengesanan Konflik (Tahun 1 – Tahun 6)'
              : `Penyuntingan Jadual Kelas (Tahun ${selectedGrade})`}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {selectedGrade === 'ALL' ? (
              <>
                Menyokong Import Excel Jadual Sekolah (.xlsx), pelarasan manual seret &amp; lepas, serta pengesah blok SN/AM, BC &amp; Amaran 5 Waktu Berturut-turut ·{' '}
                <strong className="text-emerald-400">Sesi Akademik {academicYear}</strong>
              </>
            ) : (
              <>
                Guru Kelas: <strong className="text-white">{classTeachers[selectedGrade] || 'Belum Ditetapkan'}</strong> ·{' '}
                Format Kurikulum: <strong className={isKP(selectedGrade) ? 'text-emerald-400' : 'text-amber-300'}>
                  {isKP(selectedGrade) ? 'KP2027' : 'KSSR SEMAKAN'}
                </strong>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Hidden File Input for Excel Import */}
          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleExcelFileUpload}
            className="hidden"
          />

          {/* One-Click Import Excel Timetable */}
          <button
            type="button"
            disabled={isImportingExcel}
            onClick={() => excelInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-md shadow-emerald-600/30 cursor-pointer"
            title="Import Jadual Waktu Induk Sekolah daripada fail Excel (.xlsx)"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{isImportingExcel ? 'Mengimport...' : 'Import Excel Jadual'}</span>
          </button>

          {/* Download Standard Bell Excel Template */}
          <button
            type="button"
            onClick={() =>
              downloadStandardBellExcelTemplate({
                schedule,
                academicYear,
                schoolName,
                schoolCode,
                classTeachers,
              })
            }
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-xl text-xs font-bold transition cursor-pointer"
            title="Muat turun Templat Excel Jadual Waktu (07:00–07:15 Program Pagi, W1–W5 07:15–09:45, Rehat 09:45–10:15, W6–W11 10:15–13:15)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Templat Excel</span>
          </button>

          {/* Academic Year Selector */}
          <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-2xl border border-slate-800">
            <Calendar className="w-3.5 h-3.5 text-blue-400" />
            <span className="text-[11px] font-bold text-slate-400">Sesi:</span>
            <select
              value={academicYear}
              onChange={(e) => onYearChange?.(e.target.value)}
              className="bg-transparent text-white font-black text-xs outline-none cursor-pointer"
            >
              <option value="2026" className="bg-slate-900 text-white">Sesi 2026</option>
              <option value="2027" className="bg-slate-900 text-white">Sesi 2027</option>
              <option value="2028" className="bg-slate-900 text-white">Sesi 2028</option>
              <option value="2029" className="bg-slate-900 text-white">Sesi 2029</option>
            </select>
          </div>

          {/* Grade Selector Tabs including Master 1-to-6 Table */}
          <div className="flex bg-slate-950 p-1 rounded-2xl border border-slate-800">
            <button
              onClick={() => setSelectedGrade('ALL')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                selectedGrade === 'ALL'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Paparan Jadual Induk Semua Tahun 1 Hingga 6"
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>T1–T6 (Jadual Induk)</span>
            </button>

            {[1, 2, 3, 4, 5, 6].map((g) => (
              <button
                key={g}
                onClick={() => setSelectedGrade(g)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                  selectedGrade === g
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                T.{g}
              </button>
            ))}
          </div>

          {/* Auto Scheduler Trigger */}
          <button
            onClick={handleTriggerAutoSchedule}
            disabled={isScheduling}
            className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition shadow-lg shadow-indigo-600/30 cursor-pointer"
            title="Jana penempatan jadual automatik berasaskan agihan subjek & elak pertembungan"
          >
            <Sparkles className={`w-4 h-4 text-amber-300 ${isScheduling ? 'animate-spin' : 'animate-pulse'}`} />
            <span>{isScheduling ? 'Menjana Jadual...' : 'Jana Jadual Automatik'}</span>
          </button>
        </div>
      </div>

      {/* Excel Import Feedback Banner */}
      {excelImportMessage && (
        <div
          className={`rounded-2xl p-3.5 border text-xs flex items-center justify-between gap-3 ${
            excelImportMessage.type === 'SUCCESS'
              ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
              : 'bg-rose-950/80 border-rose-500/60 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 font-bold">
            {excelImportMessage.type === 'SUCCESS' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{excelImportMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setExcelImportMessage(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SKAS 3.1.3.1 HARD CONSTRAINTS COMPLIANCE REPORT & 1-CLICK AUTO-REPAIR      */}
      {/* ========================================================================= */}
      {(() => {
        const crossRecessCount = consecutiveFatigueAudit.crossRecessIssues.length;
        const consecutive5Count = consecutiveFatigueAudit.consecutiveFiveWarnings.length;
        const consecutive6Count = consecutiveFatigueAudit.consecutiveSixErrorCount;
        const clashCount = clashes.length;
        const hasHardViolations =
          crossRecessCount > 0 ||
          consecutive6Count > 0 ||
          clashCount > 0 ||
          timetableValidation.emptyRegularSlots.length > 0 ||
          !consecutiveFatigueAudit.isSnAmCompliant ||
          !consecutiveFatigueAudit.isBcCompliant;

        return (
          <div
            className={`border rounded-2xl p-4 space-y-3 shadow-lg transition ${
              hasHardViolations
                ? 'bg-rose-950/35 border-rose-600/70'
                : 'bg-emerald-950/30 border-emerald-600/50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {hasHardViolations ? (
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 animate-pulse" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                )}
                <div>
                  <div className="text-xs font-black uppercase tracking-wider text-white">
                    {timetableValidation.summaryText}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    {hasHardViolations
                      ? 'Sel merah di dalam jadual menandakan slot kosong, pelanggaran Rehat, guru >5 waktu berturut-turut, atau pertembungan guru.'
                      : consecutive5Count > 0
                      ? `0 slot kosong & 0 pertembungan guru. Terdapat ${consecutive5Count} sesi 5 waktu berturut-turut (dalam had maks ≤5, cuba elakkan jika boleh).`
                      : 'Semua waktu terisi (0 slot kosong), semua blok mematuhi sempadan Rehat, guru ≤4 waktu berturutan, dan tiada pertembungan masa.'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                {/* 1. Zero Cross-Recess Status */}
                <span
                  className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                    consecutiveFatigueAudit.isNoCrossRecessCompliant
                      ? 'bg-emerald-950/60 border-emerald-600/50 text-emerald-300'
                      : 'bg-rose-950/80 border-rose-500 text-rose-200'
                  }`}
                >
                  {consecutiveFatigueAudit.isNoCrossRecessCompliant ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  )}
                  <span>
                    Rentas Rehat:{' '}
                    {consecutiveFatigueAudit.isNoCrossRecessCompliant ? '0 Kes' : `${crossRecessCount} Kes`}
                  </span>
                </span>

                {/* 2. Science (SN / AM) 3+2 & No Rehat Split */}
                <span
                  className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                    consecutiveFatigueAudit.isSnAmCompliant
                      ? 'bg-emerald-950/60 border-emerald-600/50 text-emerald-300'
                      : 'bg-rose-950/80 border-rose-500 text-rose-200'
                  }`}
                >
                  {consecutiveFatigueAudit.isSnAmCompliant ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  )}
                  <span>
                    Sains (SN/AM 3+2):{' '}
                    {consecutiveFatigueAudit.isSnAmCompliant
                      ? 'Patuh'
                      : `${consecutiveFatigueAudit.snAmIssues.length} Isu`}
                  </span>
                </span>

                {/* 3. Bahasa Cina (BC) 3-Period Contiguity */}
                <span
                  className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                    consecutiveFatigueAudit.isBcCompliant
                      ? 'bg-emerald-950/60 border-emerald-600/50 text-emerald-300'
                      : 'bg-rose-950/80 border-rose-500 text-rose-200'
                  }`}
                >
                  {consecutiveFatigueAudit.isBcCompliant ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  )}
                  <span>
                    BC 3w:{' '}
                    {consecutiveFatigueAudit.isBcCompliant
                      ? 'Patuh'
                      : `${consecutiveFatigueAudit.bcIssues.length} Isu`}
                  </span>
                </span>

                {/* 4. Consecutive 5 / >5 Periods Check */}
                <span
                  className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                    consecutiveFatigueAudit.isFatigueFree
                      ? 'bg-emerald-950/60 border-emerald-600/50 text-emerald-300'
                      : consecutive6Count > 0
                      ? 'bg-rose-950/80 border-rose-500 text-rose-200'
                      : 'bg-amber-950/70 border-amber-500/60 text-amber-200'
                  }`}
                >
                  {consecutiveFatigueAudit.isFatigueFree ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Flame className={`w-3.5 h-3.5 ${consecutive6Count > 0 ? 'text-rose-400 animate-pulse' : 'text-amber-400'}`} />
                  )}
                  <span>
                    Guru ≥5w Berturut (Maks ≤5):{' '}
                    {consecutiveFatigueAudit.isFatigueFree ? '0 Guru' : `${consecutive5Count} Sesi`}
                  </span>
                </span>

                {/* 1-Click Auto-Repair Button */}
                {(hasHardViolations ||
                  consecutive5Count > 0 ||
                  workloadAudit.pmPaiBlockViolations > 0 ||
                  workloadAudit.pmPaiFragmentedDays > 0) && (
                  <button
                    type="button"
                    onClick={handleAutoRepairViolations}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white font-black uppercase tracking-wider shadow-lg transition cursor-pointer ${
                      hasHardViolations
                        ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-900/40'
                        : 'bg-amber-600 hover:bg-amber-500 shadow-amber-900/40'
                    }`}
                    title="Susun semula secara automatik untuk mengisi slot kosong, membaiki pelanggaran Rehat, blok 2+3 Moral/BI, mengurangkan ≥5 waktu berturutan, dan pertembungan guru"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Auto-Baiki 1-Klik</span>
                  </button>
                )}
              </div>
            </div>

            {repairFeedback &&
              !(repairFeedback.type === 'SUCCESS' && (clashes.length > 0 || timetableValidation.emptyRegularSlots.length > 0)) && (
              <div
                className={`rounded-xl px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 border ${
                  repairFeedback.type === 'SUCCESS'
                    ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-200'
                    : 'bg-amber-950/80 border-amber-500/60 text-amber-200'
                }`}
              >
                <span>{repairFeedback.text}</span>
                <button
                  type="button"
                  onClick={() => setRepairFeedback(null)}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {consecutiveFatigueAudit.allIssues.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                {consecutiveFatigueAudit.allIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="p-2.5 rounded-xl border bg-rose-950/60 border-rose-500/60 text-rose-200 text-xs flex items-start gap-2"
                  >
                    {issue.type === 'CONSECUTIVE_5_FATIGUE' ? (
                      <Flame className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-black text-[11px]">{issue.title}</div>
                      <div className="text-[11px] opacity-90 mt-0.5 leading-snug">{issue.message}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Clashes Warning Notice */}
      {filteredClashes.length > 0 && (
        <div className="bg-rose-950/80 border border-rose-700/80 rounded-2xl p-4 text-xs space-y-2">
          <div className="flex items-center gap-2 text-rose-300 font-black uppercase tracking-wider">
            <AlertTriangle className="w-4 h-4 text-rose-400" />
            <span>
              Pertembungan Guru Dikesan {selectedGrade === 'ALL' ? '(Semua Kelas)' : `Pada Tahun ${selectedGrade}`} ({filteredClashes.length} kes)
            </span>
          </div>
          <ul className="list-disc list-inside space-y-1 text-rose-200 font-mono text-[11px]">
            {filteredClashes.map((c, idx) => (
              <li key={idx}>{c.message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Workload Hard-Cap Block Notice (Drag & Drop / Manual Save Guard) */}
      {workloadAlert && !editingCell && (
        <div className="bg-rose-950/90 border border-rose-600 rounded-2xl p-4 text-xs flex items-start justify-between gap-3 shadow-lg">
          <div className="flex items-start gap-2.5 text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-black text-rose-300 uppercase tracking-wider text-[11px]">
                Sekatan Konflik / Pelanggaran Jadual
              </div>
              <p className="mt-0.5 font-mono text-[11px]">{workloadAlert}</p>
            </div>
          </div>
          <button
            onClick={() => setWorkloadAlert(null)}
            className="text-rose-300 hover:text-white p-1 rounded-lg cursor-pointer"
            title="Tutup amaran"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Audit Beban Harian & PJ Summary Strip */}
      <div
        className={`rounded-2xl px-4 py-3 border text-xs flex flex-col gap-2 ${
          workloadAudit.isValidWorkload
            ? 'bg-emerald-950/30 border-emerald-700/50 text-emerald-200'
            : 'bg-amber-950/40 border-amber-700/60 text-amber-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-black uppercase tracking-wider text-[11px]">
            {workloadAudit.isValidWorkload ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            )}
            <span>
              Audit Beban Harian &amp; PJ:{' '}
              {workloadAudit.isValidWorkload
                ? 'Semua guru ≤ 8w/hari · Selesa & Seimbang'
                : `${workloadAudit.violations.length} Amaran Beban / Selang PJ Dikesan`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
            <span className={`px-2 py-0.5 rounded-lg border ${
              workloadAudit.teachersOver8 === 0
                ? 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
                : 'bg-rose-950/70 border-rose-700 text-rose-300'
            }`}>
              &gt;8w/hari: {workloadAudit.teachersOver8}
            </span>
            <span className={`px-2 py-0.5 rounded-lg border ${
              workloadAudit.teachersExceedingOver7Limit === 0
                ? 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
                : 'bg-amber-950/70 border-amber-700 text-amber-300'
            }`}>
              &gt;1 Hari &gt;7w: {workloadAudit.teachersExceedingOver7Limit}
            </span>
            <span className={`px-2 py-0.5 rounded-lg border ${
              workloadAudit.pjConsecutiveViolations === 0 && workloadAudit.pjSlotViolations === 0
                ? 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
                : 'bg-amber-950/70 border-amber-700 text-amber-300'
            }`}>
              PJ Selang/W1–W2: {workloadAudit.pjConsecutiveViolations + workloadAudit.pjSlotViolations === 0 ? 'Patuh' : `${workloadAudit.pjConsecutiveViolations + workloadAudit.pjSlotViolations} kes`}
            </span>
            <span className={`px-2 py-0.5 rounded-lg border ${
              workloadAudit.pmPaiBlockViolations === 0 && workloadAudit.pmPaiFragmentedDays === 0
                ? 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
                : 'bg-amber-950/70 border-amber-700 text-amber-300'
            }`}>
              PM/PAI (2+2 / 3+2): {workloadAudit.pmPaiBlockViolations + workloadAudit.pmPaiFragmentedDays === 0 ? 'Patuh' : `${workloadAudit.pmPaiBlockViolations + workloadAudit.pmPaiFragmentedDays} kes`}
            </span>
          </div>
        </div>
        {workloadAudit.violations.length > 0 && (
          <ul className="list-disc list-inside space-y-0.5 text-[11px] font-mono text-amber-200/90">
            {workloadAudit.violations.slice(0, 6).map((v, i) => (
              <li key={i}>{v}</li>
            ))}
            {workloadAudit.violations.length > 6 && (
              <li>...dan {workloadAudit.violations.length - 6} lagi.</li>
            )}
          </ul>
        )}
      </div>

      {/* ========================================================================= */}
      {/* STICKY HOLDING DOCK: KOTAK SUBJEK BELUM DIJADUALKAN                       */}
      {/* ========================================================================= */}
      <div
        onDragOver={(e) => {
          if (dragSource || e.dataTransfer.types.includes('application/timetable-cell')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (!dragOverDock) setDragOverDock(true);
          }
        }}
        onDragLeave={() => setDragOverDock(false)}
        onDrop={handleDockDrop}
        className={`sticky top-2 z-30 rounded-2xl border px-4 py-3 backdrop-blur-md transition shadow-xl ${
          dragOverDock
            ? 'bg-amber-950/90 border-amber-400 ring-2 ring-amber-400/70'
            : unscheduledCards.length === 0
            ? 'bg-slate-900/95 border-emerald-700/50'
            : 'bg-slate-900/95 border-amber-600/60'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Inbox className={`w-4 h-4 ${unscheduledCards.length === 0 ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span className="text-xs font-black uppercase tracking-wider text-white">
              Kotak Subjek Belum Dijadualkan (Holding Dock)
            </span>
            {unscheduledCards.length === 0 ? (
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-950/80 border border-emerald-700/60 text-emerald-300 text-[11px] font-bold">
                Semua Waktu Berjaya Dijadualkan (100% Lengkap)
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-black font-mono">
                {unscheduledCards.length} waktu tertinggal
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dragSource ? (
              <span className="text-[11px] font-bold text-amber-300 animate-pulse">
                Lepaskan petak di sini untuk parkir semula ke Holding Dock
              </span>
            ) : (
              <span className="text-[11px] text-slate-400">
                Seret kad ke petak jadual (Hijau = Bebas, Merah = Bertembung) · Seret petak ke sini untuk tukar ganti
              </span>
            )}

            {unscheduledCards.length > 0 && (
              <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                <button
                  onClick={() => setDockGradeFilter('ALL')}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition ${
                    dockGradeFilter === 'ALL' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Semua
                </button>
                {[1, 2, 3, 4, 5, 6].map((g) => {
                  const cnt = unscheduledByGrade.get(g)?.length || 0;
                  if (cnt === 0) return null;
                  return (
                    <button
                      key={g}
                      onClick={() => setDockGradeFilter(g)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition ${
                        dockGradeFilter === g ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      T.{g} ({cnt})
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Draggable Quick-Place Special Slot Bar (TASMIK Gabung Kelas) */}
        <div className="mt-2 pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
              Slot Khas (Seret ke Jadual):
            </span>
            <div
              draggable
              onDragStart={(e) => {
                setDragSource(null);
                const tasmikCard: UnscheduledLessonCard = {
                  id: `dock_tasmik_${Date.now()}`,
                  grade: 0,
                  subjectId: 'tasmik',
                  subjectCode: 'TASMIK',
                  subjectName: 'PROGRAM TASMIK (SELEPAS SEKOLAH)',
                  teacherCode: effectiveQuickTasmikTeacher,
                  unitIndex: 1,
                  totalMissing: 1,
                };
                setActiveDragLesson({
                  grade: 0,
                  subjectId: 'tasmik',
                  subjectCode: 'TASMIK',
                  subjectName: 'PROGRAM TASMIK (SELEPAS SEKOLAH)',
                  teacherCode: effectiveQuickTasmikTeacher,
                  dockCardId: tasmikCard.id,
                });
                e.dataTransfer.setData('application/unscheduled-card', JSON.stringify(tasmikCard));
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={clearAllDragStates}
              title="Seret kad TASMIK ini ke mana-mana hari/kelas (Gabung Kelas dibenarkan)"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-500/60 hover:border-emerald-400 cursor-grab active:cursor-grabbing select-none transition shadow-sm"
            >
              <GripVertical className="w-3 h-3 text-emerald-400" />
              <span className="font-sans font-black text-[11px] text-white">TASMIK</span>
              <span className="text-[10px] font-mono font-bold text-emerald-300">
                {getTeacherLabel(effectiveQuickTasmikTeacher)}
              </span>
            </div>
            <select
              value={effectiveQuickTasmikTeacher}
              onChange={(e) => setQuickTasmikTeacher(e.target.value)}
              aria-label="Pilih guru untuk kad seret TASMIK"
              className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[10px] font-bold text-slate-200 outline-none focus:border-emerald-500 cursor-pointer"
            >
              <option value="">-- Tanpa Guru --</option>
              {teacherMapping.list.map((t, idx) => (
                <option key={`${t.code}_${t.id}_${idx}`} value={t.code}>
                  [{t.num}] {t.code} - {t.name}
                </option>
              ))}
            </select>
          </div>
          <span className="text-[10px] text-slate-400">
            Petak <strong className="text-emerald-300">TASMIK</strong> pada jadual juga boleh diseret terus antara hari, kelas &amp; slot
          </span>
        </div>

        {unscheduledCards.length > 0 && (
          <div className="mt-3 max-h-40 overflow-y-auto pr-1 space-y-2">
            {[1, 2, 3, 4, 5, 6].map((g) => {
              if (dockGradeFilter !== 'ALL' && dockGradeFilter !== g) return null;
              const list = unscheduledByGrade.get(g) || [];
              if (list.length === 0) return null;
              return (
                <div key={g} className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[10px] font-black text-slate-300 w-16 text-center shrink-0">
                    Tahun {g}
                  </span>
                  {list.map((card) => (
                    <div
                      key={card.id}
                      draggable
                      onDragStart={(e) => {
                        setDragSource(null);
                        setActiveDragLesson({
                          grade: card.grade,
                          subjectId: card.subjectId,
                          subjectCode: card.subjectCode,
                          subjectName: card.subjectName,
                          teacherCode: card.teacherCode,
                          secondaryTeacherCode: card.secondaryTeacherCode,
                          isCoTeaching: card.isCoTeaching,
                          dockCardId: card.id,
                        });
                        e.dataTransfer.setData('application/unscheduled-card', JSON.stringify(card));
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={clearAllDragStates}
                      title={`${card.subjectName} (Tahun ${card.grade}) · Guru: ${getTeacherLabel(card.teacherCode)} — Seret ke petak Tahun ${card.grade}`}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-amber-500/50 hover:border-amber-400 cursor-grab active:cursor-grabbing select-none transition shadow-sm"
                    >
                      <span className="font-sans font-black text-[11px] text-white">
                        {card.subjectCode}
                      </span>
                      <span className="text-[10px] font-mono font-bold text-blue-300">
                        {getTeacherLabel(card.teacherCode)}
                      </span>
                      {resolveTeacherNameOnly(card.teacherCode, teacherMapping.list) && (
                        <span className="text-[10px] font-sans font-semibold text-amber-200/90">
                          ({resolveTeacherNameOnly(card.teacherCode, teacherMapping.list)})
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 1. MASTER 1-TO-6 TIMETABLE VIEW (Jadual Induk T1–T6)                     */}
      {/* ========================================================================= */}
      {selectedGrade === 'ALL' ? (
        <div className="space-y-6">
          {/* Day Navigation Tabs for Master Table */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-2xl p-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-slate-300 uppercase tracking-wider">Pilih Hari:</span>
              <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800">
                <button
                  onClick={() => setActiveDayFilter('ALL')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    activeDayFilter === 'ALL'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Semua Hari
                </button>
                {DAYS_OF_WEEK.map((d) => (
                  <button
                    key={d}
                    onClick={() => setActiveDayFilter(d)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      activeDayFilter === d
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <span className="text-[11px] text-slate-400">
              * Klik mana-mana petak untuk menyunting subjek atau guru kelas secara langsung
            </span>
          </div>

          {/* Master Table per Day */}
          {daysToDisplay.map((day) => {
            const masterSlots = getMasterSlotHeaders(day);
            return (
              <div key={day} className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl overflow-x-auto space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 bg-blue-500/20 text-blue-300 border border-blue-500/30 rounded-xl font-black text-xs uppercase tracking-wider">
                      HARI: {day}
                    </span>
                    <span className="text-xs text-slate-400">
                      {day === 'JUMAAT'
                        ? 'Waktu Tamat: 11:45 (T1–T6 Seragam) · T1: 07:00 BI W5 + 09:30 PKAR · T2–3 W8: Klinik'
                        : day === 'RABU' || day === 'KHAMIS'
                        ? 'Waktu Tamat: 12:45 · TASMIK: 14:15–15:15'
                        : 'Waktu Tamat: 13:15 · W11: Klinik · TASMIK: 14:30–15:30'}
                    </span>
                  </div>
                </div>

                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-950 text-slate-300 font-black text-[11px] uppercase border-b border-slate-800 text-center">
                      <th className="py-2.5 px-3 text-left w-28">Kelas</th>
                      <th className="py-2.5 px-3 text-left w-48">Guru Kelas</th>
                      {masterSlots.map((slotKey) => {
                        const { title, sub } = getMasterSlotLabel(slotKey, day);
                        const isKlinikCol =
                          ((day === 'ISNIN' || day === 'SELASA') && slotKey === 'W11') ||
                          (day === 'JUMAAT' && slotKey === 'W8');
                        const isTasmikCol = slotKey === 'TASMIK';
                        return (
                          <th
                            key={slotKey}
                            className={`py-2 px-1 border-l border-slate-800 ${
                              slotKey === 'REHAT'
                                ? 'bg-amber-950/40 text-amber-300 w-16'
                                : slotKey === 'MEMBACA'
                                ? 'bg-indigo-950/40 text-indigo-300 w-20'
                                : isTasmikCol
                                ? 'bg-emerald-950/40 text-emerald-300 w-20'
                                : isKlinikCol
                                ? 'bg-teal-950/30 text-teal-300 w-20'
                                : 'w-20'
                            }`}
                          >
                            <div className="font-bold text-slate-300">{title}</div>
                            {sub && (
                              <div
                                className={`text-[8px] font-mono leading-tight whitespace-pre-line ${
                                  isTasmikCol
                                    ? 'text-emerald-400 font-bold'
                                    : 'text-slate-400 font-normal'
                                }`}
                              >
                                {sub}
                              </div>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 font-mono">
                    {[1, 2, 3, 4, 5, 6].map((grade) => {
                      const classTeacherFull = resolveTeacherFullDisplay(
                        classTeachers[grade],
                        teacherMapping.list
                      );
                      return (
                        <tr key={grade} className="hover:bg-slate-800/30 transition">
                          <td className="py-2.5 px-3 font-sans font-black text-white bg-slate-950/70 border-r border-slate-800">
                            <div className="flex items-center gap-1.5">
                              <span>Tahun {grade}</span>
                              <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold ${
                                isKP(grade) ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-slate-800 text-slate-400'
                              }`}>
                                {isKP(grade) ? 'KP' : 'KSSR'}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-sans text-xs font-bold text-slate-100 border-r border-slate-800 break-words leading-snug" title={classTeacherFull}>
                            {classTeacherFull}
                          </td>

                          {masterSlots.map((slotKey) => {
                            if (slotKey === 'REHAT') {
                              return (
                                <td
                                  key={slotKey}
                                  className="py-2 px-1 text-center bg-amber-950/20 text-amber-400/80 font-bold text-[10px] border-l border-slate-800 select-none"
                                >
                                  REHAT
                                </td>
                              );
                            }

                            const targetSlotId = getMasterTargetSlotId(grade, slotKey, day);
                            if (!targetSlotId) {
                              return (
                                <td
                                  key={slotKey}
                                  className="py-2 px-1 text-center bg-slate-950/40 text-slate-700 font-bold text-[10px] border-l border-slate-800 select-none"
                                >
                                  -
                                </td>
                              );
                            }

                            const cell = schedule[grade]?.[day]?.[targetSlotId];
                            const friPkarCell =
                              grade === 1 && day === 'JUMAAT' && targetSlotId === 'W5'
                                ? schedule[1]?.['JUMAAT']?.['PKAR']
                                : null;
                            const isLockedSlot =
                              targetSlotId === 'REHAT' ||
                              targetSlotId === 'PKAR' ||
                              (grade === 1 && day !== 'JUMAAT' && targetSlotId === 'W5') ||
                              (day === 'SELASA' && targetSlotId === 'W1');
                            const isCellDraggable = Boolean(cell) && !isLockedSlot;
                            const cellKey = `m_${grade}_${day}_${targetSlotId}`;
                            const radar = activeDragLesson ? radarMap.get(`${grade}_${day}_${targetSlotId}`) : undefined;
                            const isRadarHighlight = Boolean(radar && !radar.locked && !radar.differentGrade);
                            const isDropAllowed = !isLockedSlot && (!radar || (!radar.differentGrade && !radar.locked));

                            // Check collision
                            const hasClash = clashes.some(
                              (c) =>
                                (c.gradeA === grade && c.day === day && c.slotA === targetSlotId) ||
                                (c.gradeB === grade && c.day === day && c.slotB === targetSlotId)
                            );
                            const isConsecutiveFiveFatigue =
                              consecutiveFatigueAudit.consecutiveFiveCellKeys.has(
                                `${grade}_${day}_${targetSlotId}`
                              );
                            const isCrossRecessCell =
                              consecutiveFatigueAudit.crossRecessCellKeys.has(
                                `${grade}_${day}_${targetSlotId}`
                              );

                            const displayTeacherCode = getCanonicalCellDisplayTeacherCode(cell);
                            const teacherLabel = getTeacherLabel(displayTeacherCode);
                            const teacherNameOnly = resolveTeacherNameOnly(
                              displayTeacherCode,
                              teacherMapping.list
                            );

                            return (
                              <td
                                key={slotKey}
                                draggable={isCellDraggable}
                                title={
                                  isRadarHighlight && !radar?.valid
                                    ? radar?.clashLabel || radar?.reason
                                    : isCrossRecessCell
                                    ? 'Pelanggaran Keras: Blok 2/3 waktu terpecah merentasi Rehat!'
                                    : isConsecutiveFiveFatigue
                                    ? 'Pelanggaran Keras: Guru mengajar ≥5 waktu berturut-turut dalam separuh hari!'
                                    : teacherNameOnly
                                    ? `${cell?.subjectCode || ''} — ${teacherNameOnly} (${teacherLabel})`
                                    : undefined
                                }
                                onDragStart={(e) => {
                                  if (!isCellDraggable || !cell) return;
                                  setDragSource({ grade, day, slotId: targetSlotId });
                                  setActiveDragLesson({
                                    grade,
                                    subjectId: cell.subjectId,
                                    subjectCode: cell.subjectCode,
                                    subjectName: cell.subjectName,
                                    teacherCode: cell.teacherCode,
                                    secondaryTeacherCode: cell.secondaryTeacherCode,
                                    isCoTeaching: cell.isCoTeaching,
                                    isPemulihan: cell.isPemulihan,
                                    pemulihanTeacherCode: cell.pemulihanTeacherCode,
                                    pemulihanManualOverride: cell.pemulihanManualOverride,
                                    fromSlot: { grade, day, slotId: targetSlotId },
                                  });
                                  e.dataTransfer.setData('application/timetable-cell', JSON.stringify({ grade, day, slotId: targetSlotId }));
                                  e.dataTransfer.effectAllowed = 'move';
                                }}
                                onDragEnd={clearAllDragStates}
                                onDragOver={(e) => {
                                  if (isDropAllowed) {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                    if (dragOverCellKey !== cellKey) setDragOverCellKey(cellKey);
                                  }
                                }}
                                onDragLeave={() => {
                                  if (dragOverCellKey === cellKey) setDragOverCellKey(null);
                                }}
                                onDrop={(e) => {
                                  handleCellDrop(grade, day, targetSlotId, e);
                                }}
                                onClick={() => handleOpenEdit(grade, day, targetSlotId)}
                                className={`py-2 px-1 text-center border-l border-slate-800/80 transition relative group ${
                                  isCellDraggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                                } ${
                                  dragOverCellKey === cellKey
                                    ? isRadarHighlight && !radar?.valid
                                      ? 'ring-2 ring-rose-400 bg-rose-900/60 z-10'
                                      : 'ring-2 ring-emerald-400 bg-emerald-900/50 z-10'
                                    : isRadarHighlight
                                    ? radar?.valid
                                      ? 'ring-1 ring-emerald-500/80 bg-emerald-950/35 hover:bg-emerald-900/50'
                                      : 'bg-rose-950/75 ring-1 ring-rose-500/90'
                                    : hasClash || isCrossRecessCell || isConsecutiveFiveFatigue
                                    ? 'bg-rose-950/85 ring-2 ring-rose-500 hover:bg-rose-900/70'
                                    : cell
                                    ? grade === 1 && day !== 'JUMAAT' && targetSlotId === 'W5'
                                      ? 'bg-emerald-950/40 hover:bg-emerald-900/50'
                                      : targetSlotId === 'MEMBACA'
                                      ? 'bg-indigo-950/40 hover:bg-indigo-900/50'
                                      : 'bg-slate-800/60 hover:bg-slate-700/60'
                                    : timetableValidation.emptyRegularSlotKeys.has(`${grade}_${day}_${targetSlotId}`)
                                    ? 'bg-rose-950/40 ring-1 ring-inset ring-rose-500/70 hover:bg-rose-900/40'
                                    : 'hover:bg-slate-800/30'
                                }`}
                              >
                                {cell ? (
                                  <div className="space-y-0.5">
                                    <div className="font-sans font-black text-xs text-white flex items-center justify-center gap-1">
                                      {(targetSlotId === 'TASMIK' || cell.subjectCode?.toUpperCase() === 'TASMIK') && (
                                        <GripVertical className="w-2.5 h-2.5 text-emerald-400/80 shrink-0" />
                                      )}
                                      <span className="truncate max-w-[68px]">{cell.subjectCode}</span>
                                      {cell.isCoTeaching && (
                                        <span className="text-[8px] text-purple-400 font-bold">(Co)</span>
                                      )}
                                    </div>
                                    {cell.subjectCode !== 'PN' && (
                                      <div className="space-y-0.2">
                                        <div className={`text-[10px] font-bold leading-tight break-words ${
                                          cell.isAutoPKAR ? 'text-emerald-300' : (isConsecutiveFiveFatigue || isCrossRecessCell) ? 'text-rose-200' : 'text-blue-300'
                                        }`}>
                                          {teacherLabel}
                                        </div>
                                        {teacherNameOnly && (
                                          <div className="text-[9px] font-sans font-semibold text-slate-200 leading-tight break-words">
                                            {teacherNameOnly}
                                          </div>
                                        )}
                                        {(targetSlotId === 'TASMIK' || cell.subjectCode?.toUpperCase() === 'TASMIK') && cell.teacherCode?.trim() && (
                                          <div className="text-[8px] font-bold text-emerald-300 leading-tight">
                                            {normalizeTasmikTimeForDisplay(cell.customTime, day)} ({getTasmikDurationInfo(cell.customTime, day).label})
                                          </div>
                                        )}
                                      </div>
                                    )}
                                    {(isCrossRecessCell || isConsecutiveFiveFatigue) && (
                                      <div className="flex flex-wrap justify-center gap-0.5">
                                        {isCrossRecessCell && (
                                          <span className="inline-block px-1 py-0.2 rounded text-[7px] font-black uppercase tracking-tight bg-rose-600/80 border border-rose-400 text-white">
                                            Rentas Rehat
                                          </span>
                                        )}
                                        {isConsecutiveFiveFatigue && (
                                          <span className="inline-block px-1 py-0.2 rounded text-[7px] font-black uppercase tracking-tight bg-rose-600/80 border border-rose-400 text-white">
                                            ≥5w Berturut
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    {cell.isPemulihan && (() => {
                                      const pemTeacher = resolveCellPemulihanTeacher(cell, guruPemulihanCode);
                                      const pemTag = resolvePemulihanTagFromSubject(cell.subjectCode, cell.pemulihanSubjectCode);
                                      return (
                                        <div>
                                          <span className="inline-block px-1 py-0.2 rounded text-[7px] font-black uppercase tracking-tight bg-emerald-600 text-white">
                                            {pemTag.code}
                                            {pemTeacher ? ` (${getTeacherLabel(pemTeacher)})` : ''}
                                          </span>
                                        </div>
                                      );
                                    })()}
                                    {friPkarCell && (
                                      <div className="pt-0.5">
                                        <span className="inline-block px-1 py-0.2 rounded text-[7px] font-black tracking-tight bg-emerald-900/80 border border-emerald-500/50 text-emerald-200">
                                          PKAR 09:30 ({getTeacherLabel(friPkarCell.teacherCode || 'JW')})
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                ) : timetableValidation.emptyRegularSlotKeys.has(`${grade}_${day}_${targetSlotId}`) ? (
                                  <span className="text-[10px] font-black uppercase tracking-tight text-rose-300">
                                    Kosong
                                  </span>
                                ) : (
                                  <span className="text-slate-600 text-xs">-</span>
                                )}

                                {isRadarHighlight && !radar?.valid && (
                                  <div className="mt-0.5 text-[8px] font-sans font-bold text-rose-300 leading-tight truncate px-0.5">
                                    {radar?.workloadExceeded
                                      ? 'Had 8w'
                                      : radar?.ruleViolation === 'CROSS_RECESS'
                                      ? 'Rentas Rehat'
                                      : radar?.ruleViolation === 'CONSECUTIVE_6'
                                      ? '≥6w'
                                      : radar?.ruleViolation === 'PJ_RULE'
                                      ? 'Aturan PJ'
                                      : 'Bertembung'}
                                  </div>
                                )}

                                {isCellDraggable && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleParkCellToDock(grade, day, targetSlotId);
                                    }}
                                    title="Keluarkan ke Kotak Belum Dijadualkan"
                                    className="opacity-0 group-hover:opacity-100 absolute top-1 left-1 text-amber-400 hover:text-amber-300 cursor-pointer"
                                  >
                                    <ArrowDownToLine className="w-2.5 h-2.5" />
                                  </button>
                                )}

                                <div className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 text-slate-400">
                                  <Edit3 className="w-2.5 h-2.5" />
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      ) : (
        /* ========================================================================= */
        /* 2. SINGLE-GRADE TIMETABLE VIEW (Tahun 1, 2, 3, etc.)                      */
        /* ========================================================================= */
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl overflow-x-auto">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-800">
            <h3 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-400" />
              <span>Matriks Waktu Mengajar Mingguan (Tahun {selectedGrade})</span>
            </h3>
            <span className="text-[11px] text-slate-400">
              * Klik mana-mana petak untuk mengubah subjek atau guru secara manual
            </span>
          </div>

          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-950 text-slate-300 font-black text-[11px] uppercase border-b border-slate-800 text-center">
                <th className="py-3 px-3 text-left w-24">Hari</th>
                {getGradeDaySlots(selectedGrade, 'ISNIN', academicYear).map((s) => (
                  <th
                    key={s.slotId}
                    className={`py-2 px-1 border-l border-slate-800 ${
                      s.isRecess
                        ? 'bg-amber-950/40 text-amber-300'
                        : s.slotId === 'MEMBACA'
                        ? 'bg-indigo-950/40 text-indigo-300'
                        : selectedGrade === 1 && s.slotId === 'W5'
                        ? 'bg-emerald-950/40 text-emerald-300'
                        : ''
                    }`}
                  >
                    <div className="font-bold text-slate-300">
                      {s.slotId === 'MEMBACA' ? 'Membaca / Kerohanian' : s.label}
                    </div>
                    <div className="text-[9px] font-mono text-slate-400 font-normal">
                      {s.startTime} - {s.endTime}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 font-mono">
              {DAYS_OF_WEEK.map((day) => {
                const headerSlots = getGradeDaySlots(selectedGrade, 'ISNIN', academicYear);
                const daySlots = getGradeDaySlots(selectedGrade, day, academicYear);
                return (
                  <tr key={day} className="hover:bg-slate-800/30 transition">
                    <td className="py-3 px-3 font-sans font-black text-white bg-slate-950/70 border-r border-slate-800">
                      {day}
                    </td>
                    {headerSlots.map((headerSlot) => {
                      const slot =
                        headerSlot.startMinutes >= 615
                          ? daySlots.find(
                              (s) =>
                                !s.isRecess &&
                                s.startMinutes === headerSlot.startMinutes &&
                                s.endMinutes === headerSlot.endMinutes
                            )
                          : daySlots.find((s) => s.slotId === headerSlot.slotId);
                      if (!slot) {
                        return (
                          <td
                            key={headerSlot.slotId}
                            className="py-2 px-1 text-center bg-slate-950/40 text-slate-700 font-bold text-xs border-l border-slate-800 select-none"
                          >
                            -
                          </td>
                        );
                      }
                      if (slot.isRecess) {
                        return (
                          <td
                            key={headerSlot.slotId}
                            className="py-2 px-1 text-center bg-amber-950/20 text-amber-400/80 font-bold text-[10px] border-l border-slate-800 select-none"
                          >
                            REHAT
                          </td>
                        );
                      }

                      const cell = schedule[selectedGrade]?.[day]?.[slot.slotId];
                      const friPkarCell =
                        selectedGrade === 1 && day === 'JUMAAT' && slot.slotId === 'W5'
                          ? schedule[1]?.['JUMAAT']?.['PKAR']
                          : null;
                      // Only Tahun 1 Isn-Kha W5 (Klinik+PKAR), PKAR, REHAT, and SELASA W1 PN are locked; TASMIK & MEMBACA are unlocked for editing/dragging
                      const isLocked =
                        (selectedGrade === 1 && day !== 'JUMAAT' && slot.slotId === 'W5') ||
                        slot.slotId === 'PKAR' ||
                        slot.isRecess ||
                        (day === 'SELASA' && slot.slotId === 'W1');
                      const isCellDraggable = Boolean(cell) && !slot.isRecess && !isLocked;
                      const cellKey = `s_${selectedGrade}_${day}_${slot.slotId}`;
                      const radar = activeDragLesson ? radarMap.get(`${selectedGrade}_${day}_${slot.slotId}`) : undefined;
                      const isRadarHighlight = Boolean(radar && !radar.locked && !radar.differentGrade);
                      const isDropAllowed = !slot.isRecess && !isLocked && (!radar || (!radar.differentGrade && !radar.locked));
                      
                      // Check if this slot has a clash
                      const hasClash = clashes.some(
                        (c) =>
                          (c.gradeA === selectedGrade && c.day === day && c.slotA === slot.slotId) ||
                          (c.gradeB === selectedGrade && c.day === day && c.slotB === slot.slotId)
                      );
                      const isConsecutiveFiveFatigue =
                        consecutiveFatigueAudit.consecutiveFiveCellKeys.has(
                          `${selectedGrade}_${day}_${slot.slotId}`
                        );
                      const isCrossRecessCell =
                        consecutiveFatigueAudit.crossRecessCellKeys.has(
                          `${selectedGrade}_${day}_${slot.slotId}`
                        );

                      const displayTeacherCode = getCanonicalCellDisplayTeacherCode(cell);
                      const teacherLabel = getTeacherLabel(displayTeacherCode);
                      const teacherNameOnly = resolveTeacherNameOnly(
                        displayTeacherCode,
                        teacherMapping.list
                      );

                      return (
                        <td
                          key={headerSlot.slotId}
                          draggable={isCellDraggable}
                          title={
                            isRadarHighlight && !radar?.valid
                              ? radar?.clashLabel || radar?.reason
                              : isCrossRecessCell
                              ? 'Pelanggaran Keras: Blok 2/3 waktu terpecah merentasi Rehat!'
                              : isConsecutiveFiveFatigue
                              ? 'Pelanggaran Keras: Guru mengajar ≥5 waktu berturut-turut dalam separuh hari!'
                              : teacherNameOnly
                              ? `${cell?.subjectCode || ''} — ${teacherNameOnly} (${teacherLabel})`
                              : undefined
                          }
                          onDragStart={(e) => {
                            if (!isCellDraggable || !cell) return;
                            setDragSource({ grade: selectedGrade, day, slotId: slot.slotId });
                            setActiveDragLesson({
                              grade: selectedGrade,
                              subjectId: cell.subjectId,
                              subjectCode: cell.subjectCode,
                              subjectName: cell.subjectName,
                              teacherCode: cell.teacherCode,
                              secondaryTeacherCode: cell.secondaryTeacherCode,
                              isCoTeaching: cell.isCoTeaching,
                              isPemulihan: cell.isPemulihan,
                              pemulihanTeacherCode: cell.pemulihanTeacherCode,
                              pemulihanManualOverride: cell.pemulihanManualOverride,
                              fromSlot: { grade: selectedGrade, day, slotId: slot.slotId },
                            });
                            e.dataTransfer.setData('application/timetable-cell', JSON.stringify({ grade: selectedGrade, day, slotId: slot.slotId }));
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragEnd={clearAllDragStates}
                          onDragOver={(e) => {
                            if (isDropAllowed) {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverCellKey !== cellKey) setDragOverCellKey(cellKey);
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOverCellKey === cellKey) setDragOverCellKey(null);
                          }}
                          onDrop={(e) => {
                            handleCellDrop(selectedGrade, day, slot.slotId, e);
                          }}
                          onClick={() => handleOpenEdit(selectedGrade, day, slot.slotId)}
                          className={`py-2 px-1 text-center border-l border-slate-800/80 transition relative group ${
                            isCellDraggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                          } ${
                            dragOverCellKey === cellKey
                              ? isRadarHighlight && !radar?.valid
                                ? 'ring-2 ring-rose-400 bg-rose-900/60 z-10'
                                : 'ring-2 ring-emerald-400 bg-emerald-900/50 z-10'
                              : isRadarHighlight
                              ? radar?.valid
                                ? 'ring-1 ring-emerald-500/80 bg-emerald-950/35 hover:bg-emerald-900/50'
                                : 'bg-rose-950/75 ring-1 ring-rose-500/90'
                              : hasClash || isCrossRecessCell || isConsecutiveFiveFatigue
                              ? 'bg-rose-950/85 ring-2 ring-rose-500 hover:bg-rose-900/70'
                              : cell
                              ? isLocked
                                ? 'bg-blue-950/50'
                                : 'bg-slate-800/60 hover:bg-slate-700/60'
                              : timetableValidation.emptyRegularSlotKeys.has(`${selectedGrade}_${day}_${slot.slotId}`)
                              ? 'bg-rose-950/40 ring-1 ring-inset ring-rose-500/70 hover:bg-rose-900/40'
                              : 'hover:bg-slate-800/30'
                          }`}
                        >
                          {cell ? (
                            <div className="space-y-0.5">
                              <div className="font-sans font-black text-xs text-white flex items-center justify-center gap-1">
                                {(slot.slotId === 'TASMIK' || cell.subjectCode?.toUpperCase() === 'TASMIK') && (
                                  <GripVertical className="w-2.5 h-2.5 text-emerald-400/80 shrink-0" />
                                )}
                                <span>{cell.subjectCode}</span>
                                {cell.isCoTeaching && (
                                  <span className="text-[8px] text-purple-400 font-bold">(Co)</span>
                                )}
                              </div>
                              {cell.subjectCode !== 'PN' && (
                                <div className="space-y-0.2">
                                  <div className={`text-[10px] font-bold leading-tight break-words ${
                                    (isConsecutiveFiveFatigue || isCrossRecessCell) ? 'text-rose-200' : 'text-blue-300'
                                  }`}>
                                    {teacherLabel}
                                  </div>
                                  {teacherNameOnly && (
                                    <div className="text-[9px] font-sans font-semibold text-slate-200 leading-tight break-words">
                                      {teacherNameOnly}
                                    </div>
                                  )}
                                  {(slot.slotId === 'TASMIK' || cell.subjectCode?.toUpperCase() === 'TASMIK') && cell.teacherCode?.trim() && (
                                    <div className="text-[8px] font-bold text-emerald-300 leading-tight">
                                      {normalizeTasmikTimeForDisplay(cell.customTime, day)} ({getTasmikDurationInfo(cell.customTime, day).label})
                                    </div>
                                  )}
                                </div>
                              )}
                              {(isCrossRecessCell || isConsecutiveFiveFatigue) && (
                                <div className="flex flex-wrap justify-center gap-0.5">
                                  {isCrossRecessCell && (
                                    <span className="inline-block px-1 py-0.2 rounded text-[7px] font-black uppercase tracking-tight bg-rose-600/80 border border-rose-400 text-white">
                                      Rentas Rehat
                                    </span>
                                  )}
                                  {isConsecutiveFiveFatigue && (
                                    <span className="inline-block px-1 py-0.2 rounded text-[7px] font-black uppercase tracking-tight bg-rose-600/80 border border-rose-400 text-white">
                                      ≥5w Berturut
                                    </span>
                                  )}
                                </div>
                              )}
                              {selectedGrade === 1 && day === 'JUMAAT' && ['W1', 'W2', 'W3', 'W4', 'W5'].includes(slot.slotId) && (
                                <div className="text-[8px] font-mono text-slate-400">
                                  {slot.startTime}-{slot.endTime}
                                </div>
                              )}
                              {cell.isPemulihan && (() => {
                                const pemTeacher = resolveCellPemulihanTeacher(cell, guruPemulihanCode);
                                const pemTag = resolvePemulihanTagFromSubject(cell.subjectCode, cell.pemulihanSubjectCode);
                                return (
                                  <div>
                                    <span className="inline-block px-1 py-0.2 rounded text-[7px] font-black uppercase tracking-tight bg-emerald-600 text-white">
                                      {pemTag.code}
                                      {pemTeacher ? ` (${getTeacherLabel(pemTeacher)})` : ''}
                                    </span>
                                  </div>
                                );
                              })()}
                              {friPkarCell && (
                                <div className="pt-0.5">
                                  <span className="inline-block px-1 py-0.2 rounded text-[7px] font-black tracking-tight bg-emerald-900/80 border border-emerald-500/50 text-emerald-200">
                                    PKAR 09:30–09:45 · {getTeacherLabel(friPkarCell.teacherCode || 'JW')} (0.5w)
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : timetableValidation.emptyRegularSlotKeys.has(`${selectedGrade}_${day}_${slot.slotId}`) ? (
                            <span className="text-[10px] font-black uppercase tracking-tight text-rose-300">
                              Kosong
                            </span>
                          ) : (
                            <span className="text-slate-600 text-xs">-</span>
                          )}

                          {isRadarHighlight && !radar?.valid && (
                            <div className="mt-0.5 text-[8px] font-sans font-bold text-rose-300 leading-tight truncate px-0.5">
                              {radar?.workloadExceeded ? 'Had 8w' : 'Bertembung'}
                            </div>
                          )}

                          {isCellDraggable && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleParkCellToDock(selectedGrade, day, slot.slotId);
                              }}
                              title="Keluarkan ke Kotak Belum Dijadualkan"
                              className="opacity-0 group-hover:opacity-100 absolute top-1 left-1 text-amber-400 hover:text-amber-300 cursor-pointer"
                            >
                              <ArrowDownToLine className="w-2.5 h-2.5" />
                            </button>
                          )}

                          <div className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 text-slate-400">
                            <Edit3 className="w-2.5 h-2.5" />
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit Cell Modal */}
      {editingCell && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-base font-black text-white uppercase tracking-wider">
                Sunting Petak Jadual (T.{editingCell.grade} · {editingCell.day} · {editingCell.slotId})
              </h3>
              <button
                onClick={() => setEditingCell(null)}
                className="text-slate-400 hover:text-white text-xs font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {(editingCell.slotId === 'TASMIK' || editSubjectCode.toUpperCase() === 'TASMIK') && (
                <div className="p-3 rounded-2xl bg-emerald-950/50 border border-emerald-600/50 text-emerald-300 text-xs space-y-2">
                  <div className="flex items-center gap-1.5 font-black text-emerald-200 uppercase tracking-wider text-[11px]">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>Slot Khas Tasmik ({editingCell.day} · {getTasmikTimeLabelForDay(editingCell.day)})</span>
                  </div>
                  <p className="text-[11px] text-emerald-300/90 leading-relaxed font-sans">
                    Waktu Tasmik pada <strong>{editingCell.day}</strong> berlangsung antara <strong>{getTasmikTimeLabelForDay(editingCell.day)}</strong> (Isnin–Selasa 14:30–15:30 · Rabu–Khamis 14:15–15:15). Ustaz/Ustazah boleh mengajar gabungan berbilang kelas secara serentak tanpa amaran pertembungan waktu.
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] font-bold text-emerald-200 uppercase mr-1">Masa:</span>
                    {getTasmikTimePresetsForDay(editingCell.day).map(({ preset, label }) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setEditCustomTime(preset)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                          editCustomTime === preset
                            ? 'bg-emerald-600 border-emerald-400 text-white'
                            : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-emerald-500'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {editingCell.slotId === 'MEMBACA' ? (
                <>
                  <div className="p-3 rounded-2xl bg-indigo-950/50 border border-indigo-600/50 text-indigo-300 text-xs space-y-2">
                    <div className="flex items-center gap-1.5 font-black text-indigo-200 uppercase tracking-wider text-[11px]">
                      <CheckCircle2 className="w-4 h-4 text-indigo-400" />
                      <span>Program Pagi T1–T6 (07:00 – 07:15 · 0 Waktu)</span>
                    </div>
                    <p className="text-[11px] text-indigo-300/90 leading-relaxed font-sans">
                      Isnin–Khamis untuk Program Membaca dan Jumaat untuk Kelas Kerohanian. Boleh tukar nama program dan lantik sehingga 3 orang guru bertugas serentak (tidak dikira waktu mengajar).
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {[
                        { label: 'Program Membaca', code: 'MEMBACA' },
                        { label: 'Kelas Kerohanian', code: 'KEROHANIAN' },
                        { label: 'Program Nilai Murni', code: 'NILAI' },
                      ].map((preset) => (
                        <button
                          key={preset.code}
                          type="button"
                          onClick={() => {
                            setEditSubjectName(preset.label);
                            setEditSubjectCode(preset.code);
                          }}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                            editSubjectCode.toUpperCase() === preset.code
                              ? 'bg-indigo-600 border-indigo-400 text-white'
                              : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-indigo-500'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-slate-400 font-bold mb-1 uppercase text-[10px]">
                        Nama Program (Boleh Diubah):
                      </label>
                      <input
                        type="text"
                        value={editSubjectName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditSubjectName(val);
                          setEditSubjectCode(deriveShortCodeFromProgramName(val));
                        }}
                        placeholder="cth: Kelas Kerohanian"
                        className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 font-bold mb-1 uppercase text-[10px]">
                        Kod Petak:
                      </label>
                      <input
                        type="text"
                        maxLength={12}
                        value={editSubjectCode}
                        onChange={(e) => setEditSubjectCode(e.target.value.toUpperCase())}
                        placeholder="MEMBACA"
                        className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-black uppercase outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={applyMembacaNameAllDays}
                      onChange={(e) => setApplyMembacaNameAllDays(e.target.checked)}
                      className="w-4 h-4 rounded text-indigo-500 focus:ring-indigo-400 bg-slate-900 border-slate-700 cursor-pointer"
                    />
                    <span className="text-[11px] font-semibold">
                      {editingCell.day === 'JUMAAT'
                        ? `Terapkan tetapan Kelas Kerohanian Tahun ${editingCell.grade} ini`
                        : `Terapkan nama & kod program ini ke semua hari Isnin–Khamis (Tahun ${editingCell.grade})`}
                    </span>
                  </label>

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <label className="text-slate-400 font-bold uppercase text-[10px] flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Guru Bertugas (Maksimum 3 Orang):</span>
                      </label>
                      <span className="text-[10px] font-mono text-indigo-300 font-bold">
                        {editMembacaTeachers.filter(Boolean).length}/3 dipilih
                      </span>
                    </div>

                    {[0, 1, 2].map((slotIdx) => {
                      const otherSelected = new Set(
                        editMembacaTeachers.filter((code, idx) => idx !== slotIdx && Boolean(code))
                      );
                      return (
                        <div key={slotIdx} className="flex items-center gap-2">
                          <span className="w-16 shrink-0 text-[10px] font-bold text-slate-400 uppercase">
                            Guru {slotIdx + 1}{slotIdx > 0 ? ' (Opt)' : ''}:
                          </span>
                          <select
                            value={editMembacaTeachers[slotIdx]}
                            onChange={(e) => {
                              const next: [string, string, string] = [...editMembacaTeachers] as [string, string, string];
                              next[slotIdx] = e.target.value;
                              setEditMembacaTeachers(next);
                            }}
                            className="flex-1 p-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold outline-none focus:border-indigo-500 cursor-pointer"
                          >
                            <option value="">-- Tiada / Kosong --</option>
                            {teacherMapping.list.map((t, idx) => (
                              <option
                                key={`${t.code}_${t.id}_${idx}`}
                                value={t.code}
                                disabled={otherSelected.has(t.code)}
                              >
                                [{t.num}] {t.code} - {t.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-slate-400 font-bold mb-1 uppercase text-[10px]">
                      Mata Pelajaran:
                    </label>
                    <select
                      value={editSubjectCode}
                      onChange={(e) => setEditSubjectCode(e.target.value)}
                      className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="">-- Kosong / Tiada Subjek --</option>
                      <option value="TASMIK">TASMIK - Program Tasmik ({getTasmikTimeLabelForDay(editingCell.day)})</option>
                      {editingCell.slotId !== 'TASMIK' && (
                        <>
                          {editingCell.grade === 1 && editingCell.slotId === 'W5' && (
                            <>
                              <option value="KLIBM+PKAR">KLIBM+PKAR - Klinik BM + Pembentukan Karakter</option>
                              <option value="KLIBI+PKAR">KLIBI+PKAR - Klinik BI + Pembentukan Karakter</option>
                              <option value="KLIMT+PKAR">KLIMT+PKAR - Klinik MT + Pembentukan Karakter</option>
                              <option value="KLISN+PKAR">KLISN+PKAR - Klinik SN + Pembentukan Karakter</option>
                              <option value="KLIBC+PKAR">KLIBC+PKAR - Klinik BC + Pembentukan Karakter</option>
                            </>
                          )}
                          {matrixData.map((r) => (
                            <option key={r.id} value={r.subjectCode}>
                              {r.subjectCode} - {r.subjectName} ({r.periods[editingCell.grade] || 0} waktu)
                            </option>
                          ))}
                        </>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 font-bold mb-1 uppercase text-[10px]">
                      Guru Mengajar:
                    </label>
                    <select
                      value={editTeacherCode}
                      onChange={(e) => setEditTeacherCode(e.target.value)}
                      className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-bold outline-none focus:border-blue-500 cursor-pointer"
                    >
                      <option value="">-- Kosongkan Guru --</option>
                      {editTeacherCode &&
                        !teacherMapping.list.some((t) => t.code === editTeacherCode) && (
                          <option value={editTeacherCode}>{editTeacherCode}</option>
                        )}
                      {teacherMapping.list.map((t, idx) => (
                        <option key={`${t.code}_${t.id}_${idx}`} value={t.code}>
                          [{t.num}] {t.code} - {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>

            {workloadAlert && (
              <div className="p-3 rounded-2xl bg-rose-950/90 border border-rose-600 text-rose-200 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="font-mono text-[11px]">{workloadAlert}</div>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-800 gap-2">
              <button
                onClick={handleClearCell}
                className="flex items-center gap-1.5 px-3 py-2 bg-rose-950/60 hover:bg-rose-900 border border-rose-800 text-rose-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Padam Petak
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setWorkloadAlert(null);
                    setConfirmForceModalSave(false);
                    setEditingCell(null);
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
                >
                  Batal
                </button>
                {confirmForceModalSave ? (
                  <button
                    onClick={() => handleSaveCell(true)}
                    className="flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold uppercase transition cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" /> Simpan Paksa (Ada Konflik)
                  </button>
                ) : (
                  <button
                    onClick={() => handleSaveCell(false)}
                    className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold uppercase transition cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Simpan
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
