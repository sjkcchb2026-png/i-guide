import * as XLSX from 'xlsx';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { belongsToSchool, scopedDocId } from './schoolTenant';
import { isPrasekolahStudentRecord } from './prasekolahAssessmentHelper';
import { deepSanitizeFirestore } from './sanitizeFirestore';
import {
  DEFAULT_SPI_MERIT_DEMERIT_RULES,
  MeritDemeritRule,
  SahsiahRuleCategory,
  getPetSpeciesById,
  resolveEvolutionStage,
  PetInteractionType,
  PetInteractionMeta,
  PET_INTERACTIONS_5,
  PET_CATALOG_45,
} from './sahsiahRulesAndPetsCatalog';

export function getCurrentAcademicYear(): string {
  return '2026';
}

export function formatSyiling(val?: number | null): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export interface SahsiahStudentAccount {
  id: string;
  schoolCode: string;
  academicYear: string;
  studentId: string;
  studentName: string;
  studentNameZh?: string;
  noKp?: string;
  className: string;
  gender?: 'L' | 'P' | string;
  petSpeciesId: string;
  hatchClicks?: number; // 0..3 persisted in real time to Firestore on every tap
  isHatched?: boolean; // False until 3-tap egg hatching ritual is completed; reset to false when switching pets
  skorEvolusi: number; // Initial 80 (Lv.1), cumulative across academicYear, never deducted by pet interaction
  syilingInteraksi: number; // Initial 2, +0.5 per +1 merit point, supports decimals (e.g. 0.5, 1.5)
  totalMeritPoints: number;
  totalDemeritPoints: number;
  ringanCount: number;
  sederhanaCount: number;
  beratCount: number;
  spiEscalationAlert: boolean; // True when ringanCount >= 3 per SPI Bil. 7/2003
  counselingStatus?: 'TIADA' | 'PERLU_RUJUKAN' | 'SEDANG_BIMBINGAN' | 'SELESAI';
  lastDemeritAt?: string;
  lastMeritAt?: string;
  lastRehabRewardAt?: string;
  lastInteractionType?: PetInteractionType;
  lastInteractionBubbleZh?: string;
  lastInteractionBubbleMs?: string;
  lastInteractionAt?: string;
  updatedAt: string;
}

/**
 * Extracts the raw studentId (matching students / student_master) without any legacy or schoolCode prefix.
 */
export function extractRawStudentId(schoolCode: string, rawId: string): string {
  const sc = String(schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  let clean = String(rawId || 'MURID').trim();
  const legacyScopedPrefix = new RegExp(`^${sc}__sahsiah_\\d{4}_`, 'i');
  const legacyPrefix = /^sahsiah_\d{4}_/i;
  const canonicalPrefix = new RegExp(`^${sc}_`, 'i');

  if (legacyScopedPrefix.test(clean)) {
    clean = clean.replace(legacyScopedPrefix, '');
  } else if (legacyPrefix.test(clean)) {
    clean = clean.replace(legacyPrefix, '');
  } else if (canonicalPrefix.test(clean)) {
    clean = clean.replace(canonicalPrefix, '');
  }
  return clean.replace(/[^a-zA-Z0-9_-]/g, '_') || 'MURID';
}

/**
 * Canonical Firestore document ID for sahsiah_student_accounts across HEM, Portal Kelas, and Portal Murid:
 * Always returns `YCC3404_${studentId}` (or `${schoolCode}_${studentId}`).
 */
export function getCanonicalSahsiahDocId(schoolCode: string, studentId: string): string {
  const sc = String(schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const rawSid = extractRawStudentId(sc, studentId);
  return `${sc}_${rawSid}`;
}

export interface SahsiahTransaction {
  id: string;
  schoolCode: string;
  academicYear: string;
  studentId: string;
  studentName: string;
  className: string;
  txType:
    | 'MERIT'
    | 'DEMERIT_RINGAN'
    | 'DEMERIT_SEDERHANA'
    | 'DEMERIT_BERAT'
    | 'PET_INTERACTION'
    | 'CLASS_CELEBRATION'
    | 'REHAB_3_WEEKS'
    | 'CROSS_MODULE_AUTO';
  actionType?:
    | 'MERIT'
    | 'DEMERIT'
    | 'PET_INTERACTION'
    | 'CLASS_CELEBRATION'
    | 'AUTO_ACADEMIC'
    | 'AUTO_KOKO'
    | 'AUTO_SIJIL'
    | 'REHAB_3WEEKS'
    | string;
  ruleCode: string;
  titleMs: string;
  titleZh: string;
  ruleDescBm?: string;
  ruleDescZh?: string;
  pointsDelta: number; // Change to skorEvolusi (0 for PET_INTERACTION & CLASS_CELEBRATION)
  coinsDelta: number; // Change to syilingInteraksi (+0.5*points for merit, -cost for interaction)
  skorAfter: number;
  coinsAfter: number;
  sourceModule?:
    | 'HEM'
    | 'PBD'
    | 'UASA'
    | 'PRASEKOLAH'
    | 'KOKURIKULUM'
    | 'SIJIL'
    | 'TV_KELAS'
    | 'AKADEMIK';
  sourceEventId?: string;
  recordedByUid: string;
  recordedByName: string;
  createdAt: string;
}

export interface SahsiahRotanRecord {
  id?: string;
  schoolCode: string;
  academicYear: string;
  studentId: string;
  studentName: string;
  noKp?: string;
  className: string;
  gender: 'L'; // Strictly male only per SPI Bil. 7/2003
  ruleCode?: string;
  offenseCode?: string;
  kesalahanDescription?: string;
  offenseDesc?: string;
  bahagianBadan?: 'TAPAK_TANGAN' | 'PUNGGUNG_BERLAPIK' | 'PUNGGUNG_BERLAPIK_PAKAIAN';
  bodyPart?: 'TAPAK_TANGAN' | 'PUNGGUNG_BERLAPIK' | 'PUNGGUNG_BERLAPIK_PAKAIAN';
  bilanganSebatan?: 1 | 2 | 3; // Maximum 3 strokes with light cane
  strokesCount?: 1 | 2 | 3;
  tarikhHukuman?: string;
  masaHukuman?: string;
  tarikhMasa?: string;
  pelaksanaName: string; // Mandatory executor (Guru Besar / Guru Diberi Kuasa)
  pelaksanaJawatan?: string;
  saksiName: string; // Mandatory witness teacher
  saksiJawatan?: string;
  ulasanPerubatanDanKaunseling?: string;
  catatanSulit?: string;
  rujukanSuratKuasa?: string;
  recordedByUid?: string;
  recordedByName?: string;
  createdByUid?: string;
  createdAt: string;
}

export type RotanConfidentialRecord = SahsiahRotanRecord;

export interface SahsiahSchemeConfig {
  id?: string;
  schoolCode: string;
  versionNumber?: string;
  versionLabel: string;
  googleSheetsUrl: string;
  totalRulesCount: number;
  updatedBy?: string;
  lastUpdatedBy: string;
  updatedAt?: string;
  lastUpdatedAt: string;
}

export function buildDefaultStudentAccount(params: {
  schoolCode: string;
  academicYear: string;
  studentId: string;
  studentName: string;
  studentNameZh?: string;
  noKp?: string;
  className: string;
  gender?: string;
  seedIndex?: number;
}): SahsiahStudentAccount {
  const sc = String(params.schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const rawStudentId = extractRawStudentId(
    sc,
    String(params.studentId || params.noKp || params.studentName)
  );
  const docId = getCanonicalSahsiahDocId(sc, rawStudentId);
  const pet =
    typeof params.seedIndex === 'number'
      ? PET_CATALOG_45[Math.abs(params.seedIndex) % PET_CATALOG_45.length]
      : getPetSpeciesById(null, rawStudentId || params.studentName);
  const rawGender = String(params.gender || '').trim().toUpperCase();
  const normGender =
    rawGender.startsWith('P') ||
    rawGender.includes('PEREMPUAN') ||
    rawGender.includes('女') ||
    rawGender === 'F'
      ? 'P'
      : rawGender.startsWith('L') ||
        rawGender.includes('LELAKI') ||
        rawGender.includes('男') ||
        rawGender === 'M'
      ? 'L'
      : 'L';

  return {
    id: docId,
    schoolCode: sc,
    academicYear: params.academicYear || '2026',
    studentId: rawStudentId,
    studentName: String(params.studentName || 'MURID').toUpperCase(),
    studentNameZh: params.studentNameZh || '',
    noKp: params.noKp || '',
    className: params.className || 'Tahun 1',
    gender: normGender,
    petSpeciesId: pet.id,
    hatchClicks: 0,
    isHatched: false, // Requires 3-tap egg hatching ritual on first visit
    skorEvolusi: 80, // Initial 80 points (Lv.1)
    syilingInteraksi: 2, // Initial 2 welcome coins
    totalMeritPoints: 0,
    totalDemeritPoints: 0,
    ringanCount: 0,
    sederhanaCount: 0,
    beratCount: 0,
    spiEscalationAlert: false,
    counselingStatus: 'TIADA',
    updatedAt: new Date().toISOString(),
  };
}

export async function ensureStudentSahsiahAccount(params: {
  schoolCode: string;
  academicYear: string;
  studentId: string;
  studentName: string;
  studentNameZh?: string;
  noKp?: string;
  className: string;
  gender?: string;
  seedIndex?: number;
}): Promise<SahsiahStudentAccount> {
  const sc = String(params.schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const rawStudentId = extractRawStudentId(
    sc,
    String(params.studentId || params.noKp || params.studentName)
  );
  const accountDocId = getCanonicalSahsiahDocId(sc, rawStudentId);
  try {
    const snap = await getDoc(doc(db, 'sahsiah_student_accounts', accountDocId));
    if (snap.exists()) {
      const existing = snap.data() as SahsiahStudentAccount;
      if (params.studentNameZh && !existing.studentNameZh) {
        const merged = {
          ...existing,
          id: accountDocId,
          schoolCode: sc,
          studentId: rawStudentId,
          studentNameZh: params.studentNameZh,
        };
        await setDoc(
          doc(db, 'sahsiah_student_accounts', accountDocId),
          deepSanitizeFirestore(merged),
          { merge: true }
        );
        return merged;
      }
      return {
        ...existing,
        id: accountDocId,
        schoolCode: sc,
        studentId: rawStudentId,
      };
    }
  } catch {
    // create default if not found
  }

  const created = buildDefaultStudentAccount({
    ...params,
    schoolCode: sc,
    studentId: rawStudentId,
  });
  await setDoc(
    doc(db, 'sahsiah_student_accounts', accountDocId),
    deepSanitizeFirestore(created),
    { merge: true }
  );
  return created;
}

/**
 * Canonical Class Name Resolver matching Akademik (SubjectTeacherView, PrasekolahAssessmentView)
 * and Kokurikulum (KokoMeetingReportManager, KokoAttendanceManager).
 * Maps any student record to 'Prasekolah' | 'Tahun 1' | 'Tahun 2' | 'Tahun 3' | 'Tahun 4' | 'Tahun 5' | 'Tahun 6'
 */
export function normalizeSahsiahClassName(data?: Record<string, any> | null): string {
  if (!data) return 'Tahun 1';
  if (isPrasekolahStudentRecord(data)) return 'Prasekolah';

  const rawYears = [data.year, data.yearLevel, data.currentYear, data.tahun];
  for (const ry of rawYears) {
    if (ry === undefined || ry === null || String(ry).trim() === '') continue;
    const num = Number(ry);
    if (num === 0 && String(ry).trim() === '0') return 'Prasekolah';
    if (num >= 1 && num <= 6) return `Tahun ${num}`;
  }

  const combined = [
    data.className,
    data.class,
    data.currentClass,
    data.class_id,
    data.darjah,
    data.rawClassLabel,
    data.levelName,
    data.tahun,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim().toUpperCase())
    .join(' ');

  if (combined.includes('PRA')) return 'Prasekolah';
  if (/\b1\b|TAHUN\s*1|T1|1M|1B|D1|DARJAH\s*1/.test(combined)) return 'Tahun 1';
  if (/\b2\b|TAHUN\s*2|T2|2M|2B|D2|DARJAH\s*2/.test(combined)) return 'Tahun 2';
  if (/\b3\b|TAHUN\s*3|T3|3M|3B|D3|DARJAH\s*3/.test(combined)) return 'Tahun 3';
  if (/\b4\b|TAHUN\s*4|T4|4M|4B|D4|DARJAH\s*4/.test(combined)) return 'Tahun 4';
  if (/\b5\b|TAHUN\s*5|T5|5M|5B|D5|DARJAH\s*5/.test(combined)) return 'Tahun 5';
  if (/\b6\b|TAHUN\s*6|T6|6M|6B|D6|DARJAH\s*6/.test(combined)) return 'Tahun 6';

  return 'Tahun 1';
}

function isStudentRecordInactive(st: Record<string, any>): boolean {
  const s = String(st?.studyStatus || st?.status || '').trim().toUpperCase();
  return ['BERPINDAH', 'TIDAK AKTIF', 'INACTIVE', 'KELUAR', 'TRANSFERRED'].includes(s);
}

/**
 * Real-time Unified Roster Subscriber:
 * Synchronizes the exact same student list used by Akademik (students, student_master, prasekolah_assessments)
 * and Kokurikulum (students, koko_memberships) with sahsiah_student_accounts using canonical document ID `YCC3404_${studentId}`.
 */
export function subscribeUnifiedSahsiahRoster(params: {
  schoolCode: string;
  academicYear: string;
  restrictedTvMode?: boolean;
  onUpdate: (accounts: SahsiahStudentAccount[]) => void;
}): () => void {
  const sc = String(params.schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const { academicYear, onUpdate } = params;
  const isRestrictedTvSession = Boolean(
    params.restrictedTvMode ||
      auth.currentUser?.isAnonymous ||
      (typeof window !== 'undefined' &&
        sessionStorage.getItem('isepadu_tv_kelas_active') === '1')
  );

  let studentsDocs: Array<{ id: string; data: Record<string, any> }> = [];
  let masterDocs: Array<{ id: string; data: Record<string, any> }> = [];
  let prasekolahDocs: Array<{ id: string; data: Record<string, any> }> = [];
  let kokoMemberDocs: Array<{ id: string; data: Record<string, any> }> = [];
  let sahsiahAccountDocs: Array<{ id: string; data: SahsiahStudentAccount }> = [];
  let sahsiahAccountsLoaded = false;
  const persistedDocKeys = new Set<string>();

  const recomputeAndEmit = () => {
    const rosterByNormName = new Map<
      string,
      {
        studentId: string;
        candidateIds: Set<string>;
        studentName: string;
        studentNameZh: string;
        noKp: string;
        className: string;
        gender: string;
        hasTargetYearMatch?: boolean;
      }
    >();

    const normalizeNameKey = (raw: unknown) =>
      String(raw || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();

    const addCandidateIds = (set: Set<string>, ...vals: unknown[]) => {
      for (const v of vals) {
        if (!v) continue;
        const s = String(v).trim();
        if (!s) continue;
        set.add(s);
        set.add(extractRawStudentId(sc, s));
      }
    };

    // 1. student_master (Master Data / APDM — only populated in real-name staff/student sessions)
    for (const d of masterDocs) {
      const data = d.data;
      if (!belongsToSchool(data, sc) || isStudentRecordInactive(data)) continue;
      const name = normalizeNameKey(data.name || data.studentName || data.nama);
      if (!name) continue;
      const rawSid = extractRawStudentId(
        sc,
        String(data.student_id || data.studentId || d.id).trim()
      );
      const noKpVal = String(data.noKp || data.icNumber || data.ic || data.myKid || '').trim();
      const cands = new Set<string>();
      addCandidateIds(cands, rawSid, d.id, data.student_id, data.studentId, data.apdmId, noKpVal);
      rosterByNormName.set(name, {
        studentId: rawSid,
        candidateIds: cands,
        studentName: name,
        studentNameZh: String(data.nameZh || data.chineseName || '').trim(),
        noKp: noKpVal,
        className: normalizeSahsiahClassName(data),
        gender: String(data.gender || data.jantina || 'L').trim(),
      });
    }

    // 2. koko_memberships (Kokurikulum unit roster fallback)
    for (const d of kokoMemberDocs) {
      const data = d.data;
      if (!belongsToSchool(data, sc)) continue;
      const name = normalizeNameKey(data.name || data.studentName);
      if (!name || rosterByNormName.has(name)) continue;
      const rawSid = extractRawStudentId(
        sc,
        String(data.student_id || data.studentId || d.id).trim()
      );
      const noKpVal = String(data.noKp || data.icNumber || '').trim();
      const cands = new Set<string>();
      addCandidateIds(cands, rawSid, d.id, data.student_id, data.studentId, noKpVal);
      rosterByNormName.set(name, {
        studentId: rawSid,
        candidateIds: cands,
        studentName: name,
        studentNameZh: String(data.nameZh || data.chineseName || '').trim(),
        noKp: noKpVal,
        className: normalizeSahsiahClassName(data),
        gender: String(data.gender || data.jantina || 'L').trim(),
      });
    }

    // 3. prasekolah_assessments (Prasekolah Inspirasi academic roster)
    for (const d of prasekolahDocs) {
      const data = d.data;
      if (!belongsToSchool(data, sc)) continue;
      const docYr = String(data.academicYear || data.academic_year || academicYear).trim();
      if (docYr && docYr !== academicYear) continue;
      const name = normalizeNameKey(data.studentName || data.name);
      if (!name) continue;
      const existing = rosterByNormName.get(name);
      const rawSid = extractRawStudentId(
        sc,
        String(existing?.studentId || data.studentId || data.student_id || d.id).trim()
      );
      const noKpVal = String(data.noKp || data.icNumber || existing?.noKp || '').trim();
      const cands = existing?.candidateIds || new Set<string>();
      addCandidateIds(cands, rawSid, d.id, data.studentId, data.student_id, noKpVal);
      rosterByNormName.set(name, {
        studentId: rawSid,
        candidateIds: cands,
        studentName: name,
        studentNameZh: String(data.nameZh || existing?.studentNameZh || '').trim(),
        noKp: noKpVal,
        className: 'Prasekolah',
        gender: String(data.gender || existing?.gender || 'L').trim(),
        hasTargetYearMatch: true,
      });
    }

    // 4. students (Primary collection used by Akademik SubjectTeacherView & Kokurikulum KokoMeetingReportManager)
    const hasCurrentYearStudents = studentsDocs.some(
      (d) =>
        belongsToSchool(d.data, sc) &&
        !isStudentRecordInactive(d.data) &&
        String(d.data.academic_year || d.data.academicYear || '') === academicYear
    );

    for (const d of studentsDocs) {
      const data = d.data;
      if (!belongsToSchool(data, sc) || isStudentRecordInactive(data)) continue;
      const docYr = String(data.academic_year || data.academicYear || '').trim();
      if (hasCurrentYearStudents && docYr && docYr !== academicYear) {
        const checkName = normalizeNameKey(data.name || data.studentName || data.nama);
        if (rosterByNormName.get(checkName)?.hasTargetYearMatch) continue;
      }

      const name = normalizeNameKey(data.name || data.studentName || data.nama);
      if (!name) continue;
      const existing = rosterByNormName.get(name);
      const isTargetYr = !docYr || docYr === academicYear;
      if (existing?.hasTargetYearMatch && !isTargetYr) continue;

      // Prefer student_id or existing student_master studentId so students and student_master share the exact same ID
      const rawSid = extractRawStudentId(
        sc,
        String(data.student_id || data.studentId || existing?.studentId || d.id || name).trim()
      );
      const noKpVal = String(
        data.icNumber || data.noKp || data.ic || data.myKid || existing?.noKp || ''
      ).trim();
      const cands = existing?.candidateIds || new Set<string>();
      addCandidateIds(cands, rawSid, d.id, data.student_id, data.studentId, data.apdmId, noKpVal);

      rosterByNormName.set(name, {
        studentId: rawSid,
        candidateIds: cands,
        studentName: name,
        studentNameZh: String(
          data.nameZh || data.chineseName || existing?.studentNameZh || ''
        ).trim(),
        noKp: noKpVal,
        className: normalizeSahsiahClassName(data),
        gender: String(data.gender || data.jantina || existing?.gender || 'L').trim(),
        hasTargetYearMatch: isTargetYr,
      });
    }

    // Index existing sahsiah_student_accounts by doc.id, studentId, and normalized name.
    // Wait until sahsiah_student_accounts snapshot has loaded before persisting any new default docs!
    const existingByDocId = new Map<string, SahsiahStudentAccount>();
    const existingByStudentId = new Map<string, SahsiahStudentAccount[]>();
    const existingByName = new Map<string, SahsiahStudentAccount[]>();

    for (const d of sahsiahAccountDocs) {
      const acc = d.data;
      if (!belongsToSchool(acc, sc)) continue;
      if (acc.academicYear && String(acc.academicYear) !== academicYear) continue;

      existingByDocId.set(d.id, acc);
      if (acc.id) existingByDocId.set(String(acc.id), acc);

      const rawAccSid = extractRawStudentId(sc, String(acc.studentId || d.id));
      const sidList = existingByStudentId.get(rawAccSid) || [];
      sidList.push(acc);
      existingByStudentId.set(rawAccSid, sidList);

      if (acc.studentId) {
        const directList = existingByStudentId.get(String(acc.studentId)) || [];
        if (!directList.includes(acc)) {
          directList.push(acc);
          existingByStudentId.set(String(acc.studentId), directList);
        }
      }

      const nKey = normalizeNameKey(acc.studentName);
      if (nKey) {
        const nameList = existingByName.get(nKey) || [];
        nameList.push(acc);
        existingByName.set(nKey, nameList);
      }
    }

    // Helper to pick or merge the best existing account when migrating legacy docs to canonical YCC3404_${studentId}
    const resolveBestExistingAccount = (
      canonicalDocId: string,
      candidateIds: Set<string>,
      normName: string
    ): SahsiahStudentAccount | undefined => {
      const pool: SahsiahStudentAccount[] = [];
      const addUnique = (a?: SahsiahStudentAccount) => {
        if (a && !pool.includes(a)) pool.push(a);
      };

      // 1. Canonical doc YCC3404_${studentId}
      addUnique(existingByDocId.get(canonicalDocId));

      // 2. Any canonical or legacy doc matching candidateIds
      for (const cid of candidateIds) {
        addUnique(existingByDocId.get(getCanonicalSahsiahDocId(sc, cid)));
        addUnique(existingByDocId.get(scopedDocId(sc, `sahsiah_${academicYear}_${cid}`)));
        addUnique(existingByDocId.get(`sahsiah_${academicYear}_${cid}`));
        const bySid = existingByStudentId.get(cid) || [];
        bySid.forEach(addUnique);
      }

      // 3. By normalized name
      const byName = existingByName.get(normName) || [];
      byName.forEach(addUnique);

      if (pool.length === 0) return undefined;
      const canonicalDoc = existingByDocId.get(canonicalDocId);
      if (pool.length === 1) return pool[0];

      // Sort pool by most recently updated, preferring docs with actual progress if canonical was an older auto-seed
      const sorted = [...pool].sort((a, b) =>
        String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
      );
      const primary = canonicalDoc || sorted[0];

      // If canonicalDoc hasn't been hatched yet (isHatched !== true && !hatchClicks) and has default score/coins,
      // check if a legacy doc in pool was already hatched or had points/coins so no progress is lost during migration
      const hatchedFallback = pool.find((p) => p.isHatched === true || (p.hatchClicks || 0) > 0);
      const scoredFallback = pool.find(
        (p) =>
          (typeof p.skorEvolusi === 'number' && p.skorEvolusi !== 80) ||
          (typeof p.syilingInteraksi === 'number' && p.syilingInteraksi !== 2) ||
          (p.totalMeritPoints || 0) > 0 ||
          (p.totalDemeritPoints || 0) > 0
      );

      const useHatched =
        primary.isHatched === true
          ? true
          : canonicalDoc
          ? Boolean(canonicalDoc.isHatched)
          : Boolean(hatchedFallback?.isHatched);
      const useHatchClicks =
        typeof primary.hatchClicks === 'number'
          ? primary.hatchClicks
          : useHatched
          ? 3
          : hatchedFallback?.hatchClicks || 0;

      return {
        ...(scoredFallback || primary),
        ...primary,
        petSpeciesId:
          primary.petSpeciesId || hatchedFallback?.petSpeciesId || 'pet_01',
        isHatched: useHatched || useHatchClicks >= 3,
        hatchClicks: useHatched ? 3 : useHatchClicks,
        skorEvolusi:
          primary.skorEvolusi !== 80
            ? primary.skorEvolusi
            : scoredFallback?.skorEvolusi ?? primary.skorEvolusi ?? 80,
        syilingInteraksi:
          primary.syilingInteraksi !== 2
            ? primary.syilingInteraksi
            : scoredFallback?.syilingInteraksi ?? primary.syilingInteraksi ?? 2,
      };
    };

    const mergedAccounts: SahsiahStudentAccount[] = [];
    const matchedNormNames = new Set<string>();
    const matchedCanonicalIds = new Set<string>();
    let seedIdx = 0;

    for (const [normName, st] of rosterByNormName.entries()) {
      const canonicalDocId = getCanonicalSahsiahDocId(sc, st.studentId);
      const existing = resolveBestExistingAccount(canonicalDocId, st.candidateIds, normName);

      matchedNormNames.add(normName);
      matchedCanonicalIds.add(canonicalDocId);

      if (existing) {
        const canonicalClass = st.className || normalizeSahsiahClassName(existing);
        const isHatchedVal =
          existing.isHatched === true || Number(existing.hatchClicks || 0) >= 3;
        const hatchClicksVal = isHatchedVal
          ? 3
          : Math.min(3, Math.max(0, Number(existing.hatchClicks || 0)));

        const merged: SahsiahStudentAccount = {
          ...existing,
          id: canonicalDocId,
          schoolCode: sc,
          academicYear,
          studentId: st.studentId,
          studentName: st.studentName,
          studentNameZh: existing.studentNameZh || st.studentNameZh || '',
          noKp: existing.noKp || st.noKp || '',
          className: canonicalClass,
          gender: existing.gender || st.gender || 'L',
          isHatched: isHatchedVal,
          hatchClicks: hatchClicksVal,
        };
        mergedAccounts.push(merged);

        // Migrate / sync to canonical YCC3404_${studentId} once sahsiah_student_accounts has loaded
        const existingCanonical = existingByDocId.get(canonicalDocId);
        const needsCanonicalSync =
          sahsiahAccountsLoaded &&
          (!existingCanonical ||
            existingCanonical.className !== canonicalClass ||
            existingCanonical.schoolCode !== sc ||
            existingCanonical.studentId !== st.studentId ||
            (isHatchedVal && existingCanonical.isHatched !== true));

        if (needsCanonicalSync && !persistedDocKeys.has(canonicalDocId)) {
          persistedDocKeys.add(canonicalDocId);
          setDoc(
            doc(db, 'sahsiah_student_accounts', canonicalDocId),
            deepSanitizeFirestore(merged),
            { merge: true }
          ).catch(() => {});
        }
      } else {
        const created = buildDefaultStudentAccount({
          schoolCode: sc,
          academicYear,
          studentId: st.studentId,
          studentName: st.studentName,
          studentNameZh: st.studentNameZh,
          noKp: st.noKp,
          className: st.className,
          gender: st.gender,
          seedIndex: seedIdx,
        });
        mergedAccounts.push(created);

        // CRITICAL: Only persist default account AFTER sahsiah_student_accounts snapshot has loaded,
        // and verify via getDoc that we never overwrite an existing document in Firestore!
        if (sahsiahAccountsLoaded && !persistedDocKeys.has(created.id)) {
          persistedDocKeys.add(created.id);
          const targetRef = doc(db, 'sahsiah_student_accounts', created.id);
          getDoc(targetRef)
            .then((snap) => {
              if (!snap.exists()) {
                return setDoc(targetRef, deepSanitizeFirestore(created), { merge: true });
              }
            })
            .catch(() => {});
        }
      }
      seedIdx += 1;
    }

    // Also include any sahsiah_student_accounts not yet in rosterByNormName
    const seenExtraNames = new Set<string>();
    for (const d of sahsiahAccountDocs) {
      const acc = d.data;
      if (!belongsToSchool(acc, sc)) continue;
      if (acc.academicYear && String(acc.academicYear) !== academicYear) continue;
      const rawSid = extractRawStudentId(sc, String(acc.studentId || d.id));
      const canonicalDocId = getCanonicalSahsiahDocId(sc, rawSid);
      const nKey = normalizeNameKey(acc.studentName);
      if (
        !matchedCanonicalIds.has(canonicalDocId) &&
        !matchedNormNames.has(nKey) &&
        !seenExtraNames.has(nKey || canonicalDocId)
      ) {
        seenExtraNames.add(nKey || canonicalDocId);
        mergedAccounts.push({
          ...acc,
          id: canonicalDocId,
          schoolCode: sc,
          studentId: rawSid,
          className: normalizeSahsiahClassName(acc),
        });
      }
    }

    mergedAccounts.sort(
      (a, b) =>
        (b.skorEvolusi ?? 80) - (a.skorEvolusi ?? 80) ||
        a.studentName.localeCompare(b.studentName)
    );

    onUpdate(mergedAccounts);
  };

  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      collection(db, 'students'),
      (snap) => {
        studentsDocs = snap.docs.map((d) => ({
          id: d.id,
          data: d.data() as Record<string, any>,
        }));
        recomputeAndEmit();
      },
      () => {}
    )
  );

  // NEVER query student_master, prasekolah_assessments, or koko_memberships in Portal Kelas anonymous mode
  if (!isRestrictedTvSession) {
    unsubs.push(
      onSnapshot(
        collection(db, 'student_master'),
        (snap) => {
          masterDocs = snap.docs.map((d) => ({
            id: d.id,
            data: d.data() as Record<string, any>,
          }));
          recomputeAndEmit();
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'prasekolah_assessments'),
        (snap) => {
          prasekolahDocs = snap.docs.map((d) => ({
            id: d.id,
            data: d.data() as Record<string, any>,
          }));
          recomputeAndEmit();
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'koko_memberships'),
        (snap) => {
          kokoMemberDocs = snap.docs.map((d) => ({
            id: d.id,
            data: d.data() as Record<string, any>,
          }));
          recomputeAndEmit();
        },
        () => {}
      )
    );
  }

  unsubs.push(
    onSnapshot(
      collection(db, 'sahsiah_student_accounts'),
      (snap) => {
        sahsiahAccountDocs = snap.docs.map((d) => ({
          id: d.id,
          data: { id: d.id, ...(d.data() as any) } as SahsiahStudentAccount,
        }));
        sahsiahAccountsLoaded = true;
        recomputeAndEmit();
      },
      () => {
        sahsiahAccountsLoaded = true;
      }
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function applySahsiahMeritDemerit(params: {
  schoolCode: string;
  academicYear: string;
  studentId: string;
  studentName: string;
  studentNameZh?: string;
  noKp?: string;
  className: string;
  gender?: string;
  rule: MeritDemeritRule;
  recordedByUid: string;
  recordedByName: string;
  notes?: string;
  sourceModule?: SahsiahTransaction['sourceModule'];
  sourceEventId?: string;
  actionTypeOverride?: string;
}): Promise<{ account: SahsiahStudentAccount; escalatedFromRingan: boolean }> {
  const nowIso = new Date().toISOString();
  const sc = String(params.schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const rawStudentId = extractRawStudentId(
    sc,
    String(params.studentId || params.noKp || params.studentName)
  );
  const accountDocId = getCanonicalSahsiahDocId(sc, rawStudentId);

  let currentAcc: SahsiahStudentAccount | undefined;
  try {
    const snap = await getDoc(doc(db, 'sahsiah_student_accounts', accountDocId));
    if (snap.exists()) {
      currentAcc = snap.data() as SahsiahStudentAccount;
    } else {
      // Fallback check for legacy doc ID before migration
      const legacyId = scopedDocId(sc, `sahsiah_${params.academicYear}_${rawStudentId}`);
      const legacySnap = await getDoc(doc(db, 'sahsiah_student_accounts', legacyId));
      if (legacySnap.exists()) {
        currentAcc = legacySnap.data() as SahsiahStudentAccount;
      }
    }
  } catch {
    // fallback to default
  }

  const baseAcc =
    currentAcc ||
    buildDefaultStudentAccount({
      schoolCode: sc,
      academicYear: params.academicYear,
      studentId: rawStudentId,
      studentName: params.studentName,
      studentNameZh: params.studentNameZh,
      noKp: params.noKp,
      className: params.className,
      gender: params.gender,
    });

  const isMerit =
    params.rule.category === 'MERIT' || params.rule.type === 'MERIT' || params.rule.points > 0;
  const nextRingan =
    (baseAcc.ringanCount || 0) + (params.rule.category === 'RINGAN' ? 1 : 0);
  const escalatedFromRingan = params.rule.category === 'RINGAN' && nextRingan >= 3;

  // Per SPI Bil. 7/2003: >=3 light offenses automatically escalate to moderate offense (-10 or rule points)
  const ptsDelta = isMerit
    ? Math.abs(params.rule.points)
    : escalatedFromRingan
    ? -Math.max(5, Math.abs(params.rule.points))
    : -Math.abs(params.rule.points);

  // Every +1 personal positive merit point awards +0.5 interaction coin
  const coinsDelta = isMerit
    ? Number((Math.abs(params.rule.points) * 0.5).toFixed(2))
    : 0;

  const nextSkor = Math.max(0, Number(((baseAcc.skorEvolusi ?? 80) + ptsDelta).toFixed(2)));
  const nextCoins = Math.max(
    0,
    Number(((baseAcc.syilingInteraksi ?? 2) + coinsDelta).toFixed(2))
  );

  const nextSederhana =
    (baseAcc.sederhanaCount || 0) +
    (params.rule.category === 'SEDERHANA' || escalatedFromRingan ? 1 : 0);
  const nextBerat =
    (baseAcc.beratCount || 0) + (params.rule.category === 'BERAT' ? 1 : 0);
  const nextEscalation = nextRingan >= 3 || nextSederhana >= 1 || nextBerat >= 1;

  const updatedAccount: SahsiahStudentAccount = {
    ...baseAcc,
    id: accountDocId,
    schoolCode: sc,
    academicYear: params.academicYear,
    studentId: rawStudentId,
    studentName: params.studentName.toUpperCase(),
    studentNameZh: params.studentNameZh || baseAcc.studentNameZh || '',
    className: params.className || baseAcc.className,
    gender: params.gender || baseAcc.gender || 'L',
    skorEvolusi: nextSkor,
    syilingInteraksi: nextCoins,
    totalMeritPoints: (baseAcc.totalMeritPoints || 0) + (isMerit ? Math.abs(ptsDelta) : 0),
    totalDemeritPoints:
      (baseAcc.totalDemeritPoints || 0) + (!isMerit ? Math.abs(ptsDelta) : 0),
    ringanCount: nextRingan,
    sederhanaCount: nextSederhana,
    beratCount: nextBerat,
    spiEscalationAlert: nextRingan >= 3,
    counselingStatus:
      nextEscalation && (!baseAcc.counselingStatus || baseAcc.counselingStatus === 'TIADA')
        ? 'PERLU_RUJUKAN'
        : baseAcc.counselingStatus || 'TIADA',
    lastMeritAt: isMerit ? nowIso : baseAcc.lastMeritAt,
    lastDemeritAt: !isMerit ? nowIso : baseAcc.lastDemeritAt,
    updatedAt: nowIso,
  };

  const txDocId = params.sourceEventId
    ? scopedDocId(sc, params.sourceEventId)
    : scopedDocId(
        sc,
        `stx_${params.academicYear}_${rawStudentId}_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 6)}`
      );

  const descBm = params.notes
    ? `${params.rule.descBm || params.rule.titleMs} (${params.notes})`
    : params.rule.descBm || params.rule.titleMs;
  const descZh = params.notes
    ? `${params.rule.descZh || params.rule.titleZh} (${params.notes})`
    : params.rule.descZh || params.rule.titleZh;

  const txRecord: SahsiahTransaction = {
    id: txDocId,
    schoolCode: sc,
    academicYear: params.academicYear,
    studentId: rawStudentId,
    studentName: params.studentName.toUpperCase(),
    className: params.className || baseAcc.className,
    txType: isMerit
      ? params.sourceEventId
        ? 'CROSS_MODULE_AUTO'
        : 'MERIT'
      : params.rule.category === 'BERAT'
      ? 'DEMERIT_BERAT'
      : params.rule.category === 'SEDERHANA' || escalatedFromRingan
      ? 'DEMERIT_SEDERHANA'
      : 'DEMERIT_RINGAN',
    actionType:
      params.actionTypeOverride ||
      (isMerit ? 'MERIT' : 'DEMERIT'),
    ruleCode: params.rule.code,
    titleMs: descBm,
    titleZh: descZh,
    ruleDescBm: descBm,
    ruleDescZh: descZh,
    pointsDelta: ptsDelta,
    coinsDelta,
    skorAfter: nextSkor,
    coinsAfter: nextCoins,
    sourceModule: params.sourceModule || 'HEM',
    sourceEventId: params.sourceEventId || txDocId,
    recordedByUid: params.recordedByUid,
    recordedByName: params.recordedByName,
    createdAt: nowIso,
  };

  await Promise.all([
    setDoc(
      doc(db, 'sahsiah_student_accounts', accountDocId),
      deepSanitizeFirestore(updatedAccount),
      { merge: true }
    ),
    setDoc(
      doc(db, 'sahsiah_transactions', txDocId),
      deepSanitizeFirestore(txRecord),
      { merge: true }
    ),
  ]);

  return { account: updatedAccount, escalatedFromRingan };
}

export async function changeStudentPetSpecies(params: {
  schoolCode: string;
  academicYear: string;
  studentId: string;
  petSpeciesId: string;
  accountSnapshot?: Partial<SahsiahStudentAccount>;
}): Promise<void> {
  const sc = String(params.schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const rawStudentId = extractRawStudentId(sc, params.studentId);
  const accountDocId = getCanonicalSahsiahDocId(sc, rawStudentId);
  const nowIso = new Date().toISOString();

  const payload = deepSanitizeFirestore({
    ...(params.accountSnapshot || {}),
    id: accountDocId,
    schoolCode: sc,
    academicYear: params.academicYear || '2026',
    studentId: rawStudentId,
    petSpeciesId: params.petSpeciesId,
    hatchClicks: 0,
    isHatched: false, // Reset to false so newly adopted pet starts with 3-tap egg hatching ritual
    updatedAt: nowIso,
  });

  await setDoc(doc(db, 'sahsiah_student_accounts', accountDocId), payload, { merge: true });
}

/**
 * Real-time persistence for each tap on the pet egg (hatchClicks: 1..3) and hatching completion (isHatched: true).
 * Immediately writes to sahsiah_student_accounts/YCC3404_${studentId} with { merge: true }.
 */
export async function recordStudentEggTap(params: {
  schoolCode: string;
  academicYear?: string;
  studentId: string;
  accountId?: string;
  hatchClicks: number;
  accountSnapshot?: Partial<SahsiahStudentAccount>;
}): Promise<void> {
  const sc = String(params.schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const rawStudentId = extractRawStudentId(sc, params.studentId);
  const accountDocId = getCanonicalSahsiahDocId(sc, rawStudentId);
  const clicks = Math.min(3, Math.max(0, Number(params.hatchClicks || 0)));
  const isHatched = clicks >= 3;
  const nowIso = new Date().toISOString();

  const payload = deepSanitizeFirestore({
    ...(params.accountSnapshot || {}),
    id: accountDocId,
    schoolCode: sc,
    academicYear: params.academicYear || '2026',
    studentId: rawStudentId,
    hatchClicks: clicks,
    isHatched,
    updatedAt: nowIso,
  });

  await setDoc(doc(db, 'sahsiah_student_accounts', accountDocId), payload, { merge: true });
}

export async function completeStudentPetHatching(params: {
  schoolCode: string;
  academicYear: string;
  studentId: string;
  accountId?: string;
  accountSnapshot?: Partial<SahsiahStudentAccount>;
}): Promise<void> {
  await recordStudentEggTap({
    schoolCode: params.schoolCode,
    academicYear: params.academicYear,
    studentId: params.studentId,
    accountId: params.accountId,
    hatchClicks: 3,
    accountSnapshot: params.accountSnapshot,
  });
}

// Spend syilingInteraksi on one of the 5 Pet Interactions (NEVER deducts skorEvolusi)
export async function executePetInteraction(params: {
  account?: SahsiahStudentAccount;
  schoolCode?: string;
  academicYear?: string;
  studentId?: string;
  interactionType?: PetInteractionType;
  interactionId?: PetInteractionType;
  actorUid?: string;
  actorName?: string;
}): Promise<{
  success: boolean;
  error?: string;
  bubbleZh: string;
  bubbleMs: string;
  speechZh: string;
  speechBm: string;
  interaction: PetInteractionMeta;
  coinsAfter: number;
}> {
  const interactionType = params.interactionId || params.interactionType || 'FEED';
  const meta =
    PET_INTERACTIONS_5.find((i) => i.type === interactionType || i.id === interactionType) ||
    PET_INTERACTIONS_5[0];

  const sc =
    String(params.schoolCode || params.account?.schoolCode || 'YCC3404')
      .trim()
      .toUpperCase() || 'YCC3404';
  let account = params.account;
  if (!account && params.studentId) {
    const rawSid = extractRawStudentId(sc, params.studentId);
    const accountDocId = getCanonicalSahsiahDocId(sc, rawSid);
    const snap = await getDoc(doc(db, 'sahsiah_student_accounts', accountDocId));
    if (snap.exists()) {
      account = snap.data() as SahsiahStudentAccount;
    }
  }

  if (!account) {
    throw new Error('未找到该学生的萌宠账户');
  }

  const stageMeta = resolveEvolutionStage(account.skorEvolusi);

  // <80 is Low-Energy state -> Must recover to >=80 to wake up and interact
  if (account.skorEvolusi < 80 || stageMeta.isLowEnergy) {
    throw new Error(
      '能量不足，请努力赚分唤醒！需通过良好品行或连续3周零违规恢复至 ≥ 80 分后方可互动！'
    );
  }

  if ((account.syilingInteraksi ?? 0) < meta.costCoins) {
    throw new Error(
      `互动爱心币不足！当前余额 ${formatSyiling(account.syilingInteraksi)} 枚，「${meta.labelZh}」需要 ${meta.costCoins} 枚爱心币。`
    );
  }

  const randomBubble =
    meta.speechBubbles[Math.floor(Math.random() * meta.speechBubbles.length)];
  const nowIso = new Date().toISOString();
  const nextCoins = Number(Math.max(0, account.syilingInteraksi - meta.costCoins).toFixed(2));

  const rawStudentId = extractRawStudentId(
    sc,
    String(params.studentId || account.studentId || account.studentName)
  );
  const accountDocId = getCanonicalSahsiahDocId(sc, rawStudentId);
  const txDocId = scopedDocId(
    sc,
    `pet_int_${account.academicYear || '2026'}_${rawStudentId}_${Date.now()}`
  );

  const updatedAcc: SahsiahStudentAccount = {
    ...account,
    id: accountDocId,
    schoolCode: sc,
    studentId: rawStudentId,
    isHatched: true,
    hatchClicks: 3,
    syilingInteraksi: nextCoins, // Only coins deducted; skorEvolusi remains 100% intact!
    lastInteractionType: interactionType,
    lastInteractionBubbleZh: randomBubble.zh,
    lastInteractionBubbleMs: randomBubble.ms,
    lastInteractionAt: nowIso,
    updatedAt: nowIso,
  };

  const txRecord: SahsiahTransaction = {
    id: txDocId,
    schoolCode: sc,
    academicYear: account.academicYear || '2026',
    studentId: rawStudentId,
    studentName: account.studentName,
    className: account.className,
    txType: 'PET_INTERACTION',
    actionType: 'PET_INTERACTION',
    ruleCode: `PET-${interactionType}`,
    titleMs: `Interaksi Taman Haiwan: ${meta.labelMs} (-${meta.costCoins} Syiling)`,
    titleZh: `萌宠互动：${meta.labelZh}（消耗 ${meta.costCoins} 枚爱心币）`,
    ruleDescBm: `Interaksi Taman Haiwan: ${meta.labelMs} (-${meta.costCoins} Syiling)`,
    ruleDescZh: `萌宠互动：${meta.labelZh}（消耗 ${meta.costCoins} 枚爱心币）`,
    pointsDelta: 0,
    coinsDelta: -meta.costCoins,
    skorAfter: account.skorEvolusi,
    coinsAfter: nextCoins,
    sourceModule: 'TV_KELAS',
    recordedByUid: params.actorUid || rawStudentId,
    recordedByName: params.actorName || account.studentName,
    createdAt: nowIso,
  };

  await Promise.all([
    setDoc(
      doc(db, 'sahsiah_student_accounts', accountDocId),
      deepSanitizeFirestore(updatedAcc),
      { merge: true }
    ),
    setDoc(
      doc(db, 'sahsiah_transactions', txDocId),
      deepSanitizeFirestore(txRecord),
      { merge: true }
    ),
  ]);

  return {
    success: true,
    bubbleZh: randomBubble.zh,
    bubbleMs: randomBubble.ms,
    speechZh: randomBubble.zh,
    speechBm: randomBubble.ms,
    interaction: meta,
    coinsAfter: nextCoins,
  };
}

// Whole-Class Celebration on Classroom TV or Mod Guru (+0.5 Syiling Interaksi to every student in class)
export async function triggerWholeClassCelebration(params: {
  schoolCode: string;
  academicYear: string;
  className: string;
  students?: Array<{
    studentId: string;
    studentName: string;
    noKp?: string;
    className: string;
    gender?: string;
  }>;
  accountsMap?: Map<string, SahsiahStudentAccount>;
  reasonNote?: string;
  reasonZh?: string;
  actorUid?: string;
  actorName?: string;
  recordedByUid?: string;
  recordedByName?: string;
}): Promise<number> {
  const nowIso = new Date().toISOString();
  const sc = String(params.schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const actorUid = params.recordedByUid || params.actorUid || 'GURU_KELAS';
  const actorName = params.recordedByName || params.actorName || 'Guru Kelas';
  const noteText = params.reasonZh || params.reasonNote || '';

  let targetAccounts: SahsiahStudentAccount[] = [];
  if (params.students && params.students.length > 0) {
    targetAccounts = params.students.map((st) => {
      const rawSid = extractRawStudentId(sc, String(st.studentId || st.noKp || st.studentName));
      return (
        params.accountsMap?.get(st.studentId) ||
        params.accountsMap?.get(rawSid) ||
        buildDefaultStudentAccount({
          schoolCode: sc,
          academicYear: params.academicYear,
          studentId: rawSid,
          studentName: st.studentName,
          noKp: st.noKp,
          className: st.className || params.className,
          gender: st.gender,
        })
      );
    });
  } else {
    const snap = await getDocs(collection(db, 'sahsiah_student_accounts'));
    targetAccounts = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as SahsiahStudentAccount))
      .filter(
        (a) =>
          belongsToSchool(a, sc) &&
          (!a.academicYear || String(a.academicYear) === params.academicYear) &&
          normalizeSahsiahClassName(a).toLowerCase() === params.className.toLowerCase()
      );
  }

  let count = 0;
  for (const existing of targetAccounts) {
    const rawStudentId = extractRawStudentId(
      sc,
      String(existing.studentId || existing.studentName)
    );
    const accountDocId = getCanonicalSahsiahDocId(sc, rawStudentId);
    const nextCoins = Number(((existing.syilingInteraksi ?? 2) + 0.5).toFixed(2));
    const txDocId = scopedDocId(
      sc,
      `cel_${params.academicYear}_${rawStudentId}_${Date.now()}`
    );

    const titleMs = noteText
      ? `Sambutan Kolektif Kelas (+0.5 Syiling): ${noteText}`
      : 'Sambutan Kolektif Kelas (+0.5 Syiling Interaksi setiap murid)';
    const titleZh = noteText
      ? `全班集体庆祝 (+0.5 爱心币)：${noteText}`
      : '全班集体庆祝（全班每人 +0.5 枚互动爱心币）';

    await Promise.all([
      setDoc(
        doc(db, 'sahsiah_student_accounts', accountDocId),
        deepSanitizeFirestore({
          ...existing,
          id: accountDocId,
          schoolCode: sc,
          studentId: rawStudentId,
          syilingInteraksi: nextCoins,
          lastInteractionBubbleZh: '🎉 全班集体庆祝！获得老师奖赏 +0.5 枚爱心币！',
          lastInteractionBubbleMs: '🎉 Sambutan Kelas! Menerima ganjaran +0.5 Syiling Interaksi!',
          lastInteractionAt: nowIso,
          updatedAt: nowIso,
        }),
        { merge: true }
      ),
      setDoc(
        doc(db, 'sahsiah_transactions', txDocId),
        deepSanitizeFirestore({
          id: txDocId,
          schoolCode: sc,
          academicYear: params.academicYear,
          studentId: rawStudentId,
          studentName: existing.studentName.toUpperCase(),
          className: existing.className || params.className,
          txType: 'CLASS_CELEBRATION',
          actionType: 'CLASS_CELEBRATION',
          ruleCode: 'SAMBUTAN-KELAS',
          titleMs,
          titleZh,
          ruleDescBm: titleMs,
          ruleDescZh: titleZh,
          pointsDelta: 0,
          coinsDelta: 0.5,
          skorAfter: existing.skorEvolusi,
          coinsAfter: nextCoins,
          sourceModule: 'TV_KELAS',
          recordedByUid: actorUid,
          recordedByName: actorName,
          createdAt: nowIso,
        } as SahsiahTransaction),
        { merge: true }
      ),
    ]);
    count += 1;
  }

  return count;
}

// 3-Week Zero-Violation Auto-Rehabilitation (+3 Skor Evolusi)
export async function applyThreeWeekZeroViolationRehab(params: {
  schoolCode: string;
  academicYear: string;
  accounts?: SahsiahStudentAccount[];
  actorUid?: string;
  actorName?: string;
  recordedByUid?: string;
  recordedByName?: string;
}): Promise<{ restoredCount: number; studentNames: string[] }> {
  const now = Date.now();
  const TWENTY_ONE_DAYS_MS = 21 * 24 * 60 * 60 * 1000;
  const nowIso = new Date().toISOString();
  const currentTriWeekBucket = Math.floor(now / TWENTY_ONE_DAYS_MS);
  const actorUid = params.recordedByUid || params.actorUid || 'SISTEM_HEM';
  const actorName = params.recordedByName || params.actorName || 'Sistem Pemulihan Sahsiah';

  let accountsList = params.accounts;
  if (!accountsList) {
    const snap = await getDocs(collection(db, 'sahsiah_student_accounts'));
    accountsList = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as SahsiahStudentAccount))
      .filter(
        (a) =>
          belongsToSchool(a, params.schoolCode) &&
          (!a.academicYear || String(a.academicYear) === params.academicYear)
      );
  }

  const sc = String(params.schoolCode || 'YCC3404').trim().toUpperCase() || 'YCC3404';
  const studentNames: string[] = [];

  for (const acc of accountsList) {
    const lastDemeritMs = acc.lastDemeritAt ? new Date(acc.lastDemeritAt).getTime() : 0;
    const lastRehabMs = acc.lastRehabRewardAt ? new Date(acc.lastRehabRewardAt).getTime() : 0;
    const daysSinceDemerit = lastDemeritMs > 0 ? now - lastDemeritMs : TWENTY_ONE_DAYS_MS + 1;
    const daysSinceRehab = lastRehabMs > 0 ? now - lastRehabMs : TWENTY_ONE_DAYS_MS + 1;

    if (daysSinceDemerit >= TWENTY_ONE_DAYS_MS && daysSinceRehab >= TWENTY_ONE_DAYS_MS) {
      const rawStudentId = extractRawStudentId(
        sc,
        String(acc.studentId || acc.studentName)
      );
      const accountDocId = getCanonicalSahsiahDocId(sc, rawStudentId);
      const sourceEventId = `rehab3w_${params.academicYear}_b${currentTriWeekBucket}_${rawStudentId}`;
      const txDocId = scopedDocId(sc, sourceEventId);

      const existingTx = await getDoc(doc(db, 'sahsiah_transactions', txDocId)).catch(() => null);
      if (existingTx && existingTx.exists()) continue;

      const nextSkor = Number(((acc.skorEvolusi ?? 80) + 3).toFixed(2));
      const nextCoins = Number(((acc.syilingInteraksi ?? 2) + 1.5).toFixed(2));
      const titleMs =
        'Pemulihan Sahsiah: 3 Minggu Berturut-turut Sifar Salah Laku (+3 Skor Evolusi)';
      const titleZh =
        '行为修复奖励：连续 3 周零违规自动恢复 (+3 荣誉成长分 & +1.5 爱心币)';

      await Promise.all([
        setDoc(
          doc(db, 'sahsiah_student_accounts', accountDocId),
          deepSanitizeFirestore({
            ...acc,
            id: accountDocId,
            schoolCode: sc,
            studentId: rawStudentId,
            skorEvolusi: nextSkor,
            syilingInteraksi: nextCoins,
            lastRehabRewardAt: nowIso,
            updatedAt: nowIso,
          }),
          { merge: true }
        ),
        setDoc(
          doc(db, 'sahsiah_transactions', txDocId),
          deepSanitizeFirestore({
            id: txDocId,
            schoolCode: sc,
            academicYear: params.academicYear,
            studentId: rawStudentId,
            studentName: acc.studentName,
            className: acc.className,
            txType: 'REHAB_3_WEEKS',
            actionType: 'REHAB_3WEEKS',
            ruleCode: 'PEMULIHAN-3M',
            titleMs,
            titleZh,
            ruleDescBm: titleMs,
            ruleDescZh: titleZh,
            pointsDelta: 3,
            coinsDelta: 1.5,
            skorAfter: nextSkor,
            coinsAfter: nextCoins,
            sourceModule: 'HEM',
            sourceEventId,
            recordedByUid: actorUid,
            recordedByName: actorName,
            createdAt: nowIso,
          } as SahsiahTransaction),
          { merge: true }
        ),
      ]);
      studentNames.push(acc.studentNameZh || acc.studentName);
    }
  }

  return { restoredCount: studentNames.length, studentNames };
}

// Idempotent Cross-Module Auto-Points Dispatcher (PBD, UASA, Prasekolah, Kokurikulum, Penjana Sijil)
export async function awardCrossModuleSahsiahPoints(params: {
  schoolCode: string;
  academicYear?: string;
  sourceModule:
    | 'PBD'
    | 'UASA'
    | 'PRASEKOLAH'
    | 'KOKURIKULUM'
    | 'SIJIL'
    | 'AKADEMIK';
  actionType?: string;
  sourceEventId?: string;
  sourceEventIdPrefix?: string;
  pointsToAward?: number;
  ruleCode: string;
  descBm?: string;
  descZh?: string;
  customNote?: string;
  studentId?: string;
  studentName?: string;
  className?: string;
  students?: Array<{
    studentId: string;
    studentName: string;
    noKp?: string;
    className?: string;
  }>;
  recordedByUid: string;
  recordedByName: string;
}): Promise<number> {
  const targetStudents =
    params.students && params.students.length > 0
      ? params.students
      : params.studentId && params.studentName
      ? [
          {
            studentId: params.studentId,
            studentName: params.studentName,
            className: params.className || 'Tahun 1',
          },
        ]
      : [];

  if (targetStudents.length === 0) return 0;

  const baseRule =
    DEFAULT_SPI_MERIT_DEMERIT_RULES.find((r) => r.code === params.ruleCode) ||
    DEFAULT_SPI_MERIT_DEMERIT_RULES[0];

  const effectivePoints = params.pointsToAward ?? baseRule.points;
  const effectiveRule: MeritDemeritRule = {
    ...baseRule,
    points: effectivePoints,
    coinsReward: Number((Math.abs(effectivePoints) * 0.5).toFixed(2)),
    titleMs: params.descBm || baseRule.titleMs,
    titleZh: params.descZh || baseRule.titleZh,
    descBm: params.descBm || baseRule.descBm,
    descZh: params.descZh || baseRule.descZh,
  };

  let count = 0;
  for (const st of targetStudents) {
    const cleanId = String(st.studentId || st.studentName).replace(/[^a-zA-Z0-9_-]/g, '_');
    const deterministicEventId =
      params.sourceEventId ||
      (params.sourceEventIdPrefix ? `${params.sourceEventIdPrefix}_${cleanId}` : '');

    if (deterministicEventId) {
      const txDocId = scopedDocId(params.schoolCode, deterministicEventId);
      const existing = await getDoc(doc(db, 'sahsiah_transactions', txDocId)).catch(() => null);
      if (existing && existing.exists()) continue;
    }

    await applySahsiahMeritDemerit({
      schoolCode: params.schoolCode,
      academicYear: params.academicYear || '2026',
      studentId: st.studentId || st.studentName,
      studentName: st.studentName,
      noKp: st.noKp,
      className: st.className || params.className || 'Tahun 1',
      rule: effectiveRule,
      recordedByUid: params.recordedByUid,
      recordedByName: params.recordedByName,
      notes: params.customNote,
      sourceModule: params.sourceModule,
      sourceEventId: deterministicEventId || undefined,
      actionTypeOverride: params.actionType || 'MERIT',
    });
    count += 1;
  }

  return count;
}

// ============================================================================
// EXCEL TEMPLATE DOWNLOAD, LOCAL EXCEL/CSV UPLOAD & GOOGLE SHEETS SYNC
// ============================================================================
export function downloadMeritDemeritTemplateExcel(
  rules: MeritDemeritRule[] = DEFAULT_SPI_MERIT_DEMERIT_RULES,
  schoolCode: string = 'YCC3404'
) {
  const rows = rules.map((r) => ({
    Kod: r.code,
    Kategori: r.category,
    'Perkara / Deskripsi (BM)': r.titleMs,
    '行为准则描述 (中文)': r.titleZh,
    'Mata (+/-)': r.points,
    'Syiling Interaksi':
      r.category === 'MERIT' ? Number((Math.abs(r.points) * 0.5).toFixed(2)) : 0,
    'Rujukan SPI': r.spiReference || 'SPI Bil. 7/2003',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 10 },
    { wch: 14 },
    { wch: 56 },
    { wch: 42 },
    { wch: 12 },
    { wch: 16 },
    { wch: 26 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Skema_Merit_Demerit');
  XLSX.writeFile(wb, `Templat_Skema_Merit_Demerit_SPI7_2003_${schoolCode}.xlsx`);
}

export function parseMeritDemeritRulesFromSheetRows(rawRows: any[]): MeritDemeritRule[] {
  const parsed: MeritDemeritRule[] = [];
  const seenCodes = new Set<string>();

  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue;
    const rawCode = String(
      row.Kod || row.kod || row.Code || row.code || row['Kod Peraturan'] || ''
    )
      .trim()
      .toUpperCase();
    if (!rawCode || !/^[MRSB]-?\d+/i.test(rawCode)) continue;

    const cleanCode = rawCode.includes('-')
      ? rawCode
      : `${rawCode[0]}-${rawCode.slice(1).padStart(2, '0')}`;

    const rawCat = String(row.Kategori || row.kategori || row.Category || '')
      .trim()
      .toUpperCase();
    let category: SahsiahRuleCategory = 'MERIT';
    if (rawCat.includes('BERAT') || cleanCode.startsWith('B-')) {
      category = 'BERAT';
    } else if (rawCat.includes('SEDERHANA') || cleanCode.startsWith('S-')) {
      category = 'SEDERHANA';
    } else if (rawCat.includes('RINGAN') || cleanCode.startsWith('R-')) {
      category = 'RINGAN';
    } else {
      category = 'MERIT';
    }

    const titleMs = String(
      row['Perkara / Deskripsi (BM)'] ||
        row.Perkara ||
        row.Deskripsi ||
        row.Description ||
        row.titleMs ||
        row.descBm ||
        ''
    ).trim();
    const titleZh = String(
      row['行为准则描述 (中文)'] || row.Chinese || row.titleZh || row.descZh || titleMs
    ).trim();

    if (!titleMs && !titleZh) continue;

    const rawPts = Number(
      row['Mata (+/-)'] ?? row.Mata ?? row.Points ?? row.points ?? (category === 'MERIT' ? 2 : -2)
    );
    const points =
      category === 'MERIT'
        ? Math.max(1, Math.abs(Number.isFinite(rawPts) ? rawPts : 2))
        : -Math.max(1, Math.abs(Number.isFinite(rawPts) ? rawPts : 2));

    const coinsReward = category === 'MERIT' ? Number((Math.abs(points) * 0.5).toFixed(2)) : 0;

    if (!seenCodes.has(cleanCode)) {
      seenCodes.add(cleanCode);
      parsed.push({
        code: cleanCode,
        category,
        type: category === 'MERIT' ? 'MERIT' : 'DEMERIT',
        titleMs: titleMs || titleZh,
        titleZh: titleZh || titleMs,
        descBm: titleMs || titleZh,
        descZh: titleZh || titleMs,
        points,
        coinsReward,
        spiReference: String(row['Rujukan SPI'] || row.spiReference || 'SPI Bil. 7/2003'),
        isActive: true,
      });
    }
  }

  return parsed;
}

export async function parseUploadedMeritDemeritFile(file: File): Promise<MeritDemeritRule[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
  return parseMeritDemeritRulesFromSheetRows(rows);
}

export function buildGoogleSheetsCsvExportUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const idMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) return trimmed;
  const sheetId = idMatch[1];
  const gidMatch = trimmed.match(/[#&?]gid=(\d+)/);
  const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidParam}`;
}

export async function fetchMeritDemeritRulesFromGoogleSheets(
  rawUrl: string
): Promise<MeritDemeritRule[]> {
  const csvUrl = buildGoogleSheetsCsvExportUrl(rawUrl);
  const response = await fetch(csvUrl);
  if (!response.ok) {
    throw new Error(
      `Gagal memuat turun CSV Google Sheets (Status ${response.status}). Pastikan pautan ditetapkan kepada "Anyone with the link can view".`
    );
  }
  const csvText = await response.text();
  const wb = XLSX.read(csvText, { type: 'string' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
  return parseMeritDemeritRulesFromSheetRows(rows);
}

// Save updated rules & scheme version to Firestore without touching any student's cumulative history
export async function saveUpdatedMeritDemeritScheme(params: {
  schoolCode: string;
  rules: MeritDemeritRule[];
  versionLabel: string;
  googleSheetsUrl?: string;
  updatedBy: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const configDocId = scopedDocId(params.schoolCode, 'sahsiah_scheme_config');

  // 1. Save scheme config metadata
  const schemeConfig: SahsiahSchemeConfig = {
    id: configDocId,
    schoolCode: params.schoolCode,
    versionNumber: params.versionLabel,
    versionLabel: params.versionLabel,
    googleSheetsUrl: params.googleSheetsUrl || '',
    totalRulesCount: params.rules.length,
    updatedBy: params.updatedBy,
    lastUpdatedBy: params.updatedBy,
    updatedAt: nowIso,
    lastUpdatedAt: nowIso,
  };
  await setDoc(doc(db, 'sahsiah_config', configDocId), deepSanitizeFirestore(schemeConfig), {
    merge: true,
  });

  // 2. Save rules into merit_demerit_rules
  await Promise.all(
    params.rules.map((r) => {
      const ruleDocId = scopedDocId(
        params.schoolCode,
        `rule_${r.code.replace(/[^a-zA-Z0-9_-]/g, '_')}`
      );
      return setDoc(
        doc(db, 'merit_demerit_rules', ruleDocId),
        deepSanitizeFirestore({
          ...r,
          id: ruleDocId,
          schoolCode: params.schoolCode,
          versionNumber: params.versionLabel,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    })
  );
}

// Export Year-End MAKP Award Winners (>=130 Mithali Gold & 110-129 Kepujian Silver) to Excel
export function exportMakpWinnersExcel(
  accounts: SahsiahStudentAccount[],
  schoolCode: string = 'YCC3404',
  academicYear: string = '2026'
) {
  const winners = accounts
    .filter((a) => a.skorEvolusi >= 110)
    .sort((a, b) => b.skorEvolusi - a.skorEvolusi);

  const rows = winners.map((w, idx) => {
    const stageMeta = resolveEvolutionStage(w.skorEvolusi);
    const tier =
      w.skorEvolusi >= 130
        ? 'ANUGERAH SAHSIAH TERPUJI MITHALI (EMAS >=130)'
        : 'ANUGERAH SAHSIAH TERPUJI KEPUJIAN (PERAK 110-129)';
    return {
      Bil: idx + 1,
      'Nama Murid': w.studentName,
      'No. MyKid / KP': w.noKp || '-',
      Kelas: w.className,
      'Skor Evolusi Sahsiah': w.skorEvolusi,
      'Tahap Haiwan': `Tahap ${stageMeta.stage} (${stageMeta.titleMs})`,
      'Kategori Anugerah MAKP': tier,
      'Jumlah Merit': w.totalMeritPoints,
      'Jumlah Salah Laku': w.ringanCount + w.sederhanaCount + w.beratCount,
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 30 },
    { wch: 18 },
    { wch: 14 },
    { wch: 18 },
    { wch: 32 },
    { wch: 45 },
    { wch: 14 },
    { wch: 16 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Senarai_MAKP_Sahsiah');
  XLSX.writeFile(wb, `Senarai_Pemenang_MAKP_Sahsiah_${schoolCode}_${academicYear}.xlsx`);
}
