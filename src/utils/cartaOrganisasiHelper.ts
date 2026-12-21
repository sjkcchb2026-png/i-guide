import { toPng } from 'html-to-image';
import { ClassConfig, PersonnelProfile } from '../types';
import { MySGJawatankuasaItem } from './mysgJawatankuasaCatalog';
import { OFFICIAL_TEACHERS, generateTeacherShortCode } from '../constants/officialRoster';
import { isLegacyDefaultSchool } from './schoolTenant';
import {
  KokoCommitteeRecord,
  KokoGroupLike,
  KokoUnitCategory,
  extractKokoUnitNameFromItem,
  filterKokoGroupsForYear,
  resolveKokoCommitteeRecord,
} from './kokoMysgSync';

export type CartaOrgTabId =
  | 'induk_ringkas'
  | 'induk_lengkap'
  | 'kurikulum'
  | 'hem'
  | 'kokurikulum';

export interface CartaLeadershipPerson {
  roleKey: 'GB' | 'PKP' | 'PKHEM' | 'PKKK';
  roleTitle: string;
  shortTitle: string;
  name: string;
  grade?: string;
  shortCode?: string;
  isAssigned: boolean;
}

export interface CartaOrgRoleNode {
  id: string;
  kodMySG: string;
  title: string;
  shortTitle: string;
  holderName: string;
  ahliNames: string[];
  coAdvisors?: string[];
  subGroup?: string;
}

export interface CartaAkpStaff {
  id: string;
  roleCode: 'PT' | 'PPM' | 'PKA' | 'PO' | 'AKP';
  roleLabel: string;
  name: string;
  grade?: string;
}

export interface CartaClassTeacherItem {
  yearLevel: number;
  classLabel: string;
  teacherName: string;
}

export interface CartaPanitiaItem {
  id: string;
  subjectCode: string;
  subjectTitle: string;
  holderName: string;
  ahliNames: string[];
}

export interface CartaOrganisasiDataModel {
  schoolName: string;
  schoolCode: string;
  academicYear: string;
  externalBodyLabel: string; // Always "LEMBAGA PENGELOLA SEKOLAH (LPS) & PIBKS"
  leadership: {
    gb: CartaLeadershipPerson;
    pkp: CartaLeadershipPerson;
    pkhem: CartaLeadershipPerson;
    pkkk: CartaLeadershipPerson;
  };
  akpStaff: CartaAkpStaff[];
  // 1A. Pentadbiran
  pentadbiran: {
    suPengurusan: CartaOrgRoleNode[];
    suSkpm: CartaOrgRoleNode[];
    guruData: CartaOrgRoleNode[];
    pegawaiAset: CartaOrgRoleNode[];
    suKewangan: CartaOrgRoleNode[];
    penyelarasIct: CartaOrgRoleNode[];
    penyelarasLdp: CartaOrgRoleNode[];
    otherAdmin: CartaOrgRoleNode[];
    allFilled: CartaOrgRoleNode[];
  };
  // 1B. Kurikulum
  kurikulum: {
    suKurikulum: CartaOrgRoleNode[];
    pentaksiran: CartaOrgRoleNode[];
    jadualDanPdpc: CartaOrgRoleNode[];
    pssNilam: CartaOrgRoleNode[];
    pemulihanIntervensi: CartaOrgRoleNode[];
    ketuaPanitia: CartaPanitiaItem[];
    allNonPanitia: CartaOrgRoleNode[];
  };
  // 2. HEM
  hem: {
    suHem: CartaOrgRoleNode[];
    disiplinPengawas: CartaOrgRoleNode[];
    bimbinganKaunseling: CartaOrgRoleNode[];
    pengurusan3K: CartaOrgRoleNode[];
    bantuanKebajikan: CartaOrgRoleNode[];
    guruKelas: CartaClassTeacherItem[];
    allNonClassRoles: CartaOrgRoleNode[];
  };
  // 3. Kokurikulum
  kokurikulum: {
    suKokurikulum: CartaOrgRoleNode[];
    suSukan: CartaOrgRoleNode[];
    badanBeruniform: CartaOrgRoleNode[];
    kelabPersatuan: CartaOrgRoleNode[];
    sukanPermainan: CartaOrgRoleNode[];
    koakademik: CartaOrgRoleNode[];
    rimupPerpaduan: CartaOrgRoleNode[];
  };
  stats: {
    totalAssignedRoles: number;
    totalPanitiaAssigned: number;
    totalClassTeachersAssigned: number;
    totalAkpAssigned: number;
  };
}

const INVALID_NAME_PATTERNS = new Set([
  '',
  '-',
  '--',
  'tiada',
  'kosong',
  'tiada / kosong',
  'tiada/kosong',
  'belum diisi',
  'belum dilantik',
  'tidak berkaitan',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
]);

export function isValidStaffName(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return false;
  return !INVALID_NAME_PATTERNS.has(cleaned.toLowerCase());
}

export function cleanStaffName(raw?: string | null): string {
  if (!isValidStaffName(raw)) return '';
  return String(raw).replace(/\s+/g, ' ').trim().toUpperCase();
}

function getMergedStaffPool(
  personnel: PersonnelProfile[],
  usersList: any[],
  schoolCode: string
): any[] {
  const mergedMap = new Map<string, any>();

  const makeKey = (item: any): string => {
    const email = String(item.email || '').toLowerCase().trim();
    if (email) return `e:${email}`;
    const name = String(item.name || '').replace(/\s+/g, ' ').trim().toUpperCase();
    if (name) return `n:${name}`;
    return `id:${String(item.id || item.uid || Math.random())}`;
  };

  for (const p of personnel || []) {
    if (!isValidStaffName(p.name)) continue;
    const key = makeKey(p);
    mergedMap.set(key, { ...p });
  }

  for (const u of usersList || []) {
    if (!isValidStaffName(u.name)) continue;
    const key = makeKey(u);
    const existing = mergedMap.get(key);
    if (existing) {
      mergedMap.set(key, {
        ...existing,
        // Let explicit subRole/leadershipRole/akpRole from either side enrich
        subRole: u.subRole || existing.subRole,
        leadershipRole: u.leadershipRole || existing.leadershipRole,
        akpRole: u.akpRole || existing.akpRole,
        primaryRoleCode: u.primaryRoleCode || existing.primaryRoleCode,
        category: u.category || existing.category,
        role: u.role || existing.role,
        position: u.position || existing.position,
        grade: existing.grade || u.grade,
      });
    } else {
      mergedMap.set(key, { ...u });
    }
  }

  // Fallback to official roster ONLY for YCC3404 if pool is empty
  if (mergedMap.size === 0 && isLegacyDefaultSchool(schoolCode)) {
    for (const ot of OFFICIAL_TEACHERS) {
      mergedMap.set(makeKey(ot), { ...ot });
    }
  }

  return Array.from(mergedMap.values());
}

function resolveLeader(
  staffPool: any[],
  roleKey: 'GB' | 'PKP' | 'PKHEM' | 'PKKK',
  roleTitle: string,
  shortTitle: string,
  schoolCode: string
): CartaLeadershipPerson {
  const matchFn = (s: any): boolean => {
    const sub = String(s.subRole || s.leadershipRole || s.primaryRoleCode || '').toUpperCase().trim();
    const pos = String(s.position || s.jawatan || '').toUpperCase().trim();
    const role = String(s.role || '').toUpperCase().trim();

    if (roleKey === 'GB') {
      return (
        sub === 'GB' ||
        role === 'PRINCIPAL' ||
        pos === 'GB' ||
        pos.includes('GURU BESAR')
      );
    }
    if (roleKey === 'PKP') {
      return (
        sub === 'PKP' ||
        sub === 'PK1' ||
        sub === 'PK_PENTADBIRAN' ||
        pos === 'PK 1' ||
        pos === 'PK1' ||
        pos === 'PKP' ||
        pos === 'GPK 1' ||
        pos === 'GPK1' ||
        pos.includes('PK PENTADBIRAN') ||
        pos.includes('PENOLONG KANAN PENTADBIRAN') ||
        pos.includes('PENOLONG KANAN 1')
      );
    }
    if (roleKey === 'PKHEM') {
      return (
        sub === 'PKHEM' ||
        sub === 'PK_HEM' ||
        pos === 'PK HEM' ||
        pos === 'PKHEM' ||
        pos === 'GPK HEM' ||
        pos.includes('HAL EHWAL MURID') ||
        pos.includes('PK HEM')
      );
    }
    if (roleKey === 'PKKK') {
      return (
        sub === 'PKKK' ||
        sub === 'PK_KOKURIKULUM' ||
        pos === 'PK KK' ||
        pos === 'PKKK' ||
        pos === 'PK KOKO' ||
        pos === 'GPK KK' ||
        pos === 'GPK KOKO' ||
        pos.includes('PK KOKURIKULUM') ||
        pos.includes('PENOLONG KANAN KOKURIKULUM')
      );
    }
    return false;
  };

  let found = staffPool.find(matchFn);
  if (!found && staffPool.length === 0 && isLegacyDefaultSchool(schoolCode)) {
    found = OFFICIAL_TEACHERS.find(matchFn);
  }

  const name = cleanStaffName(found?.name);
  return {
    roleKey,
    roleTitle,
    shortTitle,
    name,
    grade: found?.grade ? String(found.grade).trim() : undefined,
    shortCode: found?.code || (name ? generateTeacherShortCode(name) : undefined),
    isAssigned: Boolean(name),
  };
}

function resolveAkpStaff(
  staffPool: any[],
  mysgItems: MySGJawatankuasaItem[]
): CartaAkpStaff[] {
  const result: CartaAkpStaff[] = [];
  const seenNames = new Set<string>();

  const inferAkpMeta = (
    rawRole: string,
    rawPos: string
  ): { code: CartaAkpStaff['roleCode']; label: string } => {
    const combined = `${rawRole} ${rawPos}`.toUpperCase();
    if (combined.includes('PPM') || combined.includes('PENGURUSAN MURID') || combined.includes('PRASEKOLAH')) {
      return { code: 'PPM', label: 'Pembantu Pengurusan Murid (PPM)' };
    }
    if (combined.includes('PT') || combined.includes('TADBIR') || combined.includes('KERANI')) {
      return { code: 'PT', label: 'Pembantu Tadbir (PT)' };
    }
    if (combined.includes('PKA') || combined.includes('KHIDMAT AM')) {
      return { code: 'PKA', label: 'Pembantu Khidmat Am (PKA)' };
    }
    if (combined.includes('PO') || combined.includes('OPERASI')) {
      return { code: 'PO', label: 'Pembantu Operasi (PO / PKA)' };
    }
    return { code: 'AKP', label: 'Anggota Kumpulan Pelaksana (AKP)' };
  };

  for (const s of staffPool) {
    const cat = String(s.category || '').toUpperCase().trim();
    const role = String(s.role || '').toUpperCase().trim();
    const sub = String(s.subRole || s.akpRole || s.primaryRoleCode || '').toUpperCase().trim();
    const pos = String(s.position || s.jawatan || '').toUpperCase().trim();

    const isAkp =
      cat === 'AKP' ||
      role === 'AKP' ||
      role === 'CLERK' ||
      ['PT', 'PO', 'PPM', 'PKA'].includes(sub) ||
      pos.includes('PEMBANTU TADBIR') ||
      pos.includes('PEMBANTU OPERASI') ||
      pos.includes('PEMBANTU PENGURUSAN MURID') ||
      pos.includes('PEMBANTU KHIDMAT AM') ||
      pos === 'PT' ||
      pos === 'PO' ||
      pos === 'PPM' ||
      pos === 'PKA';

    if (!isAkp) continue;
    const cleanName = cleanStaffName(s.name);
    if (!cleanName || seenNames.has(cleanName)) continue;
    seenNames.add(cleanName);

    const meta = inferAkpMeta(sub, pos);
    result.push({
      id: String(s.id || s.uid || cleanName),
      roleCode: meta.code,
      roleLabel: meta.label,
      name: cleanName,
      grade: s.grade ? String(s.grade).trim() : undefined,
    });
  }

  // Also check MySG PPM slot (JR20) if assigned and not already in AKP list
  for (const item of mysgItems || []) {
    const idStr = String(item.id || '').toUpperCase();
    const kodStr = String(item.kodMySG || '').toUpperCase();
    const titleStr = String(item.jawatanRasmi || '').toUpperCase();
    if (
      idStr.includes('PEMBANTU PRASEKOLAH') ||
      kodStr.includes('JR20') ||
      titleStr.includes('PEMBANTU PRASEKOLAH (PPM)')
    ) {
      const name = cleanStaffName(item.assignedTeacherName);
      if (name && !seenNames.has(name)) {
        seenNames.add(name);
        result.push({
          id: `mysg_ppm_${name}`,
          roleCode: 'PPM',
          roleLabel: 'Pembantu Pengurusan Murid (PPM)',
          name,
        });
      }
    }
  }

  const orderWeight: Record<CartaAkpStaff['roleCode'], number> = {
    PT: 1,
    PPM: 2,
    PKA: 3,
    PO: 4,
    AKP: 5,
  };
  return result.sort((a, b) => {
    const w = orderWeight[a.roleCode] - orderWeight[b.roleCode];
    return w !== 0 ? w : a.name.localeCompare(b.name);
  });
}

function resolveTeacherNameFromShortCode(
  codeOrName: string,
  staffPool: any[]
): string {
  const raw = String(codeOrName || '').trim();
  if (!isValidStaffName(raw)) return '';
  const upper = raw.toUpperCase();

  // Direct match by short code in staffPool or OFFICIAL_TEACHERS
  for (const s of staffPool) {
    const name = cleanStaffName(s.name);
    if (!name) continue;
    const sCode = String(s.code || generateTeacherShortCode(name)).toUpperCase().trim();
    if (sCode === upper || name === upper) {
      return name;
    }
  }
  for (const ot of OFFICIAL_TEACHERS) {
    if (ot.code.toUpperCase() === upper || ot.name.toUpperCase() === upper) {
      return ot.name.toUpperCase();
    }
  }

  return upper;
}

function resolveClassTeachers(
  mysgItems: MySGJawatankuasaItem[],
  classes: ClassConfig[],
  timetableClassTeachers: Record<number, string>,
  staffPool: any[]
): CartaClassTeacherItem[] {
  const byGrade = new Map<number, CartaClassTeacherItem>();

  // Priority 1: MySG Jawatankuasa (Guru Kelas Tahun 1..6)
  for (const item of mysgItems || []) {
    const title = String(item.jawatanRasmi || '');
    const kod = String(item.kodMySG || '').toUpperCase();
    if (kod.includes('GK01') || /GURU\s+KELAS\s+TAHUN\s*[1-6]/i.test(title)) {
      const m = title.match(/TAHUN\s*([1-6])/i);
      if (m) {
        const grade = Number(m[1]);
        const teacherName = cleanStaffName(item.assignedTeacherName);
        if (teacherName && !byGrade.has(grade)) {
          byGrade.set(grade, {
            yearLevel: grade,
            classLabel: `Tahun ${grade}`,
            teacherName,
          });
        }
      }
    }
  }

  // Priority 2: Master Data Classes collection
  for (const cls of classes || []) {
    const grade =
      Number(cls.yearGroup) ||
      Number(String(cls.name || '').replace(/\D/g, ''));
    if (grade >= 1 && grade <= 6 && !byGrade.has(grade)) {
      const teacherName = cleanStaffName(cls.classTeacherName);
      if (teacherName) {
        byGrade.set(grade, {
          yearLevel: grade,
          classLabel: cls.name ? `${cls.name}` : `Tahun ${grade}`,
          teacherName,
        });
      }
    }
  }

  // Priority 3: Timetable classTeachers map (1..6 -> shortCode or name)
  for (let grade = 1; grade <= 6; grade++) {
    if (byGrade.has(grade)) continue;
    const rawVal = timetableClassTeachers?.[grade];
    if (isValidStaffName(rawVal)) {
      const resolvedName = resolveTeacherNameFromShortCode(rawVal, staffPool);
      if (isValidStaffName(resolvedName)) {
        byGrade.set(grade, {
          yearLevel: grade,
          classLabel: `Tahun ${grade}`,
          teacherName: resolvedName,
        });
      }
    }
  }

  return Array.from(byGrade.values()).sort((a, b) => a.yearLevel - b.yearLevel);
}

function extractShortRoleTitle(jawatanRasmi: string): string {
  return jawatanRasmi
    .replace(/\s*\(SKPM.*?\)/gi, '')
    .trim();
}

function extractPanitiaInfo(jawatanRasmi: string): { code: string; subjectTitle: string } {
  const clean = jawatanRasmi.replace(/^Ketua\s+Panitia\s+/i, '').trim();
  const parenMatch = clean.match(/\(([^)]+)\)\s*$/);
  const code = parenMatch ? parenMatch[1].trim().toUpperCase() : clean.slice(0, 6).toUpperCase();
  const subjectTitle = clean.replace(/\s*\([^)]+\)\s*$/, '').trim() || clean;
  return { code, subjectTitle };
}

function toRoleNode(item: MySGJawatankuasaItem, index: number): CartaOrgRoleNode {
  const ahliNames = (item.ahliList || [])
    .map((a) => cleanStaffName(a.teacherName))
    .filter(Boolean);
  const unitName = String(item.kokoUnitName || '').trim();
  const baseShort = extractShortRoleTitle(item.jawatanRasmi);
  const displayTitle = unitName && !baseShort.toUpperCase().includes(unitName.toUpperCase())
    ? `${item.jawatanRasmi} — ${unitName}`
    : item.jawatanRasmi;
  const displayShort = unitName && !baseShort.toUpperCase().includes(unitName.toUpperCase())
    ? `${baseShort} (${unitName})`
    : baseShort;
  return {
    id: item.id || `${item.pillar}_${index}_${item.jawatanRasmi}`,
    kodMySG: item.kodMySG,
    title: displayTitle,
    shortTitle: displayShort,
    holderName: cleanStaffName(item.assignedTeacherName),
    ahliNames,
  };
}

export function buildCartaOrganisasiData(params: {
  personnel: PersonnelProfile[];
  usersList?: any[];
  mysgItems: MySGJawatankuasaItem[];
  classes?: ClassConfig[];
  timetableClassTeachers?: Record<number, string>;
  kokoCommittees?: Record<string, KokoCommitteeRecord>;
  kokoGroups?: KokoGroupLike[];
  schoolName: string;
  schoolCode: string;
  academicYear: string;
}): CartaOrganisasiDataModel {
  const {
    personnel,
    usersList = [],
    mysgItems,
    classes = [],
    timetableClassTeachers = {},
    kokoCommittees = {},
    kokoGroups = [],
    schoolName,
    schoolCode,
    academicYear,
  } = params;

  const staffPool = getMergedStaffPool(personnel, usersList, schoolCode);

  const gb = resolveLeader(staffPool, 'GB', 'GURU BESAR', 'Guru Besar', schoolCode);
  const pkp = resolveLeader(
    staffPool,
    'PKP',
    'PK PENTADBIRAN (PKP)',
    'PK Pentadbiran',
    schoolCode
  );
  const pkhem = resolveLeader(
    staffPool,
    'PKHEM',
    'PK HAL EHWAL MURID (PK HEM)',
    'PK HEM',
    schoolCode
  );
  const pkkk = resolveLeader(
    staffPool,
    'PKKK',
    'PK KOKURIKULUM (PK KK)',
    'PK Kokurikulum',
    schoolCode
  );

  const akpStaff = resolveAkpStaff(staffPool, mysgItems);
  const guruKelas = resolveClassTeachers(
    mysgItems,
    classes,
    timetableClassTeachers,
    staffPool
  );

  // Strictly keep ONLY filled MySG items (Sparse Rendering)
  const filledItems = (mysgItems || []).filter(
    (item) =>
      isValidStaffName(item.assignedTeacherName) ||
      (Array.isArray(item.kokoPenasihatBersama) &&
        item.kokoPenasihatBersama.some((co) => isValidStaffName(co.teacherName)))
  );

  // Buckets
  const suPengurusan: CartaOrgRoleNode[] = [];
  const suSkpm: CartaOrgRoleNode[] = [];
  const guruData: CartaOrgRoleNode[] = [];
  const pegawaiAset: CartaOrgRoleNode[] = [];
  const suKewangan: CartaOrgRoleNode[] = [];
  const penyelarasIct: CartaOrgRoleNode[] = [];
  const penyelarasLdp: CartaOrgRoleNode[] = [];
  const otherAdmin: CartaOrgRoleNode[] = [];

  const suKurikulum: CartaOrgRoleNode[] = [];
  const pentaksiran: CartaOrgRoleNode[] = [];
  const jadualDanPdpc: CartaOrgRoleNode[] = [];
  const pssNilam: CartaOrgRoleNode[] = [];
  const pemulihanIntervensi: CartaOrgRoleNode[] = [];
  const ketuaPanitia: CartaPanitiaItem[] = [];

  const suHem: CartaOrgRoleNode[] = [];
  const disiplinPengawas: CartaOrgRoleNode[] = [];
  const bimbinganKaunseling: CartaOrgRoleNode[] = [];
  const pengurusan3K: CartaOrgRoleNode[] = [];
  const bantuanKebajikan: CartaOrgRoleNode[] = [];

  const suKokurikulum: CartaOrgRoleNode[] = [];
  const suSukan: CartaOrgRoleNode[] = [];
  const badanBeruniform: CartaOrgRoleNode[] = [];
  const kelabPersatuan: CartaOrgRoleNode[] = [];
  const sukanPermainan: CartaOrgRoleNode[] = [];
  const koakademik: CartaOrgRoleNode[] = [];
  const rimupPerpaduan: CartaOrgRoleNode[] = [];

  // Precompute per-unit Kokurikulum Guru Penasihat Bersama & category-level synced keys
  const normUpper = (val?: string | null): string =>
    String(val || '').replace(/\s+/g, ' ').trim().toUpperCase();

  const syncedAhliKeysByInduk = new Map<string, Set<string>>();
  (mysgItems || []).forEach((it) => {
    if (it.pillar !== 'KOKURIKULUM') return;
    const indukKey = normUpper(it.jawatankuasaInduk);
    if (!indukKey) return;
    const set = syncedAhliKeysByInduk.get(indukKey) || new Set<string>();
    (it.kokoSyncedAhliKeys || []).forEach((k) => {
      const cleaned = cleanStaffName(k);
      if (cleaned) set.add(cleaned);
    });
    syncedAhliKeysByInduk.set(indukKey, set);
  });

  type ResolvedKokoUnitInfo = {
    groupId: string;
    unitName: string;
    category: KokoUnitCategory;
    ketuaName: string;
    coAdvisors: string[];
    matchedInMysg: boolean;
  };

  const mergedGroupsMap = new Map<string, KokoGroupLike>();
  filterKokoGroupsForYear(kokoGroups || [], academicYear).forEach((g) => {
    const key = `${g.category}:${normUpper(g.id || g.name)}`;
    if (!mergedGroupsMap.has(key)) {
      mergedGroupsMap.set(key, g);
    }
  });
  Object.values(kokoCommittees || {}).forEach((rec) => {
    if (!rec || !rec.category || !(rec.groupName || rec.groupId)) return;
    const recAy = String(rec.academicYear || '').trim();
    if (recAy && recAy !== academicYear && !(academicYear === '2026' && recAy.startsWith('2026'))) {
      return;
    }
    const unitLabel = String(rec.groupName || rec.groupId || '').trim();
    const cat = rec.category as KokoUnitCategory;
    const alreadyExists = Array.from(mergedGroupsMap.values()).some(
      (g) =>
        g.category === cat &&
        (normUpper(g.id) === normUpper(rec.groupId) || normUpper(g.name) === normUpper(unitLabel))
    );
    if (!alreadyExists && unitLabel) {
      mergedGroupsMap.set(`${cat}:${normUpper(rec.groupId || unitLabel)}`, {
        id: rec.groupId || unitLabel,
        name: unitLabel,
        category: cat,
      });
    }
  });

  const hasKokoCommitteesInput = Object.keys(kokoCommittees || {}).length > 0;
  const resolvedUnitsByCat: Record<KokoUnitCategory, ResolvedKokoUnitInfo[]> = {
    uniform: [],
    club: [],
    sport: [],
  };
  const allCoAdvisorsByCat: Record<KokoUnitCategory, Set<string>> = {
    uniform: new Set<string>(),
    club: new Set<string>(),
    sport: new Set<string>(),
  };

  Array.from(mergedGroupsMap.values()).forEach((g) => {
    const rawGroupId = g.id || g.name;
    const rec = resolveKokoCommitteeRecord(
      kokoCommittees,
      schoolCode,
      rawGroupId,
      g.name,
      academicYear
    );
    const ketuaName = cleanStaffName(rec?.ketuaGuruPenasihat);
    const coAdvisors = Array.from(
      new Set(
        (Array.isArray(rec?.guruPenasihat) ? rec!.guruPenasihat : [])
          .map((n) => cleanStaffName(n))
          .filter((n) => Boolean(n) && n !== ketuaName)
      )
    );
    coAdvisors.forEach((n) => allCoAdvisorsByCat[g.category].add(n));
    resolvedUnitsByCat[g.category].push({
      groupId: rawGroupId,
      unitName: g.name,
      category: g.category,
      ketuaName,
      coAdvisors,
      matchedInMysg: false,
    });
  });

  const enrichKokoUnitNode = (
    item: MySGJawatankuasaItem,
    node: CartaOrgRoleNode,
    category: KokoUnitCategory
  ): CartaOrgRoleNode => {
    const unitPool = resolvedUnitsByCat[category];
    const itemGroupIdU = normUpper(item.kokoGroupId);
    const itemUnitU = normUpper(extractKokoUnitNameFromItem(item));
    const shortTitleU = normUpper(node.shortTitle);

    let matchedUnit = unitPool.find(
      (u) =>
        (itemGroupIdU && normUpper(u.groupId) === itemGroupIdU) ||
        (itemUnitU && normUpper(u.unitName) === itemUnitU)
    );
    if (!matchedUnit) {
      matchedUnit = unitPool.find((u) => {
        const uNameU = normUpper(u.unitName);
        return uNameU.length > 0 && shortTitleU.includes(`(${uNameU})`);
      });
    }

    const mysgCoAdvisors = Array.isArray(item.kokoPenasihatBersama)
      ? Array.from(
          new Set(
            item.kokoPenasihatBersama
              .map((co) => cleanStaffName(co.teacherName))
              .filter((n) => Boolean(n) && n !== node.holderName)
          )
        )
      : null;

    let unitCoAdvisors: string[] = [];
    if (matchedUnit) {
      matchedUnit.matchedInMysg = true;
      unitCoAdvisors =
        mysgCoAdvisors !== null
          ? mysgCoAdvisors
          : matchedUnit.coAdvisors.filter((n) => n !== node.holderName);
    } else if (mysgCoAdvisors !== null) {
      unitCoAdvisors = mysgCoAdvisors;
    } else if (itemGroupIdU || itemUnitU) {
      const directRec = resolveKokoCommitteeRecord(
        kokoCommittees,
        schoolCode,
        item.kokoGroupId || extractKokoUnitNameFromItem(item),
        extractKokoUnitNameFromItem(item),
        academicYear
      );
      if (directRec && Array.isArray(directRec.guruPenasihat)) {
        unitCoAdvisors = Array.from(
          new Set(
            directRec.guruPenasihat
              .map((n) => cleanStaffName(n))
              .filter((n) => Boolean(n) && n !== node.holderName)
          )
        );
      }
    }

    const indukSynced = syncedAhliKeysByInduk.get(normUpper(item.jawatankuasaInduk)) || new Set<string>();
    const catCoAdvisors = allCoAdvisorsByCat[category];
    const shouldStripSynced =
      hasKokoCommitteesInput ||
      catCoAdvisors.size > 0 ||
      unitCoAdvisors.length > 0 ||
      indukSynced.size > 0;

    const filteredAhli = shouldStripSynced
      ? node.ahliNames.filter(
          (name) =>
            name !== node.holderName &&
            !unitCoAdvisors.includes(name) &&
            !catCoAdvisors.has(name) &&
            !indukSynced.has(name)
        )
      : node.ahliNames;

    return {
      ...node,
      ahliNames: filteredAhli,
      ...(unitCoAdvisors.length > 0 ? { coAdvisors: unitCoAdvisors } : {}),
    };
  };

  filledItems.forEach((item, idx) => {
    const idU = String(item.id || '').toUpperCase();
    const kodU = String(item.kodMySG || '').toUpperCase();
    const titleU = String(item.jawatanRasmi || '').toUpperCase();
    const indukU = String(item.jawatankuasaInduk || '').toUpperCase();
    const node = toRoleNode(item, idx);

    if (item.pillar === 'PENTADBIRAN') {
      // Skip PPM in Pentadbiran JR list if already shown in AKP bar & AKP boxes to prevent duplicate boxes
      if (
        idU.includes('PEMBANTU PRASEKOLAH') ||
        kodU.includes('JR20') ||
        titleU.includes('PEMBANTU PRASEKOLAH (PPM)')
      ) {
        return;
      }
      if (
        titleU.includes('SETIAUSAHA PENGURUSAN') ||
        (kodU.includes('JR01') && titleU.includes('PENGURUSAN'))
      ) {
        suPengurusan.push(node);
      } else if (kodU.includes('JR02') || titleU.includes('SKPM')) {
        suSkpm.push(node);
      } else if (kodU.includes('JR03') || titleU.includes('GURU DATA') || titleU.includes('EMIS')) {
        guruData.push(node);
      } else if (kodU.includes('JR04') || titleU.includes('ASET') || titleU.includes('STOR') || indukU.includes('JKPAK')) {
        pegawaiAset.push(node);
      } else if (kodU.includes('JR06') || titleU.includes('KEWANGAN') || titleU.includes('JPKA')) {
        suKewangan.push(node);
      } else if (kodU.includes('JR08') || titleU.includes('ICT') || titleU.includes('DELIMA')) {
        penyelarasIct.push(node);
      } else if (kodU.includes('JR05') || titleU.includes('LDP') || titleU.includes('SPLKPM')) {
        penyelarasLdp.push(node);
      } else {
        otherAdmin.push(node);
        // Cross-link Perpustakaan (JR19) to Kurikulum PSS & NILAM view & RIMUP (JR15) to Koko RIMUP view
        if (kodU.includes('JR19') || titleU.includes('PERPUSTAKAAN')) {
          pssNilam.push({ ...node, id: `cross_pss_${node.id}` });
        }
        if (kodU.includes('JR15') || titleU.includes('RIMUP')) {
          rimupPerpaduan.push({ ...node, id: `cross_rimup_${node.id}` });
        }
      }
      return;
    }

    if (item.pillar === 'KURIKULUM') {
      if (kodU.includes('PM01') || titleU.startsWith('KETUA PANITIA')) {
        const pInfo = extractPanitiaInfo(item.jawatanRasmi);
        ketuaPanitia.push({
          id: node.id,
          subjectCode: pInfo.code,
          subjectTitle: pInfo.subjectTitle,
          holderName: node.holderName,
          ahliNames: node.ahliNames,
        });
      } else if (titleU.includes('SETIAUSAHA KURIKULUM')) {
        suKurikulum.push(node);
      } else if (
        kodU.includes('JK02') ||
        titleU.includes('PEPERIKSAAN') ||
        titleU.includes('UASA') ||
        titleU.includes('PBD') ||
        titleU.includes('PKL')
      ) {
        pentaksiran.push(node);
      } else if (
        kodU.includes('JK04') ||
        titleU.includes('NILAM') ||
        titleU.includes('PUSAT SUMBER') ||
        titleU.includes('PERPUSTAKAAN') ||
        titleU.includes('GPM')
      ) {
        pssNilam.push(node);
      } else if (
        kodU.includes('JK03') ||
        titleU.includes('PEMULIHAN') ||
        titleU.includes('PITS') ||
        titleU.includes('PLAN') ||
        titleU.includes('TRANSISI') ||
        titleU.includes('INTERVENSI')
      ) {
        pemulihanIntervensi.push(node);
      } else {
        jadualDanPdpc.push(node);
      }
      return;
    }

    if (item.pillar === 'HEM') {
      // Skip Guru Kelas rows here since Guru Kelas 1..6 are consolidated cleanly via resolveClassTeachers
      if (kodU.includes('GK01') || /GURU\s+KELAS\s+TAHUN\s*[1-6]/i.test(titleU)) {
        return;
      }
      if (titleU.includes('SETIAUSAHA HAL EHWAL MURID') || titleU === 'SETIAUSAHA HEM') {
        suHem.push(node);
      } else if (
        kodU.includes('JK07') ||
        titleU.includes('DISIPLIN') ||
        titleU.includes('SSDM') ||
        titleU.includes('PENGAWAS') ||
        titleU.includes('PPDA') ||
        titleU.includes('KPJ') ||
        titleU.includes('JENAYAH')
      ) {
        disiplinPengawas.push(node);
      } else if (
        kodU.includes('JK11') ||
        titleU.includes('BIMBINGAN') ||
        titleU.includes('KAUNSELING') ||
        titleU.includes('GURU PENYAYANG') ||
        titleU.includes('MENTOR') ||
        titleU.includes('MINDA SIHAT')
      ) {
        bimbinganKaunseling.push(node);
      } else if (
        kodU.includes('JK09') ||
        kodU.includes('JK10') ||
        titleU.includes('RMT') ||
        titleU.includes('SUSU') ||
        titleU.includes('KWAMP') ||
        titleU.includes('BAP') ||
        titleU.includes('KEBAJIKAN') ||
        titleU.includes('SPBT') ||
        titleU.includes('BUKU TEKS')
      ) {
        bantuanKebajikan.push(node);
      } else {
        pengurusan3K.push(node);
      }
      return;
    }

    if (item.pillar === 'KOKURIKULUM') {
      if (titleU.includes('SETIAUSAHA KOKURIKULUM') || titleU.includes('PAJSK')) {
        suKokurikulum.push(node);
      } else if (titleU.includes('SETIAUSAHA SUKAN')) {
        suSukan.push(node);
      } else if (
        kodU.includes('PM02') ||
        titleU.includes('BADAN BERUNIFORM') ||
        indukU.includes('BADAN BERUNIFORM')
      ) {
        badanBeruniform.push(enrichKokoUnitNode(item, node, 'uniform'));
      } else if (
        kodU.includes('PM03') ||
        titleU.includes('KELAB') ||
        indukU.includes('KELAB')
      ) {
        kelabPersatuan.push(enrichKokoUnitNode(item, node, 'club'));
      } else if (
        kodU.includes('PM04') ||
        kodU.includes('JK13') ||
        titleU.includes('SUKAN & PERMAINAN') ||
        titleU.includes('SUKAN DAN PERMAINAN') ||
        titleU.includes('1M1S') ||
        titleU.includes('RUMAH SUKAN') ||
        titleU.includes('PEMBANGUNAN BAKAT') ||
        titleU.includes('KEJOHANAN SUKAN')
      ) {
        sukanPermainan.push(enrichKokoUnitNode(item, node, 'sport'));
      } else if (kodU.includes('KOAKADEMIK') || titleU.includes('KOAKADEMIK')) {
        koakademik.push(node);
      } else {
        rimupPerpaduan.push(node);
      }
    }
  });

  // Include active Kokurikulum unit committees for this academicYear even if not yet synced to MySG
  let extraKokoNodesCount = 0;
  const appendUnmatchedKokoUnits = (
    category: KokoUnitCategory,
    targetList: CartaOrgRoleNode[],
    kodMySG: string,
    titlePrefix: string
  ) => {
    resolvedUnitsByCat[category].forEach((u, idx) => {
      if (u.matchedInMysg) return;
      if (!u.ketuaName && u.coAdvisors.length === 0) return;
      targetList.push({
        id: `koko_unit_${category}_${u.groupId || idx}`,
        kodMySG,
        title: `${titlePrefix} — ${u.unitName}`,
        shortTitle: `${titlePrefix} (${u.unitName})`,
        holderName: u.ketuaName,
        ahliNames: [],
        ...(u.coAdvisors.length > 0 ? { coAdvisors: u.coAdvisors } : {}),
      });
      extraKokoNodesCount += 1;
    });
  };

  appendUnmatchedKokoUnits(
    'uniform',
    badanBeruniform,
    'PM02 [UNIT BERUNIFORM]',
    'Penyelaras Unit Badan Beruniform'
  );
  appendUnmatchedKokoUnits(
    'club',
    kelabPersatuan,
    'PM03 [KELAB & PERSATUAN]',
    'Penyelaras Unit Kelab dan Persatuan'
  );
  appendUnmatchedKokoUnits(
    'sport',
    sukanPermainan,
    'PM04 [SUKAN & PERMAINAN]',
    'Penyelaras Unit Sukan dan Permainan (1M1S)'
  );

  // Deduplicate cross-linked nodes if Kokurikulum already has RIMUP or Kurikulum already has GPM
  const dedupeByHolderAndTitle = (nodes: CartaOrgRoleNode[]): CartaOrgRoleNode[] => {
    const seen = new Set<string>();
    return nodes.filter((n) => {
      const k = `${n.shortTitle.toUpperCase()}|${n.holderName}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  const allAdminFilled = [
    ...suPengurusan,
    ...suSkpm,
    ...guruData,
    ...pegawaiAset,
    ...suKewangan,
    ...penyelarasIct,
    ...penyelarasLdp,
    ...otherAdmin,
  ];

  const allNonPanitiaKurikulum = [
    ...suKurikulum,
    ...pentaksiran,
    ...jadualDanPdpc,
    ...pssNilam.filter((n) => !n.id.startsWith('cross_')),
    ...pemulihanIntervensi,
  ];

  const allNonClassHem = [
    ...suHem,
    ...disiplinPengawas,
    ...bimbinganKaunseling,
    ...pengurusan3K,
    ...bantuanKebajikan,
  ];

  const dedupedPssNilam = dedupeByHolderAndTitle(pssNilam);
  const dedupedRimup = dedupeByHolderAndTitle(rimupPerpaduan);

  return {
    schoolName: schoolName || 'SJK (C) CHUNG HUA BALINGIAN',
    schoolCode: schoolCode || 'YCC3404',
    academicYear: academicYear || '2026',
    externalBodyLabel: 'LEMBAGA PENGELOLA SEKOLAH (LPS) & PIBKS',
    leadership: { gb, pkp, pkhem, pkkk },
    akpStaff,
    pentadbiran: {
      suPengurusan,
      suSkpm,
      guruData,
      pegawaiAset,
      suKewangan,
      penyelarasIct,
      penyelarasLdp,
      otherAdmin,
      allFilled: allAdminFilled,
    },
    kurikulum: {
      suKurikulum,
      pentaksiran,
      jadualDanPdpc,
      pssNilam: dedupedPssNilam,
      pemulihanIntervensi,
      ketuaPanitia,
      allNonPanitia: allNonPanitiaKurikulum,
    },
    hem: {
      suHem,
      disiplinPengawas,
      bimbinganKaunseling,
      pengurusan3K,
      bantuanKebajikan,
      guruKelas,
      allNonClassRoles: allNonClassHem,
    },
    kokurikulum: {
      suKokurikulum,
      suSukan,
      badanBeruniform,
      kelabPersatuan,
      sukanPermainan,
      koakademik,
      rimupPerpaduan: dedupedRimup,
    },
    stats: {
      totalAssignedRoles: filledItems.length + extraKokoNodesCount,
      totalPanitiaAssigned: ketuaPanitia.length,
      totalClassTeachersAssigned: guruKelas.length,
      totalAkpAssigned: akpStaff.length,
    },
  };
}

/**
 * Exports a rendered org chart DOM element as a high-DPI PNG download.
 * Uses html-to-image with safe CORS fallback if any external image fails canvas taint checks.
 */
export async function exportChartToPng(
  element: HTMLElement | null,
  filename: string
): Promise<{ ok: boolean; message: string }> {
  if (!element) {
    return { ok: false, message: 'Paparan carta tidak ditemui untuk dimuat turun.' };
  }
  const safeName =
    filename
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 90) || 'Carta_Organisasi_Sekolah';

  try {
    const dataUrl = await toPng(element, {
      pixelRatio: 2.5,
      backgroundColor: '#ffffff',
      cacheBust: true,
    });
    const link = document.createElement('a');
    link.download = `${safeName}.png`;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return { ok: true, message: `Imej PNG "${safeName}.png" berjaya dimuat turun.` };
  } catch {
    // Retry filtering out external tainted images if CORS blocked an external logo URL
    try {
      const dataUrl = await toPng(element, {
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        filter: (node) => {
          if (node instanceof HTMLImageElement) {
            const src = node.getAttribute('src') || '';
            if (src.startsWith('http') && !src.startsWith(window.location.origin)) {
              return false;
            }
          }
          return true;
        },
      });
      const link = document.createElement('a');
      link.download = `${safeName}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return {
        ok: true,
        message: `Imej PNG "${safeName}.png" berjaya dimuat turun (tanpa imej luaran CORS).`,
      };
    } catch (err2: any) {
      return {
        ok: false,
        message: `Gagal menjana fail PNG: ${err2?.message || 'Ralat pemaparan kanvas'}`,
      };
    }
  }
}

function cleanupCartaPrintPortal(): void {
  if (typeof document === 'undefined') return;
  document.getElementById('isepadu-print-portal')?.remove();
  document.getElementById('isepadu-print-style')?.remove();
}

/**
 * Prints or exports any Carta Organisasi view onto 1 SINGLE A4 LANDSCAPE PAGE
 * with automatic width & height proportional scaling so dense trees never spill to page 2.
 */
export function printCartaLandscapeSinglePage(
  elementId: string,
  title: string,
  onNotice?: (message: string) => void
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    onNotice?.('Persekitaran pelayar tidak tersedia.');
    return;
  }
  const target = document.getElementById(elementId);
  if (!target) {
    onNotice?.(`Elemen carta (#${elementId}) tidak ditemui.`);
    return;
  }

  cleanupCartaPrintPortal();

  const styleEl = document.createElement('style');
  styleEl.id = 'isepadu-print-style';
  styleEl.innerHTML = `
    @page {
      size: A4 landscape;
      margin: 6mm;
    }
    @media screen {
      #isepadu-print-portal {
        position: fixed;
        left: -99999px;
        top: 0;
        width: 285mm;
        background: #ffffff;
        color: #000000;
        z-index: -1;
        pointer-events: none;
      }
    }
    @media print {
      html, body {
        width: 297mm !important;
        height: 210mm !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        overflow: hidden !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body > *:not(#isepadu-print-portal) {
        display: none !important;
      }
      #isepadu-print-portal {
        display: flex !important;
        align-items: flex-start !important;
        justify-content: center !important;
        width: 285mm !important;
        height: 196mm !important;
        max-height: 196mm !important;
        overflow: hidden !important;
        margin: 0 auto !important;
        background: #ffffff !important;
        page-break-after: avoid !important;
        page-break-inside: avoid !important;
        break-after: avoid !important;
        break-inside: avoid !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      #isepadu-print-portal .print\\:hidden {
        display: none !important;
      }
    }
  `;
  document.head.appendChild(styleEl);

  const portalEl = document.createElement('div');
  portalEl.id = 'isepadu-print-portal';
  const clone = target.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.style.boxShadow = 'none';
  clone.style.borderRadius = '0';
  clone.style.margin = '0 auto';
  clone.style.backgroundColor = '#ffffff';
  portalEl.appendChild(clone);
  document.body.appendChild(portalEl);

  // Measure target printable A4 Landscape viewport (~1070px x 735px at 96dpi)
  const targetWidthPx = 1070;
  const targetHeightPx = 735;
  const actualW = clone.scrollWidth || targetWidthPx;
  const actualH = clone.scrollHeight || targetHeightPx;
  const scaleW = actualW > targetWidthPx ? targetWidthPx / actualW : 1;
  const scaleH = actualH > targetHeightPx ? targetHeightPx / actualH : 1;
  const scale = Math.min(1, scaleW, scaleH);

  if (scale < 0.995) {
    (clone.style as any).zoom = scale.toFixed(4);
    clone.style.transformOrigin = 'top center';
  }

  let printDialogConfirmed = false;
  let cleaned = false;
  const mql = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;

  const markConfirmed = () => {
    printDialogConfirmed = true;
  };
  const finalizeCleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('beforeprint', markConfirmed);
    window.removeEventListener('afterprint', finalizeCleanup);
    cleanupCartaPrintPortal();
  };

  window.addEventListener('beforeprint', markConfirmed);
  window.addEventListener('afterprint', finalizeCleanup);
  if (mql?.matches) printDialogConfirmed = true;

  const prevTitle = document.title;
  if (title) document.title = title;

  const startMs = Date.now();
  try {
    window.focus();
    window.print();
  } catch {
    // handled by fallback below
  }
  const elapsedMs = Date.now() - startMs;
  if (elapsedMs > 250) printDialogConfirmed = true;

  setTimeout(() => {
    if (title) document.title = prevTitle;
  }, 1200);

  const isSandboxed = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  setTimeout(() => {
    if (mql?.matches) printDialogConfirmed = true;
    if (isSandboxed && !printDialogConfirmed) {
      finalizeCleanup();
      downloadStandaloneCartaLandscapeHtml(target, title, onNotice);
    }
  }, 600);

  setTimeout(finalizeCleanup, 20000);
  onNotice?.('Dialog cetakan A4 Landskap (1 muka surat) dibuka.');
}

function downloadStandaloneCartaLandscapeHtml(
  target: HTMLElement,
  title: string,
  onNotice?: (message: string) => void
): void {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  let headStyles = '';
  document.querySelectorAll('style:not(#isepadu-print-style), link[rel="stylesheet"]').forEach((node) => {
    if (node.tagName.toLowerCase() === 'link') {
      const href = (node as HTMLLinkElement).href;
      if (href) headStyles += `<link rel="stylesheet" href="${href}" />\n`;
    } else {
      headStyles += `<style>${node.innerHTML}</style>\n`;
    }
  });

  const safeName =
    title
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'Carta_Organisasi';

  const htmlDoc = `<!DOCTYPE html>
<html lang="ms">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <base href="${origin}/" />
  ${headStyles}
  <style>
    @page { size: A4 landscape; margin: 6mm; }
    html, body {
      margin: 0; padding: 0; background: #ffffff !important; color: #000000 !important;
      -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
    }
    #carta-wrap {
      width: 285mm; margin: 0 auto; transform-origin: top center;
    }
    @media print {
      .print\\:hidden { display: none !important; }
      html, body { width: 297mm; height: 210mm; overflow: hidden; }
    }
  </style>
</head>
<body>
  <div id="carta-wrap">${target.outerHTML}</div>
  <script>
    window.addEventListener('load', function() {
      setTimeout(function() {
        var el = document.getElementById('carta-wrap');
        if (el) {
          var sw = el.scrollWidth, sh = el.scrollHeight;
          var s = Math.min(1, 1070 / (sw || 1070), 735 / (sh || 735));
          if (s < 0.995) el.style.zoom = s.toFixed(4);
        }
        setTimeout(function() { try { window.focus(); window.print(); } catch(e) {} }, 150);
      }, 250);
    });
  </script>
</body>
</html>`;

  const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}_A4_Landskap.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  onNotice?.(
    `Fail cetakan "${safeName}_A4_Landskap.html" dimuat turun. Buka fail tersebut untuk Cetak / Simpan PDF (1 Muka Surat A4 Landskap).`
  );
}
