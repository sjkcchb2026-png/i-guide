/**
 * iSEPADU AI — Timetable & Scheduling System Types
 * Unified Single Source of Truth for 2027 Dual-Track Timetable
 */

export type DayOfWeek = 'ISNIN' | 'SELASA' | 'RABU' | 'KHAMIS' | 'JUMAAT';
export const DAYS_OF_WEEK: DayOfWeek[] = ['ISNIN', 'SELASA', 'RABU', 'KHAMIS', 'JUMAAT'];

export interface SlotTimeInfo {
  slotId: string;       // e.g. 'W1', 'W2', 'PKAR', 'REHAT'
  label: string;        // e.g. 'Waktu 1', 'PKAR (15m)', 'REHAT'
  startTime: string;    // '07:30'
  endTime: string;      // '08:00'
  startMinutes: number; // minutes from 00:00 (e.g. 7*60 + 30 = 450)
  endMinutes: number;   // minutes from 00:00 (e.g. 8*60 = 480)
  isRecess?: boolean;
  isSpecialLocked?: boolean; // e.g. PKAR or Perhimpunan
}

export interface TimetableCell {
  subjectId: string;    // e.g. 'bc', 'bm', 'pn', 'pkar', etc.
  subjectCode: string;  // e.g. 'BC', 'BM', 'PN', 'PKAR'
  subjectName: string;  // e.g. 'BAHASA CINA'
  teacherCode: string;  // e.g. 'GB' or '1' or 'NCY/VY'
  teacherId?: string;   // Optional Firestore teacher/personnel document ID
  secondaryTeacherCode?: string; // Guru 2 (Guru Bersama / Co-Teacher)
  secondaryTeacherId?: string;
  isCoTeaching?: boolean; // Flagged for team teaching
  teacherName?: string; // e.g. 'GURU BESAR'
  periodLength?: number;// 1 (30m) or 0.5 (15m for PKAR) or 2 (60m)
  isLocked?: boolean;   // Monday W1 PN or daily 09:30 PKAR
  hasClash?: boolean;   // flagged if teacher double-booked across grades
  clashDetails?: string;
  isPemulihan?: boolean; // Flagged if Pemulihan / Klinik (KLIBM / KLIBI / KLIMT / KLISN / KLIBC) attaches to mainstream subject
  pemulihanSubjectCode?: string; // e.g., KLIBM, KLIBI, KLIMT, KLISN, KLIBC
  pemulihanTeacherCode?: string;
  pemulihanPeriodLength?: number; // Exact period weight (e.g. 0.5 or 1) for attached Klinik
  pemulihanManualOverride?: boolean;
  isManualSlot?: boolean;
  isAutoPKAR?: boolean;
  klinikSubjectCode?: string; // Tahun 1 W5 Klinik code (KLIBM..KLIBC) paired with PKAR
  klinikHalfEntries?: Array<{
    code: string;
    name?: string;
    teacherCode: string;
    len: number;
  }>; // Tahun 2-3 paired 0.5+0.5 Klinik entries inside a 1-period slot
}

// Full timetable store: [grade: 1-6][day: DayOfWeek][slotId: string] => TimetableCell
export type ScheduleGrid = Record<number, Record<DayOfWeek, Record<string, TimetableCell | null>>>;

export interface TimetableClash {
  teacherCode: string;
  day: DayOfWeek;
  gradeA: number;
  slotA: string;
  timeA: string;
  gradeB: number;
  slotB: string;
  timeB: string;
  message: string;
}

export function isKP2027Year1Active(academicYear?: string): boolean {
  if (!academicYear) return true;
  const yr = parseInt(academicYear, 10);
  return isNaN(yr) || yr >= 2027;
}

/**
 * Returns unified clock slot timing list for all grades (1-6) on any day:
 * - 07:00 - 07:15: Program Membaca (Isnin-Khamis) / Kelas Kerohanian (Jumaat), semua tahun, 0 waktu PdP
 * - 07:15 - 09:45 (W1-W5): Seragam Tahun 1-6 (Tahun 1 W5 dikunci sebagai Klinik 15m + PKAR 15m)
 * - 09:45 - 10:15: REHAT seragam Tahun 1-6
 * - 10:15 - 13:15 (W6-W11): Seragam Tahun 1-6
 *   * Isnin & Selasa: W6-W11 (tamat 13:15) + TASMIK 13:15-13:45
 *   * Rabu & Khamis: W6-W10 (tamat 12:45) + TASMIK 12:45-13:15
 *   * Jumaat: T1-T3 W6-W7 (tamat 11:15) + TASMIK 11:15-11:45 | T4-T6 W6-W8 (tamat 11:45) + TASMIK 11:45-12:15
 */
export function getGradeDaySlots(grade: number, day: DayOfWeek, _academicYear?: string): SlotTimeInfo[] {
  const isT1 = grade === 1;
  const isT1To3 = grade >= 1 && grade <= 3;
  const isFriday = day === 'JUMAAT';
  const isMonTue = day === 'ISNIN' || day === 'SELASA';

  const slots: SlotTimeInfo[] = [
    {
      slotId: 'MEMBACA',
      label: isFriday ? 'Kerohanian' : 'Membaca',
      startTime: '07:00',
      endTime: '07:15',
      startMinutes: 420,
      endMinutes: 435,
      isSpecialLocked: false,
    },
    { slotId: 'W1', label: 'W1', startTime: '07:15', endTime: '07:45', startMinutes: 435, endMinutes: 465 },
    { slotId: 'W2', label: 'W2', startTime: '07:45', endTime: '08:15', startMinutes: 465, endMinutes: 495 },
    { slotId: 'W3', label: 'W3', startTime: '08:15', endTime: '08:45', startMinutes: 495, endMinutes: 525 },
    { slotId: 'W4', label: 'W4', startTime: '08:45', endTime: '09:15', startMinutes: 525, endMinutes: 555 },
    {
      slotId: 'W5',
      label: isT1 ? 'Klinik+PKAR' : 'W5',
      startTime: '09:15',
      endTime: '09:45',
      startMinutes: 555,
      endMinutes: 585,
      isSpecialLocked: isT1,
    },
    {
      slotId: 'REHAT',
      label: 'REHAT',
      startTime: '09:45',
      endTime: '10:15',
      startMinutes: 585,
      endMinutes: 615,
      isRecess: true,
      isSpecialLocked: true,
    },
    { slotId: 'W6', label: 'W6', startTime: '10:15', endTime: '10:45', startMinutes: 615, endMinutes: 645 },
    { slotId: 'W7', label: 'W7', startTime: '10:45', endTime: '11:15', startMinutes: 645, endMinutes: 675 },
  ];

  if (isFriday) {
    if (isT1To3) {
      slots.push({
        slotId: 'TASMIK',
        label: 'TASMIK',
        startTime: '11:15',
        endTime: '11:45',
        startMinutes: 675,
        endMinutes: 705,
        isSpecialLocked: false,
      });
    } else {
      slots.push(
        { slotId: 'W8', label: 'W8', startTime: '11:15', endTime: '11:45', startMinutes: 675, endMinutes: 705 },
        {
          slotId: 'TASMIK',
          label: 'TASMIK',
          startTime: '11:45',
          endTime: '12:15',
          startMinutes: 705,
          endMinutes: 735,
          isSpecialLocked: false,
        }
      );
    }
  } else if (isMonTue) {
    slots.push(
      { slotId: 'W8', label: 'W8', startTime: '11:15', endTime: '11:45', startMinutes: 675, endMinutes: 705 },
      { slotId: 'W9', label: 'W9', startTime: '11:45', endTime: '12:15', startMinutes: 705, endMinutes: 735 },
      { slotId: 'W10', label: 'W10', startTime: '12:15', endTime: '12:45', startMinutes: 735, endMinutes: 765 },
      { slotId: 'W11', label: 'W11', startTime: '12:45', endTime: '13:15', startMinutes: 765, endMinutes: 795 },
      {
        slotId: 'TASMIK',
        label: 'TASMIK',
        startTime: '13:15',
        endTime: '13:45',
        startMinutes: 795,
        endMinutes: 825,
        isSpecialLocked: false,
      }
    );
  } else {
    // RABU & KHAMIS
    slots.push(
      { slotId: 'W8', label: 'W8', startTime: '11:15', endTime: '11:45', startMinutes: 675, endMinutes: 705 },
      { slotId: 'W9', label: 'W9', startTime: '11:45', endTime: '12:15', startMinutes: 705, endMinutes: 735 },
      { slotId: 'W10', label: 'W10', startTime: '12:15', endTime: '12:45', startMinutes: 735, endMinutes: 765 },
      {
        slotId: 'TASMIK',
        label: 'TASMIK',
        startTime: '12:45',
        endTime: '13:15',
        startMinutes: 765,
        endMinutes: 795,
        isSpecialLocked: false,
      }
    );
  }

  return slots;
}

/**
 * Checks whether two time intervals overlap in real minutes
 */
export function checkIntervalOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}
