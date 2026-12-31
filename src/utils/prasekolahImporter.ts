import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { DayOfWeek, DAYS_OF_WEEK } from '../components/Timetable/types';
import {
  PrasekolahTimeBlock,
  PrasekolahTimetableDoc,
  computeBlockPeriodEquivalent,
  formatMinutesToTime,
  linkPiTeacherToPrasekolahDoc,
} from './prasekolahTimetable';

export type PrasekolahDisplayMode = 'CODE' | 'BM' | 'BILINGUAL';
export type InstructionLanguage = 'BM' | 'BI' | 'BC' | 'SHARED';

export type StandardSubjectCode =
  | 'PA'
  | 'AF'
  | 'REHAT'
  | 'RP'
  | 'AP'
  | 'BM'
  | 'BI'
  | 'BC'
  | 'PI/PM'
  | 'MA'
  | 'LA'
  | 'BB'
  | 'PN';

export interface PrasekolahSubjectMeta {
  code: StandardSubjectCode | string;
  bmName: string;
  zhName: string;
  bilingualLabel: string;
  isRecess?: boolean;
}

export const PRASEKOLAH_SUBJECT_DICT: Record<StandardSubjectCode, PrasekolahSubjectMeta> = {
  PA: {
    code: 'PA',
    bmName: 'Perbualan Awal',
    zhName: '课前聚谈',
    bilingualLabel: 'Perbualan Awal / 课前聚谈',
  },
  AF: {
    code: 'AF',
    bmName: 'Aktiviti Fizikal',
    zhName: '体能活动',
    bilingualLabel: 'Aktiviti Fizikal / 体能活动',
  },
  REHAT: {
    code: 'REHAT',
    bmName: 'Rehat',
    zhName: '休息',
    bilingualLabel: 'Rehat / 休息',
    isRecess: true,
  },
  RP: {
    code: 'RP',
    bmName: 'Refleksi',
    zhName: '结束活动',
    bilingualLabel: 'Refleksi / 结束活动',
  },
  AP: {
    code: 'AP',
    bmName: 'Aktiviti Pembelajaran',
    zhName: '综合学习',
    bilingualLabel: 'Aktiviti Pembelajaran / 综合学习',
  },
  BM: {
    code: 'BM',
    bmName: 'Bahasa Melayu',
    zhName: '国语',
    bilingualLabel: 'Bahasa Melayu / 国语',
  },
  BI: {
    code: 'BI',
    bmName: 'Bahasa Inggeris',
    zhName: '英语',
    bilingualLabel: 'Bahasa Inggeris / 英语',
  },
  BC: {
    code: 'BC',
    bmName: 'Bahasa Cina',
    zhName: '华语',
    bilingualLabel: 'Bahasa Cina / 华语',
  },
  'PI/PM': {
    code: 'PI/PM',
    bmName: 'Pendidikan Islam / Moral',
    zhName: '伊斯兰/道德教育',
    bilingualLabel: 'Pendidikan Islam / Moral / 伊斯兰与道德教育',
  },
  MA: {
    code: 'MA',
    bmName: 'Matematik',
    zhName: '数学',
    bilingualLabel: 'Matematik / 数学',
  },
  LA: {
    code: 'LA',
    bmName: 'Learning Activities',
    zhName: '英语综合学习',
    bilingualLabel: 'Learning Activities / 英语综合学习',
  },
  BB: {
    code: 'BB',
    bmName: 'Main Bebas',
    zhName: '自由游戏',
    bilingualLabel: 'Main Bebas / 自由游戏',
  },
  PN: {
    code: 'PN',
    bmName: 'Perhimpunan Rasmi',
    zhName: '周会',
    bilingualLabel: 'Perhimpunan Rasmi / 周会',
  },
};

/**
 * Exact alias map ordered longest-first during substring fallback.
 */
const SUBJECT_ALIAS_ENTRIES: Array<{ pattern: string; code: StandardSubjectCode }> = [
  // Exact multi-word aliases
  { pattern: 'CIRCLE TIME (PN)', code: 'PA' },
  { pattern: 'CIRCLE TIME', code: 'PA' },
  { pattern: 'PA 课前聚谈', code: 'PA' },
  { pattern: 'PERBUALAN AWAL', code: 'PA' },
  { pattern: '课前聚谈', code: 'PA' },

  { pattern: 'AF 体能活动', code: 'AF' },
  { pattern: 'AKTIVITI FIZIKAL', code: 'AF' },
  { pattern: 'PHYSICAL ACTIVITY', code: 'AF' },
  { pattern: 'PHYSICAL', code: 'AF' },
  { pattern: '体能活动', code: 'AF' },

  { pattern: 'REHAT 休息', code: 'REHAT' },
  { pattern: 'RECESS', code: 'REHAT' },
  { pattern: 'REHAT', code: 'REHAT' },
  { pattern: '休息', code: 'REHAT' },

  { pattern: 'RP 总结活动', code: 'RP' },
  { pattern: 'REFLEKSI PENUTUP', code: 'RP' },
  { pattern: 'REFLEKSI', code: 'RP' },
  { pattern: 'CLOSING', code: 'RP' },
  { pattern: '总结活动', code: 'RP' },
  { pattern: '结束活动', code: 'RP' },

  { pattern: 'AP 综合学习', code: 'AP' },
  { pattern: 'AKTIVITI PEMBELAJARAN', code: 'AP' },
  { pattern: '综合学习', code: 'AP' },

  { pattern: 'LEARNING ACTIVITIES', code: 'LA' },
  { pattern: 'BM ASAS', code: 'BM' },
  { pattern: 'BAHASA MELAYU', code: 'BM' },
  { pattern: 'BI BASIC', code: 'BI' },
  { pattern: 'BAHASA INGGERIS', code: 'BI' },
  { pattern: 'ENGLISH LANGUAGE', code: 'BI' },
  { pattern: 'BC 华语', code: 'BC' },
  { pattern: 'BAHASA CINA', code: 'BC' },
  { pattern: '华语', code: 'BC' },

  { pattern: 'PI/PM', code: 'PI/PM' },
  { pattern: 'PI / PM', code: 'PI/PM' },
  { pattern: 'PENDIDIKAN ISLAM', code: 'PI/PM' },
  { pattern: 'PENDIDIKAN MORAL', code: 'PI/PM' },
  { pattern: 'P. ISLAM', code: 'PI/PM' },
  { pattern: 'P. MORAL', code: 'PI/PM' },
  { pattern: '道德', code: 'PI/PM' },

  { pattern: 'MA 数学', code: 'MA' },
  { pattern: 'MATEMATIK AWAL', code: 'MA' },
  { pattern: 'MATEMATIK', code: 'MA' },
  { pattern: '数学', code: 'MA' },

  { pattern: 'MAIN BEBAS', code: 'BB' },
  { pattern: 'BACA BERSAMA', code: 'BB' },
  { pattern: '自由游戏', code: 'BB' },

  // Short codes last
  { pattern: 'PA', code: 'PA' },
  { pattern: 'AF', code: 'AF' },
  { pattern: 'RP', code: 'RP' },
  { pattern: 'AP', code: 'AP' },
  { pattern: 'BM', code: 'BM' },
  { pattern: 'BI', code: 'BI' },
  { pattern: 'BC', code: 'BC' },
  { pattern: 'MA', code: 'MA' },
  { pattern: 'LA', code: 'LA' },
  { pattern: 'BB', code: 'BB' },
  { pattern: 'PN', code: 'PN' },
];

export interface SjkcTargetRow {
  key: string;
  label: string;
  bmDesc: string;
  zhDesc: string;
  codes: string[];
  targetTotal: number;
  targetBM?: number;
  targetBI?: number;
  targetBC?: number;
}

/**
 * SJKC Prasekolah standard weekly allocation (Cadangan 3 — 1200 min/week).
 */
export const SJKC_PRASEKOLAH_TARGETS: SjkcTargetRow[] = [
  { key: 'PA', label: 'PA', bmDesc: 'Perbualan Awal / Circle Time', zhDesc: '课前聚谈', codes: ['PA'], targetTotal: 100, targetBM: 40, targetBI: 40, targetBC: 20 },
  { key: 'REHAT', label: 'REHAT', bmDesc: 'Rehat / Recess', zhDesc: '休息', codes: ['REHAT'], targetTotal: 200, targetBM: 80, targetBI: 80, targetBC: 40 },
  { key: 'RP', label: 'RP', bmDesc: 'Refleksi / Closing', zhDesc: '结束活动', codes: ['RP'], targetTotal: 50, targetBM: 20, targetBI: 10, targetBC: 20 },
  { key: 'BM', label: 'BM', bmDesc: 'Bahasa Melayu', zhDesc: '国语', codes: ['BM'], targetTotal: 80, targetBM: 80 },
  { key: 'BI', label: 'BI', bmDesc: 'Bahasa Inggeris', zhDesc: '英语', codes: ['BI'], targetTotal: 80, targetBI: 80 },
  { key: 'BC', label: 'BC', bmDesc: 'Bahasa Cina', zhDesc: '华语', codes: ['BC'], targetTotal: 60, targetBC: 60 },
  { key: 'PI/PM', label: 'PI/PM', bmDesc: 'Pendidikan Islam / Moral', zhDesc: '伊斯兰/道德教育', codes: ['PI/PM'], targetTotal: 120, targetBC: 120 },
  { key: 'MA', label: 'MA', bmDesc: 'Matematik', zhDesc: '数学', codes: ['MA'], targetTotal: 60, targetBC: 60 },
  { key: 'BB', label: 'BB', bmDesc: 'Main Bebas', zhDesc: '自由游戏', codes: ['BB'], targetTotal: 30 },
  { key: 'AF', label: 'AF', bmDesc: 'Aktiviti Fizikal', zhDesc: '体能活动', codes: ['AF'], targetTotal: 150, targetBM: 60, targetBI: 60, targetBC: 30 },
  { key: 'AP/LA', label: 'AP / LA', bmDesc: 'Aktiviti Pembelajaran / Learning Activities', zhDesc: '综合学习', codes: ['AP', 'LA'], targetTotal: 270, targetBM: 110, targetBI: 120, targetBC: 40 },
];

export const STANDARD_WEEKLY_TOTAL_MINUTES = 1200;
export const STANDARD_DAILY_TOTAL_MINUTES = 240;
export const STANDARD_LANG_TOTAL_MINUTES = 390;

export interface ParsedTimeSlot {
  key: string; // e.g. '0730-0750'
  startMinutes: number;
  endMinutes: number;
  startTime: string; // '07:30'
  endTime: string;   // '07:50'
  duration: number;
}

export interface ParsedPrasekolahCell {
  day: DayOfWeek;
  slotKey: string;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  duration: number;
  rawSubject: string;
  standardCode: string;
  bmName: string;
  zhName: string;
  bilingualLabel: string;
  isRecess: boolean;
  isUnknown: boolean;
  language: InstructionLanguage;
  wasMerged?: boolean;
}

export interface PrasekolahMatrixData {
  fileName: string;
  sheetName: string;
  titleText?: string;
  className?: string;
  academicYear?: string;
  guruName?: string;
  ppmName?: string;
  timeSlots: ParsedTimeSlot[];
  grid: Record<DayOfWeek, Record<string, ParsedPrasekolahCell>>;
  dailyTotals: Record<DayOfWeek, number>;
  filteredOutCount: number;
  mergedCellsFilledCount: number;
  unmappedSubjects: string[];
  parsedAt: string;
}

export interface PrasekolahSummaryRow extends SjkcTargetRow {
  actualTotal: number;
  actualBM: number;
  actualBI: number;
  actualBC: number;
  actualShared: number;
  diffTotal: number;
  status: 'MATCH' | 'OVER' | 'UNDER';
  breakdownText?: string;
}

export interface PrasekolahWeeklySummary {
  rows: PrasekolahSummaryRow[];
  byCode: Record<string, number>;
  totalBM: number;
  totalBI: number;
  totalBC: number;
  totalShared: number;
  grandTotal: number;
  allCompliant: boolean;
  dailyCompliant: Record<DayOfWeek, boolean>;
  extraSubjects: Array<{ code: string; minutes: number }>;
}

const DAY_COLUMN_DEFAULTS: Array<{ day: DayOfWeek; minCol: number; timeCol: number; subjectCol: number }> = [
  { day: 'ISNIN', minCol: 0, timeCol: 1, subjectCol: 2 },
  { day: 'SELASA', minCol: 3, timeCol: 4, subjectCol: 5 },
  { day: 'RABU', minCol: 6, timeCol: 7, subjectCol: 8 },
  { day: 'KHAMIS', minCol: 9, timeCol: 10, subjectCol: 11 },
  { day: 'JUMAAT', minCol: 12, timeCol: 13, subjectCol: 14 },
];

export const DAY_LABELS_ZH: Record<DayOfWeek, string> = {
  ISNIN: '星期一',
  SELASA: '星期二',
  RABU: '星期三',
  KHAMIS: '星期四',
  JUMAAT: '星期五',
};

const FORMAL_START_MIN = 7 * 60 + 30; // 450 (07:30)
const FORMAL_END_MIN = 11 * 60 + 30;  // 690 (11:30)

function normalizeWhitespace(input: string): string {
  return String(input || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseClockToken(token: string): number {
  const clean = token.replace(/[:.]/g, '').trim();
  if (!/^\d{3,4}$/.test(clean)) return -1;
  const padded = clean.padStart(4, '0');
  const h = parseInt(padded.slice(0, 2), 10);
  const m = parseInt(padded.slice(2, 4), 10);
  if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

function parseTimeRangeCell(raw: string): { startMinutes: number; endMinutes: number } | null {
  if (!raw) return null;
  const normalized = normalizeWhitespace(raw)
    .replace(/[–—~〜－]/g, '-')
    .replace(/\s*-\s*/g, '-');
  const match = normalized.match(/(\d{1,2}[:.]?\d{2})-(\d{1,2}[:.]?\d{2})/);
  if (!match) return null;
  const startMinutes = parseClockToken(match[1]);
  const endMinutes = parseClockToken(match[2]);
  if (startMinutes < 0 || endMinutes <= startMinutes) return null;
  return { startMinutes, endMinutes };
}

function toSlotKey(startMinutes: number, endMinutes: number): string {
  const fmt = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;
  return `${fmt(startMinutes)}-${fmt(endMinutes)}`;
}

export function standardizePrasekolahSubject(rawText: string): {
  code: string;
  bmName: string;
  zhName: string;
  bilingualLabel: string;
  isRecess: boolean;
  isUnknown: boolean;
} {
  const cleaned = normalizeWhitespace(rawText);
  if (!cleaned) {
    return {
      code: '',
      bmName: '',
      zhName: '',
      bilingualLabel: '',
      isRecess: false,
      isUnknown: true,
    };
  }
  const upper = cleaned.toUpperCase();

  // 1) Exact match against alias entries
  for (const entry of SUBJECT_ALIAS_ENTRIES) {
    if (upper === entry.pattern.toUpperCase()) {
      const meta = PRASEKOLAH_SUBJECT_DICT[entry.code];
      return {
        code: meta.code,
        bmName: meta.bmName,
        zhName: meta.zhName,
        bilingualLabel: meta.bilingualLabel,
        isRecess: Boolean(meta.isRecess),
        isUnknown: false,
      };
    }
  }

  // 2) Normalized punctuation-stripped exact match (e.g. "PI / PM", "CIRCLE TIME(PN)")
  const compact = upper.replace(/\s+/g, '');
  for (const entry of SUBJECT_ALIAS_ENTRIES) {
    if (compact === entry.pattern.toUpperCase().replace(/\s+/g, '')) {
      const meta = PRASEKOLAH_SUBJECT_DICT[entry.code];
      return {
        code: meta.code,
        bmName: meta.bmName,
        zhName: meta.zhName,
        bilingualLabel: meta.bilingualLabel,
        isRecess: Boolean(meta.isRecess),
        isUnknown: false,
      };
    }
  }

  // 3) Longest substring / word-boundary match
  const sortedByLen = [...SUBJECT_ALIAS_ENTRIES].sort((a, b) => b.pattern.length - a.pattern.length);
  for (const entry of sortedByLen) {
    const p = entry.pattern.toUpperCase();
    const isAsciiOnly = /^[A-Z0-9\s/()]+$/.test(p);
    let matched = false;
    if (isAsciiOnly && p.length <= 3) {
      const re = new RegExp(`(^|[^A-Z])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Z]|$)`);
      matched = re.test(upper);
    } else {
      matched = upper.includes(p);
    }
    if (matched) {
      const meta = PRASEKOLAH_SUBJECT_DICT[entry.code];
      return {
        code: meta.code,
        bmName: meta.bmName,
        zhName: meta.zhName,
        bilingualLabel: meta.bilingualLabel,
        isRecess: Boolean(meta.isRecess),
        isUnknown: false,
      };
    }
  }

  // 4) Fallback preserving raw label
  return {
    code: cleaned,
    bmName: cleaned,
    zhName: cleaned,
    bilingualLabel: cleaned,
    isRecess: /REHAT|RECESS|KUDAPAN|休息/i.test(cleaned),
    isUnknown: true,
  };
}

function detectLanguageFromHexColor(rgb?: string): InstructionLanguage | null {
  if (!rgb) return null;
  const clean = rgb.replace(/^#/, '').replace(/^FF/i, '').toUpperCase();
  if (clean.length !== 6) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return null;
  // White / near-white / gray -> SHARED
  if (r > 235 && g > 235 && b > 235) return 'SHARED';
  // Yellow (high R & G, low B) -> BI
  if (r > 195 && g > 180 && b < 110) return 'BI';
  // Pink / magenta (high R & B, lower G) -> BC
  if (r > 190 && b > 140 && g < r - 25) return 'BC';
  // Green (higher G than R & B) -> BM
  if (g > r + 15 && g > b + 20) return 'BM';
  return null;
}

function inferInstructionLanguage(
  day: DayOfWeek,
  standardCode: string,
  rawSubject: string,
  colorHex?: string
): InstructionLanguage {
  const fromColor = detectLanguageFromHexColor(colorHex);
  if (fromColor) return fromColor;

  if (standardCode === 'BB') return 'SHARED';
  if (standardCode === 'PI/PM') return 'BC';
  if (standardCode === 'BC' || standardCode === 'MA') return 'BC';
  if (standardCode === 'BM') return 'BM';
  if (standardCode === 'BI' || standardCode === 'LA') return 'BI';

  // SJKC 2027 PRAINS day language pattern
  if (day === 'ISNIN' || day === 'KHAMIS') return 'BM';
  if (day === 'RABU') return 'BC';
  if (day === 'SELASA') {
    if (standardCode === 'AP' || /综合学习|道德|华语|数学|总结/.test(rawSubject)) return 'BC';
    return 'BI';
  }
  return 'BI';
}

export function formatCellLabel(
  cell: Pick<ParsedPrasekolahCell, 'standardCode' | 'bmName' | 'zhName' | 'bilingualLabel'>,
  mode: PrasekolahDisplayMode
): string {
  if (mode === 'CODE') return cell.standardCode;
  if (mode === 'BM') return cell.bmName;
  return cell.bilingualLabel;
}

function extractCellDisplayText(cell: XLSX.CellObject | undefined): string {
  if (!cell) return '';
  if (typeof cell.w === 'string' && cell.w.trim()) return cell.w;
  if (cell.v === null || cell.v === undefined) return '';
  return String(cell.v);
}

function extractCellFillHex(cell: XLSX.CellObject | undefined): string | undefined {
  if (!cell || !cell.s) return undefined;
  const s = cell.s as {
    fgColor?: { rgb?: string };
    bgColor?: { rgb?: string };
    fill?: { fgColor?: { rgb?: string } };
  };
  return s.fgColor?.rgb || s.fill?.fgColor?.rgb || s.bgColor?.rgb;
}

function isMinumPagiOrSkipRow(timeText: string, subjectText: string): boolean {
  const combined = `${timeText} ${subjectText}`.toLowerCase();
  return (
    combined.includes('minum pagi') ||
    combined.includes('bacaan bebas') ||
    combined.includes('6:45') ||
    combined.includes('6: 45') ||
    combined.includes('645')
  );
}

function extractMetadataFromGrid(grid: string[][]): {
  titleText?: string;
  guruName?: string;
  ppmName?: string;
  academicYear?: string;
} {
  let titleText: string | undefined;
  let guruName: string | undefined;
  let ppmName: string | undefined;
  let academicYear: string | undefined;

  const maxScanRows = Math.min(grid.length, 10);
  for (let r = 0; r < maxScanRows; r++) {
    const uniqueParts: string[] = [];
    const seenInRow = new Set<string>();
    (grid[r] || []).forEach((raw) => {
      const cleaned = normalizeWhitespace(raw);
      if (!cleaned) return;
      const key = cleaned.toUpperCase();
      if (seenInRow.has(key)) return;
      seenInRow.add(key);
      uniqueParts.push(cleaned);
    });
    const rowText = uniqueParts.join(' ');
    if (!rowText) continue;

    if (!titleText && /jadual\s*waktu|prasekolah/i.test(rowText)) {
      titleText = rowText;
      const yearMatch = rowText.match(/\b(20\d{2})\b/);
      if (yearMatch) academicYear = yearMatch[1];
    }

    const guruMatch = rowText.match(
      /nama\s+guru(?:\s+kelas)?\s*[:：]\s*([^|]+?)(?=\s+(?:nama\s+ppm|nama\s+guru|komunikasi\b)|$)/i
    );
    if (guruMatch && !guruName) {
      guruName = guruMatch[1].trim();
    }

    const ppmMatch = rowText.match(
      /nama\s+ppm\s*[:：]\s*([^|]+?)(?=\s+(?:nama\s+guru|nama\s+ppm|komunikasi\b)|$)/i
    );
    if (ppmMatch && !ppmName) {
      ppmName = ppmMatch[1].trim();
    }
  }

  return { titleText, guruName, ppmName, academicYear };
}

function detectDayColumnsFromHeader(grid: string[][]): Array<{
  day: DayOfWeek;
  minCol: number;
  timeCol: number;
  subjectCol: number;
}> | null {
  const dayPatterns: Array<{ day: DayOfWeek; re: RegExp }> = [
    { day: 'ISNIN', re: /\bISNIN\b|MONDAY|星期一/i },
    { day: 'SELASA', re: /\bSELASA\b|TUESDAY|星期二/i },
    { day: 'RABU', re: /\bRABU\b|WEDNESDAY|星期三/i },
    { day: 'KHAMIS', re: /\bKHAMIS\b|THURSDAY|星期四/i },
    { day: 'JUMAAT', re: /\bJUMAAT\b|FRIDAY|星期五/i },
  ];

  const maxRows = Math.min(grid.length, 15);
  for (let r = 0; r < maxRows; r++) {
    const found: Array<{ day: DayOfWeek; startCol: number }> = [];
    const row = grid[r] || [];
    for (let c = 0; c < row.length; c++) {
      const txt = normalizeWhitespace(row[c] || '');
      if (!txt) continue;
      for (const dp of dayPatterns) {
        if (dp.re.test(txt) && !found.some((f) => f.day === dp.day)) {
          found.push({ day: dp.day, startCol: c });
        }
      }
    }
    if (found.length >= 5) {
      return found.map((f) => ({
        day: f.day,
        minCol: f.startCol,
        timeCol: f.startCol + 1,
        subjectCol: f.startCol + 2,
      }));
    }
  }
  return null;
}

/**
 * Selects the best worksheet for Prasekolah matrix import.
 * Prioritizes sheet named "2027 PRAINS", then any sheet containing "PRAINS".
 */
function pickTargetSheetName(workbook: XLSX.WorkBook): string {
  const names = workbook.SheetNames;
  const exact = names.find((n) => n.trim().toUpperCase() === '2027 PRAINS');
  if (exact) return exact;
  const containsYearPrains = names.find((n) => /20\d{2}.*PRAINS|PRAINS/i.test(n));
  if (containsYearPrains) return containsYearPrains;
  const containsPra = names.find((n) => /PRASEKOLAH|PRA\b/i.test(n));
  if (containsPra) return containsPra;
  return names[0];
}

function buildMatrixFromColumns(params: {
  grid: string[][];
  colorGrid: Array<Array<string | undefined>>;
  mergedFlagGrid: boolean[][];
  dayConfigs: Array<{ day: DayOfWeek; minCol: number; timeCol: number; subjectCol: number }>;
}): {
  gridByDay: Record<DayOfWeek, Record<string, ParsedPrasekolahCell>>;
  timeSlots: ParsedTimeSlot[];
  dailyTotals: Record<DayOfWeek, number>;
  filteredOutCount: number;
  unmappedSubjects: string[];
  totalParsed: number;
} {
  const gridByDay: Record<DayOfWeek, Record<string, ParsedPrasekolahCell>> = {
    ISNIN: {},
    SELASA: {},
    RABU: {},
    KHAMIS: {},
    JUMAAT: {},
  };
  const slotMap = new Map<string, ParsedTimeSlot>();
  const dailyTotals: Record<DayOfWeek, number> = {
    ISNIN: 0,
    SELASA: 0,
    RABU: 0,
    KHAMIS: 0,
    JUMAAT: 0,
  };
  const unmappedSet = new Set<string>();
  let filteredOutCount = 0;
  let totalParsed = 0;

  // Stop scanning once we hit the bottom analysis table ("Analisis Peruntukkan" / "Jumlah waktu")
  let analysisStartRow = params.grid.length;
  for (let r = 0; r < params.grid.length; r++) {
    const line = (params.grid[r] || []).slice(0, 8).join(' ').toLowerCase();
    if (line.includes('analisis peruntukkan') || line.includes('analisis peruntukan') || line.includes('bidang pembelajaran')) {
      analysisStartRow = r;
      break;
    }
  }

  for (const cfg of params.dayConfigs) {
    for (let r = 0; r < analysisStartRow; r++) {
      const row = params.grid[r] || [];
      const minRaw = normalizeWhitespace(row[cfg.minCol] || '');
      const timeRaw = normalizeWhitespace(row[cfg.timeCol] || '');
      const subjRaw = normalizeWhitespace(row[cfg.subjectCol] || '');

      if (!timeRaw && !subjRaw) continue;

      if (isMinumPagiOrSkipRow(timeRaw, subjRaw) || isMinumPagiOrSkipRow(minRaw, '')) {
        filteredOutCount++;
        continue;
      }

      const range = parseTimeRangeCell(timeRaw);
      if (!range) continue;

      // Keep only formal timetable hours 07:30 – 11:30
      if (range.startMinutes < FORMAL_START_MIN || range.endMinutes > FORMAL_END_MIN) {
        filteredOutCount++;
        continue;
      }

      if (!subjRaw) continue;

      const durationFromClock = range.endMinutes - range.startMinutes;
      const numericMin = parseInt(minRaw, 10);
      const duration =
        !isNaN(numericMin) && numericMin > 0 && Math.abs(numericMin - durationFromClock) <= 5
          ? durationFromClock
          : durationFromClock;

      const slotKey = toSlotKey(range.startMinutes, range.endMinutes);
      if (!slotMap.has(slotKey)) {
        slotMap.set(slotKey, {
          key: slotKey,
          startMinutes: range.startMinutes,
          endMinutes: range.endMinutes,
          startTime: formatMinutesToTime(range.startMinutes),
          endTime: formatMinutesToTime(range.endMinutes),
          duration,
        });
      }

      const std = standardizePrasekolahSubject(subjRaw);
      if (std.isUnknown) unmappedSet.add(subjRaw);

      const cellHex = params.colorGrid[r]?.[cfg.subjectCol];
      const language = inferInstructionLanguage(cfg.day, std.code, subjRaw, cellHex);

      gridByDay[cfg.day][slotKey] = {
        day: cfg.day,
        slotKey,
        startTime: formatMinutesToTime(range.startMinutes),
        endTime: formatMinutesToTime(range.endMinutes),
        startMinutes: range.startMinutes,
        endMinutes: range.endMinutes,
        duration,
        rawSubject: subjRaw,
        standardCode: std.code,
        bmName: std.bmName,
        zhName: std.zhName,
        bilingualLabel: std.bilingualLabel,
        isRecess: std.isRecess,
        isUnknown: std.isUnknown,
        language,
        wasMerged: Boolean(params.mergedFlagGrid[r]?.[cfg.subjectCol]),
      };
      totalParsed++;
    }
  }

  DAYS_OF_WEEK.forEach((day) => {
    dailyTotals[day] = Object.values(gridByDay[day]).reduce((sum, c) => sum + c.duration, 0);
  });

  const timeSlots = Array.from(slotMap.values()).sort((a, b) => a.startMinutes - b.startMinutes);

  return {
    gridByDay,
    timeSlots,
    dailyTotals,
    filteredOutCount,
    unmappedSubjects: Array.from(unmappedSet),
    totalParsed,
  };
}

/**
 * Parses an uploaded Prasekolah .xlsx or .csv file using SheetJS (`xlsx`),
 * expanding `!merges`, extracting Monday–Friday 3-column horizontal blocks,
 * filtering out `Minum Pagi`, and standardizing subjects into a 2D matrix.
 */
export async function parsePrasekolahMatrixFile(file: File): Promise<PrasekolahMatrixData> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellStyles: true,
    cellText: true,
  });

  const sheetName = pickTargetSheetName(workbook);
  if (!sheetName) {
    throw new Error('文件中未找到有效的工作表。');
  }

  const ws = workbook.Sheets[sheetName];
  if (!ws || !ws['!ref']) {
    throw new Error(`工作表 "${sheetName}" 为空。`);
  }

  const range = XLSX.utils.decode_range(ws['!ref']);
  const numRows = range.e.r + 1;
  const numCols = Math.max(range.e.c + 1, 15);

  const grid: string[][] = Array.from({ length: numRows }, () => Array(numCols).fill(''));
  const colorGrid: Array<Array<string | undefined>> = Array.from({ length: numRows }, () =>
    Array(numCols).fill(undefined)
  );
  const mergedFlagGrid: boolean[][] = Array.from({ length: numRows }, () => Array(numCols).fill(false));

  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr] as XLSX.CellObject | undefined;
      if (cell) {
        grid[r][c] = extractCellDisplayText(cell);
        colorGrid[r][c] = extractCellFillHex(cell);
      }
    }
  }

  // Expand merged cells so multi-period blocks (BM Asas, BI BASIC, BC, AP, PI/PM, MA, LA) populate every slot
  let mergedCellsFilledCount = 0;
  const merges = ws['!merges'] || [];
  for (const merge of merges) {
    const startAddr = XLSX.utils.encode_cell(merge.s);
    const topLeftCell = ws[startAddr] as XLSX.CellObject | undefined;
    const fillVal = extractCellDisplayText(topLeftCell);
    const fillHex = extractCellFillHex(topLeftCell);
    for (let r = merge.s.r; r <= merge.e.r; r++) {
      if (r >= numRows) continue;
      for (let c = merge.s.c; c <= merge.e.c; c++) {
        if (c >= numCols) continue;
        if (r === merge.s.r && c === merge.s.c) continue;
        if (fillVal && !grid[r][c]) {
          grid[r][c] = fillVal;
          mergedFlagGrid[r][c] = true;
          mergedCellsFilledCount++;
        }
        if (fillHex && !colorGrid[r][c]) {
          colorGrid[r][c] = fillHex;
        }
      }
    }
  }

  // Primary: exact A-C (0,1,2), D-F (3,4,5), G-I (6,7,8), J-L (9,10,11), M-O (12,13,14)
  let parsed = buildMatrixFromColumns({
    grid,
    colorGrid,
    mergedFlagGrid,
    dayConfigs: DAY_COLUMN_DEFAULTS,
  });

  // Fallback: detect day column positions dynamically if default offsets returned empty
  if (parsed.totalParsed === 0) {
    const detected = detectDayColumnsFromHeader(grid);
    if (detected) {
      parsed = buildMatrixFromColumns({
        grid,
        colorGrid,
        mergedFlagGrid,
        dayConfigs: detected,
      });
    }
  }

  if (parsed.totalParsed === 0) {
    throw new Error(
      `未能在工作表 "${sheetName}" 中识别到星期一至星期五的横向课时结构（0730-0750 至 1120-1130）。请确认文件包含 A-O 列的横向分列格式。`
    );
  }

  const meta = extractMetadataFromGrid(grid);

  return {
    fileName: file.name,
    sheetName,
    titleText: meta.titleText,
    guruName: meta.guruName,
    ppmName: meta.ppmName,
    academicYear: meta.academicYear,
    timeSlots: parsed.timeSlots,
    grid: parsed.gridByDay,
    dailyTotals: parsed.dailyTotals,
    filteredOutCount: parsed.filteredOutCount,
    mergedCellsFilledCount,
    unmappedSubjects: parsed.unmappedSubjects,
    parsedAt: new Date().toISOString(),
  };
}

/**
 * Computes weekly total minutes by subject & language of instruction,
 * comparing against SJKC Prasekolah standard allocation (1200 min/week).
 */
export function buildPrasekolahWeeklySummary(matrix: PrasekolahMatrixData): PrasekolahWeeklySummary {
  const byCode: Record<string, number> = {};
  const byCodeLang: Record<string, { BM: number; BI: number; BC: number; SHARED: number }> = {};

  let totalBM = 0;
  let totalBI = 0;
  let totalBC = 0;
  let totalShared = 0;
  let grandTotal = 0;

  DAYS_OF_WEEK.forEach((day) => {
    Object.values(matrix.grid[day] || {}).forEach((cell) => {
      const code = cell.standardCode;
      if (!code) return;
      byCode[code] = (byCode[code] || 0) + cell.duration;
      if (!byCodeLang[code]) {
        byCodeLang[code] = { BM: 0, BI: 0, BC: 0, SHARED: 0 };
      }
      byCodeLang[code][cell.language] += cell.duration;

      if (cell.language === 'BM') totalBM += cell.duration;
      else if (cell.language === 'BI') totalBI += cell.duration;
      else if (cell.language === 'BC') totalBC += cell.duration;
      else totalShared += cell.duration;

      grandTotal += cell.duration;
    });
  });

  const knownCodes = new Set<string>();
  const rows: PrasekolahSummaryRow[] = SJKC_PRASEKOLAH_TARGETS.map((target) => {
    target.codes.forEach((c) => knownCodes.add(c));
    let actualTotal = 0;
    let actualBM = 0;
    let actualBI = 0;
    let actualBC = 0;
    let actualShared = 0;

    target.codes.forEach((code) => {
      actualTotal += byCode[code] || 0;
      const l = byCodeLang[code];
      if (l) {
        actualBM += l.BM;
        actualBI += l.BI;
        actualBC += l.BC;
        actualShared += l.SHARED;
      }
    });

    const diffTotal = actualTotal - target.targetTotal;
    const status: PrasekolahSummaryRow['status'] =
      diffTotal === 0 ? 'MATCH' : diffTotal > 0 ? 'OVER' : 'UNDER';

    const breakdownText =
      target.key === 'AP/LA'
        ? `AP ${byCode['AP'] || 0} 分钟 + LA ${byCode['LA'] || 0} 分钟`
        : undefined;

    return {
      ...target,
      actualTotal,
      actualBM,
      actualBI,
      actualBC,
      actualShared,
      diffTotal,
      status,
      breakdownText,
    };
  });

  const extraSubjects = Object.entries(byCode)
    .filter(([code]) => !knownCodes.has(code))
    .map(([code, minutes]) => ({ code, minutes }))
    .sort((a, b) => b.minutes - a.minutes);

  const dailyCompliant: Record<DayOfWeek, boolean> = {
    ISNIN: matrix.dailyTotals.ISNIN === STANDARD_DAILY_TOTAL_MINUTES,
    SELASA: matrix.dailyTotals.SELASA === STANDARD_DAILY_TOTAL_MINUTES,
    RABU: matrix.dailyTotals.RABU === STANDARD_DAILY_TOTAL_MINUTES,
    KHAMIS: matrix.dailyTotals.KHAMIS === STANDARD_DAILY_TOTAL_MINUTES,
    JUMAAT: matrix.dailyTotals.JUMAAT === STANDARD_DAILY_TOTAL_MINUTES,
  };

  const allCompliant =
    grandTotal === STANDARD_WEEKLY_TOTAL_MINUTES &&
    rows.every((r) => r.status === 'MATCH') &&
    DAYS_OF_WEEK.every((d) => dailyCompliant[d]);

  return {
    rows,
    byCode,
    totalBM,
    totalBI,
    totalBC,
    totalShared,
    grandTotal,
    allCompliant,
    dailyCompliant,
    extraSubjects,
  };
}

/**
 * Merges consecutive slots on a day that share the same standardized code and language
 * so the 2D `星期 × 时间段` matrix displays clean連堂 blocks via `colSpan`.
 */
export interface MergedRowSegment {
  cell: ParsedPrasekolahCell;
  colSpan: number;
  startSlotIndex: number;
  totalMinutes: number;
  startTime: string;
  endTime: string;
}

export function getMergedDaySegments(
  matrix: PrasekolahMatrixData,
  day: DayOfWeek
): Array<MergedRowSegment | { isEmpty: true; slotKey: string; colSpan: 1 }> {
  const result: Array<MergedRowSegment | { isEmpty: true; slotKey: string; colSpan: 1 }> = [];
  const slots = matrix.timeSlots;
  let i = 0;

  while (i < slots.length) {
    const slot = slots[i];
    const cell = matrix.grid[day]?.[slot.key];
    if (!cell) {
      result.push({ isEmpty: true, slotKey: slot.key, colSpan: 1 });
      i++;
      continue;
    }

    let colSpan = 1;
    let totalMinutes = cell.duration;
    let endTime = cell.endTime;

    while (i + colSpan < slots.length) {
      const nextSlot = slots[i + colSpan];
      const nextCell = matrix.grid[day]?.[nextSlot.key];
      if (
        nextCell &&
        nextCell.standardCode === cell.standardCode &&
        nextCell.language === cell.language &&
        nextCell.startMinutes === matrix.grid[day]?.[slots[i + colSpan - 1].key]?.endMinutes
      ) {
        totalMinutes += nextCell.duration;
        endTime = nextCell.endTime;
        colSpan++;
      } else {
        break;
      }
    }

    result.push({
      cell,
      colSpan,
      startSlotIndex: i,
      totalMinutes,
      startTime: cell.startTime,
      endTime,
    });
    i += colSpan;
  }

  return result;
}

/**
 * Converts a parsed Prasekolah 2D matrix into the system's `PrasekolahTimetableDoc`,
 * merging adjacent identical subjects into clean contiguous `PrasekolahTimeBlock` records
 * so relief assignment and teacher views work seamlessly.
 */
export function convertMatrixToPrasekolahDoc(
  matrix: PrasekolahMatrixData,
  baseDoc: PrasekolahTimetableDoc,
  piTeacher?: { code: string; name: string } | null
): PrasekolahTimetableDoc {
  const guruName = matrix.guruName || baseDoc.guruPrasekolahName;
  const ppmName = matrix.ppmName || baseDoc.ppmName;

  const blocks: Record<DayOfWeek, PrasekolahTimeBlock[]> = {
    ISNIN: [],
    SELASA: [],
    RABU: [],
    KHAMIS: [],
    JUMAAT: [],
  };

  DAYS_OF_WEEK.forEach((day) => {
    const segments = getMergedDaySegments(matrix, day);
    let seq = 1;
    segments.forEach((seg) => {
      if ('isEmpty' in seg) return;
      const { cell, startTime, endTime } = seg;
      const lastSlot = matrix.timeSlots[seg.startSlotIndex + seg.colSpan - 1];
      const endMinutes = lastSlot ? lastSlot.endMinutes : cell.endMinutes;
      const slotCode = cell.isRecess ? 'REHAT_PRA' : `${cell.standardCode || `PRA${seq}`}`;

      blocks[day].push({
        id: `${day}_${slotCode.replace(/[^A-Z0-9]/gi, '')}_${cell.startMinutes}`,
        day,
        slotCode,
        startTime,
        endTime,
        startMinutes: cell.startMinutes,
        endMinutes,
        activityName: cell.bilingualLabel || cell.rawSubject,
        learningArea:
          cell.language === 'SHARED'
            ? 'Aktiviti Dikongsi / 自由活动'
            : `Komunikasi ${cell.language} (${cell.standardCode})`,
        teacherCode: baseDoc.guruPrasekolahCode,
        teacherName: guruName,
        ppmName,
        isRecess: cell.isRecess,
        requiresRelief: !cell.isRecess,
        periodEquivalent: computeBlockPeriodEquivalent(cell.startMinutes, endMinutes, cell.isRecess),
      });
      seq++;
    });
  });

  const firstSlot = matrix.timeSlots[0];
  const lastSlot = matrix.timeSlots[matrix.timeSlots.length - 1];

  const converted: PrasekolahTimetableDoc = {
    ...baseDoc,
    guruPrasekolahName: guruName,
    ppmName,
    sessionStart: firstSlot ? firstSlot.startTime : '07:30',
    sessionEnd: lastSlot ? lastSlot.endTime : '11:30',
    blocks,
    updatedAt: new Date().toISOString(),
  };

  const resolvedPi =
    piTeacher ||
    (baseDoc.piTeacherCode
      ? { code: baseDoc.piTeacherCode, name: baseDoc.piTeacherName || baseDoc.piTeacherCode }
      : null);

  return resolvedPi ? linkPiTeacherToPrasekolahDoc(converted, resolvedPi) : converted;
}

function langFillArgb(lang: InstructionLanguage): string {
  if (lang === 'BM') return 'FFD9F99D'; // crisp lime-green
  if (lang === 'BI') return 'FFFEF08A'; // warm yellow
  if (lang === 'BC') return 'FFFBCFE8'; // soft pink
  return 'FFF8FAFC'; // neutral white/slate
}

function thinBorder(): Partial<ExcelJS.Borders> {
  const side: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF334155' } };
  return { top: side, left: side, bottom: side, right: side };
}

/**
 * Exports the converted Prasekolah 2D matrix & weekly compliance summary as a formatted
 * Excel workbook featuring school letterhead "万年烟中华公学 SJK(C) Chung Hua Balingian"
 * and KaiTi (楷体) Chinese typography.
 */
export async function exportPrasekolahStandardExcel(
  matrix: PrasekolahMatrixData,
  summary: PrasekolahWeeklySummary,
  options: {
    displayMode: PrasekolahDisplayMode;
    className?: string;
    academicYear?: string;
    guruName?: string;
    ppmName?: string;
  }
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Jadual Prasekolah Standard', {
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
    },
  });

  const slotCount = matrix.timeSlots.length;
  const totalCols = slotCount + 2; // Day + N slots + Daily Total
  const kaiFont = (size: number, bold = false, color = 'FF0F172A'): Partial<ExcelJS.Font> => ({
    name: 'KaiTi',
    size,
    bold,
    color: { argb: color },
  });

  // Column widths
  sheet.getColumn(1).width = 16;
  for (let i = 0; i < slotCount; i++) {
    sheet.getColumn(i + 2).width = options.displayMode === 'BILINGUAL' ? 20 : 15;
  }
  sheet.getColumn(totalCols).width = 13;

  // Row 1: School Letterhead
  sheet.mergeCells(1, 1, 1, totalCols);
  const r1 = sheet.getCell(1, 1);
  r1.value = '万年烟中华公学 SJK(C) Chung Hua Balingian';
  r1.font = kaiFont(16, true, 'FF0F172A');
  r1.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 28;

  // Row 2: Timetable Subtitle
  const yearLabel = options.academicYear || matrix.academicYear || '2027';
  const classLabel = options.className || 'Prasekolah Inspirasi';
  sheet.mergeCells(2, 1, 2, totalCols);
  const r2 = sheet.getCell(2, 1);
  r2.value = `学前教育班时间表 · JADUAL WAKTU ${classLabel.toUpperCase()} (${yearLabel})`;
  r2.font = kaiFont(12, true, 'FF0F766E');
  r2.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 22;

  // Row 3: Teacher & PPM Info
  sheet.mergeCells(3, 1, 3, totalCols);
  const r3 = sheet.getCell(3, 1);
  r3.value = `班级老师 Guru Kelas: ${options.guruName || matrix.guruName || '-'}    |    助理 Pembantu Pengurusan Murid (PPM): ${options.ppmName || matrix.ppmName || '-'}`;
  r3.font = kaiFont(10, false, 'FF334155');
  r3.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(3).height = 20;

  // Row 4: Legend
  sheet.mergeCells(4, 1, 4, totalCols);
  const r4 = sheet.getCell(4, 1);
  r4.value = '教学媒介语色标:   绿色 = BM 国语教学   |   黄色 = BI 英语教学   |   粉色 = BC 华语教学   |   白色 = 自由活动/共享';
  r4.font = kaiFont(9.5, false, 'FF475569');
  r4.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(4).height = 18;

  // Row 5: Matrix Header (星期 × 时间段)
  const headerRowIdx = 6;
  const hDay = sheet.getCell(headerRowIdx, 1);
  hDay.value = '星期 / 时间段\nHari / Masa';
  hDay.font = kaiFont(10, true, 'FFFFFFFF');
  hDay.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  hDay.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  hDay.border = thinBorder();

  matrix.timeSlots.forEach((slot, idx) => {
    const c = sheet.getCell(headerRowIdx, idx + 2);
    c.value = `${slot.startTime}–${slot.endTime}\n(${slot.duration} 分钟)`;
    c.font = kaiFont(9.5, true, 'FFFFFFFF');
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = thinBorder();
  });

  const hTot = sheet.getCell(headerRowIdx, totalCols);
  hTot.value = '每日合计\n(分钟)';
  hTot.font = kaiFont(9.5, true, 'FFFFFFFF');
  hTot.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  hTot.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  hTot.border = thinBorder();
  sheet.getRow(headerRowIdx).height = 32;

  // Rows: ISNIN - JUMAAT
  DAYS_OF_WEEK.forEach((day, dIdx) => {
    const rIdx = headerRowIdx + 1 + dIdx;
    sheet.getRow(rIdx).height = options.displayMode === 'BILINGUAL' ? 40 : 32;

    const dCell = sheet.getCell(rIdx, 1);
    dCell.value = `${DAY_LABELS_ZH[day]}\n${day}`;
    dCell.font = kaiFont(10, true, 'FF0F172A');
    dCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    dCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    dCell.border = thinBorder();

    const segments = getMergedDaySegments(matrix, day);
    let colCursor = 2;
    segments.forEach((seg) => {
      if ('isEmpty' in seg) {
        const emptyCell = sheet.getCell(rIdx, colCursor);
        emptyCell.value = '-';
        emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
        emptyCell.border = thinBorder();
        colCursor++;
        return;
      }

      if (seg.colSpan > 1) {
        sheet.mergeCells(rIdx, colCursor, rIdx, colCursor + seg.colSpan - 1);
      }
      const targetCell = sheet.getCell(rIdx, colCursor);
      const displayTxt = formatCellLabel(seg.cell, options.displayMode);
      targetCell.value = `${displayTxt}\n(${seg.totalMinutes}m)`;
      targetCell.font = kaiFont(options.displayMode === 'CODE' ? 10.5 : 9, true, 'FF0F172A');
      targetCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: langFillArgb(seg.cell.language) },
      };
      targetCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      for (let k = 0; k < seg.colSpan; k++) {
        sheet.getCell(rIdx, colCursor + k).border = thinBorder();
      }
      colCursor += seg.colSpan;
    });

    const totCell = sheet.getCell(rIdx, totalCols);
    const dTotal = matrix.dailyTotals[day];
    totCell.value = dTotal;
    totCell.font = kaiFont(10.5, true, dTotal === 240 ? 'FF065F46' : 'FFB91C1C');
    totCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: dTotal === 240 ? 'FFD1FAE5' : 'FFFEE2E2' },
    };
    totCell.alignment = { horizontal: 'center', vertical: 'middle' };
    totCell.border = thinBorder();
  });

  // Weekly Summary Section
  let sRow = headerRowIdx + DAYS_OF_WEEK.length + 2;
  sheet.mergeCells(sRow, 1, sRow, 8);
  const sTitle = sheet.getCell(sRow, 1);
  sTitle.value = '每周科目课时汇总与 SJKC 标准核对 (Analisis Peruntukkan Mingguan — 标准每周 1200 分钟)';
  sTitle.font = kaiFont(11, true, 'FF0F172A');
  sTitle.alignment = { horizontal: 'left', vertical: 'middle' };
  sheet.getRow(sRow).height = 24;
  sRow++;

  const sumHeaders = ['科目代码', '科目名称 (双语)', 'BM (分)', 'BI (分)', 'BC (分)', '实际总计 (分)', 'SJKC 标准 (分)', '核对状态'];
  sumHeaders.forEach((h, i) => {
    const c = sheet.getCell(sRow, i + 1);
    c.value = h;
    c.font = kaiFont(9.5, true, 'FFFFFFFF');
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = thinBorder();
  });
  sheet.getRow(sRow).height = 22;
  sRow++;

  summary.rows.forEach((row) => {
    const vals: Array<string | number> = [
      row.label,
      `${row.bmDesc} / ${row.zhDesc}`,
      row.actualBM || '-',
      row.actualBI || '-',
      row.actualBC || '-',
      row.actualTotal,
      row.targetTotal,
      row.status === 'MATCH'
        ? '符合标准 ✓'
        : row.status === 'OVER'
        ? `超出 +${row.diffTotal} 分`
        : `缺少 ${row.diffTotal} 分`,
    ];
    vals.forEach((v, i) => {
      const c = sheet.getCell(sRow, i + 1);
      c.value = v;
      c.font = kaiFont(9.5, i === 0 || i >= 5, i === 7 && row.status !== 'MATCH' ? 'FFB91C1C' : 'FF0F172A');
      c.alignment = { horizontal: i === 1 ? 'left' : 'center', vertical: 'middle' };
      c.border = thinBorder();
      if (i === 7) {
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: row.status === 'MATCH' ? 'FFD1FAE5' : 'FFFEF3C7' },
        };
      }
    });
    sheet.getRow(sRow).height = 20;
    sRow++;
  });

  // Grand total row
  const gtVals: Array<string | number> = [
    '合计',
    `每周总课时 (含共享/BB ${summary.totalShared} 分)`,
    summary.totalBM,
    summary.totalBI,
    summary.totalBC,
    summary.grandTotal,
    STANDARD_WEEKLY_TOTAL_MINUTES,
    summary.grandTotal === STANDARD_WEEKLY_TOTAL_MINUTES ? '符合 1200 分钟 ✓' : `差异 ${summary.grandTotal - STANDARD_WEEKLY_TOTAL_MINUTES} 分`,
  ];
  gtVals.forEach((v, i) => {
    const c = sheet.getCell(sRow, i + 1);
    c.value = v;
    c.font = kaiFont(10, true, 'FF0F172A');
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    c.alignment = { horizontal: i === 1 ? 'left' : 'center', vertical: 'middle' };
    c.border = thinBorder();
  });
  sheet.getRow(sRow).height = 22;

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `万年烟中华公学_Prasekolah_标准时间表_${yearLabel}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
