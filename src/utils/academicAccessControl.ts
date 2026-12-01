import { useState, useEffect } from 'react';
import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { OFFICIAL_TEACHERS, generateTeacherShortCode, OfficialTeacherEntry } from '../constants/officialRoster';
import { DEFAULT_SCHOOL_CODE, SUBJECTS_BY_YEAR } from '../constants';
import {
  buildDefaultCurriculumMatrix,
  getDefaultClassTeachers,
} from '../constants/defaultCurriculumMatrix';
import { MYSG_DEFAULT_CATALOG } from './mysgJawatankuasaCatalog';

export interface TeachingAssignmentItem {
  yearLevel: number;
  className: string;
  subjectCode: string;
  subjectName: string;
}

export interface ClassTeacherAssignmentItem {
  yearLevel: number;
  className: string;
}

export interface AcademicAccessProfile {
  isAcademicAdmin: boolean;
  canViewAllTimetables: boolean;
  teacherId: string;
  teacherShortCode: string;
  teacherName: string;
  teacherEmail: string;
  positionLabel: string;
  teachingAssignments: TeachingAssignmentItem[];
  classTeacherOf: ClassTeacherAssignmentItem[];
  ketuaPanitiaSubjects: string[]; // Normalized subject codes e.g. ['BM', 'BC', 'MT']
  ketuaPanitiaSubjectNames: string[]; // Full PBD/UASA names e.g. ['Bahasa Melayu', 'Bahasa Cina']
  roleBadges: string[];
}

const SUBJECT_CODE_TO_FULL_NAME: Record<string, string> = {
  BM: 'Bahasa Melayu',
  BI: 'Bahasa Inggeris',
  BC: 'Bahasa Cina',
  MT: 'Matematik',
  SN: 'Sains',
  AM: 'Alam Manusia (AM)',
  SEJ: 'Sejarah',
  RBT: 'Reka Bentuk & Teknologi',
  PJ: 'Pendidikan Jasmani & Kesihatan',
  PK: 'Pendidikan Jasmani & Kesihatan',
  PJPK: 'Pendidikan Jasmani & Kesihatan',
  PSV: 'Pendidikan Seni Visual',
  MZ: 'Pendidikan Muzik',
  PM: 'Pendidikan Moral',
  PAI: 'Pendidikan Moral',
  'PM/PAI': 'Pendidikan Moral',
};

export interface PanitiaSubjectDefinition {
  panitiaKey: string;
  panitiaTitle: string;
  displayLabel: string;
  shortCode: string;
  sortOrder: number;
  matchesSubject: (rawCodeOrName: string) => boolean;
}

export const OFFICIAL_PANITIA_CATALOG: PanitiaSubjectDefinition[] = [
  {
    panitiaKey: 'PANITIA_BM',
    panitiaTitle: 'Panitia Bahasa Melayu',
    displayLabel: 'Bahasa Melayu (BM)',
    shortCode: 'BM',
    sortOrder: 1,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return u === 'BM' || u.includes('BAHASA MELAYU');
    },
  },
  {
    panitiaKey: 'PANITIA_BI',
    panitiaTitle: 'Panitia Bahasa Inggeris',
    displayLabel: 'Bahasa Inggeris (BI)',
    shortCode: 'BI',
    sortOrder: 2,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return u === 'BI' || u.includes('BAHASA INGGERIS');
    },
  },
  {
    panitiaKey: 'PANITIA_BC',
    panitiaTitle: 'Panitia Bahasa Cina',
    displayLabel: 'Bahasa Cina (BC)',
    shortCode: 'BC',
    sortOrder: 3,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return u === 'BC' || u === 'KLIBC' || u.includes('BAHASA CINA');
    },
  },
  {
    panitiaKey: 'PANITIA_MT',
    panitiaTitle: 'Panitia Matematik',
    displayLabel: 'Matematik (MT)',
    shortCode: 'MT',
    sortOrder: 4,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return u === 'MT' || u === 'KLIMT' || u.includes('MATEMATIK');
    },
  },
  {
    panitiaKey: 'PANITIA_SAINS',
    panitiaTitle: 'Panitia Sains',
    displayLabel: 'Sains (SN / AM)',
    shortCode: 'SN',
    sortOrder: 5,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return (
        u === 'SN' ||
        u === 'AM' ||
        u === 'SAINS' ||
        u.includes('SAINS') ||
        u.includes('ALAM MANUSIA') ||
        u.includes('ALAM DAN MANUSIA') ||
        /\bAM\b/.test(u)
      );
    },
  },
  {
    panitiaKey: 'PANITIA_SEJ',
    panitiaTitle: 'Panitia Sejarah',
    displayLabel: 'Sejarah (SEJ)',
    shortCode: 'SEJ',
    sortOrder: 6,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return u === 'SEJ' || u.includes('SEJARAH');
    },
  },
  {
    panitiaKey: 'PANITIA_RBT',
    panitiaTitle: 'Panitia Reka Bentuk & Teknologi',
    displayLabel: 'Reka Bentuk & Teknologi (RBT)',
    shortCode: 'RBT',
    sortOrder: 7,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return u === 'RBT' || u.includes('REKA BENTUK');
    },
  },
  {
    panitiaKey: 'PANITIA_PJPK',
    panitiaTitle: 'Panitia Pendidikan Jasmani & Kesihatan',
    displayLabel: 'Pendidikan Jasmani & Kesihatan (PJPK)',
    shortCode: 'PJPK',
    sortOrder: 8,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return (
        u === 'PJ' ||
        u === 'PK' ||
        u === 'PJPK' ||
        u.includes('JASMANI') ||
        u.includes('KESIHATAN')
      );
    },
  },
  {
    panitiaKey: 'PANITIA_PSV',
    panitiaTitle: 'Panitia Pendidikan Seni Visual / Kesenian',
    displayLabel: 'Pendidikan Seni Visual / Kesenian (PSV)',
    shortCode: 'PSV',
    sortOrder: 9,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return u === 'PSV' || u.includes('SENI VISUAL') || u.includes('KESENIAN');
    },
  },
  {
    panitiaKey: 'PANITIA_MZ',
    panitiaTitle: 'Panitia Pendidikan Muzik',
    displayLabel: 'Pendidikan Muzik (MZ)',
    shortCode: 'MZ',
    sortOrder: 10,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return u === 'MZ' || u.includes('MUZIK');
    },
  },
  {
    panitiaKey: 'PANITIA_PM',
    panitiaTitle: 'Panitia Pendidikan Moral / Islam',
    displayLabel: 'Pendidikan Moral / Islam (PM / PAI)',
    shortCode: 'PM',
    sortOrder: 11,
    matchesSubject: (s) => {
      const u = String(s || '').trim().toUpperCase();
      return (
        u === 'PM' ||
        u === 'PAI' ||
        u === 'PM/PAI' ||
        u.includes('MORAL') ||
        u.includes('ISLAM')
      );
    },
  },
];

/**
 * Unified Panitia Subject Resolver:
 * Maps any subject code or name — including 'AM', 'ALAM MANUSIA', 'ALAM DAN MANUSIA', 'SN', 'SAINS' —
 * into its canonical Panitia group (where AM/SN both map to Panitia Sains -> "Sains (SN / AM)").
 */
export function resolvePanitiaForSubject(rawSubjectCodeOrName: string): {
  panitiaKey: string;
  panitiaTitle: string;
  displayLabel: string;
  shortCode: string;
  sortOrder: number;
} {
  const cleaned = String(rawSubjectCodeOrName || '').trim();
  const matched = OFFICIAL_PANITIA_CATALOG.find((p) => p.matchesSubject(cleaned));
  if (matched) {
    return {
      panitiaKey: matched.panitiaKey,
      panitiaTitle: matched.panitiaTitle,
      displayLabel: matched.displayLabel,
      shortCode: matched.shortCode,
      sortOrder: matched.sortOrder,
    };
  }
  const fallbackCode = normalizePbdNameToSubjectCode(cleaned) || cleaned.toUpperCase() || 'UMUM';
  return {
    panitiaKey: `PANITIA_${fallbackCode}`,
    panitiaTitle: `Panitia ${cleaned || 'Subjek'}`,
    displayLabel: cleaned || 'Subjek Umum',
    shortCode: fallbackCode,
    sortOrder: 99,
  };
}

/**
 * Maps a subject code or name to canonical PBD/UASA subject names for a given yearLevel (1..6).
 */
export function normalizeSubjectCodeToPbdNames(codeOrName: string, yearLevel?: number): string[] {
  const raw = String(codeOrName || '').trim();
  if (!raw) return [];
  const upper = raw.toUpperCase();

  // Ignore non-PBD administrative slots
  if (['PN', 'PER', 'REHAT', 'PKAR', 'MEMBACA', 'TASMIK', 'KLIBC', 'KLIMT'].includes(upper)) {
    if (upper === 'KLIBC') return ['Bahasa Cina'];
    if (upper === 'KLIMT') return ['Matematik'];
    return [];
  }

  const results = new Set<string>();
  const isLowerPrimary = yearLevel ? yearLevel <= 3 : false;

  if (upper === 'BM' || upper.includes('BAHASA MELAYU')) results.add('Bahasa Melayu');
  if (upper === 'BI' || upper.includes('BAHASA INGGERIS')) results.add('Bahasa Inggeris');
  if (upper === 'BC' || upper.includes('BAHASA CINA')) results.add('Bahasa Cina');
  if (upper === 'MT' || upper.includes('MATEMATIK')) results.add('Matematik');
  if (upper === 'SN' || upper.includes('SAINS')) {
    results.add('Sains');
    if (!yearLevel || isLowerPrimary) {
      results.add('Alam Manusia (AM)');
    }
  }
  if (
    upper === 'AM' ||
    upper.includes('ALAM MANUSIA') ||
    upper.includes('ALAM DAN MANUSIA')
  ) {
    results.add('Alam Manusia (AM)');
    results.add('Sains');
  }
  if (upper === 'SEJ' || upper.includes('SEJARAH')) results.add('Sejarah');
  if (upper === 'RBT' || upper.includes('REKA BENTUK')) results.add('Reka Bentuk & Teknologi');
  if (
    upper === 'PJ' ||
    upper === 'PK' ||
    upper === 'PJPK' ||
    upper.includes('JASMANI') ||
    upper.includes('KESIHATAN')
  ) {
    results.add('Pendidikan Jasmani & Kesihatan');
  }
  if (upper === 'PSV' || upper.includes('SENI VISUAL') || upper.includes('KESENIAN')) {
    if (yearLevel) {
      results.add(isLowerPrimary ? 'Pendidikan Kesenian' : 'Pendidikan Seni Visual');
    } else {
      results.add('Pendidikan Kesenian');
      results.add('Pendidikan Seni Visual');
    }
  }
  if (upper === 'MZ' || upper.includes('MUZIK')) {
    if (yearLevel) {
      results.add(isLowerPrimary ? 'Pendidikan Kesenian' : 'Pendidikan Muzik');
    } else {
      results.add('Pendidikan Kesenian');
      results.add('Pendidikan Muzik');
    }
  }
  if (
    upper === 'PM' ||
    upper === 'PAI' ||
    upper === 'PM/PAI' ||
    upper.includes('MORAL') ||
    upper.includes('ISLAM')
  ) {
    results.add('Pendidikan Moral');
  }

  if (results.size === 0 && SUBJECT_CODE_TO_FULL_NAME[upper]) {
    results.add(SUBJECT_CODE_TO_FULL_NAME[upper]);
  }

  // Filter by valid subjects in that yearLevel if specified
  if (yearLevel && SUBJECTS_BY_YEAR[yearLevel]) {
    const allowed = new Set(SUBJECTS_BY_YEAR[yearLevel]);
    return Array.from(results).filter((name) => allowed.has(name));
  }

  return Array.from(results);
}

/**
 * Converts a PBD/UASA subject name or code to its canonical short code ('BM', 'BI', 'BC', 'MT', 'SN', 'AM', 'SEJ', 'RBT', 'PJPK', 'PSV', 'MZ', 'PM').
 */
export function normalizePbdNameToSubjectCode(subjectNameOrCode: string): string {
  const upper = String(subjectNameOrCode || '').trim().toUpperCase();
  if (!upper) return '';
  if (['BM', 'BI', 'BC', 'MT', 'SN', 'AM', 'SEJ', 'RBT', 'PJPK', 'PSV', 'MZ', 'PM', 'PAI'].includes(upper)) {
    return upper === 'PAI' ? 'PM' : upper;
  }
  if (upper === 'PJ' || upper === 'PK') return 'PJPK';
  if (upper === 'PM/PAI') return 'PM';
  if (upper === 'KLIBC') return 'BC';
  if (upper === 'KLIMT') return 'MT';
  if (upper.includes('BAHASA MELAYU')) return 'BM';
  if (upper.includes('BAHASA INGGERIS')) return 'BI';
  if (upper.includes('BAHASA CINA')) return 'BC';
  if (upper.includes('MATEMATIK')) return 'MT';
  if (upper.includes('ALAM MANUSIA') || upper.includes('ALAM DAN MANUSIA')) return 'AM';
  if (upper.includes('SAINS')) return 'SN';
  if (upper.includes('SEJARAH')) return 'SEJ';
  if (upper.includes('REKA BENTUK')) return 'RBT';
  if (upper.includes('JASMANI') || upper.includes('KESIHATAN')) return 'PJPK';
  if (upper.includes('SENI VISUAL') || upper.includes('KESENIAN')) return 'PSV';
  if (upper.includes('MUZIK')) return 'MZ';
  if (upper.includes('MORAL') || upper.includes('ISLAM')) return 'PM';
  return upper;
}

/**
 * Extracts Ketua Panitia subject codes from a Jawatankuasa title or portfolio name.
 */
function extractPanitiaSubjectCodesFromText(text: string): string[] {
  const upper = String(text || '').toUpperCase();
  if (!upper.includes('PANITIA') && !upper.includes('KETUA PANITIA')) return [];
  const codes = new Set<string>();
  if (upper.includes('BAHASA MELAYU') || /\bBM\b/.test(upper)) codes.add('BM');
  if (upper.includes('BAHASA INGGERIS') || /\bBI\b/.test(upper)) codes.add('BI');
  if (upper.includes('BAHASA CINA') || /\bBC\b/.test(upper)) codes.add('BC');
  if (upper.includes('MATEMATIK') || /\bMT\b/.test(upper)) codes.add('MT');
  if (
    upper.includes('SAINS') ||
    upper.includes('ALAM MANUSIA') ||
    upper.includes('ALAM DAN MANUSIA') ||
    /\bSN\b/.test(upper) ||
    /\bAM\b/.test(upper)
  ) {
    codes.add('SN');
    codes.add('AM');
  }
  if (upper.includes('SEJARAH') || /\bSEJ\b/.test(upper)) codes.add('SEJ');
  if (upper.includes('REKA BENTUK') || /\bRBT\b/.test(upper)) codes.add('RBT');
  if (upper.includes('JASMANI') || upper.includes('KESIHATAN') || /\bPJPK\b/.test(upper) || /\bPJ\b/.test(upper)) {
    codes.add('PJPK');
  }
  if (upper.includes('SENI VISUAL') || upper.includes('KESENIAN') || /\bPSV\b/.test(upper)) {
    codes.add('PSV');
  }
  if (upper.includes('MUZIK') || /\bMZ\b/.test(upper)) {
    codes.add('MZ');
  }
  if (upper.includes('MORAL') || upper.includes('ISLAM') || /\bPM\b/.test(upper) || /\bPAI\b/.test(upper)) {
    codes.add('PM');
  }
  return Array.from(codes);
}

/**
 * Resolves the canonical teacher entry from OFFICIAL_TEACHERS / personnel for the currentUser.
 */
export function matchOfficialTeacher(
  currentUser: any,
  personnelDocs: any[] = []
): {
  teacherId: string;
  teacherShortCode: string;
  teacherName: string;
  teacherEmail: string;
  position: string;
  role: string;
  leadershipRole: string;
  jawatan: string;
} {
  const rawEmail = String(currentUser?.email || auth.currentUser?.email || '').trim().toLowerCase();
  const rawName = String(currentUser?.name || auth.currentUser?.displayName || '').trim();
  const upperName = rawName.toUpperCase();
  const rawUid = String(currentUser?.uid || auth.currentUser?.uid || '').trim();
  const rawStaffId = String(currentUser?.staffId || currentUser?.id || '').trim();
  const rawShortCode = String(currentUser?.shortCode || currentUser?.code || '').trim().toUpperCase();

  // 1. Check OFFICIAL_TEACHERS first for canonical short code & position
  let matchedOfficial: OfficialTeacherEntry | undefined = OFFICIAL_TEACHERS.find(
    (t) =>
      (rawEmail && t.email.toLowerCase() === rawEmail) ||
      (rawStaffId && t.id === rawStaffId) ||
      (rawUid && t.id === rawUid) ||
      (rawShortCode && t.code.toUpperCase() === rawShortCode) ||
      (upperName && t.name.toUpperCase() === upperName)
  );

  if (!matchedOfficial && upperName) {
    matchedOfficial = OFFICIAL_TEACHERS.find(
      (t) => upperName.includes(t.name.toUpperCase()) || t.name.toUpperCase().includes(upperName)
    );
  }

  // 2. Check personnel collection docs
  const matchedPersonnel = personnelDocs.find((p) => {
    const pEmail = String(p.email || '').trim().toLowerCase();
    const pName = String(p.name || p.fullName || '').trim().toUpperCase();
    const pCode = String(p.shortCode || p.code || '').trim().toUpperCase();
    return (
      (rawEmail && pEmail === rawEmail) ||
      (rawUid && (p.id === rawUid || p.uid === rawUid)) ||
      (rawStaffId && p.id === rawStaffId) ||
      (rawShortCode && pCode === rawShortCode) ||
      (upperName && pName === upperName) ||
      (matchedOfficial && (p.id === matchedOfficial.id || pName === matchedOfficial.name.toUpperCase()))
    );
  });

  const teacherName =
    matchedOfficial?.name ||
    matchedPersonnel?.name ||
    matchedPersonnel?.fullName ||
    rawName ||
    'Guru Akademik';

  const teacherShortCode =
    matchedOfficial?.code ||
    matchedPersonnel?.shortCode ||
    matchedPersonnel?.code ||
    rawShortCode ||
    generateTeacherShortCode(teacherName);

  const teacherId =
    matchedOfficial?.id ||
    matchedPersonnel?.id ||
    rawStaffId ||
    rawUid ||
    `staff_${teacherShortCode}`;

  const position =
    matchedPersonnel?.position ||
    matchedOfficial?.position ||
    String(currentUser?.position || currentUser?.jawatan || 'GAB');

  const role =
    String(currentUser?.role || matchedPersonnel?.role || matchedOfficial?.role || 'GURU').toUpperCase();

  const leadershipRole = String(
    currentUser?.leadershipRole || matchedPersonnel?.leadershipRole || ''
  )
    .trim()
    .toUpperCase();

  const jawatan = String(
    currentUser?.jawatan || matchedPersonnel?.jawatan || ''
  )
    .trim()
    .toUpperCase();

  return {
    teacherId,
    teacherShortCode: teacherShortCode.toUpperCase(),
    teacherName,
    teacherEmail: rawEmail || matchedOfficial?.email || '',
    position,
    role,
    leadershipRole,
    jawatan,
  };
}

/**
 * Checks whether a given teacher code/name/id token matches the logged-in user's AcademicAccessProfile.
 */
export function doesTeacherMatchProfile(
  tokenOrField: string | undefined | null,
  profile: Pick<AcademicAccessProfile, 'teacherShortCode' | 'teacherName' | 'teacherId' | 'teacherEmail'>
): boolean {
  if (!tokenOrField) return false;
  const raw = String(tokenOrField).trim();
  if (!raw || raw === '-') return false;
  const upper = raw.toUpperCase();
  const myCode = profile.teacherShortCode.toUpperCase();
  const myName = profile.teacherName.toUpperCase();
  const myId = profile.teacherId.toUpperCase();

  if (upper === myCode || upper === myName || upper === myId) return true;

  // Handle slash or comma separated teacher codes e.g. "DT / MFA" or "LRR / MFA"
  const parts = upper
    .split(/[/,&+]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.includes(myCode) || parts.includes(myName) || parts.includes(myId)) {
    return true;
  }

  // Handle "TEO YANG MING (TYM)" or "[TYM] TEO YANG MING"
  if (myName.length >= 4 && upper.includes(myName)) return true;
  const codeRegex = new RegExp(`\\b${myCode}\\b`, 'i');
  if (myCode.length >= 2 && codeRegex.test(upper)) return true;

  return false;
}

/**
 * Unified helper to recognize all School Leadership roles (Guru Besar, GPK1/PK1, PK HEM, PK Kokurikulum, Admin).
 */
export function isSchoolLeadershipRole(params: {
  role?: string | null;
  leadershipRole?: string | null;
  position?: string | null;
  jawatan?: string | null;
  shortCode?: string | null;
  isSystemAdmin?: boolean;
}): {
  isLeadership: boolean;
  canViewAllTimetables: boolean;
  isGB: boolean;
  isPK1: boolean;
  isPKHEM: boolean;
  isPKKK: boolean;
  isSysAdmin: boolean;
} {
  const roleRaw = String(params.role || '').trim().toUpperCase();
  const roleNorm = roleRaw.replace(/[\s_-]+/g, '_');
  const leadershipRaw = String(params.leadershipRole || '').trim().toUpperCase();
  const leadershipNorm = leadershipRaw.replace(/[\s_-]+/g, '_');
  const posRaw = String(params.position || '').trim().toUpperCase();
  const jawatanRaw = String(params.jawatan || '').trim().toUpperCase();
  const combinedNorm = `${roleNorm} ${leadershipNorm} ${posRaw.replace(/[\s_-]+/g, '_')} ${jawatanRaw.replace(/[\s_-]+/g, '_')}`;
  const posCompact = `${posRaw} ${jawatanRaw} ${roleRaw} ${leadershipRaw}`.replace(/[\s_-]+/g, '');
  const codeUpper = String(params.shortCode || '').trim().toUpperCase();

  const isGB =
    roleNorm.includes('GURU_BESAR') ||
    roleNorm.includes('PRINCIPAL') ||
    roleRaw.includes('GURU BESAR') ||
    roleRaw === 'GB' ||
    leadershipNorm.includes('GURU_BESAR') ||
    leadershipNorm.includes('PRINCIPAL') ||
    leadershipRaw.includes('GURU BESAR') ||
    leadershipRaw === 'GB' ||
    combinedNorm.includes('GURU_BESAR') ||
    combinedNorm.includes('PRINCIPAL') ||
    posCompact.includes('GURUBESAR') ||
    posRaw === 'GB' ||
    jawatanRaw === 'GB' ||
    codeUpper === 'TYM';

  const isPK1 =
    roleNorm.includes('PK1') ||
    roleNorm.includes('GPK1') ||
    roleNorm.includes('PK_1') ||
    roleNorm.includes('GPK_1') ||
    roleNorm.includes('PK_PENTADBIRAN') ||
    roleNorm.includes('GPK_PENTADBIRAN') ||
    leadershipNorm.includes('PK1') ||
    leadershipNorm.includes('GPK1') ||
    leadershipNorm.includes('PK_1') ||
    leadershipNorm.includes('GPK_1') ||
    leadershipNorm.includes('PK_PENTADBIRAN') ||
    leadershipNorm.includes('GPK_PENTADBIRAN') ||
    posCompact.includes('PK1') ||
    posCompact.includes('GPK1') ||
    posCompact.includes('PKPENTADBIRAN') ||
    posCompact.includes('GPKPENTADBIRAN') ||
    posCompact.includes('PENOLONGKANANPENTADBIRAN') ||
    posCompact.includes('PENOLONGKANAN1') ||
    codeUpper === 'HHH';

  const isPKHEM =
    roleNorm.includes('PK_HEM') ||
    roleNorm.includes('GPK_HEM') ||
    roleNorm.includes('PKHEM') ||
    roleNorm.includes('GPKHEM') ||
    leadershipNorm.includes('PK_HEM') ||
    leadershipNorm.includes('GPK_HEM') ||
    leadershipNorm.includes('PKHEM') ||
    leadershipNorm.includes('GPKHEM') ||
    posCompact.includes('PKHEM') ||
    posCompact.includes('GPKHEM') ||
    posCompact.includes('PENOLONGKANANHEM') ||
    posCompact.includes('HALEHWALMURID') ||
    codeUpper === 'LCI';

  const isPKKK =
    roleNorm.includes('PK_KOKURIKULUM') ||
    roleNorm.includes('GPK_KOKURIKULUM') ||
    roleNorm.includes('PK_KOKO') ||
    roleNorm.includes('GPK_KOKO') ||
    roleNorm.includes('PK_KK') ||
    roleNorm.includes('GPK_KK') ||
    roleNorm.includes('PKKK') ||
    roleNorm.includes('GPKKK') ||
    leadershipNorm.includes('PK_KOKURIKULUM') ||
    leadershipNorm.includes('GPK_KOKURIKULUM') ||
    leadershipNorm.includes('PK_KOKO') ||
    leadershipNorm.includes('GPK_KOKO') ||
    leadershipNorm.includes('PK_KK') ||
    leadershipNorm.includes('GPK_KK') ||
    leadershipNorm.includes('PKKK') ||
    leadershipNorm.includes('GPKKK') ||
    posCompact.includes('PKKOKURIKULUM') ||
    posCompact.includes('GPKKOKURIKULUM') ||
    posCompact.includes('PENOLONGKANANKOKURIKULUM') ||
    posCompact.includes('PKKOKO') ||
    posCompact.includes('GPKKOKO') ||
    posCompact.includes('PKKK') ||
    posCompact.includes('GPKKK') ||
    codeUpper === 'LRR';

  const isSysAdmin =
    roleNorm.includes('SYSTEM_ADMIN') ||
    roleNorm.includes('SUPER_ADMIN') ||
    roleNorm.includes('SUPERADMIN') ||
    roleNorm.includes('ADMIN') ||
    leadershipNorm.includes('SYSTEM_ADMIN') ||
    leadershipNorm.includes('ADMIN') ||
    posCompact.includes('SYSTEMADMIN') ||
    Boolean(params.isSystemAdmin);

  const isLeadership = Boolean(isGB || isPK1 || isPKHEM || isPKKK || isSysAdmin);
  return {
    isLeadership,
    canViewAllTimetables: isLeadership,
    isGB,
    isPK1,
    isPKHEM,
    isPKKK,
    isSysAdmin,
  };
}

/**
 * Pure synchronous builder that computes AcademicAccessProfile from loaded SSOT data.
 */
export function computeAcademicAccessFromData(params: {
  currentUser: any;
  academicYear: string;
  personnelDocs?: any[];
  subjectAllocationDocs?: any[];
  classDocs?: any[];
  timetableDocData?: any | null;
  mysgAssignments?: any[];
  governanceDocs?: any[];
}): AcademicAccessProfile {
  const {
    currentUser,
    academicYear,
    personnelDocs = [],
    subjectAllocationDocs = [],
    classDocs = [],
    timetableDocData = null,
    mysgAssignments = [],
    governanceDocs = [],
  } = params;

  const matched = matchOfficialTeacher(currentUser, personnelDocs);
  const leadership = isSchoolLeadershipRole({
    role: matched.role || currentUser?.role,
    leadershipRole: matched.leadershipRole || currentUser?.leadershipRole,
    position: `${matched.position || ''} ${currentUser?.position || ''}`,
    jawatan: `${matched.jawatan || ''} ${currentUser?.jawatan || ''}`,
    shortCode: matched.teacherShortCode,
    isSystemAdmin: currentUser?.isSystemAdmin,
  });

  // 1. isAcademicAdmin: true for Guru Besar (GB), all Penolong Kanan (PK1/GPK1, PK HEM, PK Kokurikulum), or System Admin
  const { isGB, isPK1, isPKHEM, isPKKK } = leadership;
  const isAcademicAdmin = leadership.isLeadership;

  // Fallback canonical timetable matrix & classTeachers if Firestore timetable document is not yet saved
  const fallbackMatrix = buildDefaultCurriculumMatrix(String(academicYear || '2026'), {
    includeLegacyTeachers: true,
  });
  const fallbackClassTeachers = getDefaultClassTeachers(true);

  // 2. Resolve Teaching Assignments (yearLevel, className, subjectCode, subjectName)
  const assignmentMap = new Map<string, TeachingAssignmentItem>();
  const addTeachingAssignment = (yearLevel: number, rawSubjCodeOrName: string) => {
    if (!yearLevel || yearLevel < 1 || yearLevel > 6) return;
    const className = `Tahun ${yearLevel}`;
    const pbdNames = normalizeSubjectCodeToPbdNames(rawSubjCodeOrName, yearLevel);
    const subjCode = normalizePbdNameToSubjectCode(rawSubjCodeOrName);

    if (pbdNames.length > 0) {
      for (const sName of pbdNames) {
        const canonicalCode = normalizePbdNameToSubjectCode(sName) || subjCode;
        const key = `${yearLevel}__${sName}`;
        if (!assignmentMap.has(key)) {
          assignmentMap.set(key, {
            yearLevel,
            className,
            subjectCode: canonicalCode,
            subjectName: sName,
          });
        }
      }
    }
  };

  // 2a. From subject_allocations collection
  for (const alloc of subjectAllocationDocs) {
    const allocYear = String(alloc.academicYear || academicYear).trim();
    if (allocYear && allocYear !== String(academicYear).trim()) continue;

    const allocTeacherMatch =
      doesTeacherMatchProfile(alloc.teacherId, matched) ||
      doesTeacherMatchProfile(alloc.teacherCode, matched) ||
      doesTeacherMatchProfile(alloc.teacherName, matched);

    if (allocTeacherMatch) {
      const yLevel =
        Number(alloc.yearLevel || alloc.grade) ||
        Number(String(alloc.className || alloc.classId || '').replace(/\D/g, ''));
      const subj = alloc.subjectName || alloc.subjectCode || alloc.subject;
      if (yLevel >= 1 && yLevel <= 6 && subj) {
        addTeachingAssignment(yLevel, subj);
      }
    }
  }

  // 2b. From school_timetables matrixData (Agihan Jadual Waktu)
  const matrixData: any[] =
    Array.isArray(timetableDocData?.matrixData) && timetableDocData.matrixData.length > 0
      ? timetableDocData.matrixData
      : fallbackMatrix;

  for (const row of matrixData) {
    const subjCode = String(row?.subjectCode || row?.code || '').trim().toUpperCase();
    if (!subjCode) continue;
    for (let grade = 1; grade <= 6; grade++) {
      const periods = Number(row?.periods?.[grade] ?? row?.grades?.[grade]?.periods ?? 0);
      const teacherToken = row?.teachers?.[grade] ?? row?.grades?.[grade]?.teacher ?? '';
      const secondaryTeacherToken = row?.secondaryTeachers?.[grade] ?? '';
      if (periods <= 0) continue;
      if (
        doesTeacherMatchProfile(teacherToken, matched) ||
        doesTeacherMatchProfile(secondaryTeacherToken, matched)
      ) {
        addTeachingAssignment(grade, subjCode);
      }
    }
  }

  // 2c. From school_timetables schedule grid
  const scheduleGrid = timetableDocData?.schedule || {};
  for (let grade = 1; grade <= 6; grade++) {
    const gradeDays = scheduleGrid[grade];
    if (!gradeDays || typeof gradeDays !== 'object') continue;
    for (const dayKey of Object.keys(gradeDays)) {
      const daySlots = gradeDays[dayKey];
      if (!daySlots || typeof daySlots !== 'object') continue;
      for (const slotKey of Object.keys(daySlots)) {
        const slotCell = daySlots[slotKey];
        if (!slotCell || !slotCell.subjectCode) continue;
        if (doesTeacherMatchProfile(slotCell.teacherCode, matched)) {
          addTeachingAssignment(grade, slotCell.subjectCode);
        }
      }
    }
  }

  // Special Rule: 2026 has no scheduled timetable — open all Tahun 1–6 subjects & classes to all teachers for viewing and key-in
  const isOpenYear2026 = String(academicYear || '').trim() === '2026';
  if (isOpenYear2026) {
    for (let y = 1; y <= 6; y++) {
      for (const sName of SUBJECTS_BY_YEAR[y] || []) {
        addTeachingAssignment(y, sName);
      }
    }
  }

  const teachingAssignments = Array.from(assignmentMap.values()).sort((a, b) =>
    a.yearLevel !== b.yearLevel
      ? a.yearLevel - b.yearLevel
      : a.subjectName.localeCompare(b.subjectName)
  );

  // 3. Resolve classTeacherOf (Guru Kelas)
  const classTeacherMap = new Map<number, ClassTeacherAssignmentItem>();
  const addClassTeacher = (yearLevel: number) => {
    if (yearLevel >= 1 && yearLevel <= 6 && !classTeacherMap.has(yearLevel)) {
      classTeacherMap.set(yearLevel, {
        yearLevel,
        className: `Tahun ${yearLevel}`,
      });
    }
  };

  if (isOpenYear2026) {
    for (let y = 1; y <= 6; y++) {
      addClassTeacher(y);
    }
  }

  // 3a. From classes collection
  for (const cls of classDocs) {
    const clsYear = String(cls.academicYear || academicYear).trim();
    if (clsYear && clsYear !== String(academicYear).trim()) continue;
    const isHomeroom =
      doesTeacherMatchProfile(cls.classTeacherId, matched) ||
      doesTeacherMatchProfile(cls.classTeacherName, matched) ||
      doesTeacherMatchProfile(cls.teacherName, matched) ||
      doesTeacherMatchProfile(cls.guruKelas, matched);
    if (isHomeroom) {
      const yLevel =
        Number(cls.yearLevel || cls.grade) ||
        Number(String(cls.name || cls.className || cls.id || '').replace(/\D/g, ''));
      addClassTeacher(yLevel);
    }
  }

  // 3b. From school_timetables.classTeachers
  const classTeachersObj =
    timetableDocData?.classTeachers && Object.keys(timetableDocData.classTeachers).length > 0
      ? timetableDocData.classTeachers
      : fallbackClassTeachers;
  for (let grade = 1; grade <= 6; grade++) {
    const hmNameOrCode = classTeachersObj[grade];
    if (doesTeacherMatchProfile(hmNameOrCode, matched)) {
      addClassTeacher(grade);
    }
  }

  // 3c. From mysg_jawatankuasa_assignments
  const effectiveMysgList =
    mysgAssignments.length > 0 ? mysgAssignments : MYSG_DEFAULT_CATALOG;
  for (const item of effectiveMysgList) {
    const titleStr = String(item.jawatanRasmi || item.jawatanTitle || '');
    if (
      String(item.kodMySG || item.portfolioCode || '').includes('GURU-KELAS') ||
      titleStr.toUpperCase().includes('GURU KELAS TAHUN')
    ) {
      const isCoordinator =
        doesTeacherMatchProfile(item.assignedTeacherId, matched) ||
        doesTeacherMatchProfile(item.assignedTeacherName, matched);
      if (isCoordinator) {
        const yMatch = titleStr.match(/TAHUN\s*([1-6])/i);
        if (yMatch) {
          addClassTeacher(Number(yMatch[1]));
        }
      }
    }
  }

  const classTeacherOf = Array.from(classTeacherMap.values()).sort(
    (a, b) => a.yearLevel - b.yearLevel
  );

  // 4. Resolve ketuaPanitiaSubjects (Ketua Panitia)
  const panitiaCodeSet = new Set<string>();

  if (isOpenYear2026) {
    ['BM', 'BI', 'BC', 'MT', 'SN', 'AM', 'SEJ', 'RBT', 'PJPK', 'PSV', 'MZ', 'PM'].forEach((c) =>
      panitiaCodeSet.add(c)
    );
  }

  // 4a. From mysg_jawatankuasa_assignments (Penyelaras of Panitia)
  for (const item of effectiveMysgList) {
    const title = String(item.jawatanRasmi || item.jawatanTitle || '');
    const jkInduk = String(item.jawatankuasaInduk || item.subModule || '');
    if (
      title.toUpperCase().includes('KETUA PANITIA') ||
      jkInduk.toUpperCase().includes('PANITIA')
    ) {
      const isCoordinator =
        doesTeacherMatchProfile(item.assignedTeacherId, matched) ||
        doesTeacherMatchProfile(item.assignedTeacherName, matched);
      if (isCoordinator) {
        const extracted = extractPanitiaSubjectCodesFromText(`${title} ${jkInduk}`);
        extracted.forEach((c) => panitiaCodeSet.add(c));
      }
    }
  }

  // 4b. From governance_assignments / school_governance
  for (const gov of governanceDocs) {
    const title = String(gov.title || gov.roleTitle || gov.position || gov.jawatanTitle || '');
    const isHolder =
      doesTeacherMatchProfile(gov.teacherId || gov.assignedTeacherId, matched) ||
      doesTeacherMatchProfile(gov.teacherName || gov.assignedTeacherName, matched);
    if (isHolder) {
      const extracted = extractPanitiaSubjectCodesFromText(
        `${title} ${gov.subject || gov.catatanSkop || ''}`
      );
      extracted.forEach((c) => panitiaCodeSet.add(c));
    }
  }

  const ketuaPanitiaSubjects = Array.from(panitiaCodeSet);
  const ketuaPanitiaNameSet = new Set<string>();
  for (const code of ketuaPanitiaSubjects) {
    for (let y = 1; y <= 6; y++) {
      normalizeSubjectCodeToPbdNames(code, y).forEach((n) => ketuaPanitiaNameSet.add(n));
    }
  }
  const ketuaPanitiaSubjectNames = Array.from(ketuaPanitiaNameSet);

  // 5. Build clear human-readable roleBadges for the UI header
  const roleBadges: string[] = [];
  if (isAcademicAdmin) {
    if (isGB) roleBadges.push('Pentadbir Akademik (Guru Besar)');
    else if (isPK1) roleBadges.push('Pentadbir Akademik (GPK Pentadbiran / PK1)');
    else if (isPKHEM) roleBadges.push('Pentadbir Akademik (PK HEM)');
    else if (isPKKK) roleBadges.push('Pentadbir Akademik (PK Kokurikulum)');
    else roleBadges.push('Pentadbir Akademik (Admin)');
  } else {
    roleBadges.push(`Guru Subjek (${matched.teacherShortCode})`);
  }

  if (isOpenYear2026) {
    roleBadges.push('Akses Penuh PBD & UASA 2026 (Semua Tahun & Subjek)');
  } else {
    if (classTeacherOf.length > 0) {
      roleBadges.push(`Guru Kelas ${classTeacherOf.map((c) => c.className).join(', ')}`);
    }

    if (ketuaPanitiaSubjects.length > 0) {
      roleBadges.push(`Ketua Panitia (${ketuaPanitiaSubjects.join(', ')})`);
    }
  }

  return {
    isAcademicAdmin,
    canViewAllTimetables: leadership.canViewAllTimetables,
    teacherId: matched.teacherId,
    teacherShortCode: matched.teacherShortCode,
    teacherName: matched.teacherName,
    teacherEmail: matched.teacherEmail,
    positionLabel: matched.position,
    teachingAssignments,
    classTeacherOf,
    ketuaPanitiaSubjects,
    ketuaPanitiaSubjectNames,
    roleBadges,
  };
}

/**
 * One-shot async resolver for AcademicAccessProfile.
 */
export async function resolveAcademicAccessControl(
  currentUser: any,
  academicYear: string,
  schoolCode: string = DEFAULT_SCHOOL_CODE
): Promise<AcademicAccessProfile> {
  const cleanSchool = (schoolCode || DEFAULT_SCHOOL_CODE).trim().toUpperCase();
  const cleanYear = String(academicYear || '2026').trim();

  try {
    const cleanYearSlug = cleanYear.replace(/\//g, '-');
    const [personnelSnap, teachersSnap, allocSnap, classesSnap, ttScopedSnap, ttMatrixSnap, mysgPrimarySnap, mysgSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'personnel'), where('schoolCode', '==', cleanSchool))).catch(
          () => null
        ),
        getDocs(query(collection(db, 'teachers'), where('schoolCode', '==', cleanSchool))).catch(
          () => null
        ),
        getDocs(
          query(collection(db, 'subject_allocations'), where('schoolCode', '==', cleanSchool))
        ).catch(() => null),
        getDocs(query(collection(db, 'classes'), where('schoolCode', '==', cleanSchool))).catch(
          () => null
        ),
        getDoc(doc(db, 'school_timetables', `${cleanSchool}_${cleanYear}`)).catch(() => null),
        getDoc(doc(db, 'school_timetables', `${cleanSchool}_matrix_${cleanYear}`)).catch(() => null),
        getDoc(doc(db, 'mysg_catalog', `${cleanSchool}_${cleanYearSlug}`)).catch(() => null),
        getDoc(doc(db, 'school_config', `mysg_catalog_${cleanSchool}_${cleanYearSlug}`)).catch(
          () => null
        ),
      ]);

    const mergedStaffMap = new Map<string, any>();
    [personnelSnap, teachersSnap].forEach((snap) => {
      if (!snap) return;
      snap.docs.forEach((d) => {
        if (!mergedStaffMap.has(d.id)) {
          mergedStaffMap.set(d.id, { id: d.id, ...d.data() });
        }
      });
    });

    let timetableDocData = ttScopedSnap?.exists()
      ? ttScopedSnap.data()
      : ttMatrixSnap?.exists()
      ? ttMatrixSnap.data()
      : null;
    if (!timetableDocData) {
      const legacySnap = await getDoc(doc(db, 'school_timetables', cleanYear)).catch(() => null);
      if (legacySnap?.exists()) timetableDocData = legacySnap.data();
    }

    let mysgAssignments: any[] = [];
    if (mysgPrimarySnap?.exists() && Array.isArray(mysgPrimarySnap.data()?.items)) {
      mysgAssignments = mysgPrimarySnap.data()!.items;
    } else if (mysgSnap?.exists() && Array.isArray(mysgSnap.data()?.items)) {
      mysgAssignments = mysgSnap.data()!.items;
    } else if (cleanYear !== '2026') {
      const [mysgPrimary2026, mysg2026Snap] = await Promise.all([
        getDoc(doc(db, 'mysg_catalog', `${cleanSchool}_2026`)).catch(() => null),
        getDoc(doc(db, 'school_config', `mysg_catalog_${cleanSchool}_2026`)).catch(() => null),
      ]);
      if (mysgPrimary2026?.exists() && Array.isArray(mysgPrimary2026.data()?.items)) {
        mysgAssignments = mysgPrimary2026.data()!.items;
      } else if (mysg2026Snap?.exists() && Array.isArray(mysg2026Snap.data()?.items)) {
        mysgAssignments = mysg2026Snap.data()!.items;
      }
    }

    return computeAcademicAccessFromData({
      currentUser,
      academicYear: cleanYear,
      personnelDocs: Array.from(mergedStaffMap.values()),
      subjectAllocationDocs: allocSnap
        ? allocSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
        : [],
      classDocs: classesSnap ? classesSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [],
      timetableDocData,
      mysgAssignments,
    });
  } catch {
    return computeAcademicAccessFromData({
      currentUser,
      academicYear: cleanYear,
    });
  }
}

/**
 * Reactive React Hook for Academic RBAC permissions across Akademik, Jadual Waktu, PBD/UASA, Analisis & Relief.
 */
export function useAcademicAccessControl(
  currentUser: any,
  academicYear: string = '2026',
  schoolCode: string = DEFAULT_SCHOOL_CODE
): AcademicAccessProfile & { loading: boolean } {
  const cleanSchool = (schoolCode || DEFAULT_SCHOOL_CODE).trim().toUpperCase();
  const cleanYear = String(academicYear || '2026').trim();

  const [personnelDocs, setPersonnelDocs] = useState<any[]>([]);
  const [subjectAllocationDocs, setSubjectAllocationDocs] = useState<any[]>([]);
  const [classDocs, setClassDocs] = useState<any[]>([]);
  const [timetableDocData, setTimetableDocData] = useState<any | null>(null);
  const [mysgAssignments, setMysgAssignments] = useState<any[]>([]);
  const [governanceDocs, setGovernanceDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    setLoading(true);

    const cleanYearSlug = cleanYear.replace(/\//g, '-');
    // Subscribe to timetable & MySG assignments for live reactivity (`mysg_catalog/YCC3404_${sesi}`)
    const ttDocRef = doc(db, 'school_timetables', `${cleanSchool}_${cleanYear}`);
    const mysgDocRef = doc(db, 'mysg_catalog', `${cleanSchool}_${cleanYearSlug}`);

    const unsubTimetable = onSnapshot(
      ttDocRef,
      async (snap) => {
        if (!active) return;
        if (snap.exists()) {
          setTimetableDocData(snap.data());
        } else {
          const [matrixSnap, legacySnap] = await Promise.all([
            getDoc(doc(db, 'school_timetables', `${cleanSchool}_matrix_${cleanYear}`)).catch(() => null),
            getDoc(doc(db, 'school_timetables', cleanYear)).catch(() => null),
          ]);
          if (active && matrixSnap?.exists()) {
            setTimetableDocData(matrixSnap.data());
          } else if (active && legacySnap?.exists()) {
            setTimetableDocData(legacySnap.data());
          } else if (active) {
            setTimetableDocData(null);
          }
        }
        if (active) setLoading(false);
      },
      () => {
        if (active) setLoading(false);
      }
    );

    const unsubMysg = onSnapshot(
      mysgDocRef,
      async (snap) => {
        if (!active) return;
        if (snap.exists() && Array.isArray(snap.data()?.items)) {
          setMysgAssignments(snap.data()!.items);
        } else {
          const [legacyConfigSnap, fallbackPrimary2026, fallback2026] = await Promise.all([
            getDoc(doc(db, 'school_config', `mysg_catalog_${cleanSchool}_${cleanYearSlug}`)).catch(
              () => null
            ),
            getDoc(doc(db, 'mysg_catalog', `${cleanSchool}_2026`)).catch(() => null),
            getDoc(doc(db, 'school_config', `mysg_catalog_${cleanSchool}_2026`)).catch(() => null),
          ]);
          if (active && legacyConfigSnap?.exists() && Array.isArray(legacyConfigSnap.data()?.items)) {
            setMysgAssignments(legacyConfigSnap.data()!.items);
          } else if (
            active &&
            fallbackPrimary2026?.exists() &&
            Array.isArray(fallbackPrimary2026.data()?.items)
          ) {
            setMysgAssignments(fallbackPrimary2026.data()!.items);
          } else if (active && fallback2026?.exists() && Array.isArray(fallback2026.data()?.items)) {
            setMysgAssignments(fallback2026.data()!.items);
          } else if (active) {
            setMysgAssignments([]);
          }
        }
      },
      () => {}
    );

    // Fetch supporting collections (both personnel and teachers)
    Promise.all([
      getDocs(query(collection(db, 'personnel'), where('schoolCode', '==', cleanSchool))).catch(
        () => null
      ),
      getDocs(query(collection(db, 'teachers'), where('schoolCode', '==', cleanSchool))).catch(
        () => null
      ),
      getDocs(
        query(collection(db, 'subject_allocations'), where('schoolCode', '==', cleanSchool))
      ).catch(() => null),
      getDocs(query(collection(db, 'classes'), where('schoolCode', '==', cleanSchool))).catch(
        () => null
      ),
      getDocs(
        query(collection(db, 'governance_assignments'), where('schoolCode', '==', cleanSchool))
      ).catch(() => null),
    ]).then(([pSnap, tSnap, aSnap, cSnap, gSnap]) => {
      if (!active) return;
      const mergedMap = new Map<string, any>();
      [pSnap, tSnap].forEach((snap) => {
        if (!snap) return;
        snap.docs.forEach((d) => {
          if (!mergedMap.has(d.id)) {
            mergedMap.set(d.id, { id: d.id, ...d.data() });
          }
        });
      });
      setPersonnelDocs(Array.from(mergedMap.values()));
      if (aSnap) setSubjectAllocationDocs(aSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      if (cSnap) setClassDocs(cSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      if (gSnap) setGovernanceDocs(gSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });

    return () => {
      active = false;
      unsubTimetable();
      unsubMysg();
    };
  }, [
    cleanSchool,
    cleanYear,
    currentUser?.uid,
    currentUser?.email,
    currentUser?.name,
    currentUser?.role,
    currentUser?.leadershipRole,
    currentUser?.position,
  ]);

  const profile = computeAcademicAccessFromData({
    currentUser,
    academicYear: cleanYear,
    personnelDocs,
    subjectAllocationDocs,
    classDocs,
    timetableDocData,
    mysgAssignments,
    governanceDocs,
  });

  return {
    ...profile,
    loading,
  };
}
