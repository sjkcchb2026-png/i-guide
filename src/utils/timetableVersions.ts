import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  clearFirestoreWriteQuotaExhausted,
  db,
  handleFirestoreError,
  isFirestoreWriteQuotaExhausted,
  isQuotaExhaustedError,
  markFirestoreWriteQuotaExhausted,
  OperationType,
} from '../lib/firebase';
import {
  belongsToSchool,
  normalizeActiveSchoolCode,
  scopedDocId,
} from './schoolTenant';
import { ScheduleGrid } from '../components/Timetable/types';

export interface TimetableVersionRecord {
  id: string;
  docType: 'SCHEDULE_VERSION';
  schoolCode: string;
  academicYear: string;
  versionNumber: number;
  versionLabel: string;
  note?: string;
  schedule: ScheduleGrid;
  classTeachers: Record<number, string>;
  clashesCount?: number;
  emptySlotsCount?: number;
  summaryText?: string;
  createdAt: string;
  updatedAt: string;
  createdByName?: string;
  createdByEmail?: string;
  storageSource?: 'FIRESTORE' | 'LOCAL';
}

const CHINESE_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

export function toChineseVersionNumber(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return '一';
  const n = Math.floor(num);
  if (n < 10) return CHINESE_DIGITS[n];
  if (n === 10) return '十';
  if (n < 20) return `十${CHINESE_DIGITS[n % 10]}`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return `${CHINESE_DIGITS[tens]}十${ones > 0 ? CHINESE_DIGITS[ones] : ''}`;
  }
  return String(n);
}

export function formatDefaultVersionLabel(versionNumber: number): string {
  return `Versi ${versionNumber} (第${toChineseVersionNumber(versionNumber)}版本)`;
}

export function computeNextVersionNumber(versions: TimetableVersionRecord[]): number {
  if (!versions || versions.length === 0) return 1;
  const maxNum = versions.reduce((max, item) => {
    const v = Number(item.versionNumber);
    return Number.isFinite(v) && v > max ? v : max;
  }, 0);
  return maxNum + 1;
}

export function sortTimetableVersions(
  versions: TimetableVersionRecord[]
): TimetableVersionRecord[] {
  return [...versions].sort((a, b) => {
    if (a.versionNumber !== b.versionNumber) {
      return a.versionNumber - b.versionNumber;
    }
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
}

export function getLocalVersionsCacheKey(
  schoolCode: string,
  academicYear: string
): string {
  const sc = normalizeActiveSchoolCode(schoolCode);
  return `isepadu_timetable_versions_${sc}_${academicYear}`;
}

export function readLocalTimetableVersions(
  schoolCode: string,
  academicYear: string
): TimetableVersionRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(
      getLocalVersionsCacheKey(schoolCode, academicYear)
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortTimetableVersions(
      parsed.filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          item.id &&
          item.schedule &&
          typeof item.versionNumber === 'number'
      )
    );
  } catch {
    return [];
  }
}

export function writeLocalTimetableVersions(
  schoolCode: string,
  academicYear: string,
  versions: TimetableVersionRecord[]
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getLocalVersionsCacheKey(schoolCode, academicYear),
      JSON.stringify(sortTimetableVersions(versions))
    );
  } catch {
    // Ignore storage quota issues
  }
}

export function buildVersionDocId(
  schoolCode: string,
  academicYear: string,
  versionNumber: number,
  uniqueSuffix?: string
): string {
  const suffix = uniqueSuffix || Date.now().toString(36);
  return scopedDocId(schoolCode, `ver_${academicYear}_v${versionNumber}_${suffix}`);
}

function sanitizeForFirestore<T>(data: T): T {
  return JSON.parse(JSON.stringify(data));
}

export async function fetchTimetableVersions(
  schoolCode: string,
  academicYear: string
): Promise<TimetableVersionRecord[]> {
  const normalizedSchool = normalizeActiveSchoolCode(schoolCode);
  const localVersions = readLocalTimetableVersions(normalizedSchool, academicYear);

  if (!auth.currentUser) {
    return localVersions;
  }

  try {
    const q = query(
      collection(db, 'school_timetables'),
      where('schoolCode', '==', normalizedSchool),
      limit(100)
    );
    const snap = await getDocs(q);
    const firestoreVersions: TimetableVersionRecord[] = [];
    const seenIds = new Set<string>();

    snap.forEach((docSnap) => {
      const data = docSnap.data() as Partial<TimetableVersionRecord>;
      if (
        data?.docType === 'SCHEDULE_VERSION' &&
        String(data.academicYear || '') === String(academicYear) &&
        belongsToSchool(data, normalizedSchool) &&
        data.schedule
      ) {
        seenIds.add(docSnap.id);
        firestoreVersions.push({
          id: docSnap.id,
          docType: 'SCHEDULE_VERSION',
          schoolCode: normalizedSchool,
          academicYear: String(academicYear),
          versionNumber: Number(data.versionNumber) || 1,
          versionLabel:
            data.versionLabel ||
            formatDefaultVersionLabel(Number(data.versionNumber) || 1),
          note: data.note || '',
          schedule: JSON.parse(JSON.stringify(data.schedule)),
          classTeachers: data.classTeachers
            ? JSON.parse(JSON.stringify(data.classTeachers))
            : {},
          clashesCount:
            typeof data.clashesCount === 'number' ? data.clashesCount : undefined,
          emptySlotsCount:
            typeof data.emptySlotsCount === 'number'
              ? data.emptySlotsCount
              : undefined,
          summaryText: data.summaryText || '',
          createdAt: data.createdAt || data.updatedAt || new Date().toISOString(),
          updatedAt: data.updatedAt || data.createdAt || new Date().toISOString(),
          createdByName: data.createdByName || '',
          createdByEmail: data.createdByEmail || '',
          storageSource: 'FIRESTORE',
        });
      }
    });

    // Keep any local-only versions (e.g., created while Firestore write quota was exhausted)
    const merged = [...firestoreVersions];
    localVersions.forEach((lv) => {
      if (!seenIds.has(lv.id) && lv.storageSource === 'LOCAL') {
        merged.push(lv);
      }
    });

    const sorted = sortTimetableVersions(merged);
    writeLocalTimetableVersions(normalizedSchool, academicYear, sorted);
    return sorted;
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      return localVersions;
    }
    try {
      handleFirestoreError(err, OperationType.LIST, 'school_timetables');
    } catch (wrappedErr) {
      console.warn('Could not fetch timetable versions from Firestore:', wrappedErr);
    }
    return localVersions;
  }
}

export interface SaveNewVersionParams {
  schoolCode: string;
  academicYear: string;
  existingVersions: TimetableVersionRecord[];
  schedule: ScheduleGrid;
  classTeachers: Record<number, string>;
  customLabel?: string;
  note?: string;
  clashesCount?: number;
  emptySlotsCount?: number;
  summaryText?: string;
  createdByName?: string;
  createdByEmail?: string;
}

export async function saveNewTimetableVersion(
  params: SaveNewVersionParams
): Promise<{
  savedVersion: TimetableVersionRecord;
  allVersions: TimetableVersionRecord[];
  savedToFirestore: boolean;
}> {
  const normalizedSchool = normalizeActiveSchoolCode(params.schoolCode);
  const versionNumber = computeNextVersionNumber(params.existingVersions);
  const now = new Date().toISOString();
  const docId = buildVersionDocId(
    normalizedSchool,
    params.academicYear,
    versionNumber
  );

  const label =
    (params.customLabel || '').trim() || formatDefaultVersionLabel(versionNumber);

  const baseRecord: TimetableVersionRecord = {
    id: docId,
    docType: 'SCHEDULE_VERSION',
    schoolCode: normalizedSchool,
    academicYear: String(params.academicYear),
    versionNumber,
    versionLabel: label,
    note: (params.note || '').trim(),
    schedule: sanitizeForFirestore(params.schedule),
    classTeachers: sanitizeForFirestore(params.classTeachers || {}),
    clashesCount: params.clashesCount ?? 0,
    emptySlotsCount: params.emptySlotsCount ?? 0,
    summaryText: params.summaryText || '',
    createdAt: now,
    updatedAt: now,
    createdByName: params.createdByName || auth.currentUser?.displayName || '',
    createdByEmail: params.createdByEmail || auth.currentUser?.email || '',
    storageSource: 'LOCAL',
  };

  let savedToFirestore = false;
  if (auth.currentUser) {
    const path = `school_timetables/${docId}`;
    try {
      const firestorePayload = sanitizeForFirestore({
        ...baseRecord,
        storageSource: 'FIRESTORE',
      });
      await setDoc(doc(db, 'school_timetables', docId), firestorePayload);
      clearFirestoreWriteQuotaExhausted();
      baseRecord.storageSource = 'FIRESTORE';
      savedToFirestore = true;
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreWriteQuotaExhausted(err);
      } else {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  }

  const nextList = sortTimetableVersions([...params.existingVersions, baseRecord]);
  writeLocalTimetableVersions(normalizedSchool, params.academicYear, nextList);

  return {
    savedVersion: baseRecord,
    allVersions: nextList,
    savedToFirestore,
  };
}

export interface UpdateVersionParams {
  schoolCode: string;
  academicYear: string;
  existingVersions: TimetableVersionRecord[];
  versionId: string;
  versionLabel?: string;
  note?: string;
  schedule?: ScheduleGrid;
  classTeachers?: Record<number, string>;
  clashesCount?: number;
  emptySlotsCount?: number;
  summaryText?: string;
}

export async function updateTimetableVersion(
  params: UpdateVersionParams
): Promise<{
  updatedVersion: TimetableVersionRecord | null;
  allVersions: TimetableVersionRecord[];
  savedToFirestore: boolean;
}> {
  const normalizedSchool = normalizeActiveSchoolCode(params.schoolCode);
  const target = params.existingVersions.find((v) => v.id === params.versionId);
  if (!target) {
    return {
      updatedVersion: null,
      allVersions: params.existingVersions,
      savedToFirestore: false,
    };
  }

  const now = new Date().toISOString();
  const nextRecord: TimetableVersionRecord = {
    ...target,
    versionLabel:
      params.versionLabel !== undefined
        ? params.versionLabel.trim() || formatDefaultVersionLabel(target.versionNumber)
        : target.versionLabel,
    note: params.note !== undefined ? params.note.trim() : target.note || '',
    schedule:
      params.schedule !== undefined
        ? sanitizeForFirestore(params.schedule)
        : target.schedule,
    classTeachers:
      params.classTeachers !== undefined
        ? sanitizeForFirestore(params.classTeachers)
        : target.classTeachers,
    clashesCount:
      params.clashesCount !== undefined ? params.clashesCount : target.clashesCount,
    emptySlotsCount:
      params.emptySlotsCount !== undefined
        ? params.emptySlotsCount
        : target.emptySlotsCount,
    summaryText:
      params.summaryText !== undefined ? params.summaryText : target.summaryText,
    updatedAt: now,
  };

  let savedToFirestore = false;
  if (auth.currentUser) {
    const path = `school_timetables/${nextRecord.id}`;
    try {
      const firestorePayload = sanitizeForFirestore({
        ...nextRecord,
        storageSource: 'FIRESTORE',
      });
      await setDoc(doc(db, 'school_timetables', nextRecord.id), firestorePayload, {
        merge: true,
      });
      clearFirestoreWriteQuotaExhausted();
      nextRecord.storageSource = 'FIRESTORE';
      savedToFirestore = true;
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreWriteQuotaExhausted(err);
        nextRecord.storageSource = 'LOCAL';
      } else {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  } else {
    nextRecord.storageSource = 'LOCAL';
  }

  const nextList = sortTimetableVersions(
    params.existingVersions.map((v) => (v.id === nextRecord.id ? nextRecord : v))
  );
  writeLocalTimetableVersions(normalizedSchool, params.academicYear, nextList);

  return {
    updatedVersion: nextRecord,
    allVersions: nextList,
    savedToFirestore,
  };
}

export async function deleteTimetableVersion(
  schoolCode: string,
  academicYear: string,
  existingVersions: TimetableVersionRecord[],
  versionId: string
): Promise<{
  allVersions: TimetableVersionRecord[];
  deletedFromFirestore: boolean;
}> {
  const normalizedSchool = normalizeActiveSchoolCode(schoolCode);
  let deletedFromFirestore = false;

  if (auth.currentUser) {
    const path = `school_timetables/${versionId}`;
    try {
      await deleteDoc(doc(db, 'school_timetables', versionId));
      clearFirestoreWriteQuotaExhausted();
      deletedFromFirestore = true;
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreWriteQuotaExhausted(err);
      } else {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  }

  const nextList = sortTimetableVersions(
    existingVersions.filter((v) => v.id !== versionId)
  );
  writeLocalTimetableVersions(normalizedSchool, academicYear, nextList);

  return {
    allVersions: nextList,
    deletedFromFirestore,
  };
}
