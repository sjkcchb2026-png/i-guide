import { DAYS_OF_WEEK, ScheduleGrid } from '../components/Timetable/types';
import type { SubjectAllocationRow } from '../components/Timetable/SchoolTimetableMatrix';

export interface LocalScheduleBackup {
  schoolCode: string;
  academicYear: string;
  schedule: ScheduleGrid;
  classTeachers?: Record<number, string>;
  updatedAt: string;
  updatedAtMs: number;
  syncedToFirestore: boolean;
}

export interface LocalMatrixBackup {
  schoolCode: string;
  academicYear: string;
  matrixData: SubjectAllocationRow[];
  classTeachers: Record<number, string>;
  updatedAt: string;
  updatedAtMs: number;
  syncedToFirestore: boolean;
}

export function getScheduleBackupKey(schoolCode: string, academicYear: string): string {
  return `isepadu_timetable_clean_${schoolCode}_${academicYear}`;
}

export function getMatrixBackupKey(schoolCode: string, academicYear: string): string {
  return `isepadu_matrix_${schoolCode}_${academicYear}`;
}

export function parseIsoTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (raw && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    return (raw as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function hasScheduleGridContent(grid: ScheduleGrid | null | undefined): boolean {
  if (!grid || typeof grid !== 'object') return false;
  for (const grade of [1, 2, 3, 4, 5, 6]) {
    const gradeMap = grid[grade];
    if (!gradeMap || typeof gradeMap !== 'object') continue;
    for (const day of DAYS_OF_WEEK) {
      const daySlots = gradeMap[day];
      if (!daySlots || typeof daySlots !== 'object') continue;
      for (const [slotId, cell] of Object.entries(daySlots)) {
        if (!cell || typeof cell !== 'object') continue;
        const sc = String(cell.subjectCode || '').trim().toUpperCase();
        if (!sc) continue;
        if (slotId === 'MEMBACA' && (sc === 'MEMBACA' || sc === 'KEROHANIAN') && !cell.teacherCode?.trim()) {
          continue;
        }
        if (slotId === 'TASMIK' && sc === 'TASMIK' && !cell.teacherCode?.trim()) {
          continue;
        }
        if (sc === 'PN') continue;
        return true;
      }
    }
  }
  return false;
}

export function parseScheduleBackupRaw(
  raw: string | null,
  schoolCode: string,
  academicYear: string
): LocalScheduleBackup | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    // Structured backup v2
    if (parsed.schedule && typeof parsed.schedule === 'object') {
      const updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '';
      const updatedAtMs =
        typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs)
          ? parsed.updatedAtMs
          : parseIsoTimestampMs(updatedAt);
      return {
        schoolCode: String(parsed.schoolCode || schoolCode),
        academicYear: String(parsed.academicYear || academicYear),
        schedule: parsed.schedule as ScheduleGrid,
        classTeachers:
          parsed.classTeachers && typeof parsed.classTeachers === 'object'
            ? (parsed.classTeachers as Record<number, string>)
            : undefined,
        updatedAt,
        updatedAtMs,
        syncedToFirestore: Boolean(parsed.syncedToFirestore),
      };
    }

    // Legacy v1 raw ScheduleGrid backup
    if (parsed[1] || parsed[2] || parsed[3] || parsed[4] || parsed[5] || parsed[6]) {
      return {
        schoolCode,
        academicYear,
        schedule: parsed as ScheduleGrid,
        updatedAt: '',
        updatedAtMs: 0,
        syncedToFirestore: false,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function readLocalScheduleBackup(
  schoolCode: string,
  academicYear: string,
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null
): LocalScheduleBackup | null {
  if (!storage) return null;
  try {
    return parseScheduleBackupRaw(
      storage.getItem(getScheduleBackupKey(schoolCode, academicYear)),
      schoolCode,
      academicYear
    );
  } catch {
    return null;
  }
}

export function writeLocalScheduleBackup(
  params: {
    schoolCode: string;
    academicYear: string;
    schedule: ScheduleGrid;
    classTeachers?: Record<number, string>;
    syncedToFirestore: boolean;
    updatedAtMs?: number;
  },
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null
): LocalScheduleBackup {
  const tsMs = typeof params.updatedAtMs === 'number' && params.updatedAtMs > 0 ? params.updatedAtMs : Date.now();
  const record: LocalScheduleBackup = {
    schoolCode: params.schoolCode,
    academicYear: params.academicYear,
    schedule: JSON.parse(JSON.stringify(params.schedule)),
    ...(params.classTeachers
      ? { classTeachers: JSON.parse(JSON.stringify(params.classTeachers)) }
      : {}),
    updatedAt: new Date(tsMs).toISOString(),
    updatedAtMs: tsMs,
    syncedToFirestore: params.syncedToFirestore,
  };
  if (storage) {
    try {
      storage.setItem(
        getScheduleBackupKey(params.schoolCode, params.academicYear),
        JSON.stringify(record)
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  return record;
}

export function decideScheduleSource(params: {
  serverSchedule: ScheduleGrid | null;
  serverClassTeachers?: Record<number, string> | null;
  serverUpdatedAtMs: number;
  localBackup: LocalScheduleBackup | null;
}): {
  source: 'LOCAL' | 'SERVER' | 'EMPTY';
  schedule: ScheduleGrid | null;
  classTeachers?: Record<number, string>;
  needsCloudSync: boolean;
  resolvedUpdatedAtMs: number;
} {
  const { serverSchedule, serverClassTeachers, serverUpdatedAtMs, localBackup } = params;
  const serverHasContent = hasScheduleGridContent(serverSchedule);
  const localHasContent = Boolean(localBackup && hasScheduleGridContent(localBackup.schedule));

  if (!localHasContent && !serverHasContent) {
    return { source: 'EMPTY', schedule: null, needsCloudSync: false, resolvedUpdatedAtMs: 0 };
  }

  if (localHasContent && !serverHasContent) {
    return {
      source: 'LOCAL',
      schedule: localBackup!.schedule,
      classTeachers: localBackup!.classTeachers,
      needsCloudSync: true,
      resolvedUpdatedAtMs: localBackup!.updatedAtMs || Date.now(),
    };
  }

  if (!localHasContent && serverHasContent) {
    return {
      source: 'SERVER',
      schedule: serverSchedule,
      classTeachers: serverClassTeachers || undefined,
      needsCloudSync: false,
      resolvedUpdatedAtMs: serverUpdatedAtMs,
    };
  }

  // Both local and server have content
  const sameGrid = JSON.stringify(localBackup!.schedule) === JSON.stringify(serverSchedule);
  if (sameGrid) {
    return {
      source: 'SERVER',
      schedule: serverSchedule,
      classTeachers: serverClassTeachers || localBackup!.classTeachers || undefined,
      needsCloudSync: false,
      resolvedUpdatedAtMs: Math.max(serverUpdatedAtMs, localBackup!.updatedAtMs),
    };
  }

  // Local strictly newer than server (e.g. saved locally after quota exhaustion)
  if (localBackup!.updatedAtMs > serverUpdatedAtMs + 500) {
    return {
      source: 'LOCAL',
      schedule: localBackup!.schedule,
      classTeachers: localBackup!.classTeachers,
      needsCloudSync: !localBackup!.syncedToFirestore || localBackup!.updatedAtMs > serverUpdatedAtMs + 500,
      resolvedUpdatedAtMs: localBackup!.updatedAtMs,
    };
  }

  // Unsynced local edit from same/unknown timestamp (including legacy v1 localStorage backup without timestamp)
  if (!localBackup!.syncedToFirestore && (localBackup!.updatedAtMs === 0 || localBackup!.updatedAtMs >= serverUpdatedAtMs)) {
    return {
      source: 'LOCAL',
      schedule: localBackup!.schedule,
      classTeachers: localBackup!.classTeachers,
      needsCloudSync: true,
      resolvedUpdatedAtMs: Math.max(Date.now(), serverUpdatedAtMs + 1000),
    };
  }

  return {
    source: 'SERVER',
    schedule: serverSchedule,
    classTeachers: serverClassTeachers || undefined,
    needsCloudSync: false,
    resolvedUpdatedAtMs: serverUpdatedAtMs,
  };
}

export function readLocalMatrixBackup(
  schoolCode: string,
  academicYear: string,
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null
): LocalMatrixBackup | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(getMatrixBackupKey(schoolCode, academicYear));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.matrixData) || parsed.matrixData.length === 0) {
      return null;
    }
    const updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '';
    const updatedAtMs =
      typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs)
        ? parsed.updatedAtMs
        : parseIsoTimestampMs(updatedAt);
    return {
      schoolCode: String(parsed.schoolCode || schoolCode),
      academicYear: String(parsed.academicYear || academicYear),
      matrixData: parsed.matrixData as SubjectAllocationRow[],
      classTeachers:
        parsed.classTeachers && typeof parsed.classTeachers === 'object'
          ? (parsed.classTeachers as Record<number, string>)
          : {},
      updatedAt,
      updatedAtMs,
      syncedToFirestore: Boolean(parsed.syncedToFirestore),
    };
  } catch {
    return null;
  }
}

export function writeLocalMatrixBackup(
  params: {
    schoolCode: string;
    academicYear: string;
    matrixData: SubjectAllocationRow[];
    classTeachers: Record<number, string>;
    syncedToFirestore: boolean;
    updatedAtMs?: number;
  },
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null
): LocalMatrixBackup {
  const tsMs = typeof params.updatedAtMs === 'number' && params.updatedAtMs > 0 ? params.updatedAtMs : Date.now();
  const record: LocalMatrixBackup = {
    schoolCode: params.schoolCode,
    academicYear: params.academicYear,
    matrixData: JSON.parse(JSON.stringify(params.matrixData)),
    classTeachers: JSON.parse(JSON.stringify(params.classTeachers || {})),
    updatedAt: new Date(tsMs).toISOString(),
    updatedAtMs: tsMs,
    syncedToFirestore: params.syncedToFirestore,
  };
  if (storage) {
    try {
      storage.setItem(
        getMatrixBackupKey(params.schoolCode, params.academicYear),
        JSON.stringify(record)
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  return record;
}

export function decideMatrixSource(params: {
  serverMatrix: SubjectAllocationRow[] | null;
  serverClassTeachers?: Record<number, string> | null;
  serverUpdatedAtMs: number;
  localBackup: LocalMatrixBackup | null;
}): {
  source: 'LOCAL' | 'SERVER' | 'DEFAULT';
  matrixData: SubjectAllocationRow[] | null;
  classTeachers?: Record<number, string>;
  needsCloudSync: boolean;
} {
  const { serverMatrix, serverClassTeachers, serverUpdatedAtMs, localBackup } = params;
  const serverHas = Array.isArray(serverMatrix) && serverMatrix.length > 0;
  const localHas = Boolean(localBackup && Array.isArray(localBackup.matrixData) && localBackup.matrixData.length > 0);

  if (!localHas && !serverHas) {
    return { source: 'DEFAULT', matrixData: null, needsCloudSync: false };
  }

  if (localHas && !serverHas) {
    return {
      source: 'LOCAL',
      matrixData: localBackup!.matrixData,
      classTeachers: localBackup!.classTeachers,
      needsCloudSync: true,
    };
  }

  if (!localHas && serverHas) {
    return {
      source: 'SERVER',
      matrixData: serverMatrix,
      classTeachers: serverClassTeachers || undefined,
      needsCloudSync: false,
    };
  }

  const sameMatrix = JSON.stringify(localBackup!.matrixData) === JSON.stringify(serverMatrix);
  if (sameMatrix) {
    return {
      source: 'SERVER',
      matrixData: serverMatrix,
      classTeachers: serverClassTeachers || localBackup!.classTeachers,
      needsCloudSync: false,
    };
  }

  if (
    localBackup!.updatedAtMs > serverUpdatedAtMs + 500 ||
    (!localBackup!.syncedToFirestore && localBackup!.updatedAtMs >= serverUpdatedAtMs)
  ) {
    return {
      source: 'LOCAL',
      matrixData: localBackup!.matrixData,
      classTeachers: localBackup!.classTeachers,
      needsCloudSync: true,
    };
  }

  return {
    source: 'SERVER',
    matrixData: serverMatrix,
    classTeachers: serverClassTeachers || undefined,
    needsCloudSync: false,
  };
}
