import ExcelJS from 'exceljs';
import { SubjectAllocationRow } from '../components/Timetable/SchoolTimetableMatrix';
import {
  getEffectiveMatrixRowPeriods,
  isKlinikSubjectCode,
} from '../constants/defaultCurriculumMatrix';
import {
  TeacherDirectoryEntry,
  formatKemaskiniDate,
  isPaiOrGpiTeacher,
} from './lampiranData';

export interface RingkasanAssignmentEntry {
  id: string;
  subjectCode: string;
  grade: number; // 1..6, or 0 for school-wide Perhimpunan (PN)
  periods: number;
  displayText: string;
  isYear1: boolean;
  isKlinik: boolean;
  isTasmik: boolean;
  isAssembly: boolean;
  partnerLabel?: string;
}

export interface RingkasanTeacherColumn {
  teacher: TeacherDirectoryEntry;
  shortLabel: string;
  classTeacherLabel: string;
  entries: RingkasanAssignmentEntry[];
  coreTotal: number;
  klinikTotal: number;
  grandTotal: number;
}

export interface RingkasanMatrixModel {
  columns: RingkasanTeacherColumn[];
  rows: RingkasanTeacherColumn[][];
  maxRowCols: number;
  totalCorePeriods: number;
  totalKlinikPeriods: number;
  totalGrandPeriods: number;
}

const CANONICAL_CODE_ORDER: string[] = [
  'TYM',
  'HHH',
  'TKI',
  'JW',
  'LCI',
  'LSC',
  'DT',
  'LMI',
  'LRR',
  'NCY',
  'KL',
  'MFA',
  'VY',
  'SW',
];

const KNOWN_SHORT_LABELS: Record<string, string> = {
  TYM: 'TEO',
  HHH: 'HO',
  TKI: 'TIONG',
  JW: 'JENNY',
  LCI: 'LAI',
  LSC: 'LIEW',
  DT: 'DORIS',
  LMI: 'LMI',
  LRR: 'LAM',
  NCY: 'NGU',
  KL: 'KELLY',
  MFA: 'AMAR',
  VY: 'VICTOR',
  SW: 'SW',
};

const PEMULIHAN_SUBJECT_CODES = new Set(['PBM', 'PBI', 'PMT', 'PSN', 'PBC']);

const KLINIK_TO_MAINSTREAM: Record<string, string[]> = {
  KLIBM: ['BM'],
  PBM: ['BM'],
  KLIBI: ['BI'],
  PBI: ['BI'],
  KLIMT: ['MT'],
  PMT: ['MT'],
  KLISN: ['SN', 'AM'],
  PSN: ['SN', 'AM'],
  KLIBC: ['BC'],
  PBC: ['BC'],
};

export function formatPeriodNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function toTitleCaseLabel(raw: string): string {
  if (!raw) return '';
  if (raw.length <= 3 && raw === raw.toUpperCase() && !['TEO', 'NGU', 'LAM', 'LAI'].includes(raw)) {
    return raw;
  }
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

export function resolveTeacherShortLabels(
  teachers: TeacherDirectoryEntry[]
): Map<string, string> {
  const labelMap = new Map<string, string>();
  const usedLabels = new Set<string>();

  // Assign canonical / known short labels first
  teachers.forEach((t) => {
    const code = t.code.trim().toUpperCase();
    if (KNOWN_SHORT_LABELS[code]) {
      const lbl = KNOWN_SHORT_LABELS[code];
      labelMap.set(code, lbl);
      usedLabels.add(lbl);
    }
  });

  // Dynamically derive crisp short labels for any custom school teachers
  teachers.forEach((t) => {
    const code = t.code.trim().toUpperCase();
    if (labelMap.has(code)) return;

    const words = (t.name || '')
      .toUpperCase()
      .replace(/[^A-Z\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w && !['BIN', 'BINTI', 'BT', 'AL', 'AP', 'ANAK', 'USTAZ', 'USTAZAH', 'CIKGU'].includes(w));

    const candidate = words[0] && words[0].length >= 2 && words[0].length <= 8 ? words[0] : code;
    if (!usedLabels.has(candidate)) {
      labelMap.set(code, candidate);
      usedLabels.add(candidate);
    } else {
      labelMap.set(code, code);
      usedLabels.add(code);
    }
  });

  return labelMap;
}

function getTeacherSortRank(t: TeacherDirectoryEntry): [number, number] {
  const code = t.code.trim().toUpperCase();
  const canonicalIdx = CANONICAL_CODE_ORDER.indexOf(code);
  if (canonicalIdx >= 0) {
    return [canonicalIdx, t.num];
  }
  const pos = (t.position || '').toUpperCase();
  const role = (t.role || '').toUpperCase();
  let rolePriority = 50;
  if (role === 'PRINCIPAL' || pos === 'GB' || pos.includes('GURU BESAR')) rolePriority = 20;
  else if (pos.includes('PK 1') || pos.includes('PK1') || pos.includes('PENTADBIRAN')) rolePriority = 21;
  else if (pos.includes('PK HEM')) rolePriority = 22;
  else if (pos.includes('PK KK') || pos.includes('KOKURIKULUM')) rolePriority = 23;
  else if (pos === 'GPM') rolePriority = 24;
  return [100 + rolePriority, t.num];
}

function formatEntryCodePrefix(subjectCode: string): string {
  const upper = subjectCode.trim().toUpperCase();
  if (upper === 'AM') return 'A&M';
  if (upper === 'TASMIK') return 'Tasmik ';
  if (upper === 'PAI') return 'PAI ';
  return upper;
}

function isKlinikOrPemulihan(subjectCode: string): boolean {
  const upper = subjectCode.trim().toUpperCase();
  return isKlinikSubjectCode(upper) || PEMULIHAN_SUBJECT_CODES.has(upper);
}

function computeClassTeacherBadge(
  teacher: TeacherDirectoryEntry,
  classTeachers: Record<number, string>,
  matrixData: SubjectAllocationRow[]
): string {
  const tCode = teacher.code.trim().toUpperCase();
  const homeroomGrades = [1, 2, 3, 4, 5, 6].filter(
    (g) => (classTeachers[g] || '').trim().toUpperCase() === tCode
  );

  if (homeroomGrades.length > 0) {
    const parts = homeroomGrades.map((grade) => {
      const taughtSubjects: string[] = [];
      matrixData.forEach((row) => {
        const sCode = (row.subjectCode || '').trim().toUpperCase();
        if (
          !sCode ||
          sCode === 'PN' ||
          sCode === 'TASMIK' ||
          sCode === 'MEMBACA' ||
          sCode === 'KEROHANIAN' ||
          sCode.startsWith('PKAR') ||
          isKlinikOrPemulihan(sCode)
        ) {
          return;
        }
        const pCount = Number(row.periods?.[grade] || 0);
        if (pCount <= 0) return;
        const g1 = (row.teachers?.[grade] || '').trim().toUpperCase();
        const g2 = (row.secondaryTeachers?.[grade] || '').trim().toUpperCase();
        if (g1 === tCode || g2 === tCode) {
          const displayCode = sCode === 'AM' ? 'A&M' : sCode;
          if (!taughtSubjects.includes(displayCode)) {
            taughtSubjects.push(displayCode);
          }
        }
      });

      if (taughtSubjects.length > 0) {
        return `${taughtSubjects.slice(0, 2).join('&')}/T${grade}`;
      }
      return `GK/T${grade}`;
    });

    return parts.join(', ');
  }

  if (isPaiOrGpiTeacher(teacher)) {
    return 'PAI';
  }

  return '';
}

function findMainstreamPartnerTeacher(
  klinikCode: string,
  grade: number,
  currentTeacherCode: string,
  matrixData: SubjectAllocationRow[]
): string {
  const candidates = KLINIK_TO_MAINSTREAM[klinikCode.toUpperCase()];
  if (!candidates) return '';
  for (const mainSub of candidates) {
    const row = matrixData.find((r) => (r.subjectCode || '').trim().toUpperCase() === mainSub);
    if (!row) continue;
    const periods = Number(row.periods?.[grade] || 0);
    if (periods <= 0) continue;
    const t1 = (row.teachers?.[grade] || '').trim().toUpperCase();
    if (t1 && t1 !== currentTeacherCode) {
      return t1;
    }
  }
  return '';
}

export function splitColumnsIntoRows(columns: RingkasanTeacherColumn[]): RingkasanTeacherColumn[][] {
  if (columns.length === 0) return [];
  if (columns.length <= 7) return [columns];
  if (columns.length <= 14) {
    const splitAt = Math.ceil(columns.length / 2);
    return [columns.slice(0, splitAt), columns.slice(splitAt)];
  }
  const chunks: RingkasanTeacherColumn[][] = [];
  for (let i = 0; i < columns.length; i += 7) {
    chunks.push(columns.slice(i, i + 7));
  }
  return chunks;
}

export function buildRingkasanAgihanModel(
  matrixData: SubjectAllocationRow[],
  classTeachers: Record<number, string>,
  teacherList: TeacherDirectoryEntry[]
): RingkasanMatrixModel {
  const shortLabels = resolveTeacherShortLabels(teacherList);
  const subjectOrderMap = new Map<string, number>();
  matrixData.forEach((row, idx) => {
    subjectOrderMap.set((row.subjectCode || '').trim().toUpperCase(), idx);
  });

  const sortedTeachers = [...teacherList].sort((a, b) => {
    const [ra, na] = getTeacherSortRank(a);
    const [rb, nb] = getTeacherSortRank(b);
    if (ra !== rb) return ra - rb;
    return na - nb;
  });

  const allColumns: RingkasanTeacherColumn[] = sortedTeachers.map((teacher) => {
    const tCode = teacher.code.trim().toUpperCase();
    const shortLabel = shortLabels.get(tCode) || tCode;
    const classTeacherLabel = computeClassTeacherBadge(teacher, classTeachers, matrixData);
    const entries: RingkasanAssignmentEntry[] = [];
    let coreTotal = 1; // PN (Perhimpunan Rasmi) +1w matches teacherWorkloads
    let klinikTotal = 0;

    matrixData.forEach((row, rowIdx) => {
      const code = (row.subjectCode || '').trim().toUpperCase();
      if (!code || code === 'PN' || code === 'MEMBACA' || code === 'KEROHANIAN' || code.startsWith('PKAR')) {
        return;
      }
      const isKlinik = isKlinikOrPemulihan(code);
      const isTasmik = code === 'TASMIK';

      [1, 2, 3, 4, 5, 6].forEach((grade) => {
        const pRaw = Number(row.periods?.[grade] || 0);
        const effectivePeriods = getEffectiveMatrixRowPeriods(code, grade, pRaw);
        if (effectivePeriods <= 0) return;

        const g1 = (row.teachers?.[grade] || '').trim().toUpperCase();
        const g2 = (row.secondaryTeachers?.[grade] || '').trim().toUpperCase();
        const teachesAsG1 = g1 === tCode;
        const teachesAsG2 = g2 === tCode && g2 !== g1;

        if (!teachesAsG1 && !teachesAsG2) return;

        let partnerCode = '';
        if (teachesAsG1 && g2 && g2 !== tCode) {
          partnerCode = g2;
        } else if (teachesAsG2 && g1 && g1 !== tCode) {
          partnerCode = g1;
        } else if (isKlinik) {
          partnerCode = findMainstreamPartnerTeacher(code, grade, tCode, matrixData);
        }

        const partnerShort = partnerCode ? shortLabels.get(partnerCode) || partnerCode : '';
        const partnerDisplay = partnerShort ? toTitleCaseLabel(partnerShort) : '';
        const prefix = formatEntryCodePrefix(code);
        const pStr = formatPeriodNumber(effectivePeriods);
        const partnerSuffix = partnerDisplay ? `(${partnerDisplay})` : '';

        entries.push({
          id: `${row.id || rowIdx}_${grade}_${tCode}_${teachesAsG2 ? 'g2' : 'g1'}`,
          subjectCode: code,
          grade,
          periods: effectivePeriods,
          displayText: `${prefix}T${grade}-${pStr}${partnerSuffix}`,
          isYear1: grade === 1,
          isKlinik,
          isTasmik,
          isAssembly: false,
          partnerLabel: partnerDisplay || undefined,
        });

        if (isKlinik) {
          klinikTotal += effectivePeriods;
        } else {
          coreTotal += effectivePeriods;
        }
      });
    });

    // Sort entries cleanly: core subjects first (by matrix order then grade), then Tasmik, then Klinik, then PN
    entries.sort((a, b) => {
      const bucket = (e: RingkasanAssignmentEntry) =>
        e.isAssembly ? 3 : e.isKlinik ? 2 : e.isTasmik ? 1 : 0;
      const ba = bucket(a);
      const bb = bucket(b);
      if (ba !== bb) return ba - bb;
      const oa = subjectOrderMap.get(a.subjectCode) ?? 999;
      const ob = subjectOrderMap.get(b.subjectCode) ?? 999;
      if (oa !== ob) return oa - ob;
      return a.grade - b.grade;
    });

    // Add Perhimpunan Rasmi (PN-1) line so visible entries sum strictly to coreTotal
    entries.push({
      id: `pn_${tCode}`,
      subjectCode: 'PN',
      grade: 0,
      periods: 1,
      displayText: 'PN-1',
      isYear1: false,
      isKlinik: false,
      isTasmik: false,
      isAssembly: true,
    });

    return {
      teacher,
      shortLabel,
      classTeacherLabel,
      entries,
      coreTotal: Math.round(coreTotal * 100) / 100,
      klinikTotal: Math.round(klinikTotal * 100) / 100,
      grandTotal: Math.round((coreTotal + klinikTotal) * 100) / 100,
    };
  });

  const hasAnyNonAssemblySubjects = allColumns.some((col) =>
    col.entries.some((e) => !e.isAssembly)
  );

  const visibleColumns = hasAnyNonAssemblySubjects
    ? allColumns.filter(
        (col) => col.entries.some((e) => !e.isAssembly) || Boolean(col.classTeacherLabel)
      )
    : allColumns;

  const rows = splitColumnsIntoRows(visibleColumns);
  const maxRowCols = rows.reduce((max, r) => Math.max(max, r.length), 1);

  return {
    columns: visibleColumns,
    rows,
    maxRowCols,
    totalCorePeriods: Math.round(
      visibleColumns.reduce((sum, c) => sum + c.coreTotal, 0) * 100
    ) / 100,
    totalKlinikPeriods: Math.round(
      visibleColumns.reduce((sum, c) => sum + c.klinikTotal, 0) * 100
    ) / 100,
    totalGrandPeriods: Math.round(
      visibleColumns.reduce((sum, c) => sum + c.grandTotal, 0) * 100
    ) / 100,
  };
}

function triggerExcelDownload(buffer: ArrayBuffer | Uint8Array, fileName: string) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const THIN_BLACK: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF334155' } };
const MEDIUM_BLACK: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: 'FF0F172A' } };
const DOUBLE_BLACK: Partial<ExcelJS.Border> = { style: 'double', color: { argb: 'FF0F172A' } };

export async function exportRingkasanAgihanToExcel(params: {
  model: RingkasanMatrixModel;
  academicYear: string;
  schoolName: string;
  schoolCode: string;
}): Promise<void> {
  const { model, academicYear, schoolName, schoolCode } = params;
  const wb = new ExcelJS.Workbook();
  const totalCols = Math.max(1, model.maxRowCols);

  const ws = wb.addWorksheet('Ringkasan Agihan', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: {
        left: 0.3,
        right: 0.3,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15,
      },
    },
  });

  for (let c = 1; c <= totalCols; c++) {
    ws.getColumn(c).width = 20;
  }

  // Title Row
  ws.mergeCells(1, 1, 1, totalCols);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `RINGKASAN AGIHAN WAKTU MENGAJAR GURU — SESI ${academicYear}`;
  titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 24;

  // Subtitle / Legend Row
  ws.mergeCells(2, 1, 2, totalCols);
  const subCell = ws.getCell(2, 1);
  subCell.value = `${schoolName} (${schoolCode})  ·  Dikemaskini: ${formatKemaskiniDate()}  ·  Biru: Guru Kelas  |  Merah: Tahun 1 (T1)  |  Hijau (+n): Klinik / Pemulihan`;
  subCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 17;

  let currentRow = 4;

  model.rows.forEach((blockCols, blockIdx) => {
    const gkRow = currentRow;
    const nameRow = currentRow + 1;
    const maxEntries = blockCols.reduce((m, col) => Math.max(m, col.entries.length), 1);
    const entriesStartRow = currentRow + 2;
    const totalRow = entriesStartRow + maxEntries;

    ws.getRow(gkRow).height = 18;
    ws.getRow(nameRow).height = 28;
    ws.getRow(totalRow).height = 22;

    blockCols.forEach((col, colIdx) => {
      const excelCol = colIdx + 1;
      const isFirstCol = colIdx === 0;
      const isLastCol = colIdx === blockCols.length - 1;

      // 1. Blue Guru Kelas Header
      const gkCell = ws.getCell(gkRow, excelCol);
      gkCell.value = col.classTeacherLabel || '';
      gkCell.font = {
        name: 'Calibri',
        size: 9,
        bold: true,
        color: { argb: 'FF1D4ED8' },
      };
      gkCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: col.classTeacherLabel ? 'FFEFF6FF' : 'FFFFFFFF' },
      };
      gkCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      gkCell.border = {
        top: MEDIUM_BLACK,
        left: isFirstCol ? MEDIUM_BLACK : THIN_BLACK,
        right: isLastCol ? MEDIUM_BLACK : THIN_BLACK,
        bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } },
      };

      // 2. Teacher Name / Short Label Header
      const headerCell = ws.getCell(nameRow, excelCol);
      headerCell.value =
        col.shortLabel === col.teacher.code
          ? col.shortLabel
          : `${col.shortLabel}\n(${col.teacher.code})`;
      headerCell.font = {
        name: 'Calibri',
        size: 10,
        bold: true,
        color: { argb: 'FF0F172A' },
      };
      headerCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      headerCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      headerCell.border = {
        top: THIN_BLACK,
        left: isFirstCol ? MEDIUM_BLACK : THIN_BLACK,
        right: isLastCol ? MEDIUM_BLACK : THIN_BLACK,
        bottom: MEDIUM_BLACK,
      };

      // 3. Subject Assignment Rows
      for (let i = 0; i < maxEntries; i++) {
        const r = entriesStartRow + i;
        if (colIdx === 0) {
          ws.getRow(r).height = 17;
        }
        const entry = col.entries[i];
        const cell = ws.getCell(r, excelCol);

        if (entry) {
          cell.value = entry.displayText;
          let colorArgb = 'FF0F172A';
          let bold = false;
          let italic = false;

          if (entry.isYear1) {
            colorArgb = 'FFDC2626'; // Red for Tahun 1
            bold = true;
          } else if (entry.isKlinik) {
            colorArgb = 'FF047857'; // Emerald for Klinik
            bold = true;
          } else if (entry.isAssembly) {
            colorArgb = 'FF64748B';
            italic = true;
          }

          cell.font = {
            name: 'Calibri',
            size: 9.5,
            bold,
            italic,
            color: { argb: colorArgb },
          };
        } else {
          cell.value = '';
        }

        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = {
          top: { style: 'hair', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } },
          left: isFirstCol ? MEDIUM_BLACK : THIN_BLACK,
          right: isLastCol ? MEDIUM_BLACK : THIN_BLACK,
        };
      }

      // 4. Footer Total Row (Core Black + Klinik Green RichText)
      const totCell = ws.getCell(totalRow, excelCol);
      const coreStr = formatPeriodNumber(col.coreTotal);
      if (col.klinikTotal > 0) {
        const klinikStr = formatPeriodNumber(col.klinikTotal);
        totCell.value = {
          richText: [
            {
              text: coreStr,
              font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } },
            },
            {
              text: `+${klinikStr}`,
              font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF16A34A' } },
            },
          ],
        };
      } else {
        totCell.value = Number(coreStr);
        totCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
      }

      totCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
      totCell.alignment = { horizontal: 'center', vertical: 'middle' };
      totCell.border = {
        top: THIN_BLACK,
        bottom: DOUBLE_BLACK,
        left: isFirstCol ? MEDIUM_BLACK : THIN_BLACK,
        right: isLastCol ? MEDIUM_BLACK : THIN_BLACK,
      };
    });

    currentRow = totalRow + (blockIdx < model.rows.length - 1 ? 2 : 1);
  });

  const buffer = await wb.xlsx.writeBuffer();
  triggerExcelDownload(
    buffer,
    `Ringkasan_Agihan_Waktu_Mengajar_Guru_Sesi_${academicYear}.xlsx`
  );
}
