import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Bell,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  MessageSquare,
  Send,
  Plus,
  Search,
  Award,
  BookOpen,
  Users,
  FileText,
  Sparkles,
  ShieldAlert,
  Download,
  Printer,
  Check,
  X,
  Phone,
  Upload,
  FileSpreadsheet,
  Layers,
  BarChart2,
  Cake,
  Gift,
  Heart,
  ClipboardList
} from 'lucide-react';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  writeBatch,
  onSnapshot,
  query,
  orderBy,
  getDocs
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth } from '../../lib/firebase';
import { UserProfile, SchoolSettings, PersonnelProfile } from '../../types';
import { filterStaffBirthdays, StaffBirthdayInfo } from '../../utils/birthdayUtils';
import { useSchoolTenant } from '../../contexts/SchoolTenantContext';
import { belongsToSchool, scopedDocId } from '../../utils/schoolTenant';
import type { MaklumanOPRPrefill } from '../Kokurikulum/KokoSmartOPRManager';
import SPPKCompetitionFormsModal, { SPPKInitialData } from '../Kokurikulum/SPPKCompetitionFormsModal';

export type MaklumanDomain = 'KURIKULUM' | 'HEM' | 'KOKURIKULUM' | 'PENTADBIRAN' | 'CUTI';

export type MaklumanCategory =
  | 'TUGASAN'       // 日常/周期事务与报告
  | 'KURSUS'        // 课程与培训 (LDP / SPLKPM)
  | 'MESYUARAT'     // 会议与 PLC
  | 'PERTANDINGAN'  // 比赛与 Koakademik/MSSD
  | 'AKTIVITI';     // 学校活动与庆典

export type TimeHorizonFilter =
  | 'HARI_INI'
  | 'ESOK'
  | 'MINGGU_INI'
  | 'BULAN_INI'
  | 'TERTUNGGAK'
  | 'SEMUA';

export interface MaklumanTaskItem {
  id: string;
  title: string;
  description: string;
  domain: MaklumanDomain;           // KURIKULUM | HEM | KOKURIKULUM | PENTADBIRAN | CUTI
  category: MaklumanCategory;
  source: 'TAKWIM_UPLOAD' | 'AD_HOC'; // 区分校历上传 vs 临时新增
  mingguPersekolahan?: number | null;
  dueDate: string;                  // YYYY-MM-DD
  dueTime?: string;                 // HH:mm
  location?: string;
  tindakanLabel?: string;           // e.g. "SEMUA GURU", "KETUA PANITIA"
  priority: 'TINGGI' | 'SEDERHANA' | 'BIASA';
  targetType: 'SEMUA_GURU' | 'GURU_TERPILIH';
  targetTeacherIds: string[];
  supervisorTeacherIds?: string[];
  arahanTindakan?: string;
  completions: Record<
    string,
    {
      completed: boolean;
      completedAt: string;
      completedDateStr: string;
      isLate: boolean;
      daysLate: number;
    }
  >;
  whatsappLogs: Record<
    string,
    {
      count: number;
      lastSentAt: string;
      lastSentBy: string;
      history: { sentAt: string; sentBy: string; noteType: 'REMINDER' | 'OVERDUE_WARN' }[];
    }
  >;
  createdByTeacherId: string;
  createdByName: string;
  createdAt: string;
  schoolCode?: string;
}

export interface TeacherProfile {
  teacherId: string;
  fullName: string;
  email?: string;
  phone?: string;
  ic?: string;
  nric?: string;
  noKP?: string;
  role?: string;
  status?: string;
  subRole?: string;
  category?: string;
  position?: string;
}

export interface RoleAssignment {
  id?: string;
  roleCode?: string;
  roleName?: string;
  personnelId?: string;
}

export type SchoolProfile = SchoolSettings;

export interface PaparanMaklumanViewProps {
  currentTeacher?: TeacherProfile | UserProfile | any | null;
  allTeachers?: (TeacherProfile | UserProfile | PersonnelProfile | any)[];
  roleAssignments?: RoleAssignment[];
  schoolProfile?: SchoolProfile | SchoolSettings | null;
  isPrincipalOrAdmin?: boolean;
  addToast?: (msg: string, type?: 'info' | 'success' | 'warning') => void;
  onOpenKokoOPR?: (payload: MaklumanOPRPrefill) => void;
  onOpenSetiausahaDoc?: (payload: { targetTab: 'MEMO' | 'MINIT' | 'OPR'; taskItem: any }) => void;
}

const MONTH_SHEETS = [
  'JAN', 'FEB', 'MAC', 'APRIL', 'MEI', 'JUN',
  'JULAI', 'OGOS', 'SEPT', 'OKT', 'NOV', 'DIS'
];

const getMalaysiaDateStr = (offsetDays = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const diffDays = (dateA: string, dateB: string): number => {
  const a = new Date(`${dateA}T00:00:00`);
  const b = new Date(`${dateB}T00:00:00`);
  return Math.round((a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24));
};

const formatWhatsAppPhone = (rawPhone?: string): string => {
  if (!rawPhone) return '';
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('60')) return digits;
  if (digits.startsWith('0')) return `6${digits}`;
  return `60${digits}`;
};

const DOMAIN_META: Record<
  MaklumanDomain,
  { label: string; colorClass: string; borderClass: string; bgClass: string }
> = {
  KURIKULUM: {
    label: 'Kurikulum',
    colorClass: 'text-indigo-300',
    borderClass: 'border-indigo-500/40',
    bgClass: 'bg-indigo-500/15',
  },
  HEM: {
    label: 'Hal Ehwal Murid (HEM)',
    colorClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/40',
    bgClass: 'bg-emerald-500/15',
  },
  KOKURIKULUM: {
    label: 'Kokurikulum',
    colorClass: 'text-amber-300',
    borderClass: 'border-amber-500/40',
    bgClass: 'bg-amber-500/15',
  },
  PENTADBIRAN: {
    label: 'Pentadbiran',
    colorClass: 'text-sky-300',
    borderClass: 'border-sky-500/40',
    bgClass: 'bg-sky-500/15',
  },
  CUTI: {
    label: 'Cuti Sekolah / Umum',
    colorClass: 'text-rose-300',
    borderClass: 'border-rose-500/40',
    bgClass: 'bg-rose-500/15',
  },
};

const CATEGORY_META: Record<
  MaklumanCategory,
  { label: string; badgeClass: string; icon: React.FC<{ className?: string }> }
> = {
  TUGASAN: {
    label: 'Tugasan & Laporan',
    badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    icon: FileText,
  },
  KURSUS: {
    label: 'Kursus & LDP',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    icon: BookOpen,
  },
  MESYUARAT: {
    label: 'Mesyuarat & PLC',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    icon: Users,
  },
  PERTANDINGAN: {
    label: 'Pertandingan',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    icon: Award,
  },
  AKTIVITI: {
    label: 'Aktiviti Sekolah',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    icon: Sparkles,
  },
};

export const PaparanMaklumanView: React.FC<PaparanMaklumanViewProps> = ({
  currentTeacher: propCurrentTeacher,
  allTeachers: propTeachers,
  schoolProfile,
  isPrincipalOrAdmin = false,
  addToast: propAddToast,
  onOpenKokoOPR,
  onOpenSetiausahaDoc,
}) => {
  const { schoolCode: activeSchoolCode, schoolName: tenantSchoolName, isLegacySchool } = useSchoolTenant();
  const [items, setItems] = useState<MaklumanTaskItem[]>([]);
  const [kokoActivities, setKokoActivities] = useState<
    Array<{
      id: string;
      status?: string;
      programName?: string;
      date?: string;
      linkedMaklumanTaskId?: string;
      skpmStandardCode?: string;
    }>
  >([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [uploadingTakwim, setUploadingTakwim] = useState<boolean>(false);
  const [sppkPrefill, setSppkPrefill] = useState<SPPKInitialData | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Internal Toast for graceful fallback if addToast prop is omitted
  const [internalToast, setInternalToast] = useState<{ msg: string; type: 'info' | 'success' | 'warning' } | null>(null);
  const addToast = (msg: string, type: 'info' | 'success' | 'warning' = 'info') => {
    if (propAddToast) propAddToast(msg, type);
    setInternalToast({ msg, type });
    setTimeout(() => setInternalToast(null), 4000);
  };

  // Self-hydrated teachers from Firestore SSOT if propTeachers is empty
  const [fetchedTeachers, setFetchedTeachers] = useState<TeacherProfile[]>([]);

  useEffect(() => {
    let isMounted = true;

    const extractIcFields = (obj: any) => {
      const rawIc = String(obj?.ic || obj?.nric || obj?.noKP || obj?.icNumber || obj?.kp || '').trim();
      return {
        ic: rawIc,
        nric: String(obj?.nric || rawIc).trim(),
        noKP: String(obj?.noKP || rawIc).trim(),
      };
    };

    const dedupeTeachers = (rawList: TeacherProfile[]): TeacherProfile[] => {
      const byId = new Map<string, TeacherProfile>();
      const byEmail = new Map<string, TeacherProfile>();
      const byName = new Map<string, TeacherProfile>();
      const result: TeacherProfile[] = [];

      for (const t of rawList) {
        const idKey = (t.teacherId || '').trim();
        const emailKey = (t.email || '').toLowerCase().trim();
        const nameKey = (t.fullName || '').toUpperCase().replace(/\s+/g, ' ').trim();
        if (!nameKey || nameKey === 'GURU') continue;

        const existing =
          (idKey ? byId.get(idKey) : undefined) ||
          (emailKey ? byEmail.get(emailKey) : undefined) ||
          byName.get(nameKey);

        if (existing) {
          const mergedIc = existing.ic || t.ic || t.nric || t.noKP || '';
          existing.ic = mergedIc;
          existing.nric = existing.nric || t.nric || mergedIc;
          existing.noKP = existing.noKP || t.noKP || mergedIc;
          existing.phone = existing.phone || t.phone || '';
          existing.email = existing.email || t.email || '';
          existing.role = existing.role || t.role || '';
          existing.position = existing.position || t.position || '';
          if (idKey && !byId.has(idKey)) byId.set(idKey, existing);
          if (emailKey && !byEmail.has(emailKey)) byEmail.set(emailKey, existing);
          continue;
        }

        const icVal = t.ic || t.nric || t.noKP || '';
        const normalized: TeacherProfile = {
          ...t,
          ic: icVal,
          nric: t.nric || icVal,
          noKP: t.noKP || icVal,
          phone: t.phone || '',
        };
        if (idKey) byId.set(idKey, normalized);
        if (emailKey) byEmail.set(emailKey, normalized);
        byName.set(nameKey, normalized);
        result.push(normalized);
      }
      return result;
    };

    const mapPropTeachers = (): TeacherProfile[] =>
      (propTeachers || []).map((t, idx) => {
        const icFields = extractIcFields(t);
        return {
          teacherId: t.teacherId || t.id || t.uid || `teacher_${idx}`,
          fullName: t.fullName || t.name || 'Guru',
          email: t.email || '',
          phone: t.phone || t.mobilePhone || '',
          ...icFields,
          role: t.role || t.position || '',
          status: t.status || (t.active === false ? 'INACTIVE' : 'ACTIVE'),
        };
      });

    if (propTeachers && propTeachers.length > 0) {
      setFetchedTeachers(dedupeTeachers(mapPropTeachers()));
    }

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (!user) return;
      try {
        const [personnelSnap, usersSnap] = await Promise.all([
          getDocs(collection(db, 'personnel')).catch(() => ({ docs: [] })),
          getDocs(collection(db, 'users')).catch(() => ({ docs: [] })),
        ]);

        const personnelList: TeacherProfile[] = personnelSnap.docs
          .filter((docSnap) => belongsToSchool(docSnap.data(), activeSchoolCode))
          .map((docSnap) => {
            const d = docSnap.data();
            const icFields = extractIcFields(d);
            return {
              teacherId: docSnap.id,
              fullName: d.name || d.fullName || 'Guru',
              email: d.email || '',
              phone: d.phone || d.mobilePhone || '',
              ...icFields,
              role: d.position || d.role || '',
              status: d.active === false ? 'INACTIVE' : 'ACTIVE',
            };
          });

        const usersList: TeacherProfile[] = usersSnap.docs
          .filter((docSnap) => belongsToSchool(docSnap.data(), activeSchoolCode))
          .map((docSnap) => {
            const d = docSnap.data();
            const icFields = extractIcFields(d);
            return {
              teacherId: docSnap.id,
              fullName: d.name || d.fullName || 'Guru',
              email: d.email || '',
              phone: d.phone || d.mobilePhone || '',
              ...icFields,
              role: d.role || d.position || '',
              status: d.active !== false ? 'ACTIVE' : 'INACTIVE',
            };
          })
          .filter((t) => t.status === 'ACTIVE');

        let officialRosterList: TeacherProfile[] = [];
        const hasMissingIcInCombined = [...personnelList, ...usersList].some((t) => !t.ic);
        if (isLegacySchool && (personnelList.length === 0 || hasMissingIcInCombined)) {
          try {
            const res = await fetch(
              `/api/personnel/official-roster?schoolCode=${encodeURIComponent(activeSchoolCode)}`
            ).catch(() => null);
            if (res && res.ok) {
              const rData = await res.json();
              const roster = Array.isArray(rData.roster) ? rData.roster : [];
              officialRosterList = roster.map((r: any, idx: number) => {
                const icFields = extractIcFields(r);
                return {
                  teacherId: r.id || `roster_${idx}`,
                  fullName: r.name || r.fullName || 'Guru',
                  email: r.email || '',
                  phone: r.phone || r.mobilePhone || '',
                  ...icFields,
                  role: r.position || r.role || '',
                  status: 'ACTIVE',
                };
              });
            }
          } catch {
            // ignore optional roster fetch failure
          }
        }

        if (!isMounted) return;

        if (propTeachers && propTeachers.length > 0) {
          // Preserve propTeachers list, merging any missing ic/phone from personnel/users/official-roster
          const enrichedProps = mapPropTeachers();
          const supplement = [...personnelList, ...usersList, ...officialRosterList];
          const combined = dedupeTeachers([...enrichedProps, ...supplement]);
          // Keep only teachers matching propTeachers if propTeachers already contains the roster
          const propKeys = new Set(
            enrichedProps.flatMap((p) => [
              (p.teacherId || '').trim(),
              (p.email || '').toLowerCase().trim(),
              (p.fullName || '').toUpperCase().replace(/\s+/g, ' ').trim(),
            ]).filter(Boolean)
          );
          const filtered = combined.filter(
            (t) =>
              propKeys.has((t.teacherId || '').trim()) ||
              propKeys.has((t.email || '').toLowerCase().trim()) ||
              propKeys.has((t.fullName || '').toUpperCase().replace(/\s+/g, ' ').trim())
          );
          setFetchedTeachers(filtered.length > 0 ? filtered : combined);
        } else {
          setFetchedTeachers(dedupeTeachers([...personnelList, ...usersList, ...officialRosterList]));
        }
      } catch (e) {
        console.warn('Could not auto-fetch personnel:', e);
      }
    });

    return () => {
      isMounted = false;
      unsubAuth();
    };
  }, [propTeachers, activeSchoolCode, isLegacySchool]);

  const [viewMode, setViewMode] = useState<'PEMBANTU_SAYA' | 'PEMANTAUAN_GB'>('PEMBANTU_SAYA');
  const [timeHorizon, setTimeHorizon] = useState<TimeHorizonFilter>('BULAN_INI');
  const [domainFilter, setDomainFilter] = useState<'ALL' | MaklumanDomain>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MaklumanCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAllMonthBirthdays, setShowAllMonthBirthdays] = useState<boolean>(false);

  // Modal State for Adding Ad-Hoc / Scheduled Activity or Meeting
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [formTitle, setFormTitle] = useState<string>('');
  const [formDesc, setFormDesc] = useState<string>('');
  const [formDomain, setFormDomain] = useState<MaklumanDomain>('KURIKULUM');
  const [formCategory, setFormCategory] = useState<MaklumanCategory>('MESYUARAT');
  const [formDueDate, setFormDueDate] = useState<string>(getMalaysiaDateStr(0));
  const [formDueTime, setFormDueTime] = useState<string>('14:00');
  const [formLocation, setFormLocation] = useState<string>('Bilik Mesyuarat');
  const [formTindakan, setFormTindakan] = useState<string>('SEMUA GURU');
  const [formPriority, setFormPriority] = useState<'TINGGI' | 'SEDERHANA' | 'BIASA'>('TINGGI');
  const [formTargetType, setFormTargetType] = useState<'SEMUA_GURU' | 'GURU_TERPILIH'>('SEMUA_GURU');
  const [formSelectedTeachers, setFormSelectedTeachers] = useState<string[]>([]);

  // Direct WhatsApp Modal State
  const [directWaTeacher, setDirectWaTeacher] = useState<TeacherProfile | null>(null);
  const [directWaMessage, setDirectWaMessage] = useState<string>('');

  const todayStr = getMalaysiaDateStr(0);
  const tomorrowStr = getMalaysiaDateStr(1);
  const weekEndStr = getMalaysiaDateStr(7);
  const currentMonthPrefix = todayStr.slice(0, 7);

  const resolvedCurrentTeacher: TeacherProfile = useMemo(() => {
    const authUser = auth.currentUser;
    const email = (propCurrentTeacher as any)?.email || authUser?.email || '';
    const fullName =
      (propCurrentTeacher as any)?.fullName ||
      (propCurrentTeacher as any)?.name ||
      authUser?.displayName ||
      (isLegacySchool && email.includes('sjkcchb2026') ? 'TEO YANG MING' : 'Guru');

    const subRole =
      (propCurrentTeacher as any)?.subRole ||
      (propCurrentTeacher as any)?.primaryRoleCode ||
      (propCurrentTeacher as any)?.leadershipRole ||
      (propCurrentTeacher as any)?.akpRole ||
      (isLegacySchool && (fullName.toUpperCase().includes('TEO YANG MING') || email.includes('sjkcchb2026')) ? 'GB' : '');

    return {
      teacherId:
        (propCurrentTeacher as any)?.teacherId ||
        (propCurrentTeacher as any)?.uid ||
        (propCurrentTeacher as any)?.id ||
        authUser?.uid ||
        'ADMIN',
      fullName,
      email,
      phone: (propCurrentTeacher as any)?.phone || '',
      role: (propCurrentTeacher as any)?.role || (subRole === 'GB' ? 'PRINCIPAL' : ''),
      status: 'ACTIVE',
      subRole,
      category: (propCurrentTeacher as any)?.category || (['PT', 'PO', 'PPM'].includes(subRole) ? 'AKP' : 'GURU'),
      position: (propCurrentTeacher as any)?.position || (subRole === 'GB' ? 'Guru Besar' : ''),
    };
  }, [propCurrentTeacher, isLegacySchool]);

  const myTeacherId = resolvedCurrentTeacher.teacherId;
  const activeTeachers = useMemo(
    () => fetchedTeachers.filter((t) => t.status === 'ACTIVE'),
    [fetchedTeachers]
  );

  // 1. Subscribe to Firestore `makluman_tasks`
  useEffect(() => {
    let isMounted = true;

    const normalizeMaklumanDomain = (raw: any): MaklumanDomain => {
      const explicitDom = String(raw?.domain || '').trim().toUpperCase();
      const explicitPillar = String(raw?.pillar || '').trim().toUpperCase();
      if (explicitDom === 'CUTI') return 'CUTI';

      if (
        explicitPillar === 'PENTADBIRAN' ||
        explicitPillar === 'KURIKULUM' ||
        explicitPillar === 'HEM' ||
        explicitPillar === 'KOKURIKULUM'
      ) {
        return explicitPillar as MaklumanDomain;
      }

      const text = `${raw?.title || ''} ${raw?.jawatankuasaInduk || ''} ${raw?.kodMySG || ''}`.toUpperCase();
      const isPentadbiran =
        /PENTADBIRAN|PENGURUSAN|MESYUARAT\s+GURU|MESYUARAT\s+STAF|KEWANGAN|ASET|SKPM|PBPPP|SPLKPM|LDP|PIBG|PIBKS|PERANCANGAN\s+STRATEGIK|PEMBENTUKAN\s+JAWATANKUASA|DIALOG\s+PRESTASI\s+PENGURUSAN|JK0[1-9]|JK1[0-5]/i.test(
          text
        ) &&
        !/MESYUARAT\s+(JAWATANKUASA\s+)?KURIKULUM|MESYUARAT\s+(JAWATANKUASA\s+)?HEM|MESYUARAT\s+(JAWATANKUASA\s+)?HAL\s+EHWAL\s+MURID|MESYUARAT\s+(JAWATANKUASA\s+)?KOKURIKULUM|PANITIA/i.test(
          text
        );
      if (isPentadbiran) return 'PENTADBIRAN';

      if (
        explicitDom === 'PENTADBIRAN' ||
        explicitDom === 'KURIKULUM' ||
        explicitDom === 'HEM' ||
        explicitDom === 'KOKURIKULUM'
      ) {
        return explicitDom as MaklumanDomain;
      }
      return 'KURIKULUM';
    };

    const colRef = collection(db, 'makluman_tasks');
    const unsub = onSnapshot(
      colRef,
      (snap) => {
        if (!isMounted) return;
        const loaded: MaklumanTaskItem[] = [];
        snap.forEach((d) => {
          const raw = d.data() as any;
          if (belongsToSchool(raw, activeSchoolCode)) {
            const validCat: MaklumanCategory =
              raw.category && CATEGORY_META[raw.category as MaklumanCategory]
                ? (raw.category as MaklumanCategory)
                : 'MESYUARAT';
            const agendaSummary =
              Array.isArray(raw.agendaList) && raw.agendaList.length > 0
                ? `Agenda Fokus: ${raw.agendaList.join(' • ')}`
                : '';
            loaded.push({
              ...raw,
              id: d.id,
              domain: normalizeMaklumanDomain(raw),
              category: validCat,
              source: raw.source || 'AD_HOC',
              dueDate: raw.dueDate || todayStr,
              dueTime: raw.dueTime || raw.masa || '',
              location: raw.location || raw.venue || '',
              description: raw.description || agendaSummary,
              tindakanLabel:
                raw.tindakanLabel ||
                raw.jawatankuasaInduk ||
                (Array.isArray(raw.targetTeachers) && raw.targetTeachers.length > 0
                  ? raw.targetTeachers.join(', ')
                  : 'SEMUA GURU'),
              priority: raw.priority || 'TINGGI',
              targetType: raw.targetType || 'SEMUA_GURU',
              targetTeacherIds: Array.isArray(raw.targetTeacherIds) ? raw.targetTeacherIds : [],
              completions: raw.completions || {},
              whatsappLogs: raw.whatsappLogs || {},
            });
          }
        });
        loaded.sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
        setItems(loaded);
        setLoading(false);
      },
      (err) => {
        console.error('Error loading makluman_tasks:', err);
        if (isMounted) setLoading(false);
      }
    );
    return () => {
      isMounted = false;
      unsub();
    };
  }, [activeSchoolCode, todayStr]);

  // 1b. Subscribe to Firestore `koko_activities` to show ✅ Lihat OPR / Cipta OPR status on Makluman cards
  useEffect(() => {
    let isMounted = true;
    const unsub = onSnapshot(
      collection(db, 'koko_activities'),
      (snap) => {
        if (!isMounted) return;
        const list = snap.docs
          .filter((d) => belongsToSchool(d.data(), activeSchoolCode))
          .map((d) => ({
            id: d.id,
            status: String(d.data().status || ''),
            programName: String(d.data().programName || ''),
            date: String(d.data().date || ''),
            linkedMaklumanTaskId: String(d.data().linkedMaklumanTaskId || ''),
            skpmStandardCode: String(d.data().skpmStandardCode || ''),
          }));
        setKokoActivities(list);
      },
      () => {
        // Ignore optional listener error
      }
    );
    return () => {
      isMounted = false;
      unsub();
    };
  }, [activeSchoolCode]);

  // 2. Parse & Import `TAKWIM 2027.xlsx` uploaded by Principal or PK
  const handleTakwimExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadingTakwim(true);
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });

      const extractedMap = new Map<string, MaklumanTaskItem>();

      MONTH_SHEETS.forEach((sheetName, idx) => {
        const monthNum = idx + 1;
        const ws = wb.Sheets[sheetName];
        if (!ws) return;

        // Convert sheet to 2D matrix
        const rawGrid: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        const merges = ws['!merges'] || [];

        // Fill merged ranges so multi-row / multi-column merged blocks are preserved
        merges.forEach((m) => {
          const topVal = rawGrid[m.s.r]?.[m.s.c];
          if (topVal !== undefined && topVal !== '') {
            for (let r = m.s.r; r <= m.e.r; r++) {
              if (!rawGrid[r]) rawGrid[r] = [];
              for (let c = m.s.c; c <= m.e.c; c++) {
                rawGrid[r][c] = topVal;
              }
            }
          }
        });

        let seenJan1 = false;
        for (let r = 2; r < rawGrid.length; r++) {
          const row = rawGrid[r] || [];
          const mingguRaw = row[0];
          const tarikhRaw = row[2];
          const masaCol = String(row[3] || '').trim();
          const kuriCol = String(row[4] || '').trim();
          const hemCol = String(row[5] || '').trim();
          const kokoCol = String(row[6] || '').trim();
          const tindakanCol = String(row[7] || '').trim();

          const dayNum = parseInt(String(tarikhRaw), 10);
          if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) continue;

          let actualYear = 2027;
          let actualMonth = monthNum;
          if (sheetName === 'JAN') {
            if (dayNum === 1) seenJan1 = true;
            if (!seenJan1 && dayNum >= 29) {
              actualYear = 2026;
              actualMonth = 12;
            }
          }

          const dateStr = `${actualYear}-${String(actualMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
          const mingguNum = !isNaN(parseInt(String(mingguRaw), 10))
            ? parseInt(String(mingguRaw), 10)
            : null;

          // Group distinct cell texts across D, E, F, G
          const cellOrigins = new Map<string, string[]>();
          [
            { col: 'MASA', val: masaCol },
            { col: 'KURIKULUM', val: kuriCol },
            { col: 'HEM', val: hemCol },
            { col: 'KOKURIKULUM', val: kokoCol },
          ].forEach(({ col, val }) => {
            if (val) {
              const list = cellOrigins.get(val) || [];
              list.push(col);
              cellOrigins.set(val, list);
            }
          });

          cellOrigins.forEach((cols, cellText) => {
            const upperFull = cellText.toUpperCase();
            const isHoliday = [
              'CUTI', 'CUTU', 'GOOD FRIDAY', 'EASTER', 'CHING MING',
              'HARI RAYA', 'WESAK', 'DRAGON BOAT', 'HARI SARAWAK',
              'MAULIDUR', 'MOON CAKE', 'HARI MALAYSIA', 'DEEPAVALI',
              'HARI KEPUTERAAN', 'HARI KEBANGSAAN'
            ].some((k) => upperFull.includes(k));

            if (isHoliday) {
              const cleanHoliday = cellText
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
                .join(' ');
              const docId = scopedDocId(
                activeSchoolCode,
                `takwim_${dateStr}_${cleanHoliday.replace(/[^A-Z0-9]/gi, '_').slice(0, 35)}`
              );
              extractedMap.set(docId, {
                id: docId,
                schoolCode: activeSchoolCode,
                title: cleanHoliday,
                description: `Cuti Takwim Sekolah (${sheetName})`,
                domain: 'CUTI',
                category: 'AKTIVITI',
                source: 'TAKWIM_UPLOAD',
                mingguPersekolahan: mingguNum,
                dueDate: dateStr,
                tindakanLabel: 'WARGA SEKOLAH',
                priority: 'BIASA',
                targetType: 'SEMUA_GURU',
                targetTeacherIds: [],
                completions: {},
                whatsappLogs: {},
                createdByTeacherId: myTeacherId,
                createdByName: resolvedCurrentTeacher.fullName || 'Pentadbir (Import Takwim)',
                createdAt: new Date().toISOString(),
              });
            } else {
              cellText
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
                .forEach((line) => {
                  const uLine = line.toUpperCase();
                  let dom: MaklumanDomain = 'KURIKULUM';
                  if (uLine.includes('KOKURIKULUM') || uLine.includes('SUKAN') || uLine.includes('MERENTAS DESA')) {
                    dom = 'KOKURIKULUM';
                  } else if (
                    uLine.includes('MESYUARAT HEM') ||
                    uLine.includes('PENDAFTARAN') ||
                    uLine.includes('SPBT') ||
                    uLine.includes('3K') ||
                    uLine.includes('DISIPLIN')
                  ) {
                    dom = 'HEM';
                  } else if (uLine.includes('MESYUARAT STAF') || uLine.includes('PENGURUSAN SEKOLAH')) {
                    dom = 'PENTADBIRAN';
                  } else if (
                    uLine.includes('KURIKULUM') ||
                    uLine.includes('PANITIA') ||
                    uLine.includes('TRANSISI') ||
                    uLine.includes('ORIENTASI') ||
                    uLine.includes('MINGGU PERTAMA') ||
                    uLine.includes('UASA') ||
                    uLine.includes('PBD')
                  ) {
                    dom = 'KURIKULUM';
                  } else if (cols.length === 1 && (cols[0] === 'HEM' || cols[0] === 'KOKURIKULUM' || cols[0] === 'KURIKULUM')) {
                    dom = cols[0] as MaklumanDomain;
                  }

                  let cat: MaklumanCategory = 'AKTIVITI';
                  if (uLine.includes('MESYUARAT') || uLine.includes('TAKLIMAT') || uLine.includes('PLC')) {
                    cat = 'MESYUARAT';
                  } else if (uLine.includes('KURSUS') || uLine.includes('BENGKEL') || uLine.includes('LDP')) {
                    cat = 'KURSUS';
                  } else if (uLine.includes('PERTANDINGAN') || uLine.includes('KEJOHANAN')) {
                    cat = 'PERTANDINGAN';
                  }

                  const docId = scopedDocId(
                    activeSchoolCode,
                    `takwim_${dateStr}_${line.replace(/[^A-Z0-9]/gi, '_').slice(0, 35)}`
                  );
                  extractedMap.set(docId, {
                    id: docId,
                    schoolCode: activeSchoolCode,
                    title: line,
                    description: tindakanCol && tindakanCol !== cellText ? `Tindakan: ${tindakanCol}` : `Aktiviti Takwim ${actualYear}`,
                    domain: dom,
                    category: cat,
                    source: 'TAKWIM_UPLOAD',
                    mingguPersekolahan: mingguNum,
                    dueDate: dateStr,
                    tindakanLabel: tindakanCol && tindakanCol !== cellText ? tindakanCol : 'SEMUA GURU',
                    priority: cat === 'MESYUARAT' ? 'TINGGI' : 'SEDERHANA',
                    targetType: 'SEMUA_GURU',
                    targetTeacherIds: [],
                    completions: {},
                    whatsappLogs: {},
                    createdByTeacherId: myTeacherId,
                    createdByName: resolvedCurrentTeacher.fullName || 'Pentadbir (Import Takwim)',
                    createdAt: new Date().toISOString(),
                  });
                });
            }
          });
        }
      });

      const records = Array.from(extractedMap.values());
      const CHUNK_SIZE = 450;
      for (let i = 0; i < records.length; i += CHUNK_SIZE) {
        const chunk = records.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((rec) => {
          batch.set(doc(db, 'makluman_tasks', rec.id), rec, { merge: true });
        });
        await batch.commit();
      }

      addToast(
        `Berjaya memuat naik Takwim! ${records.filter((r) => r.domain !== 'CUTI').length} aktiviti/mesyuarat & ${records.filter((r) => r.domain === 'CUTI').length} rekod cuti telah diselaraskan.`,
        'success'
      );
    } catch (err: any) {
      console.error('Takwim import error:', err);
      addToast(`Gagal membaca fail Takwim: ${err.message}`, 'warning');
    } finally {
      setUploadingTakwim(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // 3. Domain Activity Counters (Kurikulum, HEM, Kokurikulum, Pentadbiran)
  const domainCounters = useMemo(() => {
    const stats: Record<
      MaklumanDomain,
      { total: number; fromTakwim: number; fromAdHoc: number; completedByMe: number }
    > = {
      KURIKULUM: { total: 0, fromTakwim: 0, fromAdHoc: 0, completedByMe: 0 },
      HEM: { total: 0, fromTakwim: 0, fromAdHoc: 0, completedByMe: 0 },
      KOKURIKULUM: { total: 0, fromTakwim: 0, fromAdHoc: 0, completedByMe: 0 },
      PENTADBIRAN: { total: 0, fromTakwim: 0, fromAdHoc: 0, completedByMe: 0 },
      CUTI: { total: 0, fromTakwim: 0, fromAdHoc: 0, completedByMe: 0 },
    };

    items.forEach((item) => {
      const dom = item.domain || 'KURIKULUM';
      if (!stats[dom]) return;
      stats[dom].total++;
      if (item.source === 'TAKWIM_UPLOAD') {
        stats[dom].fromTakwim++;
      } else {
        stats[dom].fromAdHoc++;
      }
      if (item.completions?.[myTeacherId]?.completed) {
        stats[dom].completedByMe++;
      }
    });

    return stats;
  }, [items, myTeacherId]);

  const isTaskAssignedToTeacher = (item: MaklumanTaskItem, teacherId: string): boolean => {
    // 1. If assigned to all teachers / whole school
    if (item.targetType === 'SEMUA_GURU') return true;

    const myName = (resolvedCurrentTeacher.fullName || '').trim().toUpperCase();
    const myEmail = (resolvedCurrentTeacher.email || '').trim().toLowerCase();
    const mySubRole = ((resolvedCurrentTeacher.subRole || '') as string).toUpperCase();
    const isPrincipalUser =
      isPrincipalOrAdmin ||
      mySubRole === 'GB' ||
      resolvedCurrentTeacher.role === 'PRINCIPAL' ||
      myName.includes('GURU BESAR') ||
      (isLegacySchool && (myName.includes('TEO YANG MING') || myEmail.includes('sjkcchb2026')));

    // 2. Guru Besar (GB) has universal oversight: sees all makluman across all domains
    if (isPrincipalUser) {
      return true;
    }

    // 3. Domain Supervisory Oversight for Penolong Kanan:
    // PKP: Pentadbiran & Kurikulum
    if (mySubRole === 'PKP' && (item.domain === 'PENTADBIRAN' || item.domain === 'KURIKULUM')) {
      return true;
    }
    // PKHEM: Hal Ehwal Murid
    if (mySubRole === 'PKHEM' && item.domain === 'HEM') {
      return true;
    }
    // PKKK: Kokurikulum & Koakademik
    if (mySubRole === 'PKKK' && (item.domain === 'KOKURIKULUM' || (item as any).domain === 'KOAKADEMIK')) {
      return true;
    }

    const targetIds = item.targetTeacherIds || [];
    const supervisorIds = item.supervisorTeacherIds || [];

    // 4. Direct ID match in targetTeacherIds, supervisorTeacherIds, or creator (e.g. PO)
    if (
      targetIds.includes(teacherId) ||
      supervisorIds.includes(teacherId) ||
      (teacherId && item.createdByTeacherId === teacherId)
    ) {
      return true;
    }

    // 5. Match against known aliases in activeTeachers (e.g. UID vs personnelId vs email)
    const matchingProfiles = activeTeachers.filter((t) => {
      if (t.teacherId === teacherId) return true;
      if (myEmail && t.email && t.email.toLowerCase() === myEmail) return true;
      if (myName && t.fullName && t.fullName.trim().toUpperCase() === myName) return true;
      return false;
    });

    for (const p of matchingProfiles) {
      if (targetIds.includes(p.teacherId) || supervisorIds.includes(p.teacherId)) return true;
    }

    // 6. Match against `invitedTeachers` or `targetTeachers` arrays from AI Setiausaha Memos
    const invitedArr: Array<{ teacherId?: string; teacherName?: string }> = Array.isArray(
      (item as any).invitedTeachers
    )
      ? (item as any).invitedTeachers
      : [];
    const targetNamesArr: string[] = Array.isArray((item as any).targetTeachers)
      ? (item as any).targetTeachers
      : [];

    if (
      myName &&
      (invitedArr.some((inv) => String(inv?.teacherName || '').trim().toUpperCase() === myName) ||
        targetNamesArr.some((tn) => String(tn || '').trim().toUpperCase() === myName))
    ) {
      return true;
    }

    // 7. Name and Action Directive Matching in tindakanLabel, title, description
    const searchCorpus = `${item.tindakanLabel || ''} ${item.title || ''} ${item.description || ''}`.toUpperCase();

    // Check full name match
    if (myName && myName.length >= 3 && searchCorpus.includes(myName)) {
      return true;
    }

    for (const p of matchingProfiles) {
      const pName = (p.fullName || '').trim().toUpperCase();
      if (pName && pName.length >= 3 && searchCorpus.includes(pName)) {
        return true;
      }
    }

    // Chinese / Malay name tokens (e.g. "TEO" and "MING")
    if (myName) {
      const parts = myName.split(/\s+/).filter((p) => p.length >= 3);
      if (parts.length >= 2) {
        const matches = parts.filter((p) => searchCorpus.includes(p));
        if (matches.length >= 2) return true;
      }
    }

    return false;
  };

  const myTasks = useMemo(() => {
    return items.filter((item) => isTaskAssignedToTeacher(item, myTeacherId));
  }, [items, myTeacherId, activeTeachers, resolvedCurrentTeacher, isPrincipalOrAdmin]);

  // Horizon Counts (Excluding CUTI from overdue count so holidays don't trigger overdue warnings)
  const myHorizonCounts = useMemo(() => {
    let hariIni = 0;
    let esok = 0;
    let mingguIni = 0;
    let bulanIni = 0;
    let tertunggak = 0;

    myTasks.forEach((t) => {
      const comp = t.completions?.[myTeacherId]?.completed || false;
      const isHoliday = t.domain === 'CUTI';
      if (!comp && !isHoliday && t.dueDate < todayStr) {
        tertunggak++;
      }
      if (t.dueDate === todayStr) hariIni++;
      if (t.dueDate === tomorrowStr) esok++;
      if (t.dueDate >= todayStr && t.dueDate <= weekEndStr) mingguIni++;
      if (t.dueDate.startsWith(currentMonthPrefix)) bulanIni++;
    });

    return { hariIni, esok, mingguIni, bulanIni, tertunggak };
  }, [myTasks, myTeacherId, todayStr, tomorrowStr, weekEndStr, currentMonthPrefix]);

  const filteredMyTasks = useMemo(() => {
    return myTasks.filter((t) => {
      const isDone = t.completions?.[myTeacherId]?.completed || false;
      const isHoliday = t.domain === 'CUTI';

      if (timeHorizon === 'TERTUNGGAK' && (isDone || isHoliday || t.dueDate >= todayStr)) return false;
      if (timeHorizon === 'HARI_INI' && t.dueDate !== todayStr) return false;
      if (timeHorizon === 'ESOK' && t.dueDate !== tomorrowStr) return false;
      if (timeHorizon === 'MINGGU_INI' && (t.dueDate < todayStr || t.dueDate > weekEndStr)) return false;
      if (timeHorizon === 'BULAN_INI' && !t.dueDate.startsWith(currentMonthPrefix)) return false;

      if (domainFilter !== 'ALL' && (t.domain || 'KURIKULUM') !== domainFilter) return false;

      // Smart category matching:
      // If task is from Surat Masuk (e.g. [HADIR], [UNTUK TINDAKAN], [SILA URUS], [HANTAR LAPORAN]), allow it under relevant categories
      if (categoryFilter !== 'ALL') {
        if (t.category !== categoryFilter) {
          const isSuratTask =
            t.title.includes('[HADIR') ||
            t.title.includes('[SURAT MASUK') ||
            t.title.includes('[UNTUK TINDAKAN') ||
            t.title.includes('[SILA URUS') ||
            t.title.includes('[HANTAR LAPORAN') ||
            t.title.includes('[SILA BINCANG') ||
            t.title.includes('[UNTUK DIPAMERKAN');

          if (!isSuratTask) {
            return false;
          }
        }
      }

      if (
        searchQuery.trim() &&
        !t.title.toLowerCase().includes(searchQuery.toLowerCase()) &&
        !(t.description || '').toLowerCase().includes(searchQuery.toLowerCase()) &&
        !(t.tindakanLabel || '').toLowerCase().includes(searchQuery.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [
    myTasks,
    myTeacherId,
    timeHorizon,
    domainFilter,
    categoryFilter,
    searchQuery,
    todayStr,
    tomorrowStr,
    weekEndStr,
    currentMonthPrefix,
  ]);

  // Toggle Completion
  const handleToggleCompletion = async (item: MaklumanTaskItem, targetTeacherId: string) => {
    try {
      const currentComp = item.completions?.[targetTeacherId];
      const nextCompleted = !currentComp?.completed;
      const nowIso = new Date().toISOString();
      const nowDateStr = getMalaysiaDateStr(0);
      const lateDays = Math.max(0, diffDays(nowDateStr, item.dueDate));
      const isLate = nowDateStr > item.dueDate;

      const updatedCompletions = { ...(item.completions || {}) };
      if (nextCompleted) {
        updatedCompletions[targetTeacherId] = {
          completed: true,
          completedAt: nowIso,
          completedDateStr: nowDateStr,
          isLate,
          daysLate: lateDays,
        };
      } else {
        delete updatedCompletions[targetTeacherId];
      }

      await updateDoc(doc(db, 'makluman_tasks', item.id), {
        completions: updatedCompletions,
      });

      addToast(
        nextCompleted
          ? isLate
            ? `Ditandakan selesai (Direkod lewat ${lateDays} hari).`
            : 'Syabas! Ditandakan selesai mengikut masa.'
          : 'Tanda selesai telah dibatalkan.',
        nextCompleted ? (isLate ? 'warning' : 'success') : 'info'
      );
    } catch (err: any) {
      addToast(`Ralat menyimpan status: ${err.message}`, 'warning');
    }
  };

  // Send WhatsApp Reminder & Record Audit Trail
  const handleSendWhatsAppReminder = async (
    item: MaklumanTaskItem,
    teacher: TeacherProfile,
    noteType: 'REMINDER' | 'OVERDUE_WARN'
  ) => {
    const cleanPhone = formatWhatsAppPhone(teacher.phone);
    if (!cleanPhone) {
      addToast(
        `Tiada nombor telefon bagi ${teacher.fullName}. Sila kemas kini di Senarai Kakitangan.`,
        'warning'
      );
      return;
    }

    const schoolName = schoolProfile?.schoolName || tenantSchoolName;
    const domLabel = DOMAIN_META[item.domain || 'KURIKULUM'].label;
    const catLabel = CATEGORY_META[item.category].label;
    const lateDays = Math.max(0, diffDays(todayStr, item.dueDate));

    const messageLines =
      noteType === 'OVERDUE_WARN'
        ? [
            `*[NOTIS TERTUNGGAK iSEPADU — ${schoolName}]*`,
            `Selamat sejahtera Cikgu *${teacher.fullName}*,`,
            ``,
            `Sistem mengesan perkara berikut telah *melepasi tarikh akhir (${lateDays} hari lewat)* dan masih belum ditandakan selesai:`,
            `📌 *Perkara:* ${item.title}`,
            `🏛️ *Komponen:* ${domLabel} (${catLabel})`,
            `📅 *Tarikh Akhir:* ${item.dueDate}${item.dueTime ? ` (${item.dueTime})` : ''}`,
            `📝 *Tindakan/Butiran:* ${item.tindakanLabel || item.description || '-'}`,
            ``,
            `Mohon ambil tindakan segera dan tandakan selesai (✔) dalam Paparan Makluman iSEPADU. Rekod ketepatan masa ini disimpan secara automatik sebagai bukti penilaian tahunan. Terima kasih.`,
          ]
        : [
            `*[PERINGATAN TAKWIM & MAKLUMAN iSEPADU — ${schoolName}]*`,
            `Selamat sejahtera Cikgu *${teacher.fullName}*,`,
            ``,
            `Berikut adalah peringatan mesra bagi aktiviti/mesyuarat/tugasan sekolah:`,
            `📌 *Perkara:* ${item.title}`,
            `🏛️ *Komponen:* ${domLabel} (${catLabel})`,
            `📅 *Tarikh / Masa:* ${item.dueDate}${item.dueTime ? ` (${item.dueTime})` : ''}`,
            item.location ? `📍 *Lokasi:* ${item.location}` : '',
            `👥 *Tindakan:* ${item.tindakanLabel || item.description || '-'}`,
            ``,
            `Sila tandakan selesai (✔) dalam Paparan Makluman iSEPADU sebaik sahaja selesai. Terima kasih!`,
          ].filter(Boolean);

    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageLines.join('\n'))}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');

    try {
      const existingLog = item.whatsappLogs?.[teacher.teacherId] || {
        count: 0,
        lastSentAt: '',
        lastSentBy: '',
        history: [],
      };
      const nowIso = new Date().toISOString();
      const senderName = resolvedCurrentTeacher.fullName || 'Guru Besar / Pentadbir';

      const updatedLogs = {
        ...(item.whatsappLogs || {}),
        [teacher.teacherId]: {
          count: existingLog.count + 1,
          lastSentAt: nowIso,
          lastSentBy: senderName,
          history: [
            ...(existingLog.history || []),
            { sentAt: nowIso, sentBy: senderName, noteType },
          ],
        },
      };

      await updateDoc(doc(db, 'makluman_tasks', item.id), {
        whatsappLogs: updatedLogs,
      });

      addToast(`Peringatan WhatsApp kepada ${teacher.fullName} telah direkodkan.`, 'success');
    } catch (err) {
      console.error('Error logging WhatsApp reminder:', err);
    }
  };

  // Direct WhatsApp Send Handler
  const handleSendDirectWhatsApp = () => {
    if (!directWaTeacher) return;
    const cleanPhone = formatWhatsAppPhone(directWaTeacher.phone);
    if (!cleanPhone) {
      addToast(`Tiada nombor telefon bagi ${directWaTeacher.fullName}.`, 'warning');
      return;
    }
    const schoolName = schoolProfile?.schoolName || tenantSchoolName;
    const fullText = [
      directWaMessage.trim(),
      ``,
      `— _Pentadbiran ${schoolName} melalui iSEPADU_`,
    ].join('\n');

    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(fullText)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    setDirectWaTeacher(null);
    setDirectWaMessage('');
    addToast('Mesej WhatsApp dibuka.', 'success');
  };

  // Create Ad-Hoc / Temporary Meeting or Activity
  const handleCreateMakluman = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;

    try {
      const newId = scopedDocId(activeSchoolCode, `adhoc_${Date.now()}`);
      const payload: MaklumanTaskItem = {
        id: newId,
        schoolCode: activeSchoolCode,
        title: formTitle.trim(),
        description: formDesc.trim(),
        domain: formDomain,
        category: formCategory,
        source: 'AD_HOC',
        dueDate: formDueDate,
        dueTime: formDueTime,
        location: formLocation.trim(),
        tindakanLabel: formTindakan.trim() || 'SEMUA GURU',
        priority: formPriority,
        targetType: formTargetType,
        targetTeacherIds: formTargetType === 'SEMUA_GURU' ? [] : formSelectedTeachers,
        completions: {},
        whatsappLogs: {},
        createdByTeacherId: myTeacherId,
        createdByName: resolvedCurrentTeacher.fullName || 'Guru / Pentadbir',
        createdAt: new Date().toISOString(),
      };

      await setDoc(doc(db, 'makluman_tasks', newId), payload);
      setIsModalOpen(false);
      setFormTitle('');
      setFormDesc('');
      addToast(
        `Aktiviti / Mesyuarat (${DOMAIN_META[formDomain].label}) berjaya ditambah ke dalam Makluman!`,
        'success'
      );
    } catch (err: any) {
      addToast(`Gagal menambah rekod: ${err.message}`, 'warning');
    }
  };

  // Principal Overdue & PBPPP Compliance Evidence Stats
  const teacherComplianceStats = useMemo(() => {
    return activeTeachers.map((teacher) => {
      const assignedItems = items.filter(
        (item) => item.domain !== 'CUTI' && isTaskAssignedToTeacher(item, teacher.teacherId)
      );
      let completedOnTime = 0;
      let completedLate = 0;
      let overduePending = 0;
      let totalWaReminders = 0;

      const overdueList: { item: MaklumanTaskItem; daysLate: number; waCount: number }[] = [];

      assignedItems.forEach((item) => {
        const comp = item.completions?.[teacher.teacherId];
        const waLog = item.whatsappLogs?.[teacher.teacherId];
        if (waLog?.count) totalWaReminders += waLog.count;

        if (comp?.completed) {
          if (comp.isLate) completedLate++;
          else completedOnTime++;
        } else if (item.dueDate < todayStr) {
          overduePending++;
          overdueList.push({
            item,
            daysLate: diffDays(todayStr, item.dueDate),
            waCount: waLog?.count || 0,
          });
        }
      });

      const totalEvaluated = completedOnTime + completedLate + overduePending;
      const complianceScore =
        totalEvaluated === 0
          ? 100
          : Math.round(((completedOnTime * 1.0 + completedLate * 0.6) / totalEvaluated) * 100);

      return {
        teacher,
        totalAssigned: assignedItems.length,
        completedOnTime,
        completedLate,
        overduePending,
        totalWaReminders,
        complianceScore,
        overdueList,
      };
    });
  }, [activeTeachers, items, todayStr]);

  // Compute Staff Birthdays from NRIC (First 6 Digits)
  const staffBirthdays = useMemo(() => {
    return filterStaffBirthdays(activeTeachers);
  }, [activeTeachers]);

  const sendBirthdayWhatsApp = (bday: StaffBirthdayInfo) => {
    const cleanPhone = formatWhatsAppPhone(bday.phone);
    if (!cleanPhone) {
      addToast(`Tiada nombor telefon bagi ${bday.fullName}. Sila kemas kini di Profil Guru.`, 'warning');
      return;
    }
    const schoolName = schoolProfile?.schoolName || tenantSchoolName;
    const text = `*[UCAPAN HARI LAHIR — ${schoolName}]*\n\nSelamat Hari Lahir Cikgu *${bday.fullName}*! 🎂🎉\n\nSemoga dipanjangkan umur, dimurahkan rezeki, dikurniakan kesihatan yang berpanjangan dan sentiasa ceria bersama keluarga serta seluruh warga sekolah.\n\nIkhlas daripada Guru Besar & Warga ${schoolName}.`;
    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="flex-1 flex flex-col gap-6 w-full max-w-none font-sans">
      {/* Fallback Internal Toast Notification */}
      {internalToast && (
        <div
          className={`fixed bottom-6 right-6 z-50 p-4 rounded-2xl shadow-2xl border text-xs font-bold flex items-center gap-2 animate-bounce ${
            internalToast.type === 'success'
              ? 'bg-emerald-950 border-emerald-600 text-emerald-200'
              : internalToast.type === 'warning'
              ? 'bg-amber-950 border-amber-600 text-amber-200'
              : 'bg-blue-950 border-blue-600 text-blue-200'
          }`}
        >
          {internalToast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          )}
          <span>{internalToast.msg}</span>
        </div>
      )}

      {/* Top Header & Takwim Upload / Ad-Hoc Controls */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              Takwim Sekolah & Pembantu Makluman iSEPADU
            </span>
            <span className="text-xs text-slate-400 font-mono">Hari Ini: {todayStr}</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white mt-1 flex items-center gap-2.5">
            <Bell className="w-6 h-6 text-indigo-400" />
            <span>Paparan Makluman, Takwim & Pemantauan Tugas</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Menyelaras aktiviti Takwim Tahunan serta mesyuarat/program tambahan (Ad-Hoc) mengikut komponen Kurikulum, HEM dan Kokurikulum.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Hidden File Input for TAKWIM 2027.xlsx Upload */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleTakwimExcelUpload}
            className="hidden"
          />

          {/* Upload Takwim Excel Button (Principal & PKs) */}
          {isPrincipalOrAdmin && (
            <button
              type="button"
              disabled={uploadingTakwim}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-2xl text-xs font-bold uppercase tracking-wider transition shadow-lg shadow-emerald-600/25 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{uploadingTakwim ? 'Memproses Takwim...' : 'Muat Naik Takwim (.xlsx)'}</span>
            </button>
          )}

          {/* Add Ad-Hoc Meeting / Activity Button (All Teachers, PKs & GB) */}
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl text-xs font-bold uppercase tracking-wider transition shadow-lg shadow-indigo-600/25 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>+ Mesyuarat / Aktiviti Baharu</span>
          </button>

          {/* View Switcher for Principal / Admin */}
          {isPrincipalOrAdmin && (
            <div className="flex bg-slate-950 p-1 rounded-2xl border border-slate-800">
              <button
                onClick={() => setViewMode('PEMBANTU_SAYA')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  viewMode === 'PEMBANTU_SAYA'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Senarai Makluman
              </button>
              <button
                onClick={() => setViewMode('PEMANTAUAN_GB')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer ${
                  viewMode === 'PEMANTAUAN_GB'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-400 hover:text-rose-300'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Radar & Bukti PBPPP</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 🎂 PERINGATAN HARI LAHIR GURU & STAF (GURU BESAR & PENTADBIR SEKOLAH) */}
      {/* ===================================================================== */}
      <div className="bg-gradient-to-r from-pink-950/40 via-purple-950/30 to-indigo-950/40 border border-pink-500/30 rounded-3xl p-5 shadow-xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-pink-500/20 pb-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-pink-500/20 border border-pink-500/30 text-pink-400">
              <Cake className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                  <span>🎂 Peringatan Hari Lahir Guru & Staf</span>
                </h3>
                {staffBirthdays.today.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-pink-500 text-white animate-pulse">
                    Hari Ini ({staffBirthdays.today.length})
                  </span>
                )}
              </div>
              <p className="text-[11px] text-pink-200/70">
                Dikesan automatik melalui 6 digit pertama Kad Pengenalan (NRIC) dalam Profil Guru.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-xl bg-slate-950/80 border border-pink-500/30 text-xs font-mono text-pink-300 font-bold">
              Bulan Ini: {staffBirthdays.thisMonth.length} Orang
            </span>
            {staffBirthdays.thisMonth.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAllMonthBirthdays(!showAllMonthBirthdays)}
                className="px-3 py-1 rounded-xl bg-pink-600/20 hover:bg-pink-600 text-pink-200 hover:text-white border border-pink-500/40 text-xs font-bold transition cursor-pointer"
              >
                {showAllMonthBirthdays ? 'Tutup Senarai' : 'Lihat Semua'}
              </button>
            )}
          </div>
        </div>

        {/* 1. Today's Birthday Banner */}
        {staffBirthdays.today.length > 0 && (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-pink-600/30 to-amber-600/30 border border-pink-400/50 space-y-3">
            <div className="flex items-center gap-2 text-amber-300 font-black text-xs uppercase tracking-wider">
              <Gift className="w-4 h-4 animate-bounce" />
              <span>Hari Lahir Hari Ini! Selamat Ulang Tahun Kelahiran! 🎉</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {staffBirthdays.today.map((b, idx) => (
                <div
                  key={`${b.teacherId}_today_${idx}`}
                  className="bg-slate-950/80 border border-pink-500/40 rounded-xl p-3 flex items-center justify-between gap-3 shadow-md"
                >
                  <div>
                    <div className="font-extrabold text-white text-xs">{b.fullName}</div>
                    <div className="text-[10px] text-pink-300 font-mono mt-0.5">
                      {b.formattedBirthDate} · Genap {b.ageThisYear} Tahun
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => sendBirthdayWhatsApp(b)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-600/30 transition cursor-pointer shrink-0"
                    title="Hantar Ucapan Melalui WhatsApp"
                  >
                    <Heart className="w-3.5 h-3.5 fill-current" />
                    <span>WhatsApp Ucapan</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 2. Upcoming 7 Days */}
        {staffBirthdays.upcoming7Days.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-bold text-pink-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Akan Datang (7 Hari Lagi):</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {staffBirthdays.upcoming7Days.map((b, idx) => (
                <div
                  key={`${b.teacherId}_upcoming_${idx}`}
                  className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white text-xs truncate">{b.fullName}</div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      {b.formattedBirthDate.split(' ')[0]} (Lagi {b.daysUntilBirthday} hari)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => sendBirthdayWhatsApp(b)}
                    className="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 text-[10px] font-bold transition cursor-pointer shrink-0"
                  >
                    WA
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. All Birthdays This Month */}
        {(showAllMonthBirthdays || (staffBirthdays.today.length === 0 && staffBirthdays.upcoming7Days.length === 0)) && (
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-bold text-slate-300 flex items-center justify-between">
              <span>Senarai Hari Lahir Bulan Ini:</span>
              <span className="font-mono text-pink-400">{staffBirthdays.thisMonth.length} Guru / Staf</span>
            </div>
            {staffBirthdays.thisMonth.length === 0 ? (
              <div className="text-xs text-slate-500 italic py-2">
                Tiada guru atau staf menyambut hari lahir pada bulan ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {staffBirthdays.thisMonth.map((b, idx) => (
                  <div
                    key={`${b.teacherId}_month_${idx}`}
                    className={`rounded-xl p-2.5 flex items-center justify-between gap-2 border ${
                      b.isBirthdayToday
                        ? 'bg-pink-950/50 border-pink-500/50'
                        : 'bg-slate-950/50 border-slate-800/80'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-white text-xs truncate">{b.fullName}</div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] text-pink-300/80 font-mono">
                          {b.formattedBirthDate.split(' ')[0]} ({b.ageThisYear} tahun)
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold ${
                            b.isBirthdayToday
                              ? 'bg-pink-500 text-white'
                              : b.statusLabel.startsWith('Telah Berlalu')
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          }`}
                        >
                          {b.statusLabel}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => sendBirthdayWhatsApp(b)}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-emerald-600 text-slate-300 hover:text-white text-[10px] font-bold transition cursor-pointer shrink-0"
                    >
                      WA
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* DOMAIN COUNTER CARDS (KURIKULUM / HEM / KOKURIKULUM / PENTADBIRAN)     */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {(['KURIKULUM', 'HEM', 'KOKURIKULUM', 'PENTADBIRAN', 'CUTI'] as MaklumanDomain[]).map(
          (dom) => {
            const meta = DOMAIN_META[dom];
            const stat = domainCounters[dom];
            const isSelected = domainFilter === dom;

            return (
              <button
                key={dom}
                type="button"
                onClick={() => {
                  const nextDom = isSelected ? 'ALL' : dom;
                  setDomainFilter(nextDom);
                  if (nextDom !== 'ALL') {
                    setTimeHorizon('SEMUA');
                  }
                }}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? `${meta.bgClass} ${meta.borderClass} ring-2 ring-indigo-400`
                    : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-extrabold uppercase ${meta.colorClass}`}>
                    {meta.label}
                  </span>
                  <span className="text-xl font-black text-white font-mono">{stat.total}</span>
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>Takwim: {stat.fromTakwim}</span>
                  <span>Tambahan: {stat.fromAdHoc}</span>
                  {dom !== 'CUTI' && (
                    <span className="text-emerald-400 font-bold">✔ {stat.completedByMe}</span>
                  )}
                </div>
              </button>
            );
          }
        )}
      </div>

      {/* ===================================================================== */}
      {/* VIEW 1: TEACHER ASSISTANT & TAKWIM CHECKLIST                          */}
      {/* ===================================================================== */}
      {viewMode === 'PEMBANTU_SAYA' && (
        <div className="space-y-5">
          {/* Time Horizon Filter Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { id: 'HARI_INI' as TimeHorizonFilter, label: 'Hari Ini', count: myHorizonCounts.hariIni },
              { id: 'ESOK' as TimeHorizonFilter, label: 'Esok', count: myHorizonCounts.esok },
              { id: 'MINGGU_INI' as TimeHorizonFilter, label: 'Minggu Ini', count: myHorizonCounts.mingguIni },
              { id: 'BULAN_INI' as TimeHorizonFilter, label: 'Bulan Ini', count: myHorizonCounts.bulanIni },
              {
                id: 'TERTUNGGAK' as TimeHorizonFilter,
                label: 'Tertunggak!',
                count: myHorizonCounts.tertunggak,
                alert: myHorizonCounts.tertunggak > 0,
              },
              { id: 'SEMUA' as TimeHorizonFilter, label: 'Semua Takwim', count: myTasks.length },
            ].map((h) => (
              <button
                key={h.id}
                onClick={() => setTimeHorizon(h.id)}
                className={`px-3.5 py-3 rounded-2xl border text-left transition cursor-pointer flex items-center justify-between ${
                  timeHorizon === h.id
                    ? 'bg-indigo-600 text-white border-indigo-400 shadow-md'
                    : h.alert
                    ? 'bg-rose-950/50 border-rose-500/50 text-rose-300'
                    : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <span className="text-xs font-extrabold">{h.label}</span>
                <span className="text-sm font-black font-mono px-2 py-0.5 rounded-lg bg-black/25">
                  {h.count}
                </span>
              </button>
            ))}
          </div>

          {/* Category Filter & Search */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setCategoryFilter('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  categoryFilter === 'ALL'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                Semua Jenis
              </button>
              {(Object.keys(CATEGORY_META) as MaklumanCategory[]).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {CATEGORY_META[cat].label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Cari aktiviti / panitia / tindakan..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* List of Items */}
          <div className="space-y-3">
            {loading ? (
              <div className="p-12 text-center text-slate-400 text-xs font-mono">
                Memuatkan data Takwim & Makluman...
              </div>
            ) : filteredMyTasks.length === 0 ? (
              <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-8 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto opacity-80" />
                <p className="text-sm font-bold text-slate-200">
                  Tiada rekod dalam penapis masa/komponen ini.
                </p>
                {myTasks.length > 0 ? (
                  <div className="space-y-2 pt-1">
                    <p className="text-xs text-amber-300">
                      Terdapat <strong>{myTasks.length}</strong> aktiviti / tugasan untuk anda di bawah kategori atau penapis lain.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setDomainFilter('ALL');
                        setCategoryFilter('ALL');
                        setTimeHorizon('BULAN_INI');
                        setSearchQuery('');
                      }}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                    >
                      Papar Semua ({myTasks.length} Rekod Saya)
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Anda boleh memuat naik fail TAKWIM 2027.xlsx atau menambah mesyuarat/aktiviti secara terus.
                  </p>
                )}
              </div>
            ) : (
              filteredMyTasks.map((item) => {
                const myComp = item.completions?.[myTeacherId];
                const isDone = myComp?.completed || false;
                const isHoliday = item.domain === 'CUTI';
                const isOverdue = !isDone && !isHoliday && item.dueDate < todayStr;
                const lateDays = isOverdue ? diffDays(todayStr, item.dueDate) : 0;
                const domMeta = DOMAIN_META[item.domain || 'KURIKULUM'];
                const CatIcon = CATEGORY_META[item.category].icon;

                return (
                  <div
                    key={item.id}
                    className={`p-5 rounded-3xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                      isHoliday
                        ? 'bg-rose-950/15 border-rose-500/25'
                        : isDone
                        ? 'bg-slate-900/40 border-slate-800/60 opacity-75'
                        : isOverdue
                        ? 'bg-rose-950/25 border-rose-500/40 shadow-lg'
                        : 'bg-slate-900 border-slate-800 hover:border-indigo-500/40'
                    }`}
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      {!isHoliday && (
                        <button
                          type="button"
                          onClick={() => handleToggleCompletion(item, myTeacherId)}
                          className={`mt-1 w-7 h-7 rounded-xl flex items-center justify-center shrink-0 border-2 transition-all cursor-pointer ${
                            isDone
                              ? 'bg-emerald-600 border-emerald-500 text-white'
                              : isOverdue
                              ? 'bg-rose-950 border-rose-400 text-transparent'
                              : 'bg-slate-950 border-slate-600 hover:border-indigo-400 text-transparent'
                          }`}
                          title={isDone ? 'Batal tanda selesai' : 'Tandakan selesai (✔)'}
                        >
                          <Check className="w-4 h-4 stroke-[3]" />
                        </button>
                      )}

                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Domain Badge (Kurikulum / HEM / Kokurikulum) */}
                          <span
                            className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase border ${domMeta.bgClass} ${domMeta.colorClass} ${domMeta.borderClass}`}
                          >
                            {domMeta.label}
                          </span>

                          {/* Category Badge */}
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase border flex items-center gap-1 ${CATEGORY_META[item.category].badgeClass}`}
                          >
                            <CatIcon className="w-3 h-3" />
                            <span>{CATEGORY_META[item.category].label}</span>
                          </span>

                          {/* Source Tag: Takwim vs Ad-Hoc */}
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-mono">
                            {item.source === 'TAKWIM_UPLOAD'
                              ? `Takwim${item.mingguPersekolahan ? ` (M${item.mingguPersekolahan})` : ''}`
                              : 'Tambahan (Ad-Hoc)'}
                          </span>

                          <span className="text-xs font-mono font-bold text-slate-200 flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            {item.dueDate}
                            {item.dueTime && ` • ${item.dueTime}`}
                          </span>

                          {isOverdue && (
                            <span className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10px] font-black uppercase">
                              LEWAT {lateDays} HARI!
                            </span>
                          )}

                          {isDone && (
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${
                                myComp?.isLate
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              }`}
                            >
                              {myComp?.isLate
                                ? `Selesai Lewat (${myComp.daysLate} Hari)`
                                : `Selesai Ikut Masa`}
                            </span>
                          )}
                        </div>

                        <h4
                          className={`text-base font-extrabold ${
                            isDone ? 'line-through text-slate-400' : 'text-white'
                          }`}
                        >
                          {item.title}
                        </h4>

                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                          {item.tindakanLabel && (
                            <span>
                              👥 <strong className="text-slate-300">Tindakan:</strong> {item.tindakanLabel}
                            </span>
                          )}
                          {item.location && (
                            <span>
                              📍 <strong className="text-slate-300">Lokasi:</strong> {item.location}
                            </span>
                          )}
                          {item.description && <span>📝 {item.description}</span>}
                        </div>
                      </div>
                    </div>

                    {!isHoliday && resolvedCurrentTeacher && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0 self-end md:self-center">
                        {(() => {
                          const supportsKokoOpr =
                            item.category === 'PERTANDINGAN' ||
                            item.category === 'AKTIVITI' ||
                            item.domain === 'KOKURIKULUM';
                          if (!supportsKokoOpr || !onOpenKokoOPR) return null;

                          const linkedOprId = String((item as any).linkedOprId || '');
                          const normTitle = String(item.title || '').trim().toUpperCase();
                          const matchedOpr = kokoActivities.find((act) => {
                            if (linkedOprId && act.id === linkedOprId) return true;
                            if (act.linkedMaklumanTaskId && act.linkedMaklumanTaskId === item.id) {
                              return true;
                            }
                            const actTitle = String(act.programName || '').trim().toUpperCase();
                            return (
                              normTitle.length >= 6 &&
                              actTitle.length >= 6 &&
                              (actTitle === normTitle ||
                                actTitle.includes(normTitle) ||
                                normTitle.includes(actTitle))
                            );
                          });

                          const existingOprId = linkedOprId || matchedOpr?.id;
                          const isPraDraft = matchedOpr?.status === 'DRAF_PRA_PERTANDINGAN';
                          if (existingOprId && isPraDraft) {
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenKokoOPR({
                                    maklumanTaskId: item.id,
                                    openEditId: existingOprId,
                                    programName: item.title,
                                    date: item.dueDate,
                                    venue: item.location || '',
                                  })
                                }
                                className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-500/50 text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
                                title="Lengkapkan Keputusan, Sumbangan & OPR (Fasa 2)"
                              >
                                <Award className="w-3.5 h-3.5" />
                                <span>🟡 Kemas Kini OPR (Fasa 2)</span>
                              </button>
                            );
                          }
                          if (existingOprId) {
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenKokoOPR({
                                    maklumanTaskId: item.id,
                                    openOprId: existingOprId,
                                    programName: item.title,
                                    date: item.dueDate,
                                    venue: item.location || '',
                                  })
                                }
                                className="px-3 py-2 rounded-xl bg-teal-600/20 hover:bg-teal-600 text-teal-300 hover:text-white border border-teal-500/40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                                title="Buka & Cetak Poster OPR SKAS"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>✅ Lihat OPR</span>
                              </button>
                            );
                          }

                          return (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenKokoOPR({
                                  maklumanTaskId: item.id,
                                  programName: item.title,
                                  date: item.dueDate,
                                  venue: item.location || '',
                                  jenis: item.category === 'PERTANDINGAN' ? 'pertandingan' : 'aktiviti',
                                  category:
                                    item.domain === 'KURIKULUM'
                                      ? 'KURIKULUM'
                                      : item.domain === 'HEM'
                                      ? 'HEM'
                                      : 'KOKURIKULUM',
                                })
                              }
                              className="px-3 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                              title="Cipta Laporan Smart OPR (Standard 3.2 & Standard 5)"
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span>Cipta OPR</span>
                            </button>
                          );
                        })()}

                        {item.category === 'PERTANDINGAN' && (
                          <button
                            type="button"
                            onClick={() =>
                              setSppkPrefill({
                                programName: item.title,
                                date: item.dueDate,
                                masa: item.dueTime || '',
                                venue: item.location || '',
                                guruPengiring: resolvedCurrentTeacher?.fullName
                                  ? [resolvedCurrentTeacher.fullName]
                                  : undefined,
                              })
                            }
                            className="px-3 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                            title="Jana Pakej Borang SPPK 1, SPPK 2 & SPPK 3 (Auto-APDM)"
                          >
                            <ClipboardList className="w-3.5 h-3.5" />
                            <span>Borang SPPK 1-3</span>
                          </button>
                        )}

                        {item.category === 'MESYUARAT' && onOpenSetiausahaDoc && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenSetiausahaDoc({
                                  targetTab: 'MEMO',
                                  taskItem: item,
                                })
                              }
                              className="px-3 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                              title="Buka & Jana Memo Panggilan Mesyuarat dalam AI Setiausaha"
                            >
                              <span>📩 Memo</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenSetiausahaDoc({
                                  targetTab: 'MINIT',
                                  taskItem: item,
                                })
                              }
                              className="px-3 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-slate-950 border border-amber-500/40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                              title="Buka & Jana Minit Mesyuarat PKPA Bil. 2/1991 dalam AI Setiausaha"
                            >
                              <span>📝 Minit</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            handleSendWhatsAppReminder(
                              item,
                              resolvedCurrentTeacher,
                              isOverdue ? 'OVERDUE_WARN' : 'REMINDER'
                            )
                          }
                          className="px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: PRINCIPAL OVERDUE RADAR & PBPPP EVIDENCE SCORECARD            */}
      {/* ===================================================================== */}
      {viewMode === 'PEMANTAUAN_GB' && isPrincipalOrAdmin && (
        <div className="space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
            <h3 className="text-base font-black text-white uppercase tracking-wider flex items-center gap-2">
              <BarChart2 className="w-5 h-5 text-indigo-400" />
              <span>Skor Ketepatan Masa & Bukti Penilaian Akhir Tahun (PBPPP)</span>
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-950 text-slate-400 uppercase font-mono text-[10px] border-b border-slate-800">
                    <th className="py-3 px-4">Nama Guru</th>
                    <th className="py-3 px-3 text-center">Jumlah Tugas</th>
                    <th className="py-3 px-3 text-center text-emerald-400">Ikut Masa</th>
                    <th className="py-3 px-3 text-center text-amber-400">Selesai Lewat</th>
                    <th className="py-3 px-3 text-center text-rose-400">Tertunggak</th>
                    <th className="py-3 px-3 text-center">Peringatan WA</th>
                    <th className="py-3 px-3 text-center">Skor PBPPP</th>
                    <th className="py-3 px-4 text-right">Tindakan WhatsApp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {teacherComplianceStats.map((stat, idx) => (
                    <tr key={`${stat.teacher.teacherId}_${idx}`} className="hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-sans font-bold text-white">
                        <div>{stat.teacher.fullName}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {stat.teacher.phone || 'Tiada No. Tel'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-slate-200">
                        {stat.totalAssigned}
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-emerald-400">
                        {stat.completedOnTime}
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-amber-400">
                        {stat.completedLate}
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-rose-400">
                        {stat.overduePending}
                      </td>
                      <td className="py-3 px-3 text-center text-slate-300">
                        {stat.totalWaReminders}x
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className="px-2.5 py-1 rounded-lg text-xs font-black bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                          {stat.complianceScore}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => {
                            if (stat.overdueList.length > 0) {
                              handleSendWhatsAppReminder(
                                stat.overdueList[0].item,
                                stat.teacher,
                                'OVERDUE_WARN'
                              );
                            } else {
                              setDirectWaTeacher(stat.teacher);
                              setDirectWaMessage(
                                `Tahniah Cikgu ${stat.teacher.fullName}, rekod pelaksanaan tugas Takwim anda berada pada tahap ${stat.complianceScore}%.`
                              );
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{stat.overduePending > 0 ? 'WA Teguran' : 'WA Guru'}</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: ADD AD-HOC MEETING / ACTIVITY (CLASSIFIED BY DOMAIN)         */}
      {/* ===================================================================== */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-black text-white">
                Tambah Mesyuarat / Aktiviti / Tugasan Baharu (Ad-Hoc)
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateMakluman} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">
                    Komponen Utama (Kiraan Statistik)
                  </label>
                  <select
                    value={formDomain}
                    onChange={(e) => setFormDomain(e.target.value as MaklumanDomain)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white font-bold"
                  >
                    <option value="KURIKULUM">📘 KURIKULUM</option>
                    <option value="HEM">📗 HAL EHWAL MURID (HEM)</option>
                    <option value="KOKURIKULUM">📙 KOKURIKULUM</option>
                    <option value="PENTADBIRAN">🏢 PENTADBIRAN</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-300 mb-1">Jenis Aktiviti</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as MaklumanCategory)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white font-bold"
                  >
                    <option value="MESYUARAT">👥 Mesyuarat / PLC / Taklimat</option>
                    <option value="AKTIVITI">🎉 Aktiviti / Program Sekolah</option>
                    <option value="PERTANDINGAN">🏆 Pertandingan Koakademik / Sukan</option>
                    <option value="KURSUS">🎓 Kursus / Bengkel (LDP)</option>
                    <option value="TUGASAN">📋 Tugasan / Penghantaran Laporan</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">Tajuk Mesyuarat / Aktiviti</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="cth: Mesyuarat Panitia Matematik Bil. 2/2027 atau Latihan Merentas Desa"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Tarikh</label>
                  <input
                    type="date"
                    required
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Masa</label>
                  <input
                    type="time"
                    value={formDueTime}
                    onChange={(e) => setFormDueTime(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Tindakan (Sasaran)</label>
                  <input
                    type="text"
                    value={formTindakan}
                    onChange={(e) => setFormTindakan(e.target.value)}
                    placeholder="cth: SEMUA GURU / KETUA PANITIA"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Lokasi</label>
                  <input
                    type="text"
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="cth: Bilik Mesyuarat / Dewan"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">Catatan / Agenda Ringkas</label>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold shadow-lg cursor-pointer"
                >
                  Simpan & Masuk ke Makluman
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: DIRECT WHATSAPP MESSAGE (PRINCIPAL -> TEACHER)               */}
      {/* ===================================================================== */}
      {directWaTeacher && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Phone className="w-4 h-4 text-emerald-400" />
                <span>WhatsApp Kepada: {directWaTeacher.fullName}</span>
              </h3>
              <button
                onClick={() => setDirectWaTeacher(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs space-y-2">
              <p className="text-slate-400">
                No. Telefon: <strong className="text-white font-mono">{directWaTeacher.phone || 'Tiada'}</strong>
              </p>
              <textarea
                rows={4}
                value={directWaMessage}
                onChange={(e) => setDirectWaMessage(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-white text-xs"
                placeholder="Tulis mesej peringatan atau arahan rasmi kepada guru..."
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDirectWaTeacher(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSendDirectWhatsApp}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Buka WhatsApp & Hantar</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <SPPKCompetitionFormsModal
        isOpen={Boolean(sppkPrefill)}
        onClose={() => setSppkPrefill(null)}
        schoolCode={activeSchoolCode}
        schoolName={schoolProfile?.schoolName || tenantSchoolName}
        schoolLogo={schoolProfile?.schoolLogo || schoolProfile?.logoUrl}
        schoolSettings={schoolProfile || null}
        currentUser={
          resolvedCurrentTeacher
            ? ({
                uid: resolvedCurrentTeacher.teacherId,
                name: resolvedCurrentTeacher.fullName,
                email: resolvedCurrentTeacher.email || '',
                role: (resolvedCurrentTeacher.role as any) || 'GURU',
                schoolCode: activeSchoolCode,
              } as UserProfile)
            : null
        }
        initialData={sppkPrefill}
      />
    </div>
  );
};

export default PaparanMaklumanView;
