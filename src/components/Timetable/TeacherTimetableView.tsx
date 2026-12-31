import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  DayOfWeek,
  DAYS_OF_WEEK,
  ScheduleGrid,
} from './types';
import { SubjectAllocationRow } from './SchoolTimetableMatrix';
import {
  OPTION_A_COLUMNS,
  REHAT_VERTICAL_LETTER,
  TeacherDirectoryEntry,
  buildTeacherOptionAMatrix,
  formatKemaskiniDate,
  formatPenggalSesi,
  getDesignatedPemulihanTeacherCode,
} from '../../utils/lampiranData';
import {
  PrasekolahTimeBlock,
  PrasekolahTimetableDoc,
  isPiPmBlock,
  parseTimeStringToMinutes,
} from '../../utils/prasekolahTimetable';
import {
  exportSingleTeacherToExcel,
  exportAllTeachersTimetablesZip,
} from '../../utils/timetableExport';
import {
  downloadStandalonePrintHtml,
  triggerSmartPrint,
} from '../../utils/oprPrintHelper';
import {
  Printer,
  FileSpreadsheet,
  Download,
  Search,
  Archive,
  CheckCircle2,
  X,
} from 'lucide-react';
import { useSchoolTenant } from '../../contexts/SchoolTenantContext';

interface TeacherPrasekolahSummary {
  hasBlocks: boolean;
  isDesignatedPraTeacher: boolean;
  className: string;
  ppmName: string;
  blocksByDay: Record<DayOfWeek, PrasekolahTimeBlock[]>;
  dailyLoads: Record<DayOfWeek, number>;
  totalWaktu: number;
  totalMinit: number;
  analysisRows: Array<{
    bil: number;
    activityName: string;
    learningArea: string;
    bilWaktu: number;
    minit: number;
  }>;
}

function doesPraTeacherMatch(rawCode: string | undefined, targetUpper: string): boolean {
  if (!rawCode || !targetUpper) return false;
  return rawCode
    .toUpperCase()
    .split(/[/,&+]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(targetUpper);
}

function buildTeacherPrasekolahSummary(
  prasekolahDoc: PrasekolahTimetableDoc | null | undefined,
  teacherCode: string
): TeacherPrasekolahSummary {
  const targetUpper = (teacherCode || '').trim().toUpperCase();
  const emptyDays: Record<DayOfWeek, PrasekolahTimeBlock[]> = {
    ISNIN: [],
    SELASA: [],
    RABU: [],
    KHAMIS: [],
    JUMAAT: [],
  };
  const dailyLoads: Record<DayOfWeek, number> = {
    ISNIN: 0,
    SELASA: 0,
    RABU: 0,
    KHAMIS: 0,
    JUMAAT: 0,
  };

  if (!prasekolahDoc || !targetUpper) {
    return {
      hasBlocks: false,
      isDesignatedPraTeacher: false,
      className: 'Prasekolah',
      ppmName: '',
      blocksByDay: emptyDays,
      dailyLoads,
      totalWaktu: 0,
      totalMinit: 0,
      analysisRows: [],
    };
  }

  const designatedUpper = (prasekolahDoc.guruPrasekolahCode || '').trim().toUpperCase();
  const isDesignatedPraTeacher = Boolean(designatedUpper && designatedUpper === targetUpper);
  const grouped = new Map<string, { activityName: string; learningArea: string; bilWaktu: number; minit: number }>();

  let hasBlocks = false;
  let totalWaktu = 0;
  let totalMinit = 0;

  DAYS_OF_WEEK.forEach((day) => {
    const dayBlocks = prasekolahDoc.blocks?.[day] || [];
    dayBlocks.forEach((block) => {
      const effectiveTeacher = (block.teacherCode || prasekolahDoc.guruPrasekolahCode || '').trim();
      if (!doesPraTeacherMatch(effectiveTeacher, targetUpper)) return;
      hasBlocks = true;

      // Show PI for the Islamic teacher (Muhammad Fahim) and PM for the Prasekolah homeroom teacher
      const isSplitPiPm = isPiPmBlock(block);
      const hasCoTeacher = effectiveTeacher.includes('/') || Boolean(block.piTeacherCode);
      const isPiRole = isSplitPiPm && !isDesignatedPraTeacher;
      const isPmRole = isSplitPiPm && isDesignatedPraTeacher && hasCoTeacher;
      const displayBlock: PrasekolahTimeBlock = isPiRole
        ? {
            ...block,
            activityName: 'Pendidikan Islam (PI)',
            learningArea: 'Tunjang Kerohanian · Prasekolah (PI)',
          }
        : isPmRole
        ? {
            ...block,
            activityName: 'Pendidikan Moral (PM)',
            learningArea: 'Tunjang Kerohanian · Prasekolah (PM)',
          }
        : block;

      emptyDays[day].push(displayBlock);

      if (!block.isRecess && block.requiresRelief !== false) {
        const w = block.periodEquivalent ?? 1;
        const mins = Math.max(0, (block.endMinutes || 0) - (block.startMinutes || 0)) || Math.round(w * 30);
        dailyLoads[day] += w;
        totalWaktu += w;
        totalMinit += mins;

        const key = `${displayBlock.learningArea}__${displayBlock.activityName}`;
        const prev = grouped.get(key);
        if (prev) {
          prev.bilWaktu += w;
          prev.minit += mins;
        } else {
          grouped.set(key, {
            activityName: displayBlock.activityName,
            learningArea: displayBlock.learningArea || 'Tunjang Prasekolah',
            bilWaktu: w,
            minit: mins,
          });
        }
      }
    });
  });

  const analysisRows = Array.from(grouped.values()).map((r, idx) => ({
    bil: idx + 1,
    activityName: r.activityName,
    learningArea: r.learningArea,
    bilWaktu: Math.round(r.bilWaktu * 10) / 10,
    minit: r.minit,
  }));

  return {
    hasBlocks,
    isDesignatedPraTeacher,
    className: prasekolahDoc.className || 'Prasekolah',
    ppmName: prasekolahDoc.ppmName || '',
    blocksByDay: emptyDays,
    dailyLoads,
    totalWaktu: Math.round(totalWaktu * 10) / 10,
    totalMinit,
    analysisRows,
  };
}

interface LampiranBPrintableSheetProps {
  schedule: ScheduleGrid;
  academicYear: string;
  teacher: TeacherDirectoryEntry;
  schoolName: string;
  guruPemulihanCode?: string;
  prasekolahDoc?: PrasekolahTimetableDoc | null;
  kemaskiniDate?: string;
  pageBreakClass?: string;
  sheetId?: string;
}

export const LampiranBPrintableSheet: React.FC<LampiranBPrintableSheetProps> = ({
  schedule,
  academicYear,
  teacher,
  schoolName,
  guruPemulihanCode,
  prasekolahDoc = null,
  kemaskiniDate = formatKemaskiniDate(),
  pageBreakClass = '',
  sheetId,
}) => {
  const bundle = useMemo(
    () => buildTeacherOptionAMatrix(schedule, teacher.code, academicYear, guruPemulihanCode, teacher),
    [schedule, teacher, academicYear, guruPemulihanCode]
  );

  const praSummary = useMemo(
    () => buildTeacherPrasekolahSummary(prasekolahDoc, teacher.code),
    [prasekolahDoc, teacher.code]
  );

  const nonAssemblyMainstreamRows = useMemo(
    () =>
      bundle.analysisRows.filter((row) => {
        const code = (row.subjectCode || '').trim().toUpperCase();
        return code !== 'PN' && code !== 'PERHIMPUNAN' && code !== 'MEMBACA';
      }),
    [bundle.analysisRows]
  );

  const isPurePrasekolahTeacher =
    praSummary.isDesignatedPraTeacher && nonAssemblyMainstreamRows.length === 0;

  const showMainstreamGrid =
    !praSummary.hasBlocks || (!isPurePrasekolahTeacher && bundle.totalWaktu > 0);

  // Map Prasekolah blocks directly into the main Option A columns for dual-role teachers (e.g. Muhammad Fahim)
  const inlinePraByDayAndSlot = useMemo(() => {
    const map: Record<DayOfWeek, Record<string, PrasekolahTimeBlock[]>> = {
      ISNIN: {},
      SELASA: {},
      RABU: {},
      KHAMIS: {},
      JUMAAT: {},
    };
    if (!showMainstreamGrid || !praSummary.hasBlocks) return map;

    const teachableCols = OPTION_A_COLUMNS.filter(
      (col) => !col.isRecess && !col.isMorningFixed && !col.isTasmikColumn
    ).map((col) => {
      const [sStr, eStr] = col.t2To6Time.split('-');
      return {
        slotId: col.slotId,
        startMin: parseTimeStringToMinutes(sStr, 0),
        endMin: parseTimeStringToMinutes(eStr, 0),
      };
    });

    DAYS_OF_WEEK.forEach((day) => {
      const blocks = praSummary.blocksByDay[day] || [];
      blocks.forEach((blk) => {
        if (blk.isRecess) return;
        const bStart =
          typeof blk.startMinutes === 'number' && blk.startMinutes > 0
            ? blk.startMinutes
            : parseTimeStringToMinutes(blk.startTime, 0);
        const bEnd =
          typeof blk.endMinutes === 'number' && blk.endMinutes > 0
            ? blk.endMinutes
            : parseTimeStringToMinutes(blk.endTime, 0);
        if (bEnd <= bStart) return;

        const matchedSlotIds: string[] = [];
        let bestSlotId = '';
        let bestOverlap = 0;

        teachableCols.forEach((c) => {
          const overlap = Math.min(bEnd, c.endMin) - Math.max(bStart, c.startMin);
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestSlotId = c.slotId;
          }
          if (overlap >= 15) {
            matchedSlotIds.push(c.slotId);
          }
        });

        const targets =
          matchedSlotIds.length > 0 ? matchedSlotIds : bestSlotId ? [bestSlotId] : [];
        targets.forEach((slotId) => {
          if (!map[day][slotId]) map[day][slotId] = [];
          map[day][slotId].push(blk);
        });
      });
    });

    return map;
  }, [showMainstreamGrid, praSummary]);

  const visibleMainstreamAnalysisRows = isPurePrasekolahTeacher ? [] : bundle.analysisRows;
  const displayMainstreamTotalWaktu = isPurePrasekolahTeacher ? 0 : bundle.totalWaktu;
  const displayMainstreamTotalMinit = isPurePrasekolahTeacher ? 0 : bundle.totalMinit;

  const cleanPpmDisplay = useMemo(() => {
    const raw = (praSummary.ppmName || '').trim();
    if (!raw) return '';
    return raw
      .split(/Nama\s+Guru|Nama\s+PPM|Komunikasi\s+(?:BM|BI|BC|Cina)|\s*\|\s*/i)[0]
      .replace(/\s+/g, ' ')
      .trim();
  }, [praSummary.ppmName]);

  const combinedTaughtGradesLabel = useMemo(() => {
    if (!praSummary.hasBlocks) return bundle.taughtGradesLabel;
    if (isPurePrasekolahTeacher) return praSummary.className;
    const base = (bundle.taughtGradesLabel || '').trim();
    if (!base || base === '-' || base.toLowerCase() === 'tiada') {
      return praSummary.className;
    }
    return `${base}, ${praSummary.className}`;
  }, [bundle.taughtGradesLabel, praSummary, isPurePrasekolahTeacher]);

  return (
    <div
      id={sheetId}
      className={`bg-white text-black rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-xl print:p-0 print:border-none print:shadow-none print:rounded-none print-color-exact ${pageBreakClass}`}
    >
      {/* Top Meta Row: Kemaskini (Left) & Lampiran B (Right Bold Blue) */}
      <div className="flex items-center justify-between text-[11px] font-bold mb-1.5">
        <span className="text-black">Kemaskini : {kemaskiniDate}</span>
        <span className="font-extrabold text-[13px]" style={{ color: '#1D4ED8' }}>
          Lampiran B{praSummary.hasBlocks && !showMainstreamGrid ? ' · Prasekolah' : ''}
        </span>
      </div>

      {/* Centered Maroon Title */}
      <div className="text-center mb-3">
        <h2
          className="text-lg sm:text-xl font-black uppercase tracking-wide"
          style={{ color: '#800020' }}
        >
          JADUAL WAKTU PERIBADI GURU TAHUN {academicYear}
        </h2>
      </div>

      {/* Dotted Metadata Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5 text-[11px] font-bold text-black mb-3">
        <div className="border-b border-dotted border-black pb-0.5 flex items-baseline gap-1.5">
          <span className="uppercase shrink-0">NAMA GURU :</span>
          <span className="uppercase font-black">
            {teacher.name} ({teacher.code})
            {teacher.isGuruPemulihan ? ' · GURU PEMULIHAN KHAS' : ''}
            {praSummary.isDesignatedPraTeacher ? ' · GURU PRASEKOLAH' : ''}
          </span>
        </div>
        <div className="border-b border-dotted border-black pb-0.5 flex items-baseline gap-1.5">
          <span className="uppercase shrink-0">PENGGAL :</span>
          <span className="uppercase font-black">{formatPenggalSesi(academicYear)}</span>
        </div>
        <div className="border-b border-dotted border-black pb-0.5 flex items-baseline gap-1.5">
          <span className="uppercase shrink-0">KELAS/TAHUN DIAJAR :</span>
          <span className="font-black">{combinedTaughtGradesLabel}</span>
        </div>
        <div className="border-b border-dotted border-black pb-0.5 flex items-baseline gap-1.5">
          <span className="uppercase shrink-0">SEKOLAH :</span>
          <span className="font-black">{schoolName}</span>
        </div>
      </div>

      {/* Option A 12-Column Double-Bordered Timetable Grid (Mainstream T1-T6) */}
      {showMainstreamGrid && (
      <div className="overflow-x-auto">
        <table className="w-full kpm-double-table text-center text-[10px] table-fixed">
          <thead>
            <tr style={{ backgroundColor: '#CCFFCC' }}>
              <th className="py-1.5 px-1 w-20 font-black text-black text-[10px] uppercase">
                HARI / WAKTU
              </th>
              {OPTION_A_COLUMNS.filter(
                (col) => !col.isTasmikColumn || (bundle.tasmikSessions?.length || 0) > 0
              ).map((col) => {
                if (col.isRecess) {
                  return (
                    <th
                      key={col.slotId}
                      className="py-1 px-0.5 w-10 font-black text-black text-[9px]"
                      style={{ backgroundColor: '#B8CCE4' }}
                    >
                      <div>REHAT</div>
                      <div className="text-[7.5px] font-bold leading-tight">{col.displayTime}</div>
                    </th>
                  );
                }

                return (
                  <th
                    key={col.slotId}
                    className={`py-1 px-0.5 align-middle ${col.isTasmikColumn ? 'w-24' : ''}`}
                    style={
                      col.isMorningFixed
                        ? { backgroundColor: '#E0E7FF' }
                        : col.isTasmikColumn
                        ? { backgroundColor: '#DCFCE7' }
                        : undefined
                    }
                  >
                    <div className="leading-tight space-y-0.5 text-black">
                      <div className="font-black text-[9px]">{col.headerLabel}</div>
                      <div className="font-bold text-[7.5px] whitespace-pre-line">{col.displayTime}</div>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {DAYS_OF_WEEK.map((day) => (
              <tr key={day} className="h-12">
                <td
                  className="py-1.5 px-1.5 font-black text-[10px] text-black text-left"
                  style={{ backgroundColor: '#F8FAFC' }}
                >
                  {day}
                </td>

                {OPTION_A_COLUMNS.filter(
                  (col) => !col.isTasmikColumn || (bundle.tasmikSessions?.length || 0) > 0
                ).map((col) => {
                  if (col.isRecess) {
                    return (
                      <td
                        key={col.slotId}
                        className="font-black text-xs text-black"
                        style={{ backgroundColor: '#B8CCE4' }}
                      >
                        {REHAT_VERTICAL_LETTER[day]}
                      </td>
                    );
                  }

                  const isOffHours =
                    day === 'JUMAAT' && ['W9', 'W10', 'W11', 'TASMIK'].includes(col.slotId);

                  const entry = bundle.grid[day]?.[col.slotId];
                  const inlinePraBlocks = inlinePraByDayAndSlot[day]?.[col.slotId] || [];

                  const getShortPraCode = (blk: PrasekolahTimeBlock): string => {
                    if (/Pendidikan Islam\s*\(PI\)/i.test(blk.activityName)) return 'PI';
                    if (/Pendidikan Moral\s*\(PM\)/i.test(blk.activityName)) return 'PM';
                    return (blk.slotCode || 'PRA').trim();
                  };

                  if (!entry) {
                    if (inlinePraBlocks.length > 0) {
                      return (
                        <td
                          key={col.slotId}
                          className="p-0.5 align-middle"
                          style={{ backgroundColor: '#CCFBF1' }}
                        >
                          <div className="space-y-0.5">
                            {inlinePraBlocks.map((blk) => (
                              <div key={blk.id} className="leading-tight">
                                <div className="font-black text-[11px] text-teal-950">
                                  {getShortPraCode(blk)}
                                </div>
                                <div className="font-bold text-[8.5px] text-teal-900">
                                  PRA
                                </div>
                                <div className="text-[7px] font-bold text-teal-800">
                                  {blk.startTime}–{blk.endTime}
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                      );
                    }
                    return (
                      <td
                        key={col.slotId}
                        style={{
                          backgroundColor: isOffHours ? '#F1F5F9' : '#FFFFFF',
                        }}
                      >
                        {isOffHours ? (
                          <span className="text-[9px] text-slate-300">-</span>
                        ) : null}
                      </td>
                    );
                  }

                  // 07:00 - 07:15 Program Membaca / Kelas Kerohanian (0 period load)
                  if (entry.isMorningDuty) {
                    return (
                      <td
                        key={col.slotId}
                        className="p-0.5 align-middle"
                        style={{ backgroundColor: '#CCFBF1' }}
                      >
                        <div className="font-black text-[10px] text-black leading-tight">
                          {entry.subjectCode}
                        </div>
                        <div className="font-bold text-[8.5px] text-black leading-tight mt-0.5">
                          {entry.gradeLabel || `T.${entry.grade}`}
                        </div>
                        <div
                          className="font-bold text-[7.5px] leading-tight mt-0.5"
                          style={{ color: '#0F766E' }}
                        >
                          0 waktu (Pagi)
                        </div>
                      </td>
                    );
                  }

                  // Year 1 W5 Klinik (15m) + PKAR (15m) -> Soft Green (#DCFCE7)
                  if (entry.isPKAR) {
                    return (
                      <td
                        key={col.slotId}
                        className="p-1 align-middle"
                        style={{ backgroundColor: '#DCFCE7' }}
                      >
                        <div className="font-black text-[10px] text-black leading-tight">
                          {entry.subjectCode || 'Klinik+PKAR'}
                        </div>
                        <div className="font-bold text-[9px] text-black leading-tight mt-0.5">
                          {entry.gradeLabel || '(T.1)'}
                        </div>
                        <div
                          className="font-bold text-[7.5px] leading-tight mt-0.5"
                          style={{ color: '#15803D' }}
                        >
                          {entry.periodLength && entry.periodLength < 1
                            ? '09:30-09:45 (PKAR · 0.5 Waktu)'
                            : '09:15-09:45 (Klinik + PKAR · 1 Waktu)'}
                        </div>
                      </td>
                    );
                  }

                  // TASMIK Post-school Session -> Soft Green (#DCFCE7)
                  if (entry.isTasmik) {
                    return (
                      <td
                        key={col.slotId}
                        className="p-0.5 align-middle"
                        style={{ backgroundColor: '#DCFCE7' }}
                      >
                        <div className="font-black text-[10px] text-emerald-950 leading-tight">
                          TASMIK
                        </div>
                        <div className="font-bold text-[8.5px] text-black leading-tight mt-0.5">
                          {entry.gradeLabel || `T.${entry.grade}`}
                        </div>
                        <div className="text-[7px] font-bold text-emerald-800 leading-tight mt-0.5">
                          {entry.time} ({entry.periodLength}w)
                        </div>
                      </td>
                    );
                  }

                  // Regular Synchronized Lesson -> White background (soft emerald if Pemulihan / Klinik Khas)
                  return (
                    <td
                      key={col.slotId}
                      className="p-0.5 align-middle"
                      style={{
                        backgroundColor: entry.isPemulihanSlot ? '#ECFDF5' : '#FFFFFF',
                      }}
                    >
                      {entry.subjectCode && (
                        <>
                          <div className="font-black text-[11px] text-black leading-tight">
                            {entry.subjectCode}
                          </div>
                          <div className="font-bold text-[9px] text-black leading-tight mt-0.5">
                            {entry.gradeLabel || `T.${entry.grade}`}
                          </div>
                          {entry.grade === 1 && day === 'JUMAAT' && ['W1', 'W2', 'W3', 'W4', 'W5'].includes(col.slotId) && entry.time && (
                            <div className="text-[7px] font-bold text-slate-600 leading-tight">
                              ({entry.time})
                            </div>
                          )}
                          {entry.isPemulihanSlot && (
                            <div
                              className="text-[7px] font-black leading-tight uppercase mt-0.5"
                              style={{ color: '#047857' }}
                            >
                              Klinik / Pemulihan
                            </div>
                          )}
                        </>
                      )}
                      {inlinePraBlocks.length > 0 && (
                        <div className="mt-1 pt-0.5 border-t border-teal-400/60 bg-[#CCFBF1] rounded-sm px-0.5">
                          {inlinePraBlocks.map((blk) => (
                            <div key={`ov_${blk.id}`} className="text-[7.5px] font-black text-teal-950 leading-tight">
                              {getShortPraCode(blk)} · PRA ({blk.startTime}–{blk.endTime})
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            </tbody>
          </table>
          {showMainstreamGrid && praSummary.hasBlocks && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[9px] font-bold text-slate-700">
              <div className="flex items-center gap-1.5">
                <span
                  className="inline-block w-3 h-2.5 border border-teal-700 print-color-exact"
                  style={{ backgroundColor: '#CCFBF1' }}
                />
                <span>
                  Slot {praSummary.className} disepadukan terus ke dalam jadual utama di atas (cth. PI = Pendidikan Islam Prasekolah)
                </span>
              </div>
              {cleanPpmDisplay && <span>PPM: {cleanPpmDisplay}</span>}
            </div>
          )}
        </div>
      )}

      {/* Mon–Tue 14:30–15:30 & Wed–Thu 14:15–15:15 Tasmik Sessions Strip when teacher has TASMIK blocks */}
      {(bundle.tasmikSessions?.length || 0) > 0 && (
        <div className="mt-3 p-2.5 rounded border border-emerald-700 bg-emerald-50/70">
          <div className="text-[10px] font-black uppercase tracking-wide text-emerald-900 mb-1">
            JADUAL SLOT KHAS TASMIK (ISNIN–SELASA · 14:30–15:30 | RABU–KHAMIS · 14:15–15:15)
          </div>
          <div className="flex flex-wrap gap-2">
            {bundle.tasmikSessions.map((ts, idx) => (
              <span
                key={`tasmik_${ts.day}_${ts.grade}_${idx}`}
                className="px-2 py-0.5 rounded bg-white border border-emerald-400 text-[9px] font-bold text-black"
              >
                {ts.day} ({ts.time}) — Tahun {ts.grade} ({ts.periodLength}w · {Math.round(ts.periodLength * 30)}m)
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Standalone Prasekolah Timetable ONLY for pure Prasekolah teachers (when mainstream grid is hidden) */}
      {praSummary.hasBlocks && !showMainstreamGrid && (
        <div className="mt-4">
          <div className="flex items-center justify-between mb-1.5">
            <h3
              className="text-[11px] font-black uppercase tracking-wide"
              style={{ color: '#0F766E' }}
            >
              JADUAL WAKTU PRASEKOLAH ({praSummary.className.toUpperCase()} · {prasekolahDoc?.sessionStart || '07:30'} – {prasekolahDoc?.sessionEnd || '11:30'})
            </h3>
            {cleanPpmDisplay && (
              <span className="text-[10px] font-bold text-slate-700">
                PPM: {cleanPpmDisplay}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full kpm-double-table text-left text-[10px]">
              <thead>
                <tr style={{ backgroundColor: '#CCFBF1' }}>
                  <th className="py-1.5 px-2 font-black text-black uppercase w-24">Hari</th>
                  <th className="py-1.5 px-2 font-black text-black uppercase">Slot Masa &amp; Aktiviti PdP Prasekolah</th>
                </tr>
              </thead>
              <tbody>
                {DAYS_OF_WEEK.map((day) => {
                  const blocks = praSummary.blocksByDay[day] || [];
                  return (
                    <tr key={`pra_row_${day}`}>
                      <td
                        className="py-1.5 px-2 font-black text-[10px] text-black align-top"
                        style={{ backgroundColor: '#F8FAFC' }}
                      >
                        {day}
                      </td>
                      <td className="py-1.5 px-2">
                        {blocks.length === 0 ? (
                          <span className="text-slate-400 italic">Tiada slot Prasekolah</span>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
                            {blocks.map((blk) => (
                              <div
                                key={blk.id}
                                className="p-1.5 rounded border border-slate-300 text-center"
                                style={{
                                  backgroundColor: blk.isRecess ? '#B8CCE4' : '#F0FDFA',
                                }}
                              >
                                <div className="font-black text-[9px] text-black">
                                  {blk.startTime}–{blk.endTime}
                                </div>
                                <div className="font-bold text-[9px] text-black leading-tight mt-0.5">
                                  {blk.activityName}
                                </div>
                                <div className="text-[8px] text-slate-700 leading-tight mt-0.5">
                                  {blk.isRecess ? 'Rehat (PPM)' : blk.learningArea}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bottom Analysis & Signature Grid */}
      <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        <div className="md:col-span-8">
          <h4
            className="text-[11px] font-black uppercase tracking-wide mb-1"
            style={{ color: '#800020' }}
          >
            ANALISIS JADUAL WAKTU PERIBADI
          </h4>
          <table className="w-full kpm-double-table text-[10px]">
            <thead>
              <tr style={{ backgroundColor: '#FFFF99' }}>
                <th
                  className="py-1 px-2 font-black text-center w-10"
                  style={{ color: '#CC00CC' }}
                >
                  Bil
                </th>
                <th
                  className="py-1 px-2 font-black text-left"
                  style={{ color: '#CC00CC' }}
                >
                  Mata Pelajaran / Tunjang
                </th>
                <th
                  className="py-1 px-2 font-black text-center w-24"
                  style={{ color: '#CC00CC' }}
                >
                  Kelas
                </th>
                <th
                  className="py-1 px-2 font-black text-center w-20"
                  style={{ color: '#CC00CC' }}
                >
                  Bil. Waktu
                </th>
                <th
                  className="py-1 px-2 font-black text-center w-20"
                  style={{ color: '#CC00CC' }}
                >
                  Minit
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleMainstreamAnalysisRows.length === 0 && praSummary.analysisRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-3 text-center text-slate-500 italic">
                    Tiada waktu mengajar dijadualkan untuk guru ini.
                  </td>
                </tr>
              ) : (
                <>
                  {visibleMainstreamAnalysisRows.map((row) => (
                    <tr key={`${row.grade}_${row.subjectCode}`}>
                      <td className="py-1 px-2 text-center font-bold">{row.bil}</td>
                      <td className="py-1 px-2 text-left font-bold">{row.mataPelajaranLabel}</td>
                      <td className="py-1 px-2 text-center font-semibold">{row.kelasLabel}</td>
                      <td className="py-1 px-2 text-center font-black">{row.bilWaktu}</td>
                      <td className="py-1 px-2 text-center font-black">{row.minit}</td>
                    </tr>
                  ))}
                  {praSummary.analysisRows.map((row, idx) => (
                    <tr key={`pra_ana_${idx}`} style={{ backgroundColor: '#F0FDFA' }}>
                      <td className="py-1 px-2 text-center font-bold">
                        {visibleMainstreamAnalysisRows.length + row.bil}
                      </td>
                      <td className="py-1 px-2 text-left font-bold">
                        {row.activityName} ({row.learningArea})
                      </td>
                      <td className="py-1 px-2 text-center font-semibold">{praSummary.className}</td>
                      <td className="py-1 px-2 text-center font-black">{row.bilWaktu}</td>
                      <td className="py-1 px-2 text-center font-black">{row.minit}</td>
                    </tr>
                  ))}
                </>
              )}
            </tbody>
            <tfoot>
              <tr style={{ backgroundColor: '#FFFF99' }}>
                <td colSpan={3} className="py-1.5 px-2 text-right font-black text-black">
                  JUMLAH
                </td>
                <td className="py-1.5 px-2 text-center font-black text-black">
                  {Math.round((displayMainstreamTotalWaktu + praSummary.totalWaktu) * 10) / 10}
                </td>
                <td className="py-1.5 px-2 text-center font-black text-black">
                  {displayMainstreamTotalMinit + praSummary.totalMinit}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Signatures Panel */}
        <div className="md:col-span-4 pt-5 grid grid-cols-1 gap-8 text-[10px] text-black font-sans">
          <div>
            <p className="font-semibold">Tandatangan Guru:</p>
            <div className="mt-8 border-t border-black pt-1 font-black uppercase">
              {teacher.name}
            </div>
          </div>
          <div>
            <p className="font-semibold">Disahkan oleh Guru Besar:</p>
            <div className="mt-8 border-t border-black pt-1 font-black uppercase">
              Guru Besar / PK Pentadbiran
            </div>
            <p className="text-[9px] text-slate-600">{schoolName}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

interface TeacherTimetableViewProps {
  schedule: ScheduleGrid;
  academicYear: string;
  teacherMapping: { list: TeacherDirectoryEntry[] };
  displayMode: 'NUMBER' | 'CODE';
  schoolName?: string;
  schoolCode?: string;
  defaultTeacherCode?: string;
  lockedTeacherCode?: string;
  classTeachers?: Record<number, string>;
  matrixData?: SubjectAllocationRow[];
  prasekolahDoc?: PrasekolahTimetableDoc | null;
  onExportAllExcel?: () => void;
  onBulkPrintPdf?: () => void;
}

export const TeacherTimetableView: React.FC<TeacherTimetableViewProps> = ({
  schedule,
  academicYear,
  teacherMapping,
  displayMode,
  schoolName: propSchoolName,
  schoolCode: propSchoolCode,
  defaultTeacherCode,
  lockedTeacherCode,
  classTeachers = {},
  matrixData = [],
  prasekolahDoc = null,
  onExportAllExcel,
  onBulkPrintPdf,
}) => {
  const tenant = useSchoolTenant();
  const schoolName = propSchoolName || tenant.schoolName;
  const schoolCode = propSchoolCode || tenant.schoolCode;
  const [selectedTeacherCode, setSelectedTeacherCode] = useState<string>(
    lockedTeacherCode || defaultTeacherCode || teacherMapping.list[0]?.code || ''
  );
  const [teacherSearchQuery, setTeacherSearchQuery] = useState<string>('');
  const hasManualSelectionRef = useRef<boolean>(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isZippingAll, setIsZippingAll] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ current: number; total: number } | null>(null);
  const [isExportingAllHtml, setIsExportingAllHtml] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    if (lockedTeacherCode) {
      setSelectedTeacherCode(lockedTeacherCode);
      return;
    }
    if (!hasManualSelectionRef.current && defaultTeacherCode) {
      const matched = teacherMapping.list.find(
        (t) => t.code.toUpperCase() === defaultTeacherCode.trim().toUpperCase()
      );
      if (matched) {
        setSelectedTeacherCode(matched.code);
        return;
      }
    }
    if (!selectedTeacherCode && teacherMapping.list.length > 0) {
      setSelectedTeacherCode(teacherMapping.list[0].code);
    }
  }, [lockedTeacherCode, defaultTeacherCode, teacherMapping.list, selectedTeacherCode]);

  const filteredTeachers = useMemo(() => {
    const q = teacherSearchQuery.trim().toUpperCase();
    if (!q) return teacherMapping.list;
    const hits = teacherMapping.list.filter(
      (t) =>
        t.name.toUpperCase().includes(q) ||
        t.code.toUpperCase().includes(q) ||
        String(t.position || t.role || '').toUpperCase().includes(q)
    );
    return hits.length > 0 ? hits : teacherMapping.list;
  }, [teacherMapping.list, teacherSearchQuery]);

  const selectedTeacher = useMemo(() => {
    const targetCode = lockedTeacherCode || selectedTeacherCode;
    return (
      teacherMapping.list.find((t) => t.code.toUpperCase() === String(targetCode || '').toUpperCase()) ||
      teacherMapping.list[0]
    );
  }, [teacherMapping, selectedTeacherCode, lockedTeacherCode]);

  const guruPemulihanCode = useMemo(
    () => getDesignatedPemulihanTeacherCode(teacherMapping.list),
    [teacherMapping.list]
  );

  const workloads = useMemo(() => {
    if (!selectedTeacher) {
      return {
        daily: { ISNIN: 0, SELASA: 0, RABU: 0, KHAMIS: 0, JUMAAT: 0 },
        totalWaktu: 0,
        daysOver7: 0,
        daysOver8: 0,
      };
    }
    const mainstream = buildTeacherOptionAMatrix(
      schedule,
      selectedTeacher.code,
      academicYear,
      guruPemulihanCode,
      selectedTeacher
    );
    const pra = buildTeacherPrasekolahSummary(prasekolahDoc, selectedTeacher.code);
    const combinedDaily = {
      ISNIN: mainstream.daily.ISNIN + pra.dailyLoads.ISNIN,
      SELASA: mainstream.daily.SELASA + pra.dailyLoads.SELASA,
      RABU: mainstream.daily.RABU + pra.dailyLoads.RABU,
      KHAMIS: mainstream.daily.KHAMIS + pra.dailyLoads.KHAMIS,
      JUMAAT: mainstream.daily.JUMAAT + pra.dailyLoads.JUMAAT,
    };
    const combinedTotal = Math.round((mainstream.totalWaktu + pra.totalWaktu) * 10) / 10;
    const combinedDaysOver7 = DAYS_OF_WEEK.filter((d) => combinedDaily[d] > 7.01).length;
    const combinedDaysOver8 = DAYS_OF_WEEK.filter((d) => combinedDaily[d] > 8.01).length;
    return {
      daily: combinedDaily,
      totalWaktu: combinedTotal,
      daysOver7: combinedDaysOver7,
      daysOver8: combinedDaysOver8,
    };
  }, [schedule, selectedTeacher, academicYear, guruPemulihanCode, prasekolahDoc]);

  const isOptimal = workloads.totalWaktu >= 22 && workloads.totalWaktu <= 33;
  const isOverload = workloads.totalWaktu > 35;

  const handleDownloadSingleExcel = async () => {
    if (!selectedTeacher) return;
    try {
      setIsExporting(true);
      await exportSingleTeacherToExcel(selectedTeacher, {
        schedule,
        academicYear,
        schoolName,
        schoolCode,
        classTeachers,
        matrixData,
        teacherMapping,
        displayMode,
      });
      setExportNotice(
        `Fail Excel jadual peribadi ${selectedTeacher.name} (${selectedTeacher.code}) telah dimuat turun.`
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadSingleHtml = () => {
    if (!selectedTeacher) return;
    const res = downloadStandalonePrintHtml({
      elementId: 'lampiran-b-single-teacher-sheet',
      title: `Jadual_Peribadi_${selectedTeacher.code}_${selectedTeacher.name}_Sesi_${academicYear}`,
      orientation: 'landscape',
    });
    setExportNotice(res.message);
  };

  const handleDownloadAllZip = async () => {
    if (teacherMapping.list.length === 0) return;
    try {
      setIsZippingAll(true);
      setZipProgress({ current: 0, total: teacherMapping.list.length });
      const res = await exportAllTeachersTimetablesZip({
        schedule,
        academicYear,
        schoolName,
        schoolCode,
        classTeachers,
        matrixData,
        teacherMapping,
        displayMode,
        teachers: teacherMapping.list,
        onProgress: (current, total) => setZipProgress({ current, total }),
      });
      setExportNotice(res.message);
    } finally {
      setIsZippingAll(false);
      setZipProgress(null);
    }
  };

  const handlePrintSingleTeacher = () => {
    if (!selectedTeacher) return;
    const res = triggerSmartPrint({
      elementId: 'lampiran-b-single-teacher-sheet',
      title: `Jadual_Peribadi_${selectedTeacher.code}_${selectedTeacher.name}_Sesi_${academicYear}`,
      orientation: 'landscape',
      onNotice: (msg) => setExportNotice(msg),
    });
    if (res.mode === 'error') {
      setExportNotice(res.message);
    }
  };

  useEffect(() => {
    if (!isExportingAllHtml) return;
    let cancelled = false;
    let timerId: number | undefined;
    const rafId = window.requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        const res = downloadStandalonePrintHtml({
          elementId: 'lampiran-b-all-teachers-sheet',
          title: `Semua_Jadual_Peribadi_Guru_Sesi_${academicYear}`,
          orientation: 'landscape',
        });
        setExportNotice(res.message);
        setIsExportingAllHtml(false);
      }, 120);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [isExportingAllHtml, academicYear]);

  return (
    <div className="space-y-6">
      {/* Control Banner (hidden on print) */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500/20 text-blue-300 border border-blue-500/30">
              Lampiran B · Option A
            </span>
            <span className="text-xs text-slate-400">
              {lockedTeacherCode
                ? 'Jadual Persendirian Saya (Akses Peribadi RBAC)'
                : 'JG1 – JG50 Jadual Waktu Peribadi Guru (Jadual Seragam T1–T6)'}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white mt-1">
            Jadual Mengajar: {selectedTeacher ? selectedTeacher.name : 'Pilih Guru'} (
            {selectedTeacher ? selectedTeacher.code : ''})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Jumlah Waktu Seminggu:{' '}
            <strong className="text-white">{workloads.totalWaktu} waktu</strong> · Status Beban:{' '}
            <strong
              className={
                isOverload ? 'text-rose-400' : isOptimal ? 'text-emerald-400' : 'text-slate-300'
              }
            >
              {isOverload ? 'Lebih Beban (>35w)' : isOptimal ? 'Seimbang (22–33w)' : 'Kurang (<22w)'}
            </strong>{' '}
            · Hari &gt;7w:{' '}
            <strong
              className={
                workloads.daysOver7 > 1
                  ? 'text-rose-400'
                  : workloads.daysOver7 === 1
                  ? 'text-amber-300'
                  : 'text-emerald-400'
              }
            >
              {workloads.daysOver7}/1
            </strong>
          </p>
          {/* Daily workload distribution strip */}
          <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-mono">
            {DAYS_OF_WEEK.map((d) => {
              const cnt = Math.round(workloads.daily[d] * 10) / 10;
              return (
                <span
                  key={d}
                  className={`px-2 py-0.5 rounded-lg border font-bold ${
                    cnt > 8
                      ? 'bg-rose-950/80 border-rose-600 text-rose-300'
                      : cnt > 7
                      ? 'bg-amber-950/70 border-amber-600 text-amber-300'
                      : 'bg-slate-950 border-slate-700 text-slate-300'
                  }`}
                >
                  {d.slice(0, 3)}: {cnt}/8
                </span>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Searchable Pilih Guru Dropdown or Locked Personal Badge */}
          {lockedTeacherCode ? (
            <div className="px-3.5 py-2 bg-slate-950 border border-emerald-500/40 rounded-xl text-xs font-black text-emerald-300">
              Jadual Persendirian Saya: [{selectedTeacher?.code}] {selectedTeacher?.name}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 bg-slate-950/90 border border-blue-500/40 rounded-2xl p-1.5">
              <span className="text-[11px] font-black uppercase tracking-wider text-blue-300 pl-2">
                Pilih Guru:
              </span>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={teacherSearchQuery}
                  onChange={(e) => {
                    const nextQ = e.target.value;
                    setTeacherSearchQuery(nextQ);
                    const qUpper = nextQ.trim().toUpperCase();
                    if (qUpper) {
                      const firstMatch = teacherMapping.list.find(
                        (t) =>
                          t.name.toUpperCase().includes(qUpper) ||
                          t.code.toUpperCase().includes(qUpper) ||
                          String(t.position || t.role || '').toUpperCase().includes(qUpper)
                      );
                      if (firstMatch) {
                        hasManualSelectionRef.current = true;
                        setSelectedTeacherCode(firstMatch.code);
                      }
                    }
                  }}
                  placeholder="Cari nama / kod guru..."
                  aria-label="Cari guru untuk melihat jadual"
                  className="pl-8 pr-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white placeholder-slate-500 outline-none focus:border-blue-500 w-44"
                />
              </div>
              <select
                value={selectedTeacher?.code || ''}
                onChange={(e) => {
                  hasManualSelectionRef.current = true;
                  setSelectedTeacherCode(e.target.value);
                }}
                aria-label="Pilih Guru"
                className="px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white outline-none focus:border-blue-500 cursor-pointer max-w-xs"
              >
                {filteredTeachers.map((t, idx) => {
                  const isPraTeacher = Boolean(
                    prasekolahDoc?.guruPrasekolahCode &&
                      t.code.toUpperCase() === prasekolahDoc.guruPrasekolahCode.trim().toUpperCase()
                  );
                  const isPraPiTeacher = Boolean(
                    !isPraTeacher &&
                      prasekolahDoc?.piTeacherCode &&
                      t.code.toUpperCase() === prasekolahDoc.piTeacherCode.trim().toUpperCase()
                  );
                  return (
                    <option key={`${t.code}_${t.id}_${idx}`} value={t.code}>
                      [{t.num}] {t.code} - {t.name}
                      {t.position ? ` (${t.position})` : ''}
                      {isPraTeacher ? ' · [Prasekolah]' : isPraPiTeacher ? ' · [PI Prasekolah]' : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <button
            type="button"
            disabled={isExporting || !selectedTeacher}
            onClick={handleDownloadSingleExcel}
            title="Muat turun jadual peribadi guru ini dalam format Excel (.xlsx)"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition shadow-lg shadow-emerald-600/30 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{isExporting ? 'Menjana...' : 'Excel (.xlsx)'}</span>
          </button>

          <button
            type="button"
            disabled={!selectedTeacher}
            onClick={handleDownloadSingleHtml}
            title="Muat turun jadual peribadi guru ini sebagai fail HTML A4 Landskap siap cetak (buka & Simpan sebagai PDF)"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-teal-300 border border-teal-700/50 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Muat Turun (.html)</span>
          </button>

          <button
            type="button"
            disabled={!selectedTeacher}
            onClick={handlePrintSingleTeacher}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition shadow-lg shadow-blue-600/30 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak / PDF A4</span>
          </button>

          {!lockedTeacherCode && teacherMapping.list.length > 0 && (
            <button
              type="button"
              disabled={isZippingAll}
              onClick={handleDownloadAllZip}
              title={`Muat turun arkib ZIP mengandungi fail Excel (.xlsx) berasingan bagi setiap guru (${teacherMapping.list.length} guru)`}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition shadow-lg shadow-teal-600/20 cursor-pointer"
            >
              <Archive className="w-4 h-4" />
              <span>
                {isZippingAll
                  ? `Menjana ZIP${zipProgress ? ` (${zipProgress.current}/${zipProgress.total})` : '...'}`
                  : `Muat Turun ZIP (${teacherMapping.list.length} Guru)`}
              </span>
            </button>
          )}

          {!lockedTeacherCode && teacherMapping.list.length > 0 && (
            <button
              type="button"
              disabled={isExportingAllHtml}
              onClick={() => setIsExportingAllHtml(true)}
              title="Muat turun fail HTML A4 Landskap siap cetak untuk semua jadual peribadi guru (buka & Simpan sebagai PDF)"
              className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-cyan-300 border border-cyan-700/50 rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{isExportingAllHtml ? 'Menjana...' : 'Semua (PDF/Cetak .html)'}</span>
            </button>
          )}

          {!lockedTeacherCode && onExportAllExcel && (
            <button
              type="button"
              onClick={onExportAllExcel}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer"
              title="Muat turun Excel lengkap (Jadual Induk + semua Lampiran A & Lampiran B)"
            >
              <Download className="w-4 h-4" />
              <span>Semua Excel</span>
            </button>
          )}

          {!lockedTeacherCode && onBulkPrintPdf && (
            <button
              type="button"
              onClick={onBulkPrintPdf}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider border border-slate-700 transition cursor-pointer"
              title="Cetak semua jadual guru dalam format A4 Landskap"
            >
              <Printer className="w-4 h-4 text-amber-400" />
              <span>Cetak Semua Jadual Guru</span>
            </button>
          )}
        </div>
      </div>

      {exportNotice && (
        <div className="flex items-start justify-between gap-3 px-4 py-3 rounded-2xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs font-semibold print:hidden">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{exportNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-emerald-300 hover:text-white transition cursor-pointer shrink-0"
            aria-label="Tutup notis"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Printable Lampiran B Option A Sheet */}
      {selectedTeacher && (
        <LampiranBPrintableSheet
          sheetId="lampiran-b-single-teacher-sheet"
          schedule={schedule}
          academicYear={academicYear}
          teacher={selectedTeacher}
          schoolName={schoolName}
          guruPemulihanCode={guruPemulihanCode}
          prasekolahDoc={prasekolahDoc}
        />
      )}

      {/* Offscreen Batch Printable HTML Container for All Teachers (active briefly during export) */}
      {isExportingAllHtml && !lockedTeacherCode && (
        <div
          className="fixed -left-[99999px] top-0 w-[277mm] bg-white pointer-events-none"
          aria-hidden="true"
        >
          <div id="lampiran-b-all-teachers-sheet" className="bg-white text-black">
            {teacherMapping.list.map((teacher, idx) => (
              <LampiranBPrintableSheet
                key={`export_html_teacher_${teacher.id}_${idx}`}
                schedule={schedule}
                academicYear={academicYear}
                teacher={teacher}
                schoolName={schoolName}
                guruPemulihanCode={guruPemulihanCode}
                prasekolahDoc={prasekolahDoc}
                pageBreakClass={idx < teacherMapping.list.length - 1 ? 'print-page-break' : ''}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
