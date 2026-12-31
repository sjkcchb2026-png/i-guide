import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  db,
  auth,
  handleFirestoreError,
  OperationType,
  isFirestoreWriteQuotaExhausted,
  isQuotaExhaustedError,
  markFirestoreWriteQuotaExhausted,
  clearFirestoreWriteQuotaExhausted,
} from '../../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, onSnapshot, setDoc } from 'firebase/firestore';
import { PersonnelProfile } from '../../types';
import { isTeacherForTimetable } from '../../utils/checkoutRules';
import { SchoolTimetableMatrix, SubjectAllocationRow } from './SchoolTimetableMatrix';
import { JKeyinGrid } from './JKeyinGrid';
import { JUtamaView, JUtamaPrintableSheet } from './JUtamaView';
import { ClassTimetableView, LampiranAPrintableSheet } from './ClassTimetableView';
import { BilikGuruReliefView } from './BilikGuruReliefView';
import { PrasekolahTimetableView } from './PrasekolahTimetableView';
import {
  PrasekolahTimetableDoc,
  findIslamicTeacher,
  linkPiTeacherToPrasekolahDoc,
  normalizePrasekolahTimetableDoc,
} from '../../utils/prasekolahTimetable';
import { TeacherTimetableView, LampiranBPrintableSheet } from './TeacherTimetableView';
import { ReliefSchedulingView } from '../ReliefSchedulingView';
import { exportAllTimetablesToExcel } from '../../utils/timetableExport';
import { OFFICIAL_TEACHERS, generateTeacherShortCode } from '../../constants/officialRoster';
import {
  buildDefaultCurriculumMatrix,
  getDefaultClassTeachers,
  hasAnyTeacherAssigned,
  hydrateMatrixTeachers,
  normalizeSavedMatrixForKP2027,
} from '../../constants/defaultCurriculumMatrix';
import { useSchoolTenant } from '../../contexts/SchoolTenantContext';
import {
  belongsToSchool,
  isLegacyDefaultSchool,
  normalizeActiveSchoolCode,
  scopedDocId,
} from '../../utils/schoolTenant';
import { 
  ScheduleGrid, 
  DAYS_OF_WEEK,
  TimetableClash 
} from './types';
import { 
  auditMatrixCompliance,
  autoPairPKARInGrid,
  createEmptyScheduleGrid, 
  detectScheduleClashes, 
  diagnoseScheduleHealth,
  generateAutoSchedule,
  reconcileGridTeachersWithMatrix,
  repairScheduleViolations,
  smartAutoRepairSchedule,
  validateTimetable
} from './autoScheduler';
import {
  TeacherDirectoryEntry,
  getDesignatedPemulihanTeacherCode,
  hydrateSchedulePemulihanLinks,
  isPaiOrGpiTeacher,
} from '../../utils/lampiranData';
import {
  isSchoolLeadershipRole,
  useAcademicAccessControl,
} from '../../utils/academicAccessControl';
import { 
  Table, 
  Layers, 
  Printer, 
  GraduationCap, 
  Users, 
  UserCheck, 
  Sparkles, 
  AlertTriangle, 
  Save, 
  CheckCircle2, 
  ToggleLeft, 
  ToggleRight,
  Bell,
  Calendar,
  FileSpreadsheet,
  Download,
  Baby,
  Search,
  Wrench
} from 'lucide-react';
import { TimetableVersionBar } from './TimetableVersionBar';
import {
  TimetableVersionRecord,
  deleteTimetableVersion,
  fetchTimetableVersions,
  readLocalTimetableVersions,
  saveNewTimetableVersion,
  updateTimetableVersion,
} from '../../utils/timetableVersions';
import {
  decideMatrixSource,
  decideScheduleSource,
  parseIsoTimestampMs,
  readLocalMatrixBackup,
  readLocalScheduleBackup,
  writeLocalMatrixBackup,
  writeLocalScheduleBackup,
} from '../../utils/timetablePersistence';

export type TimetableTab = 
  | 'AGIHAN' 
  | 'JKEYIN' 
  | 'JUTAMAP' 
  | 'JUTAMAL' 
  | 'JT1_6' 
  | 'PRASEKOLAH'
  | 'BGURU' 
  | 'GURU_KOSONG'
  | 'RELIEF'
  | 'JG1_50';

interface TimetableSystemProps {
  activeAcademicYear?: string;
  defaultTeacherCode?: string;
  initialTab?: TimetableTab;
  schoolCode?: string;
  schoolName?: string;
  currentUser?: any;
}

export const TimetableSystem: React.FC<TimetableSystemProps> = ({
  activeAcademicYear = '2027',
  defaultTeacherCode,
  initialTab = 'AGIHAN',
  schoolCode: propSchoolCode,
  schoolName: propSchoolName,
  currentUser,
}) => {
  const tenant = useSchoolTenant();
  const activeSchoolCode = normalizeActiveSchoolCode(propSchoolCode || tenant.schoolCode);
  const activeSchoolName = propSchoolName || tenant.schoolName;
  const isLegacySchool = isLegacyDefaultSchool(activeSchoolCode);

  const [activeTab, setActiveTab] = useState<TimetableTab>(initialTab);
  const [selectedYear, setSelectedYear] = useState<string>(activeAcademicYear || '2027');
  const accessProfile = useAcademicAccessControl(currentUser, selectedYear, activeSchoolCode);
  const syncLeadership = useMemo(
    () =>
      isSchoolLeadershipRole({
        role: currentUser?.role,
        leadershipRole: currentUser?.leadershipRole,
        position: currentUser?.position,
        jawatan: currentUser?.jawatan,
        shortCode: currentUser?.shortCode || currentUser?.code,
        isSystemAdmin: currentUser?.isSystemAdmin,
      }),
    [
      currentUser?.role,
      currentUser?.leadershipRole,
      currentUser?.position,
      currentUser?.jawatan,
      currentUser?.shortCode,
      currentUser?.code,
      currentUser?.isSystemAdmin,
    ]
  );
  const canViewAllTimetables =
    accessProfile.canViewAllTimetables ||
    accessProfile.isAcademicAdmin ||
    syncLeadership.canViewAllTimetables ||
    syncLeadership.isLeadership;
  const isAcademicAdmin = canViewAllTimetables;
  const allowedClassGrades = useMemo(
    () => accessProfile.classTeacherOf.map((c) => c.yearLevel),
    [accessProfile.classTeacherOf]
  );

  // Enforce allowed read-only tabs when isAcademicAdmin === false
  useEffect(() => {
    if (!isAcademicAdmin) {
      const allowedNonAdminTabs: TimetableTab[] = ['JG1_50', 'JUTAMAP', 'JUTAMAL'];
      if (allowedClassGrades.length > 0) {
        allowedNonAdminTabs.push('JT1_6');
      }
      if (!allowedNonAdminTabs.includes(activeTab)) {
        setActiveTab('JG1_50');
      }
    }
  }, [isAcademicAdmin, allowedClassGrades, activeTab]);
  const [displayMode, setDisplayMode] = useState<'NUMBER' | 'CODE'>('CODE');
  const [personnelList, setPersonnelList] = useState<PersonnelProfile[]>([]);
  const [matrixData, setMatrixData] = useState<SubjectAllocationRow[]>(() =>
    buildDefaultCurriculumMatrix(activeAcademicYear || '2027', { includeLegacyTeachers: isLegacySchool })
  );
  const [classTeachers, setClassTeachers] = useState<Record<number, string>>(() =>
    getDefaultClassTeachers(isLegacySchool)
  );

  const [schedule, setSchedule] = useState<ScheduleGrid>(createEmptyScheduleGrid());
  const [prasekolahDoc, setPrasekolahDoc] = useState<PrasekolahTimetableDoc>(() =>
    normalizePrasekolahTimetableDoc(null, {
      id: scopedDocId(activeSchoolCode, `prasekolah_${activeAcademicYear || '2027'}`),
      schoolCode: activeSchoolCode,
      academicYear: activeAcademicYear || '2027',
      guruPrasekolahCode: isLegacySchool ? 'SW' : 'GPRA',
      guruPrasekolahName: isLegacySchool ? 'STEPHANIE WONG ENG HEE' : 'Guru Prasekolah',
      ppmName: 'PPM Prasekolah',
    })
  );
  const [isSavingPrasekolah, setIsSavingPrasekolah] = useState<boolean>(false);
  const [clashes, setClashes] = useState<TimetableClash[]>([]);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [isExportingAll, setIsExportingAll] = useState<boolean>(false);
  const [isBulkPrinting, setIsBulkPrinting] = useState<boolean>(false);

  const [versions, setVersions] = useState<TimetableVersionRecord[]>(() =>
    readLocalTimetableVersions(activeSchoolCode, activeAcademicYear || '2027')
  );
  const [isLoadingVersions, setIsLoadingVersions] = useState<boolean>(false);
  const [isSavingVersion, setIsSavingVersion] = useState<boolean>(false);
  const [previewingVersionId, setPreviewingVersionId] = useState<string | null>(null);
  const previewingVersionIdRef = useRef<string | null>(null);
  const activeServerScheduleRef = useRef<{
    schedule: ScheduleGrid;
    classTeachers: Record<number, string>;
  } | null>(null);

  const firestoreWriteBlockedRef = useRef<boolean>(isFirestoreWriteQuotaExhausted());
  const lastAutoPersistedSigRef = useRef<string>('');
  const loadedSavedScheduleFromFirestoreRef = useRef<boolean>(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingAutoSaveRef = useRef<{
    docId: string;
    payload: any;
    sig: string;
    grid: ScheduleGrid;
    classTeachers: Record<number, string>;
    schoolCode: string;
    academicYear: string;
    updatedAtMs: number;
  } | null>(null);
  const lastSyncedLocalKeyRef = useRef<string>('');
  const localCleanScheduleRef = useRef<{ school: string; year: string; grid: ScheduleGrid; sig: string } | null>(null);

  const flushPendingScheduleSave = () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const pending = pendingAutoSaveRef.current;
    if (!pending) return;
    pendingAutoSaveRef.current = null;

    firestoreWriteBlockedRef.current = false;

    const scheduleDocRef = doc(db, 'school_timetables', pending.docId);
    setDoc(scheduleDocRef, pending.payload, { merge: true })
      .then(() => {
        lastAutoPersistedSigRef.current = pending.sig;
        clearFirestoreWriteQuotaExhausted();
        firestoreWriteBlockedRef.current = false;
        writeLocalScheduleBackup({
          schoolCode: pending.schoolCode,
          academicYear: pending.academicYear,
          schedule: pending.grid,
          classTeachers: pending.classTeachers,
          syncedToFirestore: true,
          updatedAtMs: pending.updatedAtMs,
        });
      })
      .catch((err) => {
        lastAutoPersistedSigRef.current = '';
        if (isQuotaExhaustedError(err)) {
          markFirestoreWriteQuotaExhausted(err);
          firestoreWriteBlockedRef.current = true;
        }
      });
  };

  useEffect(() => {
    const onAfterPrint = () => setIsBulkPrinting(false);
    const onPageHideOrUnload = () => {
      flushPendingScheduleSave();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingScheduleSave();
      }
    };
    window.addEventListener('afterprint', onAfterPrint);
    window.addEventListener('beforeunload', onPageHideOrUnload);
    window.addEventListener('pagehide', onPageHideOrUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('afterprint', onAfterPrint);
      window.removeEventListener('beforeunload', onPageHideOrUnload);
      window.removeEventListener('pagehide', onPageHideOrUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushPendingScheduleSave();
    };
  }, []);

  const sanitizeLoadedGrid = (
    rawGrid: ScheduleGrid,
    mat: SubjectAllocationRow[],
    year: string,
    pemCode?: string
  ): ScheduleGrid => {
    const cleaned = hydrateSchedulePemulihanLinks(JSON.parse(JSON.stringify(rawGrid)), pemCode);
    // Tahun 1 Friday starts directly at 07:00 without Kerohanian; strip any stale MEMBACA/PKAR
    if (cleaned[1]?.['JUMAAT']?.['MEMBACA']) {
      delete cleaned[1]['JUMAAT']['MEMBACA'];
    }
    [1, 2, 3, 4, 5, 6].forEach((g) => {
      DAYS_OF_WEEK.forEach((d) => {
        if (g === 1 && d === 'JUMAAT') return;
        if (cleaned[g]?.[d]?.['PKAR']) {
          delete cleaned[g][d]['PKAR'];
        }
      });
    });
    const effectiveMat =
      isLegacySchool && !hasAnyTeacherAssigned(mat)
        ? hydrateMatrixTeachers(mat, year, true)
        : mat;
    if (effectiveMat.length > 0 && hasAnyTeacherAssigned(effectiveMat)) {
      let hasMissingOrGpi = false;
      [1, 2, 3, 4, 5, 6].forEach((g) => {
        DAYS_OF_WEEK.forEach((d) => {
          Object.entries(cleaned[g]?.[d] || {}).forEach(([sid, c]) => {
            if (!c || sid === 'REHAT' || sid === 'MEMBACA' || sid === 'TASMIK' || sid === 'PKAR') return;
            const sc = (c.subjectCode || '').trim().toUpperCase();
            if (!sc || sc === 'PN' || sc === 'PM' || sc === 'PAI' || sc === 'PM/PAI') return;
            const isKlinikCell =
              sc === 'KLIBM' ||
              sc === 'KLIBI' ||
              sc === 'KLIMT' ||
              sc === 'KLISN' ||
              sc === 'KLIBC' ||
              sc.endsWith('+PKAR') ||
              (Array.isArray(c.klinikHalfEntries) && c.klinikHalfEntries.length > 0);
            if (
              !c.teacherCode?.trim() ||
              (!isKlinikCell && isPaiOrGpiTeacher({ code: c.teacherCode })) ||
              (c.secondaryTeacherCode?.trim() && sc !== 'AM') ||
              (c.isCoTeaching && sc !== 'AM')
            ) {
              hasMissingOrGpi = true;
            }
          });
        });
      });

      const activeT1Kliniks = effectiveMat
        .filter((r) => {
          const rc = (r.subjectCode || '').trim().toUpperCase();
          return (
            (rc === 'KLIBM' || rc === 'KLIBC' || rc === 'KLIMT' || rc === 'KLISN') &&
            Number(r.periods?.[1] || 0) > 0
          );
        })
        .map((r) => (r.subjectCode || '').trim().toUpperCase());
      if (activeT1Kliniks.length > 0) {
        const seenW5Kliniks: string[] = [];
        (['ISNIN', 'SELASA', 'RABU', 'KHAMIS'] as const).forEach((d) => {
          const w5Cell = cleaned[1]?.[d]?.['W5'];
          if (!w5Cell || !w5Cell.teacherCode?.trim()) {
            hasMissingOrGpi = true;
            return;
          }
          const kCode = (w5Cell.klinikSubjectCode || (w5Cell.subjectCode || '').replace(/\+PKAR$/i, ''))
            .trim()
            .toUpperCase();
          if (!kCode || seenW5Kliniks.includes(kCode)) {
            hasMissingOrGpi = true;
          }
          if (kCode) seenW5Kliniks.push(kCode);
        });
        if (activeT1Kliniks.some((kc) => !seenW5Kliniks.includes(kc))) {
          hasMissingOrGpi = true;
        }
      }

      if (hasMissingOrGpi) {
        return hydrateSchedulePemulihanLinks(
          reconcileGridTeachersWithMatrix(cleaned, effectiveMat, year, true),
          pemCode
        );
      }
    }
    return cleaned;
  };

  // Immediately hydrate local backup when school/year changes before Firestore snapshot arrives
  useEffect(() => {
    const localMat = readLocalMatrixBackup(activeSchoolCode, selectedYear);
    const normalizedLocalMat =
      localMat && localMat.matrixData.length > 0
        ? normalizeSavedMatrixForKP2027([...localMat.matrixData], selectedYear, isLegacySchool)
        : null;
    const activeMat = normalizedLocalMat && normalizedLocalMat.length > 0 ? normalizedLocalMat : matrixData;
    const localSched = readLocalScheduleBackup(activeSchoolCode, selectedYear);
    if (localSched && localSched.schedule) {
      setSchedule(sanitizeLoadedGrid(localSched.schedule, activeMat, selectedYear, guruPemulihanCode));
      if (localSched.classTeachers && Object.keys(localSched.classTeachers).length > 0) {
        setClassTeachers(JSON.parse(JSON.stringify(localSched.classTeachers)));
      }
      loadedSavedScheduleFromFirestoreRef.current = true;
    }
    if (normalizedLocalMat && normalizedLocalMat.length > 0) {
      setMatrixData(normalizedLocalMat);
      if (localMat?.classTeachers && Object.values(localMat.classTeachers).filter(Boolean).length > 0) {
        setClassTeachers({ ...localMat.classTeachers });
      }
    }
  }, [activeSchoolCode, selectedYear]);

  // Sync year prop if changed by parent
  useEffect(() => {
    if (activeAcademicYear) {
      setSelectedYear(activeAcademicYear);
    }
  }, [activeAcademicYear]);

  // Load Personnel list and live-sync timetable data from Firestore
  useEffect(() => {
    let isMounted = true;
    let unsubSchedule: (() => void) | null = null;
    let unsubPrasekolah: (() => void) | null = null;

    async function loadData() {
      try {
        // 1. Load both Personnel and Teachers collections (Strictly teachers & leadership in active school; exclude AKP)
        const [pSnap, tSnap] = await Promise.all([
          getDocs(collection(db, 'personnel')).catch(() => null),
          getDocs(collection(db, 'teachers')).catch(() => null),
        ]);
        const teachers: PersonnelProfile[] = [];
        const seenKeys = new Set<string>();
        [pSnap, tSnap].forEach((snap) => {
          if (!snap || snap.empty) return;
          snap.forEach((d) => {
            const data = d.data();
            if (belongsToSchool(data, activeSchoolCode) && isTeacherForTimetable(data) && data.name) {
              const emailKey = String(data.email || '').toLowerCase().trim();
              const idKey = d.id;
              const nameKey = String(data.name || '').replace(/\s+/g, ' ').trim().toUpperCase();
              if ((emailKey && seenKeys.has(`e:${emailKey}`)) || seenKeys.has(`id:${idKey}`) || seenKeys.has(`n:${nameKey}`)) {
                return;
              }
              if (emailKey) seenKeys.add(`e:${emailKey}`);
              seenKeys.add(`id:${idKey}`);
              if (nameKey) seenKeys.add(`n:${nameKey}`);
              teachers.push({ ...data, id: d.id } as PersonnelProfile);
            }
          });
        });

        // Only merge Balingian official teachers for legacy YCC3404
        if (isLegacySchool) {
          OFFICIAL_TEACHERS.forEach((ot) => {
            const exists = teachers.some(
              (p) =>
                (p.email && p.email.toLowerCase().trim() === ot.email.toLowerCase().trim()) ||
                (p.name && (p.name.toUpperCase().includes(ot.name.toUpperCase()) || ot.name.toUpperCase().includes(p.name.toUpperCase())))
            );
            if (!exists) {
              teachers.push(ot as any);
            }
          });
        }

        if (isMounted) setPersonnelList(teachers);

        // 2. Load Matrix Data (compare Firestore vs local backup so unsynced local edits are never lost)
        const matrixDocRef = doc(db, 'school_timetables', scopedDocId(activeSchoolCode, `matrix_${selectedYear}`));
        const matrixSnap = await getDoc(matrixDocRef);
        const defaultMat: SubjectAllocationRow[] = buildDefaultCurriculumMatrix(selectedYear, {
          includeLegacyTeachers: isLegacySchool,
        });
        const defaultCT: Record<number, string> = getDefaultClassTeachers(isLegacySchool);

        const mData = matrixSnap.exists() ? matrixSnap.data() : null;
        const serverMatrix =
          mData && Array.isArray(mData.matrixData) && mData.matrixData.length > 0
            ? ([...mData.matrixData] as SubjectAllocationRow[])
            : null;
        const serverClassTeachers =
          mData?.classTeachers && Object.values(mData.classTeachers).filter(Boolean).length > 0
            ? (mData.classTeachers as Record<number, string>)
            : null;
        const localMat = readLocalMatrixBackup(activeSchoolCode, selectedYear);
        const matDecision = decideMatrixSource({
          serverMatrix,
          serverClassTeachers,
          serverUpdatedAtMs: parseIsoTimestampMs(mData?.updatedAt),
          localBackup: localMat,
        });

        let resolvedMatrix: SubjectAllocationRow[] = matDecision.matrixData
          ? normalizeSavedMatrixForKP2027([...matDecision.matrixData], selectedYear, isLegacySchool)
          : defaultMat;
        let resolvedClassTeachers: Record<number, string> =
          matDecision.classTeachers && Object.values(matDecision.classTeachers).filter(Boolean).length > 0
            ? { ...matDecision.classTeachers }
            : defaultCT;

        if (matDecision.source === 'LOCAL' && matDecision.needsCloudSync) {
          const matSyncTs = localMat?.updatedAtMs || Date.now();
          const matPayload = JSON.parse(
            JSON.stringify({
              schoolCode: activeSchoolCode,
              academicYear: selectedYear,
              matrixData: resolvedMatrix,
              classTeachers: resolvedClassTeachers,
              updatedAt: new Date(matSyncTs).toISOString(),
            })
          );
          setDoc(matrixDocRef, matPayload, { merge: true })
            .then(() => {
              clearFirestoreWriteQuotaExhausted();
              writeLocalMatrixBackup({
                schoolCode: activeSchoolCode,
                academicYear: selectedYear,
                matrixData: resolvedMatrix,
                classTeachers: resolvedClassTeachers,
                syncedToFirestore: true,
                updatedAtMs: matSyncTs,
              });
            })
            .catch((err) => {
              if (isQuotaExhaustedError(err)) markFirestoreWriteQuotaExhausted(err);
            });
        }

        if (isMounted) {
          setMatrixData(resolvedMatrix);
          setClassTeachers(resolvedClassTeachers);
        }

        const loadedPemTeacher = teachers.find(
          (t) => (t as any).isGuruPemulihan === true && !isPaiOrGpiTeacher(t as any)
        );
        const loadedPemCode = loadedPemTeacher
          ? (
              (loadedPemTeacher as any).code ||
              generateTeacherShortCode((loadedPemTeacher.name || '').replace(/\s+/g, ' ').trim())
            )
              .trim()
              .toUpperCase()
          : '';

        // 3. Live-sync Schedule Grid from school_timetables (protect unsynced/newer local backups from stale Firestore overwrites)
        loadedSavedScheduleFromFirestoreRef.current = false;
        previewingVersionIdRef.current = null;
        setPreviewingVersionId(null);
        activeServerScheduleRef.current = null;
        setVersions(readLocalTimetableVersions(activeSchoolCode, selectedYear));
        setIsLoadingVersions(true);
        fetchTimetableVersions(activeSchoolCode, selectedYear)
          .then((list) => {
            if (isMounted) setVersions(list);
          })
          .finally(() => {
            if (isMounted) setIsLoadingVersions(false);
          });

        if (unsubSchedule) unsubSchedule();
        const scheduleDocRef = doc(db, 'school_timetables', scopedDocId(activeSchoolCode, `schedule_${selectedYear}`));
        unsubSchedule = onSnapshot(
          scheduleDocRef,
          (scheduleSnap) => {
            if (!isMounted) return;
            const sData = scheduleSnap.exists() ? scheduleSnap.data() : null;
            const serverGrid: ScheduleGrid | null = sData?.schedule
              ? (JSON.parse(JSON.stringify(sData.schedule)) as ScheduleGrid)
              : null;
            const serverTeachers: Record<number, string> =
              sData?.classTeachers && Object.keys(sData.classTeachers).length > 0
                ? JSON.parse(JSON.stringify(sData.classTeachers))
                : resolvedClassTeachers;
            const serverUpdatedAtMs = parseIsoTimestampMs(sData?.updatedAt);

            const localBackup = readLocalScheduleBackup(activeSchoolCode, selectedYear);
            const decision = decideScheduleSource({
              serverSchedule: serverGrid,
              serverClassTeachers: serverTeachers,
              serverUpdatedAtMs,
              localBackup,
            });

            if (decision.source === 'LOCAL' && decision.schedule) {
              const recoveredGrid: ScheduleGrid = sanitizeLoadedGrid(
                decision.schedule,
                resolvedMatrix,
                selectedYear,
                loadedPemCode
              );
              const recoveredTeachers =
                decision.classTeachers && Object.keys(decision.classTeachers).length > 0
                  ? JSON.parse(JSON.stringify(decision.classTeachers))
                  : serverTeachers;

              activeServerScheduleRef.current = {
                schedule: recoveredGrid,
                classTeachers: recoveredTeachers,
              };
              loadedSavedScheduleFromFirestoreRef.current = true;
              const recSig = JSON.stringify(recoveredGrid);

              // Upgrade v1 backup to timestamped v2 so future comparisons stay accurate
              if (!localBackup || localBackup.updatedAtMs === 0) {
                writeLocalScheduleBackup({
                  schoolCode: activeSchoolCode,
                  academicYear: selectedYear,
                  schedule: recoveredGrid,
                  classTeachers: recoveredTeachers,
                  syncedToFirestore: false,
                  updatedAtMs: decision.resolvedUpdatedAtMs,
                });
              }

              if (!previewingVersionIdRef.current) {
                const readOnlyValidation = validateTimetable(recoveredGrid, selectedYear, loadedPemCode);
                setSchedule(recoveredGrid);
                setClashes(readOnlyValidation.clashes);
                if (decision.classTeachers && Object.keys(decision.classTeachers).length > 0) {
                  setClassTeachers(recoveredTeachers);
                }
              }

              const syncKey = `${activeSchoolCode}_${selectedYear}_${recSig}`;
              if (decision.needsCloudSync && lastSyncedLocalKeyRef.current !== syncKey) {
                lastSyncedLocalKeyRef.current = syncKey;
                const syncTs = decision.resolvedUpdatedAtMs || Date.now();
                const syncPayload = JSON.parse(
                  JSON.stringify({
                    schoolCode: activeSchoolCode,
                    academicYear: selectedYear,
                    schedule: recoveredGrid,
                    classTeachers: recoveredTeachers,
                    updatedAt: new Date(syncTs).toISOString(),
                  })
                );
                setDoc(scheduleDocRef, syncPayload, { merge: true })
                  .then(() => {
                    lastAutoPersistedSigRef.current = recSig;
                    clearFirestoreWriteQuotaExhausted();
                    firestoreWriteBlockedRef.current = false;
                    writeLocalScheduleBackup({
                      schoolCode: activeSchoolCode,
                      academicYear: selectedYear,
                      schedule: recoveredGrid,
                      classTeachers: recoveredTeachers,
                      syncedToFirestore: true,
                      updatedAtMs: syncTs,
                    });
                    if (isMounted) {
                      setSaveStatus('Jadual tempatan terkini diselaraskan semula ke pangkalan data.');
                      setTimeout(() => setSaveStatus(null), 3500);
                    }
                  })
                  .catch((err) => {
                    lastSyncedLocalKeyRef.current = '';
                    lastAutoPersistedSigRef.current = '';
                    if (isQuotaExhaustedError(err)) {
                      markFirestoreWriteQuotaExhausted(err);
                      firestoreWriteBlockedRef.current = true;
                    }
                  });
              }
            } else if (decision.source === 'SERVER' && decision.schedule) {
              const loadedGrid: ScheduleGrid = sanitizeLoadedGrid(
                decision.schedule,
                resolvedMatrix,
                selectedYear,
                loadedPemCode
              );
              const loadedTeachers = decision.classTeachers || serverTeachers;
              activeServerScheduleRef.current = {
                schedule: loadedGrid,
                classTeachers: loadedTeachers,
              };
              loadedSavedScheduleFromFirestoreRef.current = true;
              lastAutoPersistedSigRef.current = JSON.stringify(loadedGrid);

              writeLocalScheduleBackup({
                schoolCode: activeSchoolCode,
                academicYear: selectedYear,
                schedule: loadedGrid,
                classTeachers: loadedTeachers,
                syncedToFirestore: true,
                updatedAtMs: decision.resolvedUpdatedAtMs || Date.now(),
              });

              if (!previewingVersionIdRef.current) {
                const readOnlyValidation = validateTimetable(loadedGrid, selectedYear, loadedPemCode);
                setSchedule(loadedGrid);
                setClashes(readOnlyValidation.clashes);
              }
            } else {
              activeServerScheduleRef.current = {
                schedule: createEmptyScheduleGrid(),
                classTeachers: resolvedClassTeachers,
              };
              loadedSavedScheduleFromFirestoreRef.current = false;
              if (!previewingVersionIdRef.current) {
                setSchedule(createEmptyScheduleGrid());
                setClashes([]);
              }
            }
          },
          (err) => console.warn('Schedule snapshot notice:', err)
        );

        // 4. Live-sync Isolated Prasekolah Timetable (prasekolah_timetables)
        if (unsubPrasekolah) unsubPrasekolah();
        const praDocId = scopedDocId(activeSchoolCode, `prasekolah_${selectedYear}`);
        const praDocRef = doc(db, 'prasekolah_timetables', praDocId);
        unsubPrasekolah = onSnapshot(
          praDocRef,
          (praSnap) => {
            if (!isMounted) return;
            if (praSnap.exists()) {
              setPrasekolahDoc(
                normalizePrasekolahTimetableDoc(praSnap.data() as Partial<PrasekolahTimetableDoc>, {
                  id: praDocId,
                  schoolCode: activeSchoolCode,
                  academicYear: selectedYear,
                  guruPrasekolahCode: isLegacySchool ? 'SW' : 'GPRA',
                  guruPrasekolahName: isLegacySchool ? 'STEPHANIE WONG ENG HEE' : 'Guru Prasekolah',
                  ppmName: 'PPM Prasekolah',
                })
              );
            } else {
              setPrasekolahDoc(
                normalizePrasekolahTimetableDoc(null, {
                  id: praDocId,
                  schoolCode: activeSchoolCode,
                  academicYear: selectedYear,
                  guruPrasekolahCode: isLegacySchool ? 'SW' : 'GPRA',
                  guruPrasekolahName: isLegacySchool ? 'STEPHANIE WONG ENG HEE' : 'Guru Prasekolah',
                  ppmName: 'PPM Prasekolah',
                })
              );
            }
          },
          (err) => console.warn('Prasekolah snapshot notice:', err)
        );
      } catch (err) {
        console.warn('Could not load Timetable data:', err);
      }
    }

    const unsub = onAuthStateChanged(auth, (user) => {
      if (user && isMounted) {
        loadData();
      }
    });

    return () => {
      isMounted = false;
      flushPendingScheduleSave();
      unsub();
      if (unsubSchedule) unsubSchedule();
      if (unsubPrasekolah) unsubPrasekolah();
    };
  }, [selectedYear, activeSchoolCode, isLegacySchool]);

  // Teacher Mapping for code & num resolution (deduplicated by teacher short code, including Prasekolah teachers)
  const teacherMapping = useMemo(() => {
    const sourceList: PersonnelProfile[] = [...personnelList];

    // Ensure all 14 official teachers exist in the list ONLY for YCC3404
    if (isLegacySchool) {
      OFFICIAL_TEACHERS.forEach((ot) => {
        const exists = sourceList.some(
          (p) =>
            (p.email && p.email.toLowerCase().trim() === ot.email.toLowerCase().trim()) ||
            (p.name && (p.name.toUpperCase().includes(ot.name.toUpperCase()) || ot.name.toUpperCase().includes(p.name.toUpperCase())))
        );
        if (!exists) {
          sourceList.push({
            id: ot.id,
            name: ot.name,
            email: ot.email,
            category: ot.category,
            role: ot.role,
            position: ot.position,
            majorOption: ot.majorOption,
          } as any);
        }
      });
    }

    const seenCodes = new Set<string>();
    const seenIds = new Set<string>();
    const dedupedList: TeacherDirectoryEntry[] = [];

    sourceList.forEach((t) => {
      let cleanName = (t.name || '').replace(/\s+/g, ' ').trim();
      if (!cleanName) return;
      if (isLegacySchool) {
        if (cleanName.toUpperCase().includes('FAHIM') && cleanName.toUpperCase().includes('AMAR')) {
          cleanName = 'MUHAMMAD FAHIM AMAR';
        } else if (cleanName.toUpperCase().includes('STEPHANIE') && cleanName.toUpperCase().includes('WONG')) {
          cleanName = 'STEPHANIE WONG ENG HEE';
        }
      }

      const code = ((t as any).code || generateTeacherShortCode(cleanName)).trim().toUpperCase();
      if (!code || seenCodes.has(code)) return;
      seenCodes.add(code);

      let uniqueId = t.id || `teacher_${code}`;
      if (seenIds.has(uniqueId)) {
        uniqueId = `${uniqueId}_${code}`;
      }
      seenIds.add(uniqueId);

      dedupedList.push({
        id: uniqueId,
        num: dedupedList.length + 1,
        code,
        name: cleanName,
        role: (t as any).role,
        position: (t as any).position || (t as any).jawatan,
        majorOption: (t as any).majorOption,
        isGuruPemulihan: (t as any).isGuruPemulihan === true && !isPaiOrGpiTeacher(t as any),
      });
    });

    // Ensure Prasekolah teacher(s) from prasekolah_timetables are always selectable in Pilih Guru (JG1-50)
    const addPraTeacherIfMissing = (rawCode?: string, rawName?: string) => {
      const code = (rawCode || '').trim().toUpperCase();
      if (!code || seenCodes.has(code)) return;
      seenCodes.add(code);
      dedupedList.push({
        id: `pra_${code}`,
        num: dedupedList.length + 1,
        code,
        name: (rawName || '').trim() || `Guru Prasekolah (${code})`,
        isGuruPemulihan: false,
      });
    };

    if (prasekolahDoc) {
      addPraTeacherIfMissing(prasekolahDoc.guruPrasekolahCode, prasekolahDoc.guruPrasekolahName);
      DAYS_OF_WEEK.forEach((day) => {
        (prasekolahDoc.blocks?.[day] || []).forEach((blk) => {
          if (blk.isRecess) return;
          (blk.teacherCode || '')
            .split(/[/,&+]/)
            .map((s) => s.trim())
            .filter(Boolean)
            .forEach((part) => addPraTeacherIfMissing(part, blk.teacherName));
        });
      });
    }

    return { list: dedupedList };
  }, [personnelList, isLegacySchool, prasekolahDoc]);

  // Auto-link PI/PM blocks in Prasekolah timetable to the Islamic Studies teacher (e.g. Muhammad Fahim)
  const effectivePrasekolahDoc = useMemo(() => {
    const savedPiCode = (prasekolahDoc.piTeacherCode || '').trim().toUpperCase();
    const explicitPi = savedPiCode
      ? teacherMapping.list.find((t) => t.code.toUpperCase() === savedPiCode) || {
          code: savedPiCode,
          name: prasekolahDoc.piTeacherName || savedPiCode,
        }
      : null;
    const resolvedPi = explicitPi || findIslamicTeacher(teacherMapping.list);
    return resolvedPi ? linkPiTeacherToPrasekolahDoc(prasekolahDoc, resolvedPi) : prasekolahDoc;
  }, [prasekolahDoc, teacherMapping.list]);

  const guruPemulihanCode = useMemo(
    () => getDesignatedPemulihanTeacherCode(teacherMapping.list),
    [teacherMapping.list]
  );

  const healthDiagnostic = useMemo(
    () => diagnoseScheduleHealth(schedule, matrixData, selectedYear, guruPemulihanCode),
    [schedule, matrixData, selectedYear, guruPemulihanCode]
  );

  const timetableValidation = healthDiagnostic.validation;

  // Re-evaluate minute-level clashes (including Guru Pemulihan) whenever schedule, year, or Guru Pemulihan changes
  useEffect(() => {
    setClashes(timetableValidation.clashes);
  }, [timetableValidation]);

  // Auto-sync Pemulihan links ONLY when working on unsaved/fresh schedule (never mutate saved Firestore timetable)
  useEffect(() => {
    if (!guruPemulihanCode || loadedSavedScheduleFromFirestoreRef.current) return;
    setSchedule((prev) =>
      hydrateSchedulePemulihanLinks(JSON.parse(JSON.stringify(prev)), guruPemulihanCode)
    );
  }, [guruPemulihanCode]);

  // Update schedule handler (with debounced Firestore persistence + local quota-fallback guard)
  const handleUpdateSchedule = (newSchedule: ScheduleGrid) => {
    const hydrated = hydrateSchedulePemulihanLinks(
      JSON.parse(JSON.stringify(newSchedule)),
      guruPemulihanCode
    );

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    setSchedule(hydrated);
    const foundClashes = detectScheduleClashes(hydrated, selectedYear, guruPemulihanCode);
    setClashes(foundClashes);

    // When previewing a saved version, keep edits isolated to the preview draft without overwriting active Firestore schedule
    if (previewingVersionIdRef.current) {
      setSaveStatus('Draf versi dikemas kini pada skrin (klik "Kemas Kini Versi" atau "Jadikan Jadual Aktif" untuk simpan).');
      setTimeout(() => setSaveStatus(null), 3500);
      return;
    }

    const sig = JSON.stringify(hydrated);
    const nowMs = Date.now();
    localCleanScheduleRef.current = {
      school: activeSchoolCode,
      year: selectedYear,
      grid: hydrated,
      sig,
    };
    activeServerScheduleRef.current = {
      schedule: hydrated,
      classTeachers: JSON.parse(JSON.stringify(classTeachers || {})),
    };
    writeLocalScheduleBackup({
      schoolCode: activeSchoolCode,
      academicYear: selectedYear,
      schedule: hydrated,
      classTeachers,
      syncedToFirestore: false,
      updatedAtMs: nowMs,
    });

    firestoreWriteBlockedRef.current = false;

    if (sig === lastAutoPersistedSigRef.current) {
      writeLocalScheduleBackup({
        schoolCode: activeSchoolCode,
        academicYear: selectedYear,
        schedule: hydrated,
        classTeachers,
        syncedToFirestore: true,
        updatedAtMs: nowMs,
      });
      return;
    }

    const docId = scopedDocId(activeSchoolCode, `schedule_${selectedYear}`);
    const path = `school_timetables/${docId}`;
    const targetClassTeachers = JSON.parse(JSON.stringify(classTeachers || {}));
    const targetSchoolCode = activeSchoolCode;
    const targetYear = selectedYear;
    const payload = JSON.parse(
      JSON.stringify({
        schoolCode: targetSchoolCode,
        academicYear: targetYear,
        schedule: hydrated,
        classTeachers: targetClassTeachers,
        updatedAt: new Date(nowMs).toISOString(),
      })
    );

    pendingAutoSaveRef.current = {
      docId,
      payload,
      sig,
      grid: hydrated,
      classTeachers: targetClassTeachers,
      schoolCode: targetSchoolCode,
      academicYear: targetYear,
      updatedAtMs: nowMs,
    };

    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      const pending = pendingAutoSaveRef.current;
      pendingAutoSaveRef.current = null;
      if (!pending) return;

      firestoreWriteBlockedRef.current = false;
      if (pending.sig === lastAutoPersistedSigRef.current) {
        writeLocalScheduleBackup({
          schoolCode: pending.schoolCode,
          academicYear: pending.academicYear,
          schedule: pending.grid,
          classTeachers: pending.classTeachers,
          syncedToFirestore: true,
          updatedAtMs: pending.updatedAtMs,
        });
        return;
      }

      const scheduleDocRef = doc(db, 'school_timetables', pending.docId);
      setDoc(scheduleDocRef, pending.payload, { merge: true })
        .then(() => {
          lastAutoPersistedSigRef.current = pending.sig;
          clearFirestoreWriteQuotaExhausted();
          firestoreWriteBlockedRef.current = false;
          writeLocalScheduleBackup({
            schoolCode: pending.schoolCode,
            academicYear: pending.academicYear,
            schedule: pending.grid,
            classTeachers: pending.classTeachers,
            syncedToFirestore: true,
            updatedAtMs: pending.updatedAtMs,
          });
          setSaveStatus('Perubahan jadual waktu disimpan secara automatik.');
          setTimeout(() => setSaveStatus(null), 2500);
        })
        .catch((err) => {
          lastAutoPersistedSigRef.current = '';
          if (isQuotaExhaustedError(err)) {
            markFirestoreWriteQuotaExhausted(err);
            firestoreWriteBlockedRef.current = true;
            setSaveStatus('Jadual dikemas kini secara tempatan (pangkalan data sibuk buat sementara).');
            setTimeout(() => setSaveStatus(null), 4000);
            return;
          }
          setSaveStatus(`Amaran simpan awan: ${err?.message || 'Gagal menyegerak ke pelayan, data kekal selamat di pelayar.'}`);
          setTimeout(() => setSaveStatus(null), 4500);
          try {
            handleFirestoreError(err, OperationType.WRITE, path);
          } catch (wrappedErr: any) {
            console.warn('Auto-save schedule notice:', wrappedErr?.message || err);
          }
        });
    }, 1800);
  };

  // Auto Schedule Generation (Self-healing with official curriculum fallback for legacy school)
  const handleRunAutoScheduler = () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingAutoSaveRef.current = null;

    let currentMatrix = matrixData;
    let currentClassTeachers = classTeachers;

    if (!currentMatrix || currentMatrix.length === 0) {
      currentMatrix = buildDefaultCurriculumMatrix(selectedYear, { includeLegacyTeachers: isLegacySchool });
      setMatrixData(currentMatrix);
    } else if (!hasAnyTeacherAssigned(currentMatrix) && isLegacySchool) {
      currentMatrix = hydrateMatrixTeachers(currentMatrix, selectedYear, true);
      setMatrixData(currentMatrix);
    }

    if ((!currentClassTeachers || Object.values(currentClassTeachers).filter(Boolean).length === 0) && isLegacySchool) {
      currentClassTeachers = getDefaultClassTeachers(true);
      setClassTeachers(currentClassTeachers);
    }

    try {
      setSaveStatus('Sedang menjana jadual waktu secara automatik...');
      const variationSeed = Math.floor(Math.random() * 10000) + 1;
      const teacherPositions = Object.fromEntries(
        teacherMapping.list
          .filter((t) => t.code && (t.position || t.role))
          .map((t) => [t.code.trim().toUpperCase(), String(t.position || t.role || '')])
      );
      const generated = generateAutoSchedule(
        currentMatrix,
        currentClassTeachers,
        selectedYear,
        variationSeed,
        guruPemulihanCode,
        teacherPositions
      );
      let grid = generated.grid;
      const unplaced = generated.unplaced;

      // Preserve user-customized 07:00-07:15 Program Membaca / Kelas Kerohanian across T1 Mon-Thu & T2-T6
      // (Tahun 1 Friday starts directly at 07:00 without Kerohanian)
      [1, 2, 3, 4, 5, 6].forEach((grade) => {
        DAYS_OF_WEEK.forEach((day) => {
          if (grade === 1 && day === 'JUMAAT') {
            if (grid[1]?.['JUMAAT']?.['MEMBACA']) {
              delete grid[1]['JUMAAT']['MEMBACA'];
            }
            return;
          }
          const prevMemb = schedule[grade]?.[day]?.['MEMBACA'];
          if (
            prevMemb &&
            (prevMemb.teacherCode?.trim() ||
              (prevMemb.subjectCode !== 'MEMBACA' && prevMemb.subjectCode !== 'KEROHANIAN') ||
              (prevMemb.subjectName &&
                prevMemb.subjectName !== 'Program Membaca' &&
                prevMemb.subjectName !== 'Kelas Kerohanian'))
          ) {
            if (!grid[grade]) grid[grade] = {} as any;
            if (!grid[grade][day]) grid[grade][day] = {};
            grid[grade][day]['MEMBACA'] = {
              ...JSON.parse(JSON.stringify(prevMemb)),
              periodLength: 0,
            };
          }
        });
      });

      // Preserve manually placed TASMIK cells (including custom slots if dragged to another slot/day)
      [1, 2, 3, 4, 5, 6].forEach((grade) => {
        DAYS_OF_WEEK.forEach((day) => {
          const prevDay = schedule[grade]?.[day];
          if (!prevDay) return;
          Object.entries(prevDay).forEach(([slotId, prevCell]) => {
            if (!prevCell) return;
            const isManualTasmik =
              (prevCell.subjectCode || '').toUpperCase() === 'TASMIK' &&
              Boolean(prevCell.teacherCode && prevCell.teacherCode.trim());
            if (!isManualTasmik) return;
            if (!grid[grade]) grid[grade] = {} as any;
            if (!grid[grade][day]) grid[grade][day] = {};
            if (slotId === 'TASMIK' || !grid[grade][day][slotId]) {
              grid[grade][day][slotId] = JSON.parse(JSON.stringify(prevCell));
            } else if (!grid[grade][day]['TASMIK']?.teacherCode?.trim()) {
              grid[grade][day]['TASMIK'] = JSON.parse(JSON.stringify(prevCell));
            }
          });
        });
      });

      hydrateSchedulePemulihanLinks(grid, guruPemulihanCode);
      let finalValidation = validateTimetable(grid, selectedYear, guruPemulihanCode);
      if (!finalValidation.isValid) {
        const repaired = repairScheduleViolations(grid, selectedYear, guruPemulihanCode, currentMatrix);
        grid = repaired.grid;
        hydrateSchedulePemulihanLinks(grid, guruPemulihanCode);
        finalValidation = validateTimetable(grid, selectedYear, guruPemulihanCode);
      }
      const newClashes = finalValidation.clashes;
      const genSig = JSON.stringify(grid);
      setSchedule(grid);
      setClashes(newClashes);

      if (!previewingVersionIdRef.current) {
        const nowMs = Date.now();
        localCleanScheduleRef.current = {
          school: activeSchoolCode,
          year: selectedYear,
          grid,
          sig: genSig,
        };
        activeServerScheduleRef.current = {
          schedule: grid,
          classTeachers: JSON.parse(JSON.stringify(currentClassTeachers || {})),
        };
        writeLocalScheduleBackup({
          schoolCode: activeSchoolCode,
          academicYear: selectedYear,
          schedule: grid,
          classTeachers: currentClassTeachers,
          syncedToFirestore: false,
          updatedAtMs: nowMs,
        });

        // Persist generated schedule to Firestore immediately (never skip behind cached flags)
        const scheduleDocRef = doc(db, 'school_timetables', scopedDocId(activeSchoolCode, `schedule_${selectedYear}`));
        const payload = JSON.parse(
          JSON.stringify({
            schoolCode: activeSchoolCode,
            academicYear: selectedYear,
            schedule: grid,
            classTeachers: currentClassTeachers,
            updatedAt: new Date(nowMs).toISOString(),
          })
        );
        setDoc(scheduleDocRef, payload, { merge: true })
          .then(() => {
            lastAutoPersistedSigRef.current = genSig;
            clearFirestoreWriteQuotaExhausted();
            firestoreWriteBlockedRef.current = false;
            writeLocalScheduleBackup({
              schoolCode: activeSchoolCode,
              academicYear: selectedYear,
              schedule: grid,
              classTeachers: currentClassTeachers,
              syncedToFirestore: true,
              updatedAtMs: nowMs,
            });
          })
          .catch((err) => {
            lastAutoPersistedSigRef.current = '';
            if (isQuotaExhaustedError(err)) {
              markFirestoreWriteQuotaExhausted(err);
              firestoreWriteBlockedRef.current = true;
              setSaveStatus('Amaran: Jadual disimpan secara tempatan (kuota tulis Firestore penuh buat sementara).');
              setTimeout(() => setSaveStatus(null), 4500);
              return;
            }
            console.warn('Auto-save schedule notice:', err);
            setSaveStatus(`Amaran simpan awan: ${err?.message || 'Sila klik Simpan Jadual untuk cuba lagi.'}`);
            setTimeout(() => setSaveStatus(null), 4500);
          });
      }

      const complianceCheck = auditMatrixCompliance(grid, currentMatrix, selectedYear);
      if (!finalValidation.isValid) {
        setSaveStatus(`Amaran: ${finalValidation.summaryText}${unplaced.length > 0 ? ` (${unplaced.length} waktu tidak dapat ditempatkan)` : ''}`);
      } else if (!complianceCheck.isCompliant || unplaced.length > 0) {
        setSaveStatus(
          `Amaran Agihan: ${finalValidation.summaryText} (${complianceCheck.mismatches.length} ketidakpatuhan Agihan${unplaced.length > 0 ? ` · ${unplaced.length} waktu di Dok` : ''})`
        );
      } else {
        setSaveStatus(`Jadual waktu berjaya dijana & disimpan! ${finalValidation.summaryText}`);
      }
      setTimeout(() => setSaveStatus(null), 5000);
    } catch (err: any) {
      console.error('Auto scheduler error:', err);
      setSaveStatus(`Ralat penjanaan jadual: ${err.message || 'Sila semak semula agihan subjek'}`);
      setTimeout(() => setSaveStatus(null), 6000);
    }
  };

  // Save Schedule to Firestore (with local backup fallback on quota limit)
  const persistActiveSchedule = async (
    targetSchedule: ScheduleGrid,
    targetClassTeachers: Record<number, string>,
    successMessage = 'Jadual Waktu tersimpan dengan jayanya!'
  ) => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingAutoSaveRef.current = null;
    const cleanGrid: ScheduleGrid = JSON.parse(JSON.stringify(targetSchedule));
    const cleanTeachers: Record<number, string> = JSON.parse(
      JSON.stringify(targetClassTeachers || {})
    );
    activeServerScheduleRef.current = {
      schedule: cleanGrid,
      classTeachers: cleanTeachers,
    };
    previewingVersionIdRef.current = null;
    setPreviewingVersionId(null);

    const nowMs = Date.now();
    const sig = JSON.stringify(cleanGrid);
    localCleanScheduleRef.current = {
      school: activeSchoolCode,
      year: selectedYear,
      grid: cleanGrid,
      sig,
    };
    writeLocalScheduleBackup({
      schoolCode: activeSchoolCode,
      academicYear: selectedYear,
      schedule: cleanGrid,
      classTeachers: cleanTeachers,
      syncedToFirestore: false,
      updatedAtMs: nowMs,
    });
    try {
      setSaveStatus('Menyimpan jadual ke pangkalan data...');
      const scheduleDocRef = doc(db, 'school_timetables', scopedDocId(activeSchoolCode, `schedule_${selectedYear}`));
      const payload = JSON.parse(
        JSON.stringify({
          schoolCode: activeSchoolCode,
          academicYear: selectedYear,
          schedule: cleanGrid,
          classTeachers: cleanTeachers,
          updatedAt: new Date(nowMs).toISOString(),
        })
      );
      await setDoc(scheduleDocRef, payload, { merge: true });
      lastAutoPersistedSigRef.current = sig;
      clearFirestoreWriteQuotaExhausted();
      firestoreWriteBlockedRef.current = false;
      writeLocalScheduleBackup({
        schoolCode: activeSchoolCode,
        academicYear: selectedYear,
        schedule: cleanGrid,
        classTeachers: cleanTeachers,
        syncedToFirestore: true,
        updatedAtMs: nowMs,
      });
      setSaveStatus(successMessage);
      setTimeout(() => setSaveStatus(null), 3000);
    } catch (err: any) {
      lastAutoPersistedSigRef.current = '';
      if (isQuotaExhaustedError(err)) {
        markFirestoreWriteQuotaExhausted(err);
        firestoreWriteBlockedRef.current = true;
        setSaveStatus('Jadual Waktu disimpan secara tempatan (kuota tulis pelayan penuh buat sementara).');
        setTimeout(() => setSaveStatus(null), 4000);
        return;
      }
      console.error('Save schedule error:', err);
      setSaveStatus(`Ralat: ${err.message}`);
    }
  };

  const handleSaveSchedule = async () => {
    await persistActiveSchedule(schedule, classTeachers);
  };

  // Timetable Version Handlers (Save V1, V2..., Preview safely, Activate, Update, Rename, Delete)
  const handleSaveNewVersion = async (customLabel?: string, note?: string) => {
    try {
      setIsSavingVersion(true);
      const result = await saveNewTimetableVersion({
        schoolCode: activeSchoolCode,
        academicYear: selectedYear,
        existingVersions: versions,
        schedule,
        classTeachers,
        customLabel,
        note,
        clashesCount: timetableValidation.clashes.length,
        emptySlotsCount: timetableValidation.emptyRegularSlots.length,
        summaryText: timetableValidation.summaryText,
        createdByName: currentUser?.name || '',
        createdByEmail: currentUser?.email || '',
      });
      setVersions(result.allVersions);
      setSaveStatus(
        result.savedToFirestore
          ? `Disimpan sebagai ${result.savedVersion.versionLabel}! (已保存为第${result.savedVersion.versionNumber}版本)`
          : `${result.savedVersion.versionLabel} disimpan secara tempatan.`
      );
      setTimeout(() => setSaveStatus(null), 4000);
    } catch (err: any) {
      setSaveStatus(`Ralat menyimpan versi: ${err?.message || 'Gagal menyimpan versi'}`);
      setTimeout(() => setSaveStatus(null), 5000);
    } finally {
      setIsSavingVersion(false);
    }
  };

  const handlePreviewVersion = (ver: TimetableVersionRecord) => {
    if (!previewingVersionIdRef.current) {
      activeServerScheduleRef.current = {
        schedule: JSON.parse(JSON.stringify(schedule)),
        classTeachers: JSON.parse(JSON.stringify(classTeachers)),
      };
    }
    const verSchedule: ScheduleGrid = JSON.parse(JSON.stringify(ver.schedule));
    previewingVersionIdRef.current = ver.id;
    setPreviewingVersionId(ver.id);
    setSchedule(verSchedule);
    if (ver.classTeachers && Object.keys(ver.classTeachers).length > 0) {
      setClassTeachers(JSON.parse(JSON.stringify(ver.classTeachers)));
    }
    const validation = validateTimetable(verSchedule, selectedYear, guruPemulihanCode);
    setClashes(validation.clashes);
    setSaveStatus(`Sedang membuka ${ver.versionLabel} (mod previu selamat — jadual rasmi tidak diubah).`);
    setTimeout(() => setSaveStatus(null), 4000);
  };

  const handleExitPreview = () => {
    previewingVersionIdRef.current = null;
    setPreviewingVersionId(null);
    if (activeServerScheduleRef.current) {
      const restoredGrid: ScheduleGrid = JSON.parse(
        JSON.stringify(activeServerScheduleRef.current.schedule)
      );
      setSchedule(restoredGrid);
      setClassTeachers(
        JSON.parse(JSON.stringify(activeServerScheduleRef.current.classTeachers || {}))
      );
      const validation = validateTimetable(restoredGrid, selectedYear, guruPemulihanCode);
      setClashes(validation.clashes);
    }
    setSaveStatus('Kembali ke Jadual Semasa (Aktif).');
    setTimeout(() => setSaveStatus(null), 3000);
  };

  const handleActivateVersion = async (ver: TimetableVersionRecord) => {
    const verSchedule: ScheduleGrid = JSON.parse(JSON.stringify(ver.schedule));
    const verTeachers: Record<number, string> =
      ver.classTeachers && Object.keys(ver.classTeachers).length > 0
        ? JSON.parse(JSON.stringify(ver.classTeachers))
        : classTeachers;
    setSchedule(verSchedule);
    setClassTeachers(verTeachers);
    const validation = validateTimetable(verSchedule, selectedYear, guruPemulihanCode);
    setClashes(validation.clashes);
    await persistActiveSchedule(
      verSchedule,
      verTeachers,
      `${ver.versionLabel} ditetapkan sebagai Jadual Rasmi Aktif!`
    );
  };

  const handleActivateCurrentDraft = async () => {
    await persistActiveSchedule(
      schedule,
      classTeachers,
      'Draf versi semasa berjaya ditetapkan sebagai Jadual Rasmi Aktif!'
    );
  };

  const handleOverwriteVersionWithCurrent = async (versionId: string) => {
    try {
      setIsSavingVersion(true);
      const result = await updateTimetableVersion({
        schoolCode: activeSchoolCode,
        academicYear: selectedYear,
        existingVersions: versions,
        versionId,
        schedule,
        classTeachers,
        clashesCount: timetableValidation.clashes.length,
        emptySlotsCount: timetableValidation.emptyRegularSlots.length,
        summaryText: timetableValidation.summaryText,
      });
      setVersions(result.allVersions);
      if (result.updatedVersion) {
        setSaveStatus(`${result.updatedVersion.versionLabel} berjaya dikemas kini!`);
        setTimeout(() => setSaveStatus(null), 3500);
      }
    } catch (err: any) {
      setSaveStatus(`Ralat mengemas kini versi: ${err?.message || 'Gagal'}`);
      setTimeout(() => setSaveStatus(null), 4500);
    } finally {
      setIsSavingVersion(false);
    }
  };

  const handleRenameVersion = async (
    versionId: string,
    nextLabel: string,
    nextNote: string
  ) => {
    try {
      setIsSavingVersion(true);
      const result = await updateTimetableVersion({
        schoolCode: activeSchoolCode,
        academicYear: selectedYear,
        existingVersions: versions,
        versionId,
        versionLabel: nextLabel,
        note: nextNote,
      });
      setVersions(result.allVersions);
      if (result.updatedVersion) {
        setSaveStatus(`Nama versi dikemas kini kepada "${result.updatedVersion.versionLabel}".`);
        setTimeout(() => setSaveStatus(null), 3000);
      }
    } catch (err: any) {
      setSaveStatus(`Ralat mengubah nama versi: ${err?.message || 'Gagal'}`);
      setTimeout(() => setSaveStatus(null), 4500);
    } finally {
      setIsSavingVersion(false);
    }
  };

  const handleDeleteVersion = async (versionId: string) => {
    try {
      setIsSavingVersion(true);
      const result = await deleteTimetableVersion(
        activeSchoolCode,
        selectedYear,
        versions,
        versionId
      );
      setVersions(result.allVersions);
      if (previewingVersionIdRef.current === versionId) {
        handleExitPreview();
      } else {
        setSaveStatus('Versi jadual telah dipadam.');
        setTimeout(() => setSaveStatus(null), 3000);
      }
    } catch (err: any) {
      setSaveStatus(`Ralat memadam versi: ${err?.message || 'Gagal'}`);
      setTimeout(() => setSaveStatus(null), 4500);
    } finally {
      setIsSavingVersion(false);
    }
  };

  // Save Isolated Prasekolah Timetable to Firestore (prasekolah_timetables)
  const handleSavePrasekolahTimetable = async (nextDoc: PrasekolahTimetableDoc) => {
    const praDocId = scopedDocId(activeSchoolCode, `prasekolah_${selectedYear}`);
    const payload = JSON.parse(
      JSON.stringify({
        ...nextDoc,
        id: praDocId,
        schoolCode: activeSchoolCode,
        academicYear: selectedYear,
        updatedAt: new Date().toISOString(),
      })
    );
    setPrasekolahDoc(payload);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(`isepadu_pra_${praDocId}`, JSON.stringify(payload));
      } catch {}
    }
    try {
      setIsSavingPrasekolah(true);
      const praDocRef = doc(db, 'prasekolah_timetables', praDocId);
      await setDoc(praDocRef, payload, { merge: true });
      clearFirestoreWriteQuotaExhausted();
      setSaveStatus('Jadual Prasekolah (Terpisah) berjaya disimpan!');
      setTimeout(() => setSaveStatus(null), 3000);
    } catch (err: any) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreWriteQuotaExhausted(err);
        firestoreWriteBlockedRef.current = true;
        setSaveStatus('Jadual Prasekolah dikemas kini secara tempatan (kuota tulis harian Firestore penuh).');
        setTimeout(() => setSaveStatus(null), 4000);
        return;
      }
      console.error('Save Prasekolah schedule error:', err);
      setSaveStatus(`Ralat Jadual Prasekolah: ${err.message}`);
    } finally {
      setIsSavingPrasekolah(false);
    }
  };

  // Bulk Download All (Excel .xlsx containing Jadual Induk + 6 Lampiran A + all Lampiran B)
  const handleExportAllExcel = async () => {
    try {
      setIsExportingAll(true);
      setSaveStatus('Sedang menjana fail Excel lengkap (Jadual Induk + Lampiran A + Lampiran B)...');
      await exportAllTimetablesToExcel({
        schedule,
        academicYear: selectedYear,
        schoolName: activeSchoolName,
        schoolCode: activeSchoolCode,
        classTeachers,
        matrixData,
        teacherMapping,
        displayMode,
      });
      setSaveStatus('Semua jadual waktu berjaya dimuat turun dalam fail Excel (.xlsx)!');
      setTimeout(() => setSaveStatus(null), 4000);
    } catch (err: any) {
      setSaveStatus(`Ralat eksport Excel: ${err?.message || 'Gagal menjana fail'}`);
      setTimeout(() => setSaveStatus(null), 5000);
    } finally {
      setIsExportingAll(false);
    }
  };

  // Batch Print All (A4 Landscape PDF mode)
  const handleBulkPrintPdf = () => {
    setIsBulkPrinting(true);
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
      }, 220);
    });
  };

  return (
    <div className="space-y-6">
      {/* System Navigation Tabs Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 shadow-xl flex flex-col gap-3 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Module Sub-tabs */}
        <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {isAcademicAdmin && (
            <>
              <button
                onClick={() => setActiveTab('AGIHAN')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                  activeTab === 'AGIHAN'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Table className="w-3.5 h-3.5" />
                <span>Agihan Mengajar</span>
              </button>

              <button
                onClick={() => setActiveTab('JKEYIN')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer relative ${
                  activeTab === 'JKEYIN'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>JKEYIN (Auto-Jadual)</span>
                {clashes.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>
                )}
              </button>
            </>
          )}

          {!isAcademicAdmin && (
            <button
              onClick={() => setActiveTab('JG1_50')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                activeTab === 'JG1_50'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Jadual Persendirian Saya (Lampiran B)</span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('JUTAMAP')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              activeTab === 'JUTAMAP'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{isAcademicAdmin ? 'JUtamaP (Potret)' : 'Jadual Induk Sekolah (Potret)'}</span>
          </button>

          <button
            onClick={() => setActiveTab('JUTAMAL')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              activeTab === 'JUTAMAL'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{isAcademicAdmin ? 'JUtamaL (Landskap)' : 'Jadual Induk Sekolah (Landskap)'}</span>
          </button>

          {(isAcademicAdmin || allowedClassGrades.length > 0) && (
            <button
              onClick={() => setActiveTab('JT1_6')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                activeTab === 'JT1_6'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>
                {isAcademicAdmin
                  ? 'JT1–6 (Kelas)'
                  : `Jadual Kelas Saya (Lampiran A · Tahun ${allowedClassGrades.join(', ')})`}
              </span>
            </button>
          )}

          {isAcademicAdmin && (
            <>
              <button
                onClick={() => setActiveTab('PRASEKOLAH')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                  activeTab === 'PRASEKOLAH'
                    ? 'bg-teal-600 text-white shadow-md shadow-teal-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Baby className="w-3.5 h-3.5 text-teal-300" />
                <span>Jadual Prasekolah (Terpisah)</span>
              </button>

              <button
                onClick={() => setActiveTab('BGURU')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                  activeTab === 'BGURU'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>BGuru (Waktu Lapang)</span>
              </button>

              <button
                onClick={() => setActiveTab('GURU_KOSONG')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                  activeTab === 'GURU_KOSONG'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Search className="w-3.5 h-3.5 text-emerald-300" />
                <span>Semak Guru Kosong</span>
              </button>

              <button
                onClick={() => setActiveTab('RELIEF')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                  activeTab === 'RELIEF'
                    ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Bell className="w-3.5 h-3.5 text-amber-300" />
                <span>Jadual Ganti (Relief Surat PO)</span>
              </button>

              <button
                onClick={() => setActiveTab('JG1_50')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                  activeTab === 'JG1_50'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>JG1–50 (Pilih Guru)</span>
              </button>
            </>
          )}
        </div>

        {/* Global Controls: Year Selector, Mode Toggle & Save Schedule */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Academic Year Selector */}
          <div className="flex items-center gap-1.5 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-700">
            <Calendar className="w-3.5 h-3.5 text-blue-400" />
            <span className="text-[11px] font-bold text-slate-400">Sesi:</span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="bg-transparent text-white font-black text-xs outline-none cursor-pointer"
            >
              <option value="2026" className="bg-slate-900 text-white">Sesi 2026</option>
              <option value="2027" className="bg-slate-900 text-white">Sesi 2027</option>
              <option value="2028" className="bg-slate-900 text-white">Sesi 2028</option>
              <option value="2029" className="bg-slate-900 text-white">Sesi 2029</option>
            </select>
          </div>

          <button
            onClick={() => setDisplayMode(displayMode === 'CODE' ? 'NUMBER' : 'CODE')}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-xs font-bold text-slate-300 border border-slate-700 transition cursor-pointer"
          >
            {displayMode === 'CODE' ? (
              <ToggleRight className="w-4 h-4 text-emerald-400" />
            ) : (
              <ToggleLeft className="w-4 h-4 text-blue-400" />
            )}
            <span>{displayMode === 'CODE' ? 'Mod Kod Singkatan' : 'Mod Nombor (1, 2, 3...)'}</span>
          </button>

          {isAcademicAdmin && activeTab !== 'AGIHAN' && (
            <button
              onClick={handleSaveSchedule}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition shadow-md shadow-blue-600/30 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan Jadual</span>
            </button>
          )}
        </div>
        </div>

        {/* Dedicated Bulk Export Action Strip (Academic Admin ONLY) */}
        {isAcademicAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-800/80">
            <span className="text-[11px] font-bold text-slate-400">
              Eksport Pukal Rasmi (Jadual Induk · 6 Lampiran A Kelas · {teacherMapping.list.length} Lampiran B Guru Option A)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isExportingAll}
                onClick={handleExportAllExcel}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-md shadow-emerald-600/30 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{isExportingAll ? 'Menjana Excel...' : 'Muat Turun Semua Jadual (Excel)'}</span>
              </button>

              <button
                type="button"
                onClick={handleBulkPrintPdf}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-md shadow-indigo-600/30 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Muat Turun / Cetak Semua (PDF A4 Landskap)</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {isAcademicAdmin &&
        activeTab !== 'AGIHAN' &&
        activeTab !== 'PRASEKOLAH' &&
        activeTab !== 'RELIEF' && (
          <TimetableVersionBar
            versions={versions}
            isLoading={isLoadingVersions}
            isSaving={isSavingVersion}
            previewingVersionId={previewingVersionId}
            onSaveNewVersion={handleSaveNewVersion}
            onPreviewVersion={handlePreviewVersion}
            onExitPreview={handleExitPreview}
            onActivateVersion={handleActivateVersion}
            onActivateCurrentDraft={handleActivateCurrentDraft}
            onOverwriteVersionWithCurrent={handleOverwriteVersionWithCurrent}
            onRenameVersion={handleRenameVersion}
            onDeleteVersion={handleDeleteVersion}
          />
        )}

      {isAcademicAdmin && activeTab !== 'AGIHAN' && (() => {
        const hasDiagIssues =
          !timetableValidation.isValid ||
          timetableValidation.crossRecessCount > 0 ||
          timetableValidation.emptyRegularSlots.length > 0 ||
          healthDiagnostic.matrixConflicts.length > 0;
        return (
          <div
            className={`p-3.5 rounded-2xl border text-xs font-bold space-y-2.5 print:hidden ${
              !hasDiagIssues
                ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-200'
                : 'bg-rose-950/60 border-rose-600/70 text-rose-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                {!hasDiagIssues ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{timetableValidation.summaryText}</span>
                {timetableValidation.emptyRegularSlots.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/40 text-rose-200 text-[10px] font-black">
                    {timetableValidation.emptyRegularSlots.length} Slot Kosong
                  </span>
                )}
                {timetableValidation.crossRecessCount > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/40 text-rose-200 text-[10px] font-black">
                    {timetableValidation.crossRecessCount} Rentas Rehat
                  </span>
                )}
                {!healthDiagnostic.compliance.isCompliant && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[10px] font-black">
                    {healthDiagnostic.compliance.mismatches.length} Ketidakpatuhan Agihan
                  </span>
                )}
              </div>
              {hasDiagIssues && (
                <button
                  type="button"
                  onClick={() => {
                    const effectiveMatrix =
                      isLegacySchool && !hasAnyTeacherAssigned(matrixData)
                        ? hydrateMatrixTeachers(matrixData, selectedYear, true)
                        : matrixData;
                    const effectiveClassTeachers =
                      isLegacySchool && Object.values(classTeachers || {}).filter(Boolean).length === 0
                        ? getDefaultClassTeachers(true)
                        : classTeachers;
                    const teacherPositions = Object.fromEntries(
                      teacherMapping.list
                        .filter((t) => t.code && (t.position || t.role))
                        .map((t) => [t.code.trim().toUpperCase(), String(t.position || t.role || '')])
                    );
                    const repaired = smartAutoRepairSchedule({
                      schedule,
                      matrixData: effectiveMatrix,
                      classTeachers: effectiveClassTeachers,
                      academicYear: selectedYear,
                      guruPemulihanCode,
                      teacherPositions,
                    });
                    handleUpdateSchedule(repaired.grid);
                    if (!previewingVersionIdRef.current) {
                      flushPendingScheduleSave();
                    }
                    setSaveStatus(
                      repaired.validation.isValid
                        ? `Auto-Baiki selesai (${repaired.fixedCount} kes dibaiki): ${repaired.validation.summaryText}`
                        : `Amaran Auto-Baiki (${repaired.validation.clashCount} konflik kekal): semak punca di panel diagnostik.`
                    );
                    setTimeout(() => setSaveStatus(null), 6000);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black uppercase tracking-wider cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Baiki Automatik</span>
                </button>
              )}
            </div>

            {hasDiagIssues && (
              <div className="pt-2 border-t border-rose-500/30 grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono font-medium">
                {healthDiagnostic.matrixConflicts.map((msg, i) => (
                  <div key={`mx_${i}`} className="bg-amber-950/60 border border-amber-500/50 text-amber-200 rounded-xl px-2.5 py-1.5">
                    <span className="font-black text-amber-300">[Punca Agihan Mengajar] </span>
                    {msg}
                  </div>
                ))}
                {healthDiagnostic.clashDetails.slice(0, 6).map((msg, i) => (
                  <div key={`cl_${i}`} className="bg-rose-950/80 border border-rose-500/40 text-rose-100 rounded-xl px-2.5 py-1.5">
                    <span className="font-black text-rose-300">[Bertembung] </span>
                    {msg}
                  </div>
                ))}
                {healthDiagnostic.crossRecessDetails.slice(0, 4).map((msg, i) => (
                  <div key={`cr_${i}`} className="bg-rose-950/80 border border-rose-500/40 text-rose-100 rounded-xl px-2.5 py-1.5">
                    <span className="font-black text-rose-300">[Rentas Rehat] </span>
                    {msg}
                  </div>
                ))}
                {healthDiagnostic.streak6Details.slice(0, 4).map((msg, i) => (
                  <div key={`st_${i}`} className="bg-rose-950/80 border border-rose-500/40 text-rose-100 rounded-xl px-2.5 py-1.5">
                    <span className="font-black text-rose-300">[≥6w Berturut] </span>
                    {msg}
                  </div>
                ))}
                {healthDiagnostic.emptySlotDetails.slice(0, 4).map((msg, i) => (
                  <div key={`em_${i}`} className="bg-rose-950/80 border border-rose-500/40 text-rose-100 rounded-xl px-2.5 py-1.5">
                    <span className="font-black text-rose-300">[Slot Kosong] </span>
                    {msg}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {saveStatus && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 print:hidden ${
            saveStatus.includes('Ralat') || saveStatus.includes('Amaran')
              ? 'bg-rose-950/80 border-rose-700 text-rose-200'
              : 'bg-emerald-950/80 border-emerald-700 text-emerald-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>{saveStatus}</span>
        </div>
      )}

      {/* Main Tab View Rendering (Hidden when bulk-printing all sheets) */}
      <div className={isBulkPrinting ? 'print:hidden' : ''}>
        {isAcademicAdmin && activeTab === 'AGIHAN' && (
          <SchoolTimetableMatrix
            activeAcademicYear={selectedYear}
            schoolCode={activeSchoolCode}
            initialMatrixData={matrixData}
            initialClassTeachers={classTeachers}
            onMatrixChange={(rows, teachersMap, yr) => {
              if (yr === selectedYear) {
                setMatrixData(
                  hasAnyTeacherAssigned(rows) || !isLegacySchool
                    ? rows
                    : hydrateMatrixTeachers(rows, yr, true)
                );
                setClassTeachers(teachersMap);
              }
            }}
            onMatrixSaved={(rows, teachersMap, yr) => {
              if (yr === selectedYear) {
                setMatrixData(
                  hasAnyTeacherAssigned(rows) || !isLegacySchool
                    ? rows
                    : hydrateMatrixTeachers(rows, yr, true)
                );
                setClassTeachers(teachersMap);
              }
            }}
          />
        )}

        {isAcademicAdmin && activeTab === 'JKEYIN' && (
          <JKeyinGrid
            schedule={schedule}
            onUpdateSchedule={handleUpdateSchedule}
            onAutoSchedule={handleRunAutoScheduler}
            clashes={clashes}
            matrixData={matrixData}
            teacherMapping={teacherMapping}
            displayMode={displayMode}
            classTeachers={classTeachers}
            onUpdateClassTeachers={setClassTeachers}
            academicYear={selectedYear}
            onYearChange={(newYear) => setSelectedYear(newYear)}
            schoolName={activeSchoolName}
            schoolCode={activeSchoolCode}
          />
        )}

        {activeTab === 'JUTAMAP' && (
          <JUtamaView
            schedule={schedule}
            academicYear={selectedYear}
            schoolName={activeSchoolName}
            schoolCode={activeSchoolCode}
            classTeachers={classTeachers}
            matrixData={matrixData}
            displayMode={displayMode}
            teacherMapping={teacherMapping}
            initialOrientation="PORTRAIT"
            onExportAllExcel={isAcademicAdmin ? handleExportAllExcel : undefined}
            onBulkPrintPdf={isAcademicAdmin ? handleBulkPrintPdf : undefined}
          />
        )}

        {activeTab === 'JUTAMAL' && (
          <JUtamaView
            schedule={schedule}
            academicYear={selectedYear}
            schoolName={activeSchoolName}
            schoolCode={activeSchoolCode}
            classTeachers={classTeachers}
            matrixData={matrixData}
            displayMode={displayMode}
            teacherMapping={teacherMapping}
            initialOrientation="LANDSCAPE"
            onExportAllExcel={isAcademicAdmin ? handleExportAllExcel : undefined}
            onBulkPrintPdf={isAcademicAdmin ? handleBulkPrintPdf : undefined}
          />
        )}

        {activeTab === 'JT1_6' && (isAcademicAdmin || allowedClassGrades.length > 0) && (
          <ClassTimetableView
            schedule={schedule}
            academicYear={selectedYear}
            schoolName={activeSchoolName}
            schoolCode={activeSchoolCode}
            classTeachers={classTeachers}
            matrixData={matrixData}
            displayMode={displayMode}
            teacherMapping={teacherMapping}
            allowedGrades={isAcademicAdmin ? undefined : allowedClassGrades}
            onUpdateSchedule={isAcademicAdmin ? handleUpdateSchedule : undefined}
            onExportAllExcel={isAcademicAdmin ? handleExportAllExcel : undefined}
            onBulkPrintPdf={isAcademicAdmin ? handleBulkPrintPdf : undefined}
          />
        )}

        {isAcademicAdmin && activeTab === 'PRASEKOLAH' && (
          <PrasekolahTimetableView
            prasekolahDoc={effectivePrasekolahDoc}
            teacherList={teacherMapping.list}
            isAdmin={true}
            isSaving={isSavingPrasekolah}
            schoolName={activeSchoolName}
            schoolCode={activeSchoolCode}
            onSaveDoc={handleSavePrasekolahTimetable}
          />
        )}

        {isAcademicAdmin && (activeTab === 'BGURU' || activeTab === 'GURU_KOSONG') && (
          <BilikGuruReliefView
            schedule={schedule}
            academicYear={selectedYear}
            teacherMapping={{ ...teacherMapping, homerooms: classTeachers }}
            displayMode={displayMode}
            schoolCode={activeSchoolCode}
            schoolName={activeSchoolName}
            prasekolahTimetable={effectivePrasekolahDoc}
          />
        )}

        {isAcademicAdmin && activeTab === 'RELIEF' && (
          <ReliefSchedulingView currentUser={currentUser} />
        )}

        {activeTab === 'JG1_50' && (
          <TeacherTimetableView
            schedule={schedule}
            academicYear={selectedYear}
            schoolName={activeSchoolName}
            schoolCode={activeSchoolCode}
            teacherMapping={teacherMapping}
            displayMode={displayMode}
            defaultTeacherCode={defaultTeacherCode || accessProfile.teacherShortCode}
            lockedTeacherCode={isAcademicAdmin ? undefined : accessProfile.teacherShortCode}
            classTeachers={classTeachers}
            matrixData={matrixData}
            prasekolahDoc={effectivePrasekolahDoc}
            onExportAllExcel={isAcademicAdmin ? handleExportAllExcel : undefined}
            onBulkPrintPdf={isAcademicAdmin ? handleBulkPrintPdf : undefined}
          />
        )}
      </div>

      {/* Batch Printable A4 Landscape Pages Container (Active during Bulk Print All PDF) */}
      {isBulkPrinting && (
        <div className="hidden print:block space-y-6">
          <JUtamaPrintableSheet
            schedule={schedule}
            academicYear={selectedYear}
            schoolName={activeSchoolName}
            schoolCode={activeSchoolCode}
            classTeachers={classTeachers}
            displayMode={displayMode}
            teacherMapping={teacherMapping}
            pageBreakClass="print-landscape-page"
          />

          {[1, 2, 3, 4, 5, 6].map((grade) => (
            <LampiranAPrintableSheet
              key={`bulk_class_${grade}`}
              schedule={schedule}
              grade={grade}
              academicYear={selectedYear}
              schoolName={activeSchoolName}
              classTeachers={classTeachers}
              matrixData={matrixData}
              teacherMapping={teacherMapping}
              displayMode={displayMode}
              pageBreakClass="print-landscape-page"
            />
          ))}

          {teacherMapping.list.map((teacher) => (
            <LampiranBPrintableSheet
              key={`bulk_teacher_${teacher.id}`}
              schedule={schedule}
              academicYear={selectedYear}
              teacher={teacher}
              schoolName={activeSchoolName}
              guruPemulihanCode={guruPemulihanCode}
              prasekolahDoc={effectivePrasekolahDoc}
              pageBreakClass="print-landscape-page"
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default TimetableSystem;
